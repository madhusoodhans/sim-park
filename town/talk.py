"""Ambient conversations around the player (Phase 2, workstream G). Everything here is per player (X-Player) and rate limited.

* Overheard scenes: when 2+ people of one place are near the player, ONE LLM call (meter -> router, model town/npc, no thinking, ~250 tokens)
  writes a 3-5 line scene between them as JSON. Scenes are cached per (place, the player's key stage) so repeats cost nothing.
* Approaches: now and then a helper or a villain who is relevant to the player's current key walks up and opens with one line.
  The line is a normal turn in that NPC's per-player visitor session (Hermes gateway), so the chat goes on naturally.

Limits: one scene per player per 60 s, per (player, place) per 3 min; one approach per player per 2 min (and not in the first 30 s of play);
at most GEN_PER_MIN generations for the whole town. Generation never blocks the request: /api/player/near returns `pending` and the next
poll returns the finished object once. No villain role is ever exposed: only spoken lines."""
import asyncio, json, os, re, time
from collections import defaultdict, deque

import aiohttp

from . import content, game
from .replyclean import ReplyCleaner

PROXY = os.environ.get("TOWN_PROXY", "http://127.0.0.1:8693")
SCENE_PLAYER_GAP = float(os.environ.get("TALK_SCENE_PLAYER_GAP", "60"))
SCENE_PLACE_GAP = float(os.environ.get("TALK_SCENE_PLACE_GAP", "180"))
APPROACH_GAP = float(os.environ.get("TALK_APPROACH_GAP", "120"))
APPROACH_FIRST = float(os.environ.get("TALK_APPROACH_FIRST", "30"))     # play seconds before the first approach
GEN_PER_MIN = int(os.environ.get("TALK_GEN_PER_MIN", "8"))
SCENE_RANGE = 20.0       # metres: the people of a place must be this close to the player for a scene
APPROACH_MIN, APPROACH_MAX = 7.0, 50.0
STAY_S = 20
READY_TTL = 30.0
VARIANTS = 2             # scenes generated per (place, stage); later visits replay them


def _clean(t, n=150):
    t = re.sub(r"\s+", " ", str(t or "")).strip().strip('"“”')
    t = re.sub(r"^\[[^\]]*\]\s*", "", t)
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def _quest_text(s):
    return re.sub(r"^\s*Quest:\s*", "", s or "").strip()


class Talk:
    def __init__(self, engine):
        self.e = engine
        self.cache = {}                                     # (place, stage) -> [scene dict]
        self.ps = defaultdict(lambda: {"last_scene": 0.0, "place_last": {}, "last_approach": 0.0, "n_approach": 0, "last_npc": None,
                                       "seen": defaultdict(int), "task": None, "ready": None, "lines": 0})
        self.gen = deque()                                  # timestamps of LLM generations (town wide)
        self.stats = {"scenes_generated": 0, "scenes_cached": 0, "scenes_delivered": 0, "approaches": 0, "errors": 0, "scene_ms": [], "approach_ms": []}

    # ---------------------------------------------------------------- helpers
    def _budget(self):
        now = time.time()
        while self.gen and now - self.gen[0] > 60: self.gen.popleft()
        return len(self.gen) < GEN_PER_MIN

    def _current_key(self, st):
        ks = [(k, st["keys"][k["id"]]) for k in game.key_defs()]
        for k, s in ks:
            if s == "in_progress": return k, s
        for k, s in ks:
            if s != "earned": return k, s
        return None, "done"

    def stage(self, st):
        k, s = self._current_key(st)
        return f"{k['id']}:{s}" if k else "final"

    def _role(self, npc, k):
        if k and npc == k["holder"]: return 0
        if k and npc in k.get("helpers", []): return 0
        if game.villain(npc): return 1
        return 2

    # ---------------------------------------------------------------- scenes
    def _cast(self, ids, k):
        ids = sorted(ids, key=lambda i: (self._role(i, k), i))
        return ids[:3]

    def _brief(self, cast, k, st, place):
        helpers = [i for i in cast if k and i in k.get("helpers", [])]
        villains = [i for i in cast if game.villain(i)]
        name = lambda i: (content.npc(i) or {}).get("name", i)
        if k and helpers:
            h = helpers[0]
            fact = _quest_text(k["helper_lines"].get(h, "")) or k["hint"]
            return "hint", (f"A traveller stuck in the repeating day is somewhere near, working on: {k['objective_start']} Without speaking to the traveller, let {name(h)} say something to the others "
                            f"that gently points toward the answer. Facts {name(h)} may use, in their own words: {fact} Make it sound like gossip, never like instructions.")
        if villains:
            v = villains[0]; vd = game.villain(v)
            others = [name(i) for i in cast if i != v]
            tgt = ""
            if k:
                tgt = f" The thing a traveller needs now is at the {content.place_name(k['place'])}; a wrong turn costs them time."
            return "villain", (f"{name(v)} secretly wants the days to keep repeating and is up to a little mischief: {vd['mischief']}. Let {name(v)} cheerfully mislead {', '.join(others)} "
                               f"in a way that a traveller who overhears might believe, while {others[0] if others else 'the other'} sounds a little unsure.{tgt} Never state the hidden motive.")
        return "chatter", ("Light small talk between neighbours, with a faint uncanny note: it feels like the same day again, the clock, the weather, a customer who always orders the same thing. "
                           "No plot hints, no mention of keys or escaping.")

    def _scene_prompt(self, place, cast, brief, st):
        people = []
        for i in cast:
            n = content.npc(i) or {}
            people.append(f"- {i}: {n.get('name', i)}, {n.get('role', 'resident')}. {n.get('persona', '')[:200]} Speech: {n.get('speech_style', 'plain')}.")
        return ("You write very short overheard conversations between residents of Questopia, a cosy, slightly uncanny small town where the same day keeps repeating. Reply with JSON only.",
                f"Place: {content.place_name(place)}.\nPeople:\n" + "\n".join(people) + f"\n\nBrief: {brief}\n\n"
                f"Write {'4' if len(cast) < 3 else '5'} lines of dialogue, alternating speakers, spoken aloud, each at most 18 words, no narration, no stage directions, in each person's own voice. "
                f"Use only these speaker ids: {', '.join(cast)}. Nobody mentions a traveller, visitor or player.\n"
                'Output exactly: {"lines":[{"npc":"<id>","text":"<what they say>"}]}')

    async def _llm_scene(self, place, cast, brief, st):
        sysm, usr = self._scene_prompt(place, cast, brief, st)
        body = {"model": "town/npc", "max_tokens": 250, "temperature": 0.85, "metadata": {"town_role": "npc"},
                "chat_template_kwargs": {"enable_thinking": False},
                "messages": [{"role": "system", "content": sysm}, {"role": "user", "content": usr}]}
        for attempt in (0, 1):        # one retry when the reply is empty or not usable JSON (rare)
            async with self.e.sess.post(f"{PROXY}/a/scene/v1/chat/completions", json=body, timeout=aiohttp.ClientTimeout(total=45)) as r:
                j = await r.json()
            txt = (j["choices"][0]["message"].get("content") or "")
            out = []
            try:
                m = re.search(r"\{.*\}", txt, re.S)
                for ln in (json.loads(m.group(0))["lines"] if m else [])[:6]:
                    i, t = str(ln.get("npc", "")).strip().lower(), _clean(ln.get("text"))
                    if i in cast and t: out.append({"npc": i, "name": (content.npc(i) or {}).get("name", i), "text": t})
            except (ValueError, KeyError, TypeError, AttributeError):
                out = []
            if len(out) >= 2 and len({x["npc"] for x in out}) >= 2:
                return out
        raise ValueError("scene has fewer than two speakers: " + txt[:120])

    async def _make_scene(self, player, place, cast, key, variant):
        e, w = self.e, self.e.w
        t0 = time.time()
        st = game.get(w, player)
        k, _ = self._current_key(st)
        kind, brief = self._brief(cast, k, st, place)
        try:
            lines = await self._llm_scene(place, cast, brief, st)
        except Exception as ex:
            self.stats["errors"] += 1
            w.log("system", npc=cast[0], text=f"scene error {ex!r}"[:150], player=player, error=True)
            return None
        ms = round((time.time() - t0) * 1000)
        self.stats["scenes_generated"] += 1; self.stats["scene_ms"] = (self.stats["scene_ms"] + [ms])[-50:]
        scene = {"id": f"{place}-{key[1]}-{variant}", "place": place, "place_name": content.place_name(place), "kind": kind, "lines": lines, "ms": ms}
        self.cache.setdefault(key, []).append(scene)
        return scene

    def _deliver_scene(self, player, scene, cached):
        w, ps = self.e.w, self.ps[player]
        now = time.time()
        ps["last_scene"] = now; ps["place_last"][scene["place"]] = now
        self.stats["scenes_delivered"] += 1
        if cached: self.stats["scenes_cached"] += 1
        w.log("scene", npc=scene["lines"][0]["npc"], place=scene["place"], text=" | ".join(f"{x['name'].split()[0]}: {x['text']}" for x in scene["lines"]),
              player=player, scene_kind=scene["kind"], cached=cached)
        return {**scene, "cached": cached, "lines": scene["lines"]}

    async def _scene_job(self, player, place, cast, key, variant):
        sc = await self._make_scene(player, place, cast, key, variant)
        ps = self.ps[player]
        ps["task"] = None
        if sc: ps["ready"] = {"kind": "scene", "ts": time.time(), "scene": self._deliver_scene(player, sc, False)}
        else: ps["place_last"][place] = time.time() - SCENE_PLACE_GAP + 45     # retry in ~45 s, not in a loop

    # ---------------------------------------------------------------- approaches
    def _pick_approach(self, player, st, npcs):
        ps = self.ps[player]
        k, _ = self._current_key(st)
        near = {n["id"]: n["d"] for n in npcs if APPROACH_MIN <= n["d"] <= APPROACH_MAX and n["id"] != ps["last_npc"]}
        helpers = [i for i in (k.get("helpers", []) if k else []) if i in near]
        if k:
            helpers += [i for i in near if game.key_of_holder(i) is None and not game.villain(i) and (self.e.w.state(i) or {}).get("place") == k["place"] and i not in helpers]
        villains = [i for i in near if game.villain(i)]
        want_villain = ps["n_approach"] % 3 == 2
        pool, kind = (villains, "villain") if want_villain and villains else (helpers, "helper")
        if not pool: pool, kind = (villains, "villain") if villains else ([], "")
        if not pool: return None
        pool.sort(key=lambda i: near[i])
        return pool[0], kind, k

    def _intent(self, npc, kind, k, st):
        obj = game.objective(st)
        if kind == "helper":
            fact = _quest_text(k["helper_lines"].get(npc, "")) if k and npc in k.get("helpers", []) else ""
            return ("You have spotted the visitor across the street and walked over to them before they could ask. Greet them and open with ONE friendly nudge or question, in your own words, toward what they are trying to do "
                    "(for example: 'Psst, are you looking for the Library?'), the way a neighbour would who wants to help. It is only an opener: do not tell the whole story yet. "
                    f"What the visitor is working on: {obj} " + (f"What you know: {fact} " if fact else "") + "Do not give away anything you would not say to a stranger.")
        v = game.villain(npc) or {}
        extra = f" The visitor is heading for the {content.place_name(k['place'])}." if k else ""
        return (f"You have spotted the visitor and walked over to them with a smile before they could ask. Greet them and open with your pitch or a confident piece of advice, as an opener: {v.get('mischief', 'something helpful but misleading')}."
                f"{extra} Stay polite and never admit a hidden motive.")

    async def _approach_job(self, player, npc, kind, k):
        e, w = self.e, self.e.w
        t0 = time.time()
        ps = self.ps[player]
        try:
            st = game.get(w, player)
            line = await e.approach_line(npc, self._intent(npc, kind, k, st), player)
        except Exception as ex:
            line = None
            self.stats["errors"] += 1
            w.log("system", npc=npc, text=f"approach error {ex!r}"[:150], player=player, error=True)
        ps["task"] = None
        if not line:
            ps["last_approach"] = time.time() - APPROACH_GAP + 40     # try again in ~40 s
            return
        ms = round((time.time() - t0) * 1000)
        now = time.time()
        ps["last_approach"] = now; ps["n_approach"] += 1; ps["last_npc"] = npc
        self.stats["approaches"] += 1; self.stats["approach_ms"] = (self.stats["approach_ms"] + [ms])[-50:]
        name = (content.npc(npc) or {}).get("name", npc)
        w.log("approach", npc=npc, target="player", text=line[:300], player=player, approach_kind=kind)
        ps["ready"] = {"kind": "approach", "ts": now, "approach": {"id": f"{npc}-{ps['n_approach']}", "npc": npc, "name": name, "kind": kind, "line": line, "stay_s": STAY_S, "ms": ms}}

    # ---------------------------------------------------------------- the endpoint
    async def near(self, player, body):
        """POST /api/player/near body: {"npcs": [{"id": "gideon", "d": 12.5}, ...]} (people the client renders within ~50 m). See notes/phase2-contract.md (G API)."""
        w, ps = self.e.w, self.ps[player]
        now = time.time()
        out = {"scene": None, "approach": None, "pending": bool(ps["task"]), "quiet": None}
        st = game.get(w, player)
        if not game.active(st):
            out["quiet"] = "not playing"; return out
        rd = ps["ready"]
        if rd and now - rd["ts"] > READY_TTL: ps["ready"] = rd = None
        if rd:
            ps["ready"] = None
            out[rd["kind"]] = rd[rd["kind"]]
            return out
        if ps["task"]:
            return out
        npcs = []
        for n in (body.get("npcs") or [])[:100]:
            try:
                i, d = str(n["id"]), float(n["d"])
            except (KeyError, TypeError, ValueError):
                continue
            if w.state(i): npcs.append({"id": i, "d": d})
        tp = w.player(player)
        if tp.get("talking_to") and now - (tp.get("talk_ts") or 0) < 20:      # just spoke to someone: no ambient interruptions (the UI also pauses its polling while a chat is open)
            out["quiet"] = "chatting"; return out
        # ---- approach first (rarer, more valuable)
        play_s = game.play_seconds(st)
        if play_s >= APPROACH_FIRST and now - ps["last_approach"] >= APPROACH_GAP and now - ps["last_scene"] >= 12 and self._budget():
            pick = self._pick_approach(player, st, npcs)
            if pick:
                npc, kind, k = pick
                self.gen.append(now)
                ps["task"] = asyncio.create_task(self._approach_job(player, npc, kind, k))
                out["pending"] = True
                return out
        # ---- scene
        if now - ps["last_scene"] < SCENE_PLAYER_GAP or now - ps["last_approach"] < 15:
            return out
        by = defaultdict(list)
        for n in npcs:
            s = w.state(n["id"])
            if s and s["place"] and n["d"] <= SCENE_RANGE: by[s["place"]].append(n)
        k, _ = self._current_key(st)
        stage = self.stage(st)
        best = None
        for place, lst in by.items():
            if len(lst) < 2 or now - ps["place_last"].get(place, 0) < SCENE_PLACE_GAP: continue
            d = min(x["d"] for x in lst)
            if best is None or d < best[0]: best = (d, place, [x["id"] for x in lst])
        if not best: return out
        _, place, ids = best
        cast = self._cast(ids, k)
        key = (place, stage)
        seen, lst = ps["seen"][key], self.cache.get(key, [])
        if lst and (seen < len(lst) or len(lst) >= VARIANTS or not self._budget()):
            sc = lst[seen % len(lst)]
            ps["seen"][key] = seen + 1
            out["scene"] = self._deliver_scene(player, sc, True)
            return out
        if not self._budget(): return out
        self.gen.append(now)
        ps["seen"][key] = seen + 1
        ps["task"] = asyncio.create_task(self._scene_job(player, place, cast, key, len(lst)))
        out["pending"] = True
        return out

    def forget(self, player):
        """Drop an idle player's cooldowns (engine.sweep)."""
        if player in self.ps and not self.ps[player]["task"]: del self.ps[player]

    def summary(self):
        s = dict(self.stats)
        for k in ("scene_ms", "approach_ms"):
            v = sorted(s[k]); s[k] = {"n": len(v), "p50": v[len(v) // 2] if v else None}
        s["cache_keys"] = len(self.cache)
        return s
