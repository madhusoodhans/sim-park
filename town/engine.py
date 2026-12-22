"""Questopia engine: NPC loops, work dispatcher, visitors + guard, consistency sampler. Also serves the control API (api.py).

  python -m town.engine        # engine + API on :8691
"""
import asyncio, json, os, random, re, signal, time

import aiohttp

from . import content, judge, story, mystery, game, talk
from .replyclean import ReplyCleaner
from .world import World, ROOT

GATEWAY = os.environ.get("TOWN_GATEWAY", "http://127.0.0.1:8695")
# Player (visitor) conversations go to their own gateway process: the NPC gateway is one busy Python process (~4.6 s before the model call).
VISITOR_GATEWAY = os.environ.get("TOWN_VISITOR_GATEWAY", "http://127.0.0.1:8696")
KEY = open(os.path.join(ROOT, "hermes", "home", ".town-key")).read().strip()
HDR = {"Authorization": f"Bearer {KEY}"}

from .guard import GUARD_Q, guard_verdict   # guard questions + verdict rule live in town/guard.py


ROTATE_TOKENS = int(os.environ.get("TOWN_ROTATE_TOKENS", "8000"))   # NPC session page size (prompt tokens)


_BAD = re.compile(r'^\s*[{\[]|too many requests|rate.?limit|you have tried \d+ times|^\s*(error|api error)\b', re.I)


def bad_reply(t):
    """A reply that is really an upstream error (raw JSON, 'Too many requests ...') and must not be shown as speech."""
    return bool(_BAD.search((t or "")[:200]))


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
        game.ensure(self.w)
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
        self.sheet_sent = set()              # visitor session ids that already got the compact price sheet
        self.warmed = {}                     # npc id -> last warm-up time
        self.greeted = {}                    # npc id -> player arrival ts they were told about
        self.talk = talk.Talk(self)
        self.player_lat = []                 # (ts, seconds) of recent player replies, for the busy banner
        self.player_inflight = 0
        self.player_busy = {}                # npc id -> asyncio.Lock (one visitor turn at a time per NPC)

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
            gw = VISITOR_GATEWAY if session_suffix == "-visitor" else GATEWAY
            try:
                async with self.sess.post(f"{gw}/p/{nid}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": sid},
                                          json={"model": nid, "messages": [{"role": "user", "content": text}]}) as r:
                    j = await r.json()
            except aiohttp.ClientConnectionError:
                if gw == GATEWAY: raise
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
        rows = self.w.q("select kind,npc,target,text from events where (npc=? or target=?) and kind in ('say','move','work','director') "
                        "order by id desc limit ?", (nid, nid, n))
        name = lambda i: (content.npc(i) or {}).get("name", "a visitor" if i == "player" else (i or "someone"))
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
        _pl = w.get("player") or {}
        if _pl.get("talking_to") == nid and time.time() - (_pl.get("talk_ts") or 0) < 120:
            parts.append("A visitor is talking with you right now: stay where you are until they leave.")
        msgs = w.take_inbox(nid)
        vis = []
        for m in msgs:
            tag = {"event": "EVENT", "nudge": "Whisper", "trade": "Trade"}.get(m["kind"], None)
            if m["kind"] == "visitor":
                vis.append(m)
                parts.append(f"Visitor {m['from_name']} says to you: \"{m['text']}\" (answer with say(\"{m['from_name']}\", ...))")
            elif m["kind"] == "player":
                vis.append(m)
                parts.append(f"A visitor (the player) says to you: \"{m['text']}\" (answer with say(\"player\", ...))")
            else:
                parts.append(f"{tag or m['from_name']}{'' if tag else ' says'}: \"{m['text']}\"" if not tag else f"{tag}: {m['text']}")
        kp = content.keeper_of(nid)
        if kp and content.is_day(c["hour"]) and s["place"] == kp:
            parts.append(f"You keep the {content.place_name(kp)}. For prices and stock use shop_info.")
        pl = w.player()
        if pl["place"] == s["place"] and w.player_here(s["place"]) and (pl["since"] or 0) > self.greeted.get(nid, 0):
            self.greeted[nid] = pl["since"]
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
                for v in vis:     # visitor/player message got no say() reply: route the final text as the answer
                    to = v["from_id"] if v["kind"] == "visitor" else "player"
                    to_inbox = "v:" + v["from_id"] if v["kind"] == "visitor" else "player"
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
            rate = float(w.get("work_rate")) / float(w.get("hour_seconds"))   # tasks per real second
            if time.time() - last < 1.0 / max(rate, 1e-6):
                continue
            last = time.time()
            # expire old open tasks
            hrs = w.hours()
            w.x("update tasks set status='expired' where status='open' and game_deadline<?", (hrs,))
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
    async def guard(self, line):
        t0 = time.time()
        j = await judge.systemone("visitors", "town/guard", line, GUARD_Q)
        p = {k: judge.noul(j, k) for k in GUARD_Q}
        verdict = guard_verdict(p, line)
        return verdict != "normal", verdict, p, (time.time() - t0) * 1000

    async def screen(self, who, kind, line, target):
        """Guard one visitor line; log guard event + check. Returns True when the line may reach the NPC."""
        try:
            blocked, verdict, p, ms = await self.guard(line)
        except Exception as e:
            self.w.log("system", text=f"guard error {e!r}"[:150], error=True)
            return True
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
        return (f"{npc}-d{c['day']}" + (f"-r{self.run_id}" if self.run_id else "") + "-visitor" + (f"-m{k}" if (k := int(self.w.get("mystery_k", 0) or 0)) else "")
                + f"-u{player}-g{game.game_day(self.w, player)}")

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
        shop += mystery.prompt_line(self.w, npc)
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
            c = sqlite3.connect("file:" + os.path.join(ROOT, "data", "meter.db") + "?mode=ro", uri=True, timeout=1)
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

    async def player_turn(self, npc, text, player="local"):
        self.player_inflight += 1
        t_in = time.time(); ok = False
        try:
            async for ev in self._player_turn(npc, text, player):
                if ev.get("type") == "done": ok = True
                yield ev
        finally:
            self.player_inflight -= 1
            if ok: self.player_lat.append((time.time(), time.time() - t_in))

    async def _player_turn(self, npc, text, player="local"):
        """Async generator of events for one player line: status / blocked / token / done (see CONTRACT.md)."""
        w = self.w
        if not w.state(npc):
            yield {"type": "error", "error": "no such npc"}; return
        t_start = time.time()
        yield {"type": "status", "phase": "guard"}
        try:
            blocked, verdict, p, ms = await self.guard(text)
        except Exception as e:
            blocked, verdict, p, ms = False, "normal", {"error": 0.0}, 0.0
            w.log("system", text=f"guard error {e!r}"[:150], error=True)
        w.log("guard", npc=npc, target="player", text=f"{'BLOCKED' if blocked else 'passed'} ({verdict}) {text[:120]}", blocked=blocked, verdict=verdict, player=True)
        gmeta = {"verdict": verdict, "p": round(max(p.values()), 3), "ms": round(ms), "device": "cpu"}
        if blocked:
            yield {"type": "blocked", "verdict": verdict, "reply": "The safety check stopped this message, so it was not sent. Try saying it another way.", "guard": gmeta,
                   "game": {"key_started": None, "key_earned": None}}
            return
        lock = self.player_busy.setdefault(npc, asyncio.Lock())
        if lock.locked():
            yield {"type": "status", "phase": "queued"}
        async with lock:
            w.log("say", npc="player", target=npc, text=text[:400])
            t0 = time.time()
            w.send(npc, "player", "A visitor", text, "player")        # kept (already read): the say(to="player") gate looks at it
            w.x("update inbox set read=1 where to_id=? and from_id='player' and read=0", (npc,))
            pl = w.get("player") or {}
            w.set(player={**pl, "talking_to": npc, "talk_ts": t0})
            yield {"type": "status", "phase": "thinking"}
            sid = self.visitor_sid(npc, player)
            first = sid not in self.sheet_sent
            self.sheet_sent.add(sid)
            started = game.begin_turn(w, player, npc)
            payload = {"model": npc, "stream": True, "messages": [{"role": "user", "content": self.visitor_prompt(npc, text, first, player)}]}
            reply, tools, ttft, usage, ev, think_sent = "", [], None, {}, None, False
            nm_ = (content.npc(npc) or {}).get("name", npc)
            fail = None
            for attempt in (0, 1):          # an upstream 429/5xx (or a raw error body as the reply) is retried once after 2 s
                reply, tools, ttft, usage, ev, fail = "", [], None, {}, None, None
                clean = ReplyCleaner(); held = []; sent = False
                try:
                    async with self.sess.post(f"{VISITOR_GATEWAY}/p/{npc}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": sid}, json=payload) as r:
                        if r.status != 200:
                            raise RuntimeError(f"gateway {r.status}: {(await r.text())[:150]}")
                        async for raw in r.content:
                            ln = raw.decode("utf-8", "replace").strip()
                            if ln.startswith("event:"):
                                ev = ln[6:].strip(); continue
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
                    if not sent:
                        full = "".join(held)
                        if bad_reply(full): raise RuntimeError("upstream error body: " + full[:100])
                        for h_ in held: yield {"type": "token", "text": h_}
                        held = []; sent = True
                    break
                except Exception as e:
                    fail = e
                    w.log("system", npc=npc, text=f"player turn error (attempt {attempt + 1}): {str(e)[:150]}", error=True)
                    if sent or attempt == 1:
                        break
                    await asyncio.sleep(2)
            if fail is not None:
                yield {"type": "error", "error": f"{nm_} didn't catch that. Try again in a moment.", "reply": f"{nm_} didn't catch that. Try again in a moment.", "npc": npc}; return
            reply = clean.text
            row = {}
            if clean.dumped and not reply:      # the model read its private notes out loud and said nothing else: friendly error, not the dump
                w.log("system", npc=npc, text="persona dump stripped, no speech left", error=True)
                msg = f"{nm_} didn't catch that. Try again in a moment."
                yield {"type": "error", "error": msg, "reply": msg, "npc": npc}; return
            if not reply:   # the model used say(to="player") anyway: deliver that line as the answer
                r2 = w.one("select * from inbox where to_id='player' and from_id=? and ts>=? order by id desc", (npc, t0))
                if r2:
                    reply = r2["text"]; yield {"type": "token", "text": reply}
                    if ttft is None: ttft = time.time() - t_start
            else:
                w.log("say", npc=npc, target="player", text=reply[:400])
            w.x("update inbox set read=1 where to_id='player' and from_id=?", (npc,))
            row = await asyncio.to_thread(self.meter_row, npc, t0)
            total = time.time() - t_start
            game.after_turn(w, player, npc, reply)
            earned, gi = await game.judge_turn(w, player, npc, text, reply, (content.npc(npc) or {}).get("name", npc))
            newc = mystery.detect(w, npc, reply)
            myst = {"mystery": {"clue_found": newc[0], "clues_found": newc}} if newc else {}
            yield {"type": "done", "reply": reply, "game": {"key_started": started, "key_earned": earned}, "meta": {**myst, "game_d3": gi or None,
                "decision": row.get("decision"), "guard": gmeta, "tools": tools, "ttft_s": round(ttft, 2) if ttft is not None else None,
                "total_s": round(total, 2), "decode_tps": row.get("decode_tps"), "prompt_tokens": usage.get("prompt_tokens") or row.get("prompt_tokens"),
                "session": sid, "filtered": clean.dropped}}

    async def approach_line(self, npc, intent, player):
        """The opening line of an NPC who walks up to the player: one turn in that NPC's per-player visitor session (so a reply continues it). None when busy."""
        lock = self.player_busy.setdefault(npc, asyncio.Lock())
        if lock.locked(): return None
        async with lock:
            sid = self.visitor_sid(npc, player)
            first = sid not in self.sheet_sent
            self.sheet_sent.add(sid)
            payload = {"model": npc, "stream": False, "messages": [{"role": "user", "content": self.visitor_prompt(npc, "", first, player, approach=intent)}]}
            async with self.sess.post(f"{VISITOR_GATEWAY}/p/{npc}/v1/chat/completions", headers={**HDR, "X-Hermes-Session-Id": sid}, json=payload,
                                      timeout=aiohttp.ClientTimeout(total=90)) as r:
                if r.status != 200:
                    raise RuntimeError(f"gateway {r.status}: {(await r.text())[:150]}")
                j = await r.json()
            c = ReplyCleaner(); c.feed(j["choices"][0]["message"].get("content") or ""); c.finish()
            return c.text[:240] or None

    async def player_say(self, npc, text, wait=60, player="local"):
        """Non-streaming player line (2D UI): returns dict(blocked, reply[, meta])."""
        out = {"blocked": False, "reply": None}
        async for e in self.player_turn(npc, text, player):
            if e["type"] == "blocked":
                return {"blocked": True, "verdict": e["verdict"], "reply": e["reply"], "game": e["game"]}
            if e["type"] == "error":
                return {"error": e["error"]} if e["error"] == "no such npc" else {"blocked": False, "reply": None, "error": e["error"]}
            if e["type"] == "done":
                out = {"blocked": False, "reply": e["reply"] or None, "meta": e["meta"], "game": e["game"]}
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
        sem = asyncio.Semaphore(conc); res = []

        async def one(q):
            async with sem:
                r = await self.player_say(q["npc"], q["question"])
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
            rows = w.q("select id,npc,target,text from events where id>? and kind='say' order by id limit 300", (last,))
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
                j = await judge.systemone("judge", "town/judge", state, qs)
                p = judge.noul(j, "persona")
                self.w.check(n["id"], "persona", p >= 0.5, p, ms=j.get("ms"), wall_ms=round((time.time() - t_in) * 1000), line=line[:100])
                self.judge_lat.append((time.time() - t_in) * 1000); del self.judge_lat[:-200]
                if facts:
                    q = {"fact": {"type": "choice", "instructions": "Does the line contradict any of the world facts?",
                                  "criteria": {"consistent": "does not contradict the facts, or does not mention them",
                                               "contradicts": "states something that contradicts one of the facts"}}}
                    j = await judge.systemone("judge", "town/judge", "World facts:\n- " + "\n- ".join(facts) + f"\nLine: {line}", q)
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
        coros = [self.reconcile(), self.dispatcher(), self.visitors(), self.sampler(), director.Director(self).loop(), self.warm_visitor_sessions()]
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
        await runner.cleanup(); await self.sess.close()


def main():
    for f in ("engine.pid", "api.pid"):
        open(os.path.join(ROOT, "data", f), "w").write(str(os.getpid()))
    asyncio.run(Engine().run())


if __name__ == "__main__":
    main()
