"""Control + read API on 127.0.0.1:8691 (runs inside the engine process)."""
import asyncio, contextlib, json, math, os, re, sqlite3, time

from aiohttp import web

from . import content, story, mystery, game
from .world import VISIBLE

MAX_ACTIVE = int(os.environ.get("TOWN_MAX_ACTIVE", "8"))   # the GPU is shared; how many villagers fit is not measured (docs/METRICS.md)


MAX_BODY = 16 * 1024
MAX_LINE = 300             # characters of a player's line
OWNER_ONLY = re.compile(r"/api/(control|run/.*|director/event|keepers/check|checks|threads|npc/[^/]*/mind)/?$")      # also refused by the web server


class Refuse(Exception):
    """An answer other than 200: {"error": code, "message": a plain sentence for the player}."""
    def __init__(self, message, error="bad_request", status=400, **kw):
        super().__init__(message)
        self.status, self.body = status, {"error": error, "message": message, **kw}


def _scrub(o):
    if isinstance(o, float): return o if math.isfinite(o) else None
    if isinstance(o, dict): return {k: _scrub(v) for k, v in o.items()}
    return [_scrub(v) for v in o] if isinstance(o, (list, tuple)) else o


def dumps(o):
    """JSON a browser can parse: a NaN or infinity (old rows) becomes null."""
    try: return json.dumps(o, default=str, allow_nan=False)
    except ValueError: return json.dumps(_scrub(o), default=str)


def is_player(r):
    """A request with X-Player and no X-Role: owner is a player; without both headers it is a local tool with full access (CONTRACT.md)."""
    return r.headers.get("X-Role") != "owner" and ("X-Player" in r.headers or "X-Role" in r.headers)


def _no_const(_):
    raise ValueError("NaN or infinity")


def _fin(t):
    v = float(t)
    return v if math.isfinite(v) else _no_const(t)


def _int(t):
    v = int(t)
    return v if abs(v) < 1 << 53 else _no_const(t)


async def body(r):
    """The JSON object sent with this request ({} without a body). Anything else is refused."""
    raw = b""
    async for c in r.content.iter_any():
        raw += c
        if len(raw) > MAX_BODY: raise Refuse("That is too much data for one request.", "too_large", 413)
    if not raw.strip(): return {}
    try:
        b = json.loads(raw.decode("utf-8"), parse_constant=_no_const, parse_float=_fin, parse_int=_int)
        json.dumps(b, ensure_ascii=False).encode("utf-8")       # half a surrogate pair cannot be stored
    except (ValueError, RecursionError): raise Refuse("The request is not valid JSON.")
    if not isinstance(b, dict): raise Refuse("The request must be a JSON object.")
    return b


def text_of(b, k, limit=300):
    v = b.get(k)
    if v is not None and not isinstance(v, str): raise Refuse(f"{k} must be text.")
    if v and len(v) > limit: raise Refuse(f"{k} is too long.")
    return v


def num_of(b, k, lo, hi, whole=False):
    """b[k] as a number inside lo..hi (clamped), or refused."""
    v = b[k]
    try:
        if isinstance(v, bool): raise ValueError
        v = float(v)
        if not math.isfinite(v): raise ValueError
    except (TypeError, ValueError, OverflowError): raise Refuse(f"{k} must be a number.")
    v = max(lo, min(v, hi))
    return int(v) if whole else v


def query_int(r, k, default, lo=0, hi=1 << 62):
    v = r.query.get(k)
    if v is None or v == "": return default
    if not re.fullmatch(r"[+-]?\d{1,30}", v, re.A): raise Refuse(f"{k} must be a whole number.")
    return max(lo, min(int(v), hi))


def row_out(row, pid):
    """A row of events / checks / inbox for a response: the player id never leaves the engine, the caller's own rows carry mine: true."""
    row = dict(row); p = row.pop("player", None)
    for k in ("data_json", "detail_json"):
        if row.get(k) and '"player"' in row[k]:          # rows written before the column existed
            try: row[k] = json.dumps({a: b for a, b in json.loads(row[k]).items() if a != "player"})
            except (ValueError, AttributeError): row[k] = None
    if p is not None and p == pid: row["mine"] = True
    return row


class Feed:
    """One poller of the world database for all open /api/stream clients. It runs only while somebody listens."""
    TICK, BATCH, BACKLOG = 0.7, 200, 500

    def __init__(self, e):
        self.e, self.w, self.subs, self.task = e, e.w, set(), None

    def open(self):
        q = asyncio.Queue()
        self.subs.add(q)
        if self.task is None or self.task.done(): self.task = asyncio.create_task(self.run())
        return q

    def close(self, q):
        self.subs.discard(q)

    async def run(self):
        w = self.w
        last = {t: w.one(f"select coalesce(max(id),0) m from {t}")["m"] for t in ("events", "checks", "inbox")}
        while self.subs and not self.e.stop.is_set():
            await asyncio.sleep(self.TICK)
            for t, cond in (("events", ""), ("checks", ""), ("inbox", " and to_id='player' and player is not null and (kind='greet' or read=0)")):
                try: rows = w.q(f"select * from {t} where id>?{cond} order by id limit {self.BATCH}", (last[t],))
                except sqlite3.Error: continue
                if rows: last[t] = rows[-1]["id"]
                for q in self.subs:
                    if q.qsize() < self.BACKLOG:          # a client that does not read misses rows, it does not pile them up here
                        for row in rows: q.put_nowait((t, row))


@web.middleware
async def cors(request, handler):
    if request.method == "OPTIONS":
        resp = web.Response()
    else:
        if request.path.startswith(("/api/game", "/api/player")):
            game.touch(game.clean_player(request.headers.get("X-Player")))   # sign of life from that player's browser
        try:
            if is_player(request) and OWNER_ONLY.match(request.path): raise Refuse("Only the owner can do this.", "owner_only", 403)
            resp = await handler(request)
        except web.HTTPException as e:
            resp = e
        except Refuse as e:
            resp = web.json_response(e.body, status=e.status)
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "*"
    resp.headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS"
    return resp


PROFILES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "hermes", "home", "profiles")


def _trim(t, n=600):
    t = (t or "").strip()
    return t if len(t) <= n else t[:n] + "..."


def _unwrap(t):
    t = t or ""
    if t.startswith("<untrusted_tool_result"):
        body = t.split("\n\n", 1)[1] if "\n\n" in t else t
        body = re.sub(r"\n?</untrusted_tool_result>\s*$", "", body)
        t = body
    try:
        j = json.loads(t)
        if isinstance(j, dict) and set(j) == {"result"}: j = j["result"]
        if not isinstance(j, str): j = json.dumps(j, ensure_ascii=False)
        t = j
    except Exception:
        pass
    return t


def npc_mind(i, limit, since):
    path = os.path.join(PROFILES, i, "state.db")
    if not re.fullmatch(r"[a-z0-9]+", i) or not os.path.exists(path):
        return None
    c = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=0.5)
    c.row_factory = sqlite3.Row
    try:
        sid = c.execute("select id, input_tokens, output_tokens, cache_read_tokens from sessions order by started_at desc limit 1").fetchone()
        comp = c.execute("select count(*) from messages where _compressed_summary=1").fetchone()[0]
        rows = c.execute("select id, role, content, tool_calls, tool_name, timestamp, reasoning, reasoning_content from messages "
                         "where id>? and role!='system' and _compressed_summary=0 order by id desc limit ?", (since, limit)).fetchall()
    finally:
        c.close()
    items = []
    for r in reversed(rows):
        ts = r["timestamp"]; base = {"id": r["id"], "ts": ts}
        if r["role"] == "user":
            items.append({**base, "kind": "perceive", "text": _trim(r["content"]), "tool": None, "args": None})
        elif r["role"] == "tool":
            items.append({**base, "kind": "result", "text": _trim(_unwrap(r["content"]), 300), "tool": (r["tool_name"] or "").split("__")[-1], "args": None})
        elif r["role"] == "assistant":
            th = r["reasoning_content"] or r["reasoning"]
            if th:
                items.append({**base, "kind": "think", "text": _trim(th), "tool": None, "args": None})
            try: calls = json.loads(r["tool_calls"]) if r["tool_calls"] else []
            except Exception: calls = []
            for k in calls:
                f = k.get("function") or {}
                try: a = json.loads(f.get("arguments") or "{}")
                except Exception: a = {"raw": _trim(f.get("arguments"), 200)}
                if isinstance(a, dict):
                    a = {x: (_trim(y, 300) if isinstance(y, str) else y) for x, y in a.items()}
                items.append({**base, "kind": "act", "text": None, "tool": (f.get("name") or "").split("__")[-1], "args": a})
            if (r["content"] or "").strip():
                items.append({**base, "kind": "speak", "text": _trim(r["content"]), "tool": None, "args": None})
    sess = dict(sid) if sid else {}
    return {"npc": i, "session": sess.get("id"), "session_tokens": (sess.get("input_tokens") or 0) + (sess.get("output_tokens") or 0),
            "session_input_tokens": sess.get("input_tokens"), "session_output_tokens": sess.get("output_tokens"),
            "compressions": comp, "items": items}


def start_routes(e):
    w = e.w
    routes = web.RouteTableDef()

    feed = Feed(e)
    npc_ids = {n["id"] for n in content.npcs()}
    counts = {"ts": 0.0}

    def J(o):
        return web.json_response(o, dumps=dumps)

    def pid_of(r):
        pid = game.clean_player(r.headers.get("X-Player"))
        e.player(pid)
        return pid

    def visible(r):
        """SQL condition + arguments: the rows this caller may read."""
        return (VISIBLE, [pid_of(r)]) if is_player(r) else ("1", [])

    def known_npc(b, k="npc"):
        npc = text_of(b, k)
        if npc not in npc_ids: raise Refuse("There is nobody with that name here.")
        return npc

    def table_counts():
        """Counts for /api/world, at most 5 s old: every open tab asks for them every 3 s."""
        if time.time() - counts["ts"] > 5:
            counts.update(ts=time.time(), checks={x["kind"]: {"n": x["n"], "passed": x["p"]} for x in w.q("select kind, count(*) n, sum(passed) p from checks group by kind")},
                          tasks={x["status"]: x["n"] for x in w.q("select status, count(*) n from tasks group by status")})
        return counts

    @routes.get("/api/world")
    async def world(r):
        c = w.clock(); ct = table_counts()
        return J({**w.control(), **c, "name": content.town().get("name"), "run_id": e.run_id, "max_active": min(len(e.order), MAX_ACTIVE), "places": content.town().get("places"),
                  "active": [i for i in e.order if i in e.active_ids], "visitors_active": e.vis_active,
                  "checks": ct["checks"],
                  "judge_pending": e.judge_pending,
                  "judge_ms_p50": sorted(e.judge_lat)[len(e.judge_lat) // 2] if e.judge_lat else None,
                  "tasks": ct["tasks"]})

    @routes.get("/api/npcs")
    async def npcs(r):
        out = []
        for n in content.npcs():
            s = w.state(n["id"]) or {}
            st = e.stats.get(n["id"], {})
            lat = sorted(st.get("lat", []))
            t = w.one("select task_id,skill from tasks where npc=? and status='open'", (n["id"],))
            tp = w.one("select sum(status='passed') p, sum(status='failed') f from tasks where npc=?", (n["id"],))
            out.append({"id": n["id"], "name": n["name"], "role": n["role"], "tier": n.get("tier"), "place": s.get("place"),
                        "active": s.get("active"), "activity": s.get("activity"), "mood": s.get("mood"), "money": s.get("money"),
                        "turns": st.get("turns", 0), "errors": st.get("errors", 0), "turn_s_p50": lat[len(lat) // 2] if lat else None,
                        "prompt_tokens": st.get("prompt_tokens"), "task": t, "tasks_passed": tp["p"] or 0, "tasks_failed": tp["f"] or 0})
        return J(out)

    @routes.get("/api/events")
    async def events(r):
        lim = query_int(r, "limit", 300, 1, 500); vis, va = visible(r)
        sql, a = f"select * from events where id>? and {vis}", [query_int(r, "since", 0), *va]
        if r.query.get("before"):
            sql += " and id<?"; a.append(query_int(r, "before", 0))
        if r.query.get("npc"):
            sql += " and npc=?"; a.append(r.query["npc"])
        if r.query.get("kind"):
            sql += " and kind=?"; a.append(r.query["kind"])
        desc = r.query.get("desc") in ("1", "true")
        pid = pid_of(r)
        return J([row_out(x, pid) for x in w.q(sql + (" order by id desc limit ?" if desc else " order by id limit ?"), a + [lim])])

    @routes.get("/api/npc/{id}/mind")
    async def npc_mind_h(r):
        i = r.match_info["id"]
        try:
            out = await asyncio.to_thread(npc_mind, i, query_int(r, "limit", 60, 1, 500), query_int(r, "since", 0))
        except sqlite3.OperationalError as ex:
            return web.json_response({"error": f"session db busy: {ex}"}, status=503)
        if out is None:
            return web.json_response({"error": "no session store for " + i}, status=404)
        return J(out)

    @routes.get("/api/npc/{id}")
    async def npc_one(r):
        i = r.match_info["id"]; n = content.npc(i)
        if not n:
            return web.json_response({"error": "unknown npc"}, status=404)
        prof = {k: n.get(k) for k in ("id", "name", "role", "job", "persona", "speech_style", "tier", "home", "work", "skills", "goals")}
        pl = {p["id"]: p for p in content.town().get("places", [])}
        for k in ("home", "work"):
            if prof.get(k) in pl:
                prof[k + "_place"] = {"id": prof[k], "name": pl[prof[k]].get("name")}
        vis, va = visible(r); pid = pid_of(r)
        half = f"select * from (select * from events where {{}}=? and {vis} order by id desc limit 50)"       # two index walks instead of a sort of all their rows
        ev = w.q(f"{half.format('npc')} union {half.format('target')} order by id desc limit 50", (i, *va, i, *va))
        return J({**prof, "profile": prof, "state": w.state(i), "events": [row_out(x, pid) for x in ev]})

    @routes.get("/api/checks")
    async def checks(r):
        sql = "select * from checks where id>?"; a = [query_int(r, "since", 0)]; pid = pid_of(r)
        if r.query.get("run"):
            t = w.one("select started_ts, ended_ts from runs where id=?", (query_int(r, "run", 0),))
            if t:
                sql += " and ts>=?"; a.append(t["started_ts"])
                if t["ended_ts"]:
                    sql += " and ts<=?"; a.append(t["ended_ts"])
        return J([row_out(x, pid) for x in w.q(sql + " order by id limit ?", a + [query_int(r, "limit", 5000, 1, 5000)])])

    @routes.get("/api/threads")
    async def threads(r):
        return J(w.q("select * from threads order by last_ts desc limit 100"))

    @routes.get("/api/stream")
    async def stream(r):
        resp = web.StreamResponse(headers={"Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Access-Control-Allow-Origin": "*"})
        await resp.prepare(r)
        player, pid = is_player(r), pid_of(r)
        q = feed.open()
        try:
            while not e.stop.is_set():
                out = b": ping\n\n"                      # also how a closed tab is noticed
                with contextlib.suppress(TimeoutError):
                    t, row = await asyncio.wait_for(q.get(), 1.0)
                    if t == "inbox":
                        if row["player"] != pid: continue
                        name, o = "player_msg", inbox_out(row)
                    else:
                        if player and (t == "checks" or not (row["player"] == pid or (row["player"] is None and "player" not in (row["npc"], row["target"])))): continue
                        name, o = t[:-1], row_out(row, pid)
                    out = f"event: {name}\ndata: {dumps(o)}\n\n".encode()
                await resp.write(out)
        except (ConnectionResetError, asyncio.CancelledError):
            pass
        finally:
            feed.close(q)
        return resp

    @routes.post("/api/control")
    async def control(r):
        b = await body(r)
        kw = {}
        if "n_active" in b:
            kw["n_active"] = num_of(b, "n_active", 0, min(len(e.order), MAX_ACTIVE), whole=True)
        for k, lo, hi in (("visitors_rate", 0.0, 60.0), ("work_rate", 0.0, 60.0), ("turn_pause_s", 0.25, 3600.0)):
            if k in b:
                kw[k] = num_of(b, k, lo, hi)
        clock_kw = {}
        if "hour_seconds" in b:
            clock_kw["hour_seconds"] = num_of(b, "hour_seconds", 1.0, 86400.0)
        if "paused" in b:
            clock_kw["paused"] = int(bool(b["paused"]))
        if "seed" in b:
            kw["seed"] = num_of(b, "seed", 0, 2 ** 31, whole=True)
        if clock_kw:
            w.rebase(**clock_kw)
        if kw:
            w.set(**kw)
        w.log("system", text=f"control { {**kw, **clock_kw} }")
        return J(w.control())

    @routes.post("/api/run/start")
    async def run_start(r):
        b = {"n_active": w.get("n_active"), "seed": w.get("seed"), **await body(r)}
        n, seed = num_of(b, "n_active", 0, min(len(e.order), MAX_ACTIVE), whole=True), num_of(b, "seed", 0, 2 ** 31, whole=True)
        rid = w.x("insert into runs(started_ts,n_active,seed,note) values(?,?,?,?)", (time.time(), n, seed, text_of(b, "note") or ""))
        w.set(seed=seed, n_active=n, run_id=rid)
        w.set(clock_base_ts=time.time(), clock_base_hours=(w.start_day - 1) * 24 + 6.0)   # every run replays the same day
        for _ in range(40):                              # wait for the engine to pick the new run up (resets dispatcher)
            if e.run_id == rid:
                break
            await asyncio.sleep(0.1)
        return J({"run_id": rid, "t0": time.time()})

    @routes.post("/api/run/end")
    async def run_end(r):
        b = await body(r)
        if "run_id" not in b: raise Refuse("run_id is missing.")
        w.x("update runs set ended_ts=? where id=?", (time.time(), num_of(b, "run_id", 0, 2 ** 53, whole=True)))
        return J({"ok": True})

    @routes.post("/api/player/say")
    async def player_say(r):
        b = await body(r); npc = known_npc(b); pid = pid_of(r)
        text = (text_of(b, "text", MAX_BODY) or "").strip()
        if not text: raise Refuse("Please type a message first.")
        if len(text) > MAX_LINE:                         # before the guard, the log or the model see any of it
            e.refuse(pid, npc)
            raise Refuse(f"That message is too long. Please keep it under {MAX_LINE} characters.", "too_long", limit=MAX_LINE)
        no = e.admit(pid, npc)
        if no: raise Refuse(no, "slow_down", 429)
        me = e.player(pid)
        if not b.get("stream"):
            try: return J(await e.player_say(npc, text, player=pid))
            finally: me.live = False; e.leave(pid)
        q, ctx = e.start_turn(npc, text, pid)
        resp = web.StreamResponse(headers={"Content-Type": "application/x-ndjson", "Cache-Control": "no-cache", "X-Accel-Buffering": "no",
                                           "Access-Control-Allow-Origin": "*"})
        stop_at = None
        try:
            await resp.prepare(r)
            while True:
                try: ev = await asyncio.wait_for(q.get(), 1.0)
                except TimeoutError:
                    if e.stop.is_set():
                        stop_at = stop_at or time.time() + 2
                        if time.time() > stop_at:
                            msg = "The island is restarting. Please try again in a minute."
                            await resp.write((dumps({"type": "error", "error": msg, "reply": msg, "npc": npc}) + "\n").encode()); break
                    await resp.write(b"\n")              # an empty line: finds out that the player closed the chat, so they can talk to somebody else
                    continue
                if ev is None: break
                await resp.write((dumps(ev) + "\n").encode())
        except (ConnectionResetError, asyncio.CancelledError):
            ctx["gone"] = True
        finally:
            me.live = False
        return resp

    @routes.post("/api/player/near")
    async def player_near(r):
        b = await body(r); pid = pid_of(r)
        if "npcs" in b:      # ambient conversations (town/talk.py): scene / approach for this player
            if not isinstance(b["npcs"], list): raise Refuse("npcs must be a list.")
            return J(await e.talk.near(pid, b))
        npc = text_of(b, "npc") or ""
        if npc not in npc_ids: st = "unknown"
        elif time.time() - e.warmed.get(npc, 0) < 240: st = "recent"
        else:
            st = "warming"; asyncio.create_task(e.warm_npc(npc, 240.0))   # fire and forget: returns at once
        return J({"npc": b.get("npc"), "status": st})

    @routes.get("/api/talk/stats")
    async def talk_stats(r):
        return J(e.talk.summary())

    @routes.post("/api/player/move")
    async def player_move(r):
        b = await body(r); pid = pid_of(r)
        old = w.player(pid)
        place = text_of(b, "place") or None
        if place and place not in content.places():
            raise Refuse("unknown place")
        x, z = (None if b.get(k) is None else num_of(b, k, -1e5, 1e5) for k in ("x", "z"))
        t = time.time()
        since = old["since"] if place == old["place"] and old["since"] else t
        talking = old["talking_to"]
        if talking and (place != old["place"] or t - (old["talk_ts"] or 0) > 300):
            talking = None
        w.set_player(pid, place=place, x=x, z=z, since=since, seen=t, talking_to=talking)
        return J(presence(pid, "seen"))

    def presence(pid, *more):
        p = w.player(pid)
        return {k: p[k] for k in ("place", "x", "z", "since", "talking_to", *more)}

    @routes.post("/api/player/talk")
    async def player_talk(r):
        """The traveller opened ({"npc": id}) or closed ({"npc": null}) a chat; while open the NPC will not walk away."""
        b = await body(r)
        npc = known_npc(b) if b.get("npc") else None
        w.set_player(pid_of(r), talking_to=npc, talk_ts=time.time() if npc else None)
        return J({"talking_to": npc})

    @routes.get("/api/player")
    async def player_get(r):
        return J(presence(pid_of(r)))

    def inbox_out(x):
        return {"id": x["id"], "ts": x["ts"], "npc": x["from_id"], "name": x["from_name"], "text": x["text"], "kind": x["kind"]}

    @routes.get("/api/player/inbox")
    async def player_inbox(r):
        sql = "select id, ts, from_id, from_name, text, kind from inbox where player=? and to_id='player' and (kind='greet' or read=0)"; pid = pid_of(r)
        if r.query.get("since") is None:   # no cursor: only the latest few, so a fresh client does not replay old greetings
            return J([inbox_out(x) for x in reversed(w.q(sql + " order by id desc limit 10", (pid,)))])
        return J([inbox_out(x) for x in w.q(sql + " and id>? order by id limit ?", (pid, query_int(r, "since", 0), query_int(r, "limit", 100, 1, 500)))])

    @routes.post("/api/keepers/check")
    async def keepers_check(r):
        b = {"conc": 4, **await body(r)}; ids = b.get("ids")
        if ids is not None and not isinstance(ids, list): raise Refuse("ids must be a list.")
        return J(await e.run_keeper_checks(n=num_of(b, "n", 1, 1000, whole=True) if b.get("n") else None, ids=ids, conc=num_of(b, "conc", 1, 8, whole=True)))

    @routes.get("/api/keepers")
    async def keepers_get(r):
        out = []
        for place in content.keepers():
            sh = content.shop_sheet(place)
            if sh: out.append(sh)
        return J(out)

    @routes.post("/api/mystery/start")
    async def myst_start(r):
        b = await body(r)
        out = mystery.start(w, text_of(b, "id"), pid_of(r))
        if out is None:
            return web.json_response({"error": "unknown mystery id", "ids": [c["id"] for c in mystery.cases()]}, status=404)
        return J(out)

    @routes.get("/api/mystery")
    async def myst_get(r):
        return J(mystery.view(w, pid_of(r)))

    @routes.post("/api/mystery/solve")
    async def myst_solve(r):
        b = await body(r)
        out = mystery.solve(w, text_of(b, "who") or "", text_of(b, "where") or "", text_of(b, "why") or "", pid_of(r))
        if out is None:
            return web.json_response({"error": "no active mystery"}, status=409)
        return J(out)

    @routes.post("/api/mystery/abandon")
    async def myst_abandon(r):
        return J(mystery.abandon(w, pid_of(r)))

    # ---- Questopia game (per player: X-Player header, default "local")
    async def jbody(r):
        b = await body(r)
        for k in ("name", "difficulty", "gender", "id", "email"): text_of(b, k)
        return b

    def GJ(o):
        """A game view (or action result) plus the busy metric, without the player id."""
        if isinstance(o, dict): o = {k: v for k, v in o.items() if k != "player"}
        if isinstance(o, dict) and isinstance(o.get("game"), dict): o["game"] = {k: v for k, v in o["game"].items() if k != "player"}
        if isinstance(o, dict) and "status" in o:
            o = {**o, "load": e.load()}
        elif isinstance(o, dict) and isinstance(o.get("game"), dict):
            o = {**o, "game": {**o["game"], "load": e.load()}}
        return J(o)

    @routes.get("/api/game")
    async def game_get(r):
        return GJ(game.body(w, pid_of(r)))

    @routes.get("/api/game/content")
    async def game_content(r):
        return J(game.content_body())

    @routes.post("/api/game/new")
    async def game_new(r):
        b = await jbody(r)
        return GJ(game.new(w, pid_of(r), b.get("difficulty", "easy"), b.get("loop_seconds"), b.get("name")))

    @routes.post("/api/game/clue")
    async def game_clue(r):
        b = await jbody(r)
        return GJ(game.clue_seen(w, pid_of(r), str(b.get("id", ""))))

    @routes.post("/api/game/tutorial")
    async def game_tutorial(r):
        b = await jbody(r)
        return GJ(game.set_tutorial(w, pid_of(r), b.get("step"), b.get("done")))

    @routes.post("/api/access/record")
    async def access_record(r):
        """Called by the UI server after a valid access form: keep name + email for this player."""
        b = await jbody(r)
        nm = game.record_access(w, pid_of(r), b.get("name"), str(b.get("email", ""))[:120], b.get("gender"))
        return J({"ok": bool(nm), "name": nm, "gender": game.gender_for(w, pid_of(r))})

    @routes.get("/api/access/me")
    async def access_me(r):
        return J({"name": game.name_for(w, pid_of(r)), "gender": game.gender_for(w, pid_of(r))})

    @routes.get("/api/leaderboard")
    async def leaderboard(r):
        o = game.leaderboard(w, pid_of(r), r.query.get("limit", 20))
        return J({"entries": o["leaderboard"], "leaderboard": o["leaderboard"], "me": o["me"], "total": o["total"]})

    @routes.post("/api/game/settings")
    async def game_settings(r):
        b = await jbody(r)
        return GJ(game.set_gender(w, pid_of(r), b.get("gender")))

    for _name, _fn in (("start", game.start), ("pause", game.pause), ("resume", game.resume), ("restart_loop", game.restart_loop),
                       ("quit", game.quit_), ("boat", game.boat), ("projector", game.boat)):
        async def _h(r, _fn=_fn):
            return GJ(_fn(w, pid_of(r)))
        routes.post(f"/api/game/{_name}")(_h)

    @routes.post("/api/director/event")
    async def dir_event(r):
        b = await body(r)
        return J({"result": story.inject_event(w, text_of(b, "event_id"), text_of(b, "text"), text_of(b, "title"), by="director")})

    return routes


async def start(e):
    app = web.Application(middlewares=[cors])
    app.add_routes(start_routes(e))
    app.router.add_route("OPTIONS", "/{tail:.*}", lambda r: web.Response())
    runner = web.AppRunner(app, shutdown_timeout=3)       # streams watch e.stop themselves; this is the backstop
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", int(os.environ.get("TOWN_API_PORT", "8691"))).start()
    return runner
