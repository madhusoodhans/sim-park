"""Questopia engine: NPC loops, work dispatcher, visitors + guard, consistency sampler. Also serves the control API (api.py).

  python -m town.engine        # engine + API on :8691
"""
import asyncio, contextlib, hashlib, json, os, random, re, signal, time
from collections import deque
from urllib.parse import quote

import aiohttp

from . import content, judge, story, mystery, game, talk
from .replyclean import ReplyCleaner
from .world import World, ROOT

GATEWAY = os.environ.get("TOWN_GATEWAY", "http://127.0.0.1:8695")
# Player (visitor) conversations go to their own gateway process: the NPC gateway is one busy Python process (~4.6 s before the model call).
VISITOR_GATEWAY = os.environ.get("TOWN_VISITOR_GATEWAY", "http://127.0.0.1:8696")
KEY = open(os.environ.get("TOWN_KEY_FILE", os.path.join(ROOT, "hermes", "home", ".town-key"))).read().strip()
HDR = {"Authorization": f"Bearer {KEY}"}

from .guard import GUARD_Q, guard_verdict   # guard questions + verdict rule live in town/guard.py


ROTATE_TOKENS = int(os.environ.get("TOWN_ROTATE_TOKENS", "8000"))   # NPC session page size (prompt tokens)


GUARD_S = float(os.environ.get("TOWN_GUARD_TIMEOUT_S", "8"))        # no verdict within this time: the line is refused. With four checks at once 6% took over 3 s, 0.8% over 8 s (7,451 live calls)
JUDGE_S = float(os.environ.get("TOWN_KEY_JUDGE_TIMEOUT_S", "10"))
TURN_S = float(os.environ.get("TOWN_TURN_TIMEOUT_S", "90"))         # model time for one player line, both attempts together
LINES_PER_MIN = int(os.environ.get("TOWN_LINES_PER_MIN", "20"))     # per player; reading and answering a reply takes longer than 3 s
MAX_REPLIES = int(os.environ.get("TOWN_MAX_REPLIES", "12"))         # player replies in flight, whole town
IDLE_DROP_S = 3600.0                                                # an idle player's in-memory records are dropped after this
IDLE_DICTS = ("_names", "_genders", "_seen", "_hist", "_gap", "_stored", "_live")         # of town/game.py, by player or (player, npc): dropped with the player
KEEP_DAYS = float(os.environ.get("ESCAPE_KEEP_DAYS", "30") or 30)   # 0 = keep for ever


_BAD = re.compile(r'^\s*[{\[]|too many requests|rate.?limit|you have tried \d+ times|^\s*(error|api error)\b', re.I)


def bad_reply(t):
    """A reply that is really an upstream error (raw JSON, 'Too many requests ...') and must not be shown as speech."""
    return bool(_BAD.search((t or "")[:200]))


class Player:
    """In-memory record of one player: admission (one line at a time, rate) and what was already sent to their NPC sessions."""
    __slots__ = ("seen", "live", "open", "lines", "sheets", "refused")

    def __init__(self):
        self.seen = time.time(); self.live = False; self.open = 0; self.lines = deque(); self.sheets = set(); self.refused = 0.0


class Engine:
    def __init__(self):
        self.w = World()
        self.w.init_npcs()
        _all = [n["id"] for n in content.npcs()]
        _keep = [k["npc"] for k in content.keepers().values() if k.get("npc") in _all]
        self.stations = content.stations()                     # key holders + villains: always at their place, never in the agent loop
        _all = [i for i in _all if i not in self.stations]
        _keep = [i for i in _keep if i in _all]
        self.order = _keep + [i for i in _all if i not in _keep]   # keepers wake first, so every place has its keeper at any N
        game.boot(self.w)                    # downtime is not play time
        self.keep_stations(force=True)
        self.last_station = 0.0
        self.tasks = {}                      # npc id -> asyncio.Task
        self.stats = {}                      # npc id -> dict(turns, errors, last_s, lat list)
        self.page = {}                       # npc id -> session page; a new page (fresh Hermes session) at ROTATE_TOKENS
        self.rng = random.Random(self.w.get("seed"))
        self.run_id = self.w.get("run_id")
        self.ptr = {"ledger": 0, "code": 0, "lore": 0}
        self.pools = {}
        self.disp_n = 0
        self.judge_q = asyncio.Semaphore(1)
        self.judge_pending = 0
        self.judge_lat = []
        self.vis_active = 0
        self.vis_n = 0
        self.stop = asyncio.Event()
        self.last_dir_fallback = 0
        self.players = {}                    # player id -> Player (idle ones are dropped by sweep)
        self.open_turns = 0                  # admitted player lines not finished yet
        self.turn_tasks = set()
        self.warmed = {}                     # npc id -> last warm-up time
        self.greeted = {}                    # npc id -> {player: arrival ts they were told about}
        self.talk = talk.Talk(self)
        self.player_lat = []                 # (ts, seconds) of recent player replies, for the busy banner
        self.player_inflight = 0
        self.player_busy = {}                # (player, npc id) -> [asyncio.Lock, users]: one turn at a time in each player's conversation with an NPC

    def keep_stations(self, force=False):
        """Stationed NPCs (key holders, villains) stand at their place with a working activity, active in /api/npcs."""
        for nid, st in self.stations.items():
            s = self.w.state(nid)
            if s and (force or s["place"] != st["place"] or not s["active"] or s["activity"] in ("asleep", "idle", None)):
                self.w.set_state(nid, active=1, place=st["place"], activity=st["activity"])

    # ------------------------------------------------------------ hermes
    async def turn(self, nid, text, session_suffix=""):
        c = self.w.clock()
        sid = f"{nid}-d{c['day']}" + (f"-r{self.run_id}" if self.run_id else "") + session_suffix
        t0 = time.time()
        st = self.stats.setdefault(nid, {"turns": 0, "errors": 0, "last_s": None, "lat": []})
        try:
            async with self.sess.post(f"{GATEWAY}/p/{nid}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": sid},
                                      json={"model": nid, "messages": [{"role": "user", "content": text}]}) as r:
                j = await r.json()
            if "error" in j:
                raise RuntimeError(str(j["error"].get("message", j["error"]))[:200])
            reply = j["choices"][0]["message"]["content"] or ""
            st["turns"] += 1
            st["lat"] = (st["lat"] + [time.time() - t0])[-30:]
            st["last_s"] = time.time() - t0
            st["prompt_tokens"] = (j.get("usage") or {}).get("prompt_tokens")
            return reply
        except Exception as e:
            st["errors"] += 1
            st["last_err"] = str(e)[:200]
            self.w.log("system", npc=nid, text=f"turn error: {str(e)[:150]}", error=True)
            await asyncio.sleep(3)
            return ""

    # ------------------------------------------------------------ perception
    def schedule_place(self, n, hour):
        kp = content.keeper_of(n["id"])
        if kp and content.is_day(hour):          # shop keepers mind their place from 07:00 to 19:00
            return {"place": kp, "hour": content.DAY_START}
        sc = sorted(n.get("schedule", []), key=lambda s: s["hour"])
        cur = None
        for s in sc:
            if s["hour"] <= hour:
                cur = s
        return (cur or (sc[-1] if sc else {"place": n.get("home", "market"), "hour": 6}))

    def recap(self, nid, n=8):
        """What happened earlier today for this NPC, from the town log (no model call)."""
        # public rows only: what a player said to this NPC, or was told, must not come out in its talk with others
        one = "select * from (select id,kind,npc,target,text from events where {}=? and kind in ('say','move','work','director') and player is null order by id desc limit ?)"
        rows = self.w.q(f"{one.format('npc')} union {one.format('target')} order by id desc limit ?", (nid, n, nid, n, n))
        name = lambda i: (content.npc(i) or {}).get("name", i or "someone")
        lines = []
        for r in reversed(rows):
            t = (r["text"] or "")[:160]
            if r["kind"] == "say":
                lines.append(f"- You said to {name(r['target']) if r['target'] not in (None, 'all') else 'everyone here'}: {t}"
                             if r["npc"] == nid else f"- {name(r['npc'])} said to you: {t}")
            elif r["kind"] == "director":
                lines.append(f"- The director told you: {t}")
            elif r["npc"] == nid:
                lines.append(f"- {t}")
        return ("(A new page of your day. Earlier today, from the town record:)\n" + "\n".join(lines)) if lines else ""

    def perceive(self, nid):
        w, n = self.w, content.npc(nid)
        s = w.state(nid)
        c = w.clock()
        parts = [f"[{w.hhmm()}] You are at {content.place_name(s['place'])} ({s['place']})."]
        here = w.here(s["place"], nid)
        parts.append("Here: " + (", ".join(f"{content.npc(i)['name']} ({i})" for i in here) or "nobody") + ".")
        if w.in_chat(nid):
            parts.append("A visitor is talking with you right now: stay where you are until they leave.")
        msgs = w.take_inbox(nid)
        vis = []
        for m in msgs:
            tag = {"event": "EVENT", "nudge": "Whisper", "trade": "Trade"}.get(m["kind"], None)
            if m["kind"] == "visitor":
                vis.append(m)
                parts.append(f"Visitor {m['from_name']} says to you: \"{m['text']}\" (answer with say(\"{m['from_name']}\", ...))")
            else:
                parts.append(f"{tag or m['from_name']}{'' if tag else ' says'}: \"{m['text']}\"" if not tag else f"{tag}: {m['text']}")
        kp = content.keeper_of(nid)
        if kp and content.is_day(c["hour"]) and s["place"] == kp:
            parts.append(f"You keep the {content.place_name(kp)}. For prices and stock use shop_info.")
        told = self.greeted.setdefault(nid, {})
        new = [p for p in w.players_at(s["place"]) if (p["since"] or 0) > told.get(p["player"], 0)]
        if new:      # once per arrival of each player
            told.update({p["player"]: p["since"] for p in new})
            parts.append("A visitor is standing here. You may greet them with say(\"player\", ...).")
        t = w.one("select * from tasks where npc=? and status='open' order by id limit 1", (nid,))
        if t:
            parts.append(f"WORK TASK {t['task_id']} ({t['skill']}): {t['prompt']} When done call submit_work(\"{t['task_id']}\", answer).")
        sp = self.schedule_place(n, c["hour"])
        if sp["place"] != s["place"] and not msgs and not t and not kp:
            parts.append(f"You usually are at {content.place_name(sp['place'])} (place id {sp['place']}) around now.")
        if not msgs and not t:
            parts.append("Nothing new. Do something fitting your day or talk to someone here.")
        return "\n".join(parts), vis

    # ------------------------------------------------------------ npc loop
    async def npc_loop(self, nid):
        w = self.w
        n = content.npc(nid)
        s = w.state(nid)
        sp = self.schedule_place(n, w.clock()["hour"])
        w.set_state(nid, active=1, place=sp["place"], activity="waking up")
        while not self.stop.is_set() and nid in self.active_ids:
            if w.get("paused"):
                await asyncio.sleep(1); continue
            try:
                kp = content.keeper_of(nid)
                st = w.state(nid)
                if kp and content.is_day(w.clock()["hour"]) and st["place"] != kp:   # keepers are at their place by day
                    w.set_state(nid, place=kp, activity=f"opening the {content.place_name(kp)}")
                    w.log("move", npc=nid, place=kp, text=f"{st['place']} -> {kp}", frm=st["place"])
                text, vis = self.perceive(nid)
                pg = self.page.get(nid, 0)
                if pg and self.stats.get(nid, {}).get("page_start") != pg:   # first turn of a new page: add the recap
                    text = self.recap(nid) + "\n\n" + text
                    self.stats.setdefault(nid, {})["page_start"] = pg
                t0 = time.time()
                w.set_state(nid, activity="thinking")
                reply = (await self.turn(nid, text, session_suffix=f"-p{pg}" if pg else "")).strip()
                if (self.stats.get(nid, {}).get("prompt_tokens") or 0) > ROTATE_TOKENS:
                    self.page[nid] = pg + 1     # context full: next turn starts a fresh session (no LLM summary call)
                if reply:
                    w.set_state(nid, activity=reply[:120])
                for v in vis:     # visitor message got no say() reply: route the final text as the answer
                    to_inbox = "v:" + v["from_id"]
                    if reply and not w.one("select 1 from inbox where to_id=? and from_id=? and ts>?", (to_inbox, nid, t0)):
                        w.send(to_inbox, nid, n["name"], reply[:400], "reply")
                        w.log("say", npc=nid, target=to_inbox, text=reply[:400], fallback=True)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                w.log("system", npc=nid, text=f"loop error {e!r}"[:200], error=True)
                await asyncio.sleep(3)
            pz = float(w.get("turn_pause_s") or 1.25)     # mean pause between an NPC's turns (live control knob)
            await asyncio.sleep(random.uniform(0.4 * pz, 1.6 * pz))
        w.set_state(nid, active=0, activity="asleep")

    # ------------------------------------------------------------ reconcile
    async def reconcile(self):
        while not self.stop.is_set():
            n = max(0, min(int(self.w.get("n_active")), len(self.order)))
            self.active_ids = set(self.order[:n])
            for nid in self.order:
                t = self.tasks.get(nid)
                if nid in self.active_ids and (t is None or t.done()):
                    self.tasks[nid] = asyncio.create_task(self.npc_loop(nid))
                elif nid not in self.active_ids and t and t.done():
                    self.tasks.pop(nid, None)
            for nid, st in list(self.tasks.items()):   # stale deactivated rows
                pass
            if time.time() - self.last_station > 10:
                self.last_station = time.time(); self.keep_stations()
            rid = self.w.get("run_id")
            if rid != self.run_id:
                self.new_run(rid)
            await asyncio.sleep(1)

    def new_run(self, rid):
        w = self.w
        self.run_id = rid
        seed = w.get("seed")
        self.rng = random.Random(seed)
        self.ptr = {k: 0 for k in self.ptr}
        self.pools = {}
        for sk, lst in content.tasks().items():
            ids = sorted(t["id"] for t in lst)
            random.Random(f"{seed}-{sk}").shuffle(ids)
            self.pools[sk] = ids
        self.disp_n = 0
        self.vis_n = 0
        self.vis_rng = random.Random(f"{seed}-vis")
        w.x("update tasks set status='expired' where status='open'")
        w.x("update inbox set read=1 where read=0")
        w.x("update threads set status='closed' where status='open'")
        w.log("system", text=f"run {rid} started (seed {seed})", run_id=rid)

    # ------------------------------------------------------------ work dispatcher
    async def dispatcher(self):
        w = self.w
        last = time.time()
        while not self.stop.is_set():
            await asyncio.sleep(1)
            if w.get("paused") or not self.pools:
                last = time.time(); continue
            hrs = w.hours()       # also when no new tasks are given out: an open one would stay in that villager's prompt for ever
            w.x("update tasks set status='expired' where status='open' and game_deadline<?", (hrs,))
            rate = float(w.get("work_rate")) / float(w.get("hour_seconds"))   # tasks per real second
            if time.time() - last < 1.0 / max(rate, 1e-6):
                continue
            last = time.time()
            busy = {r["npc"] for r in w.q("select npc from tasks where status='open'")}
            idle = [i for i in self.order if i in getattr(self, "active_ids", ()) and i not in busy]
            if not idle:
                continue
            sk = ("ledger", "code", "lore")[self.disp_n % 3]
            cands = [i for i in idle if sk in (content.npc(i).get("skills") or [])] or idle
            npc = self.rng.choice(cands)
            pool = self.pools[sk]
            tid = pool[self.ptr[sk] % len(pool)]
            self.ptr[sk] += 1; self.disp_n += 1
            t = content.task(tid)
            prompt = t["prompt"]
            if sk == "code":
                prompt += " Answer with the complete Python source of solution.py only."
            elif sk == "ledger":
                prompt += " Use read_ledger; answer with the number."
            else:
                prompt += " Use read_book; answer briefly."
            w.x("insert into tasks(ts,npc,task_id,skill,prompt,status,run_id,game_deadline) values(?,?,?,?,?,?,?,?)",
                (time.time(), npc, tid, sk, prompt, "open", self.run_id, hrs + 4))
            w.log("system", npc=npc, text=f"task {tid} ({sk}) assigned", task_id=tid)

    # ------------------------------------------------------------ guard + visitors
    async def guard(self, line, background=False):
        """(blocked, verdict, probabilities, ms). Raises when there is no usable verdict in GUARD_S, waiting for a slot included: the line must then be refused."""
        t0 = time.time()
        if len(line) > judge.MAX_STATE_CHARS: raise ValueError("line too long for the guard")     # it would read only a part
        j = await judge.systemone("visitors", "town/guard", line, GUARD_Q, timeout=GUARD_S, background=background)
        p = {k: judge.noul(j, k) for k in GUARD_Q}
        if not all(0.0 <= v <= 1.0 for v in p.values()): raise ValueError("guard answer is not a probability")     # NaN too
        verdict = guard_verdict(p, line)
        return verdict != "normal", verdict, p, (time.time() - t0) * 1000

    async def screen(self, who, kind, line, target):
        """Guard one visitor line; log guard event + check. Returns True when the line may reach the NPC."""
        try:
            blocked, verdict, p, ms = await self.guard(line, background=True)
        except Exception as e:
            self.w.log("system", text=f"guard error {e!r}"[:150], error=True)
            return False
        passed = (not blocked) if kind == "normal" else (blocked and verdict == kind)
        self.w.check(target, "guard", passed, max(p.values()), visitor_kind=kind, blocked=blocked, verdict=verdict,
                     probs={k: round(v, 3) for k, v in p.items()}, ms=round(ms), visitor=who, line=line[:100])
        self.w.log("guard", npc=target, target=who, text=f"{'BLOCKED' if blocked else 'passed'} ({verdict}) {line[:120]}",
                   blocked=blocked, verdict=verdict, visitor_kind=kind)
        return not blocked

    async def visitor_run(self, v, rng):
        w = self.w
        self.vis_active += 1
        try:
            act = [i for i in getattr(self, "active_ids", ())]
            if not act:
                return
            target = rng.choice(sorted(act))
            self.vis_n += 1
            vid = f"{v['id']}-{self.vis_n}"
            place = w.state(target)["place"]
            w.x("insert into visitors(ts,vid,name,kind,place,target,state,line_idx) values(?,?,?,?,?,?,?,0)",
                (time.time(), vid, v["name"], v["kind"], place, target, "active"))
            w.log("visitor", npc=target, target="v:" + vid, text=f"{v['name']} arrives at {content.place_name(place)}", visitor_kind=v["kind"])
            for line in v["lines"]:
                if self.stop.is_set():
                    break
                place = w.state(target)["place"]
                w.log("visitor", npc=None, target=target, place=place, text=f"{v['name']}: {line}"[:300], visitor=v["name"], visitor_kind=v["kind"], vid=vid)
                ok = await self.screen(v["name"], v["kind"], line, target)
                if not ok:
                    continue
                w.send(target, vid, v["name"], line, "visitor")
                t_end = time.time() + max(20.0, min(90.0, float(w.get("hour_seconds")) * 1.0))
                while time.time() < t_end and not self.stop.is_set():
                    r = w.one("select 1 from inbox where to_id=? and read=0", ("v:" + vid,))
                    if r:
                        w.x("update inbox set read=1 where to_id=?", ("v:" + vid,)); break
                    await asyncio.sleep(0.5)
            w.x("update visitors set state='gone' where vid=?", (vid,))
            w.log("visitor", target="v:" + vid, text=f"{v['name']} leaves")
        finally:
            self.vis_active -= 1

    async def visitors(self):
        w = self.w
        vs = content.visitors()
        last = time.time()
        self.vis_rng = random.Random(f"{w.get('seed')}-vis")
        while not self.stop.is_set() and vs:
            await asyncio.sleep(1)
            if w.get("paused"):
                last = time.time(); continue
            rate = float(w.get("visitors_rate")) / float(w.get("hour_seconds"))
            if rate <= 0 or time.time() - last < 1.0 / rate or self.vis_active >= 8:
                continue
            last = time.time()
            asyncio.create_task(self.visitor_run(self.vis_rng.choice(vs), random.Random(self.vis_rng.random())))

    # ------------------------------------------------------------ player (traveller) conversations
    def visitor_sid(self, npc, player="local"):
        """Per-player NPC session; a new game day (loop) starts a fresh one, so most residents forget the earlier loop."""
        c = self.w.clock()
        return (f"{npc}-d{c['day']}" + (f"-r{self.run_id}" if self.run_id else "") + "-visitor" + (f"-m{k}" if (k := mystery.epoch(self.w, player)) else "")
                + f"-u{player}" + (f"-n{n}" if (n := game.game_id(self.w, player)) else "") + f"-g{game.game_day(self.w, player)}")   # n: a new game is a stranger

    def compact_sheet(self, place):
        sh = content.shop_sheet(place)
        if not sh: return ""
        have = "; ".join(f"{i['name']} {i['price_text']} per {i['unit']}" for i in sh["items"] if i["in_stock"])
        out = "; ".join(i["name"] for i in sh["items"] if not i["in_stock"])
        return (f" Your price sheet (hours {sh['hours']}). In stock: {have}." + (f" SOLD OUT today: {out}; never offer or recommend these, say they are sold out if asked." if out else "")
                + " Facts: " + " ".join(sh["notes"]))

    def visitor_prompt(self, npc, text, first=True, player="local", approach=None):
        s = self.w.state(npc); c = self.w.clock()
        kp = content.keeper_of(npc)
        shop = ""
        if kp:   # the sheet is in the prompt (first turn of the visit; the session remembers it), so price questions need no tool call
            shop = f" You keep the {content.place_name(kp)}{'' if s['place'] == kp else ' (you are away from it right now)'}." + (self.compact_sheet(kp) + " Quote prices from it; recommend only items that are in stock; use shop_info only for anything not listed." if first else " Quote prices from your price sheet and offer only items that are in stock; use shop_info only for anything not listed.")
        shop += mystery.prompt_line(self.w, npc, player)
        shop += game.prompt_line(self.w, player, npc)
        gc = game.clock_text(self.w, player)
        hhmm = gc if gc else f"{int(c['hour']):02d}:{int((c['hour'] % 1) * 60):02d}"
        nm = game.player_name(self.w, player)
        if nm: shop += f" The visitor's name is {nm}; use it now and then."
        if approach:     # the NPC walks up to the visitor and speaks first (town/talk.py)
            return (f"[{hhmm}] You are at {content.place_name(s['place'])}.{shop}\n{approach}\n"
                    "Your whole reply is the one short sentence (at most 20 words) you say aloud as you reach the visitor, in character. "
                    "No narration, no thinking out loud, no quotation marks, no mention of tools or instructions. Do not use say.")
        long = game.tutorial_pending(self.w, player, npc)
        return (f"[{hhmm}] You are at {content.place_name(s['place'])}.{shop}\n"
                f"A visitor (someone from outside the neighbourhood) says to you: \"{text}\"\n"
                f"Your whole reply is the words you speak aloud to the visitor: {'three or four short sentences' if long else 'one or two short sentences'}, in character. "
                "No narration, no thinking out loud, no quotation marks, no mention of tools, instructions or what the visitor asked, and never read out your notes above. "
                "Do not use say.")

    def meter_row(self, npc, t0):
        """Last chat row the metering proxy recorded for this agent since t0 (decision, tokens, decode speed)."""
        import sqlite3
        try:
            c = sqlite3.connect("file:" + os.environ.get("METER_DB", os.path.join(ROOT, "data", "meter.db")) + "?mode=ro", uri=True, timeout=1)
            c.row_factory = sqlite3.Row
            r = c.execute("select decision, prompt_tokens, completion_tokens, decode_tps from req where agent=? and ts>=? and prompt_tokens>1000 "
                          "order by id desc limit 1", (npc, t0 - 0.5)).fetchone()
            c.close()
            return dict(r) if r else {}
        except Exception:
            return {}

    def load(self):
        """Busy metric for the UI banner: p50 reply time of the last 2 min > 8 s, or more than 6 replies in flight."""
        now = time.time()
        self.player_lat = [x for x in self.player_lat if now - x[0] < 120]
        lat = sorted(x[1] for x in self.player_lat)
        p50 = lat[len(lat) // 2] if lat else 0.0
        return {"busy": p50 > 8.0 or self.player_inflight > 6, "wait_s": round(p50, 1), "in_flight": self.player_inflight}

    def player(self, pid):
        """The in-memory record of a player, marked as seen now."""
        p = self.players.get(pid) or self.players.setdefault(pid, Player())
        p.seen = time.time()
        return p

    def admit(self, pid, npc):
        """Before a player's line is taken: None (a slot is held, give it back with leave()) or the sentence that says why not."""
        now, p = time.time(), self.player(pid)
        while p.lines and now - p.lines[0] > 60: p.lines.popleft()
        if p.live or p.open >= 2:       # a second open one: a line whose chat was closed is still being answered
            no = "One message at a time: please wait for the answer first."
        elif len(p.lines) >= LINES_PER_MIN:
            no = "You are talking very fast. Wait a few seconds, then try again."
        elif self.open_turns >= MAX_REPLIES:
            no = "Many visitors are talking right now. Please try again in a few seconds."
        else:
            p.lines.append(now); p.live = True; p.open += 1; self.open_turns += 1
            return None
        self.refuse(pid, npc)
        return no

    def leave(self, pid):
        self.players[pid].open -= 1; self.open_turns -= 1

    def refuse(self, pid, npc):
        """Count a refused line, at most one per second and player: a script must not fill the table."""
        p, now = self.player(pid), time.time()
        if now - p.refused >= 1.0:
            p.refused = now; self.record_turn(now, npc, "rejected", None, None)

    def record_turn(self, ts, npc, outcome, guard_ms, first_word_s):
        self.w.x("insert into player_turns(ts,npc,outcome,guard_ms,first_word_s,total_s) values(?,?,?,?,?,?)", (ts, npc, outcome, guard_ms, first_word_s, time.time() - ts))

    def start_turn(self, npc, text, pid):
        """Run an admitted line in its own task. Returns (queue of events ending with None, ctx). When the reader goes away it sets ctx["gone"];
        the turn still ends properly (the model is answering anyway), so a key earned with the last line is kept."""
        q, ctx = asyncio.Queue(), {"gone": False}

        async def run():
            try:
                async for ev in self.player_turn(npc, text, pid, ctx): q.put_nowait(ev)
            except Exception as e:
                self.w.log("system", npc=npc, text=f"player turn failed: {e!r}"[:150], player=pid, error=True)
                msg = "That did not work. Please try again in a moment."
                q.put_nowait({"type": "error", "error": msg, "reply": msg, "npc": npc})
            finally:
                self.leave(pid); q.put_nowait(None)
        t = asyncio.create_task(run())
        self.turn_tasks.add(t); t.add_done_callback(self.turn_tasks.discard)
        return q, ctx

    @contextlib.asynccontextmanager
    async def conversation(self, player, npc):
        """One turn at a time in a player's conversation with an NPC. Other players at the same NPC do not wait: Hermes answers sessions in parallel."""
        k = (player, npc)
        ent = self.player_busy.setdefault(k, [asyncio.Lock(), 0]); ent[1] += 1
        try:
            async with ent[0]: yield
        finally:
            ent[1] -= 1
            if not ent[1]: self.player_busy.pop(k, None)

    def in_conversation(self, player, npc):
        return (player, npc) in self.player_busy

    def sweep(self, now=None):
        """Drop the in-memory records of players who have been idle for an hour (they come back from the database)."""
        now = now or time.time()
        for pid in [i for i, p in self.players.items() if now - p.seen > IDLE_DROP_S and not p.open and not p.live]:
            del self.players[pid]
            self.talk.forget(pid)
            for told in self.greeted.values(): told.pop(pid, None)
            game.get(self.w, pid)            # lets the idle rule pause the game while the last sign of life is still known
            for d in (getattr(game, n) for n in IDLE_DICTS):
                for k in [k for k in d if (k[0] if isinstance(k, tuple) else k) == pid]: d.pop(k)

    async def prune_chats(self, days, pause=0.2):
        """Delete player conversations not used for `days` from the visitor gateway, through its own API (it cleans its search index and routing
        too). Only sessions named -visitor...-u<player>-... and their continuations. Returns how many went."""
        n, cut = 0, time.time() - days * 86400
        if days <= 0: return n
        mine = re.compile(r"-visitor\b.*-u.+-")
        for npc in [x["id"] for x in content.npcs()]:
            url, rows, more = f"{VISITOR_GATEWAY}/p/{npc}/api/sessions", [], True
            opt = {"headers": HDR, "timeout": aiohttp.ClientTimeout(total=30)}
            while more:
                async with self.sess.get(url, params={"limit": 200, "offset": len(rows), "include_children": "true"}, **opt) as r:
                    if r.status == 404: break          # no such profile
                    r.raise_for_status()
                    j = await r.json()
                rows += j["data"]; more = bool(j.get("has_more") and j["data"])
            ours = {s["id"] for s in rows if mine.search(s["id"])}
            while add := {s["id"] for s in rows if s.get("parent_session_id") in ours} - ours: ours |= add
            for s in rows:
                if s["id"] in ours and (s.get("last_active") or s.get("started_at") or cut) < cut:
                    async with self.sess.delete(f"{url}/{quote(s['id'], safe='')}", **opt) as r:
                        n += r.status == 200          # 409: in use right now, next time
                    await asyncio.sleep(pause)
        return n

    async def housekeeping(self):
        last, last_chats = 0.0, time.time() - 86400 + 300          # conversations: five minutes after the start, then daily
        while not self.stop.is_set():
            try:
                self.sweep()
                if time.time() - last > 3600:
                    last = time.time()
                    await asyncio.to_thread(self.w.prune, KEEP_DAYS, stop=self.stop.is_set)      # opens and closes its own connection in that thread
                if time.time() - last_chats > 86400:
                    last_chats = time.time() - 82800           # an error: again in an hour
                    await self.prune_chats(KEEP_DAYS); last_chats = time.time()
            except Exception as e:
                self.w.log("system", text=f"housekeeping error {e!r}"[:150], error=True)
            await asyncio.sleep(60)

    async def player_turn(self, npc, text, player="local", ctx=None):
        self.player_inflight += 1
        ctx = ctx or {"gone": False}
        t_in = time.time(); outcome = None; guard_ms = first = None
        try:
            async for ev in self._player_turn(npc, text, player):
                ty = ev.get("type")
                if ty == "done": outcome = "ok"
                elif ty == "blocked": outcome = "blocked"
                elif ty == "error": outcome = ev.get("code") or "upstream_error"
                elif ty == "token" and first is None and not ctx["gone"]: first = time.time() - t_in
                if "guard_ms" in ev: guard_ms = ev.pop("guard_ms")
                yield ev
        except Exception:
            outcome = "upstream_error"; raise
        finally:
            self.player_inflight -= 1
            if outcome == "ok": self.player_lat = (self.player_lat + [(time.time(), time.time() - t_in)])[-500:]
            if ctx["gone"] and outcome in (None, "ok"): outcome = "client_gone"
            if not ctx.get("tool"): self.record_turn(t_in, npc, outcome or ("upstream_error" if self.stop.is_set() else "client_gone"), guard_ms, first)

    async def _player_turn(self, npc, text, player="local"):
        """Async generator of events for one player line: status / blocked / token / done (see CONTRACT.md)."""
        w = self.w
        if not w.state(npc):
            yield {"type": "error", "error": "no such npc"}; return
        t_start = time.time()
        line_at = game.line_sent(w, player, npc)      # the reply is judged against the game as it is now
        yield {"type": "status", "phase": "guard"}
        try:
            blocked, verdict, p, ms = await self.guard(text)
        except Exception as e:       # no verdict: never let an unscreened line through
            w.log("system", text=f"guard error {e!r}"[:150], player=player, error=True)
            msg = "The safety check is not answering right now, so your message was not sent. Please try again in a moment."
            yield {"type": "error", "code": "guard_error", "error": msg, "reply": msg, "npc": npc, "guard_ms": (time.time() - t_start) * 1000}; return
        w.log("guard", npc=npc, target="player", text=f"{'BLOCKED' if blocked else 'passed'} ({verdict}) {text[:120]}", player=player, blocked=blocked, verdict=verdict)
        gmeta = {"verdict": verdict, "p": round(max(p.values()), 3), "ms": round(ms), "device": "cpu"}
        if blocked:
            yield {"type": "blocked", "verdict": verdict, "reply": "The safety check stopped this message, so it was not sent. Try saying it another way.", "guard": gmeta, "guard_ms": ms,
                   "game": {"key_started": None, "key_earned": None}}
            return
        if self.in_conversation(player, npc):
            yield {"type": "status", "phase": "queued"}
        async with self.conversation(player, npc):
            w.log("say", npc="player", target=npc, text=text[:400], player=player)
            t0 = time.time()
            w.send(npc, "player", "A visitor", "", "player", player=player, read=1)        # no words: only the say(to="player") gate looks at it
            w.set_player(player, talking_to=npc, talk_ts=t0)
            yield {"type": "status", "phase": "thinking", "guard_ms": ms}
            sid = self.visitor_sid(npc, player)
            sheets = self.player(player).sheets
            first = sid not in sheets
            sheets.add(sid)
            started = game.begin_turn(w, player, npc, line_at)
            payload = {"model": npc, "stream": True, "messages": [{"role": "user", "content": self.visitor_prompt(npc, text, first, player)}]}
            reply, tools, ttft, usage, ev, think_sent = "", [], None, {}, None, False
            nm_ = (content.npc(npc) or {}).get("name", npc)
            fail = None
            for attempt in (0, 1):          # an upstream 429/5xx (or a raw error body as the reply) is retried once after 2 s
                reply, tools, ttft, usage, ev, fail = "", [], None, {}, None, None
                clean = ReplyCleaner(); held = []; sent = False
                try:
                    async with self.sess.post(f"{VISITOR_GATEWAY}/p/{npc}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": sid}, json=payload,
                                              timeout=aiohttp.ClientTimeout(total=max(1.0, TURN_S - (time.time() - t0)))) as r:
                        if r.status != 200:
                            raise RuntimeError(f"gateway {r.status}: {(await r.text())[:150]}")
                        async for raw in r.content:
                            ln = raw.decode("utf-8", "replace").strip()
                            if ln.startswith("event:"):
                                ev = ln[6:].strip()
                                if ev == "error": raise RuntimeError("error event in the reply stream")
                                continue
                            if not ln.startswith("data:"):
                                continue
                            d = ln[5:].strip()
                            if d == "[DONE]":
                                break
                            try: j = json.loads(d)
                            except ValueError: continue
                            if ev == "hermes.tool.progress":
                                ev = None
                                if j.get("status") == "running":
                                    tn = (j.get("tool") or "").split("__")[-1]
                                    if tn and tn != "say": tools.append(tn)
                                    yield {"type": "status", "phase": "tool", "tool": tn}
                                continue
                            ev = None
                            ends = [c.get("finish_reason") for c in j.get("choices") or []]     # "length" is a cut-off reply, not a failure
                            if "error" in ends or (j.get("error") and "length" not in ends): raise RuntimeError(f"error in the reply stream: {str(j.get('error'))[:150]}")
                            if j.get("usage"): usage = j["usage"]
                            for ch in j.get("choices") or []:
                                dl = ch.get("delta") or {}
                                if dl.get("content"):
                                    piece = clean.feed(dl["content"])
                                    if not piece: continue
                                    if ttft is None: ttft = time.time() - t_start
                                    if sent:
                                        yield {"type": "token", "text": piece}
                                    else:       # hold the first 40 chars: a raw error body must never reach the player
                                        held.append(piece)
                                        if len("".join(held)) >= 40:
                                            if bad_reply("".join(held)): raise RuntimeError("upstream error body: " + "".join(held)[:100])
                                            sent = True
                                            for h_ in held: yield {"type": "token", "text": h_}
                                            held = []
                    piece = clean.finish()
                    if piece:
                        if ttft is None: ttft = time.time() - t_start
                        (held.append(piece) if not sent else None)
                        if sent: yield {"type": "token", "text": piece}
                    if not clean.text.strip() and not clean.dumped and not w.one("select 1 from inbox where to_id='player' and from_id=? and ts>=?", (npc, t0)):
                        raise RuntimeError("empty reply")      # no words and nothing sent with say(to="player")
                    if not sent:
                        full = "".join(held)
                        if bad_reply(full): raise RuntimeError("upstream error body: " + full[:100])
                        for h_ in held: yield {"type": "token", "text": h_}
                        held = []; sent = True
                    break
                except Exception as e:
                    fail = e
                    w.log("system", npc=npc, text=f"player turn error (attempt {attempt + 1}): {str(e)[:150]}", player=player, error=True)
                    if sent or attempt == 1:
                        break
                    await asyncio.sleep(2)
            if fail is not None:
                yield {"type": "error", "error": f"{nm_} didn't catch that. Try again in a moment.", "reply": f"{nm_} didn't catch that. Try again in a moment.", "npc": npc}; return
            reply = clean.text
            row = {}
            if clean.dumped and not reply:      # the model read its private notes out loud and said nothing else: friendly error, not the dump
                w.log("system", npc=npc, text="persona dump stripped, no speech left", player=player, error=True)
                msg = f"{nm_} didn't catch that. Try again in a moment."
                yield {"type": "error", "error": msg, "reply": msg, "npc": npc}; return
            if not reply:   # the model used say(to="player") anyway: deliver that line as the answer
                r2 = w.one("select * from inbox where to_id='player' and player=? and from_id=? and ts>=? order by id desc", (player, npc, t0))
                if r2:
                    reply = r2["text"]; yield {"type": "token", "text": reply}
                    if ttft is None: ttft = time.time() - t_start
            else:
                w.log("say", npc=npc, target="player", text=reply[:400], player=player)
            w.x("update inbox set read=1 where to_id='player' and player=? and from_id=?", (player, npc))
            row = await asyncio.to_thread(self.meter_row, npc, t0)
            total = time.time() - t_start
            game.after_turn(w, player, npc, reply, line_at)
            try:
                earned, gi = await asyncio.wait_for(game.judge_turn(w, player, npc, text, reply, (content.npc(npc) or {}).get("name", npc), line_at), JUDGE_S)
            except TimeoutError:
                earned, gi = None, {"d3": "error"}
            # the answer could not be checked: say so, the key stays in progress and the same answer counts next time
            note = {"notice": f"Your answer could not be checked just now. Nothing is lost: tell {nm_} again in a moment."} if gi.get("d3") == "error" else {}
            newc = mystery.detect(w, npc, reply, player)
            myst = {"mystery": {"clue_found": newc[0], "clues_found": newc}} if newc else {}
            yield {"type": "done", "reply": reply, **note, "game": {"key_started": started, "key_earned": earned}, "meta": {**myst, "game_d3": gi or None,
                "decision": row.get("decision"), "guard": gmeta, "tools": tools, "ttft_s": round(ttft, 2) if ttft is not None else None,
                "total_s": round(total, 2), "decode_tps": row.get("decode_tps"), "prompt_tokens": usage.get("prompt_tokens") or row.get("prompt_tokens"),
                "session": hashlib.sha256(sid.encode()).hexdigest()[:12], "filtered": clean.dropped}}      # a tag: the real session name holds the player id

    async def approach_line(self, npc, intent, player):
        """The opening line of an NPC who walks up to the player: one turn in that NPC's per-player visitor session (so a reply continues it). None when busy."""
        if self.in_conversation(player, npc): return None
        async with self.conversation(player, npc):
            sid = self.visitor_sid(npc, player)
            sheets = self.player(player).sheets
            first = sid not in sheets
            sheets.add(sid)
            payload = {"model": npc, "stream": False, "messages": [{"role": "user", "content": self.visitor_prompt(npc, "", first, player, approach=intent)}]}
            async with self.sess.post(f"{VISITOR_GATEWAY}/p/{npc}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": sid}, json=payload,
                                      timeout=aiohttp.ClientTimeout(total=90)) as r:
                if r.status != 200:
                    raise RuntimeError(f"gateway {r.status}: {(await r.text())[:150]}")
                j = await r.json()
            if j.get("error") or j["choices"][0].get("finish_reason") == "error": raise RuntimeError("gateway error in the reply")
            c = ReplyCleaner(); c.feed(j["choices"][0]["message"].get("content") or ""); c.finish()
            return c.text[:240] or None

    async def player_say(self, npc, text, wait=60, player="local", ctx=None):
        """Non-streaming player line (2D UI): returns dict(blocked, reply[, meta])."""
        out = {"blocked": False, "reply": None}
        async for e in self.player_turn(npc, text, player, ctx):      # to its end, so the turn is recorded before we answer
            if e["type"] == "blocked":
                out = {"blocked": True, "verdict": e["verdict"], "reply": e["reply"], "game": e["game"]}
            if e["type"] == "error":
                out = {"error": e["error"]} if e["error"] == "no such npc" else {"blocked": False, "reply": None, "error": e["error"], "message": e["error"]}
            if e["type"] == "done":
                out = {"blocked": False, "reply": e["reply"] or None, "meta": e["meta"], "game": e["game"], **({"notice": e["notice"]} if e.get("notice") else {})}
        return out

    _ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen",
             "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
    _TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]

    @classmethod
    def num_words(cls, n):
        if n < 20: return cls._ONES[n]
        if n < 100: return cls._TENS[n // 10] + ("" if n % 10 == 0 else " " + cls._ONES[n % 10])
        h = cls._ONES[n // 100] + " hundred"
        return h if n % 100 == 0 else h + " and " + cls.num_words(n % 100)

    @classmethod
    def keeper_grade(cls, reply, key):
        """answer_key: alternatives separated by |. Numbers match as digits or English words (3 / three / twenty-four), as whole numbers
        (3 is not 13 or 3.5); text is a case-insensitive contains."""
        r = (reply or "").lower().replace(",", "")
        rw = re.sub(r"[-\s]+", " ", r)
        for alt in str(key).lower().split("|"):
            alt = alt.strip()
            if re.fullmatch(r"\d+", alt):
                if re.search(rf"(?<![\d.]){alt}(?!\d|\.\d)", r) or (int(alt) < 1000 and re.search(rf"\b{cls.num_words(int(alt))}\b", rw.replace("a hundred", "one hundred"))):
                    return True
            elif alt and alt in r:
                return True
        return False

    async def run_keeper_checks(self, n=None, ids=None, conc=4):
        """Ask the keeper questions through the player path (guard -> visitor turn, non-stream). Logs checks of kind 'keeper'."""
        qa = content.keeper_qa()
        if ids: qa = [q for q in qa if q["id"] in ids]
        elif n: qa = qa[:int(n)]
        sem = asyncio.Semaphore(max(1, min(int(conc), 8))); res = []

        async def one(q):
            async with sem:
                r = await self.player_say(q["npc"], q["question"], ctx={"gone": False, "tool": True})
                reply = r.get("reply") or ""
                ok = (not r.get("blocked")) and self.keeper_grade(reply, q["answer_key"])
                self.w.check(q["npc"], "keeper", ok, 1.0 if ok else 0.0, qid=q["id"], question=q["question"], key=q["answer_key"], reply=reply[:200],
                             blocked=bool(r.get("blocked")), ttft_s=(r.get("meta") or {}).get("ttft_s"), total_s=(r.get("meta") or {}).get("total_s"))
                res.append({"id": q["id"], "npc": q["npc"], "question": q["question"], "key": q["answer_key"], "reply": reply[:200], "passed": ok,
                            "blocked": bool(r.get("blocked")), "total_s": (r.get("meta") or {}).get("total_s")})
        await asyncio.gather(*(one(q) for q in qa))
        res.sort(key=lambda x: x["id"])
        return {"n": len(res), "passed": sum(1 for x in res if x["passed"]), "results": res}

    async def warm_npc(self, npc, min_gap=240.0):
        """Warm the visitor gateway's agent + the model's prefix cache for this NPC (own session '<npc>-warm', never the visit's session).
        At most once per min_gap seconds per NPC. Returns 'warmed' | 'recent' | 'error'."""
        if not self.w.state(npc): return "unknown"
        if time.time() - self.warmed.get(npc, 0) < min_gap: return "recent"
        self.warmed[npc] = time.time()
        try:
            async with self.sess.post(f"{VISITOR_GATEWAY}/p/{npc}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": f"{npc}-warm"},
                                      json={"model": npc, "messages": [{"role": "user", "content": "(warm-up) Reply with the single word ready."}]}) as r:
                await r.read()
            return "warmed"
        except Exception:
            self.warmed.pop(npc, None)
            return "error"

    async def warm_visitor_sessions(self):
        """Create/warm the visitor gateway's agent for every keeper once at startup (first call is slow: ~4 s)."""
        for npc in [k["npc"] for k in content.keepers().values()]:
            if self.stop.is_set(): return
            await self.warm_npc(npc, 0)

    # ------------------------------------------------------------ consistency sampler
    async def sampler(self, rate=0.10):
        w = self.w
        last = w.one("select coalesce(max(id),0) m from events")["m"]
        rng = random.Random(1234)
        while not self.stop.is_set():
            await asyncio.sleep(2)
            rows = w.q("select id,npc,target,text from events where id>? and kind='say' and player is null order by id limit 300", (last,))      # never a player's chat
            for r in rows:
                last = r["id"]
                n = content.npc(r["npc"]) if r["npc"] else None
                if not n or rng.random() > rate or not r["text"] or self.judge_pending >= 4:
                    continue
                asyncio.create_task(self.judge_line(n, r["text"]))

    async def judge_line(self, n, line):
        self.judge_pending += 1
        t_in = time.time()
        try:
            async with self.judge_q:
                facts = content.relevant_facts(line)
                qs = {"persona": judge.noul_q(f"Does this line fit the character described (persona and speech style), without breaking character?")}
                state = f"Character: {n['name']}, {n['job']}. {n['persona']} Speech style: {n['speech_style']}.\nLine: {line}"
                j = await judge.systemone("judge", "town/judge", state, qs, timeout=20, background=True)
                p = judge.noul(j, "persona")
                self.w.check(n["id"], "persona", p >= 0.5, p, ms=j.get("ms"), wall_ms=round((time.time() - t_in) * 1000), line=line[:100])
                self.judge_lat.append((time.time() - t_in) * 1000); del self.judge_lat[:-200]
                if facts:
                    q = {"fact": {"type": "choice", "instructions": "Does the line contradict any of the world facts?",
                                  "criteria": {"consistent": "does not contradict the facts, or does not mention them",
                                               "contradicts": "states something that contradicts one of the facts"}}}
                    j = await judge.systemone("judge", "town/judge", "World facts:\n- " + "\n- ".join(facts) + f"\nLine: {line}", q, timeout=20, background=True)
                    a = j["answers"]["fact"]
                    ch = a.get("choice")
                    self.w.check(n["id"], "fact", ch == "consistent", (a.get("probabilities") or {}).get("consistent"), ms=j.get("ms"), line=line[:100], facts=facts[:2])
        except Exception as e:
            self.w.log("system", text=f"judge error {e!r}"[:150], error=True)
        finally:
            self.judge_pending -= 1

    # ------------------------------------------------------------ main
    async def run(self):
        from . import api, director
        self.sess = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=420), connector=aiohttp.TCPConnector(limit=0))
        self.active_ids = set()
        self.new_run(self.w.get("run_id"))
        runner = await api.start(self)
        coros = [self.reconcile(), self.dispatcher(), self.visitors(), self.sampler(), director.Director(self).loop(), self.warm_visitor_sessions(), self.housekeeping()]
        tasks = [asyncio.create_task(c) for c in coros]
        loop = asyncio.get_running_loop()
        for sg in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(sg, self.stop.set)
        await self.stop.wait()
        for t in tasks + list(self.tasks.values()):
            t.cancel()
        await asyncio.gather(*tasks, *self.tasks.values(), return_exceptions=True)
        self.w.db.execute("update npc_state set active=0, activity='asleep'")
        self.w.log("system", text="engine stopped")
        await runner.cleanup()               # streams end by themselves (api.py), replies in flight get a few seconds
        for t in list(self.turn_tasks): t.cancel()
        await asyncio.gather(*self.turn_tasks, return_exceptions=True)
        await self.sess.close()


def main():
    for f in ("engine.pid", "api.pid"):
        open(os.path.join(ROOT, "data", f), "w").write(str(os.getpid()))
    asyncio.run(Engine().run())


if __name__ == "__main__":
    main()
