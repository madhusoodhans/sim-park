"""Control + read API on 127.0.0.1:8691 (runs inside the engine process)."""
import asyncio, json, os, re, sqlite3, time

from aiohttp import web

from . import content, story, mystery, game

MAX_ACTIVE = int(os.environ.get("TOWN_MAX_ACTIVE", "8"))   # dev cap: the GPU is shared with the live Sim Park (16 NPCs); keep its decode >= 50 tok/s


@web.middleware
async def cors(request, handler):
    if request.method == "OPTIONS":
        resp = web.Response()
    else:
        if request.path.startswith(("/api/game", "/api/player")):
            game.touch(game.clean_player(request.headers.get("X-Player")))   # sign of life from that player's browser
        try:
            resp = await handler(request)
        except web.HTTPException as e:
            resp = e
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

    def J(o):
        return web.json_response(o, dumps=lambda x: json.dumps(x, default=str))

    @routes.get("/api/world")
    async def world(r):
        c = w.clock()
        ck = w.q("select kind, count(*) n, sum(passed) p from checks group by kind")
        return J({**w.control(), **c, "name": content.town().get("name"), "run_id": e.run_id, "places": content.town().get("places"),
                  "active": [i for i in e.order if i in e.active_ids], "visitors_active": e.vis_active,
                  "checks": {x["kind"]: {"n": x["n"], "passed": x["p"]} for x in ck},
                  "judge_pending": e.judge_pending,
                  "judge_ms_p50": sorted(e.judge_lat)[len(e.judge_lat) // 2] if e.judge_lat else None,
                  "tasks": {x["status"]: x["n"] for x in w.q("select status, count(*) n from tasks group by status")}})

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
        since = int(r.query.get("since", 0)); lim = int(r.query.get("limit", 300))
        sql, a = "select * from events where id>?", [since]
        if r.query.get("before"):
            sql += " and id<?"; a.append(int(r.query["before"]))
        if r.query.get("npc"):
            sql += " and npc=?"; a.append(r.query["npc"])
        if r.query.get("kind"):
            sql += " and kind=?"; a.append(r.query["kind"])
        desc = r.query.get("desc") in ("1", "true")
        return J(w.q(sql + (" order by id desc limit ?" if desc else " order by id limit ?"), a + [lim]))

    @routes.get("/api/npc/{id}/mind")
    async def npc_mind_h(r):
        i = r.match_info["id"]
        try:
            out = await asyncio.to_thread(npc_mind, i, max(1, min(int(r.query.get("limit", 60)), 500)), int(r.query.get("since", 0)))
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
        ev = w.q("select * from events where npc=? or target=? order by id desc limit 50", (i, i))
        return J({**prof, "profile": prof, "state": w.state(i), "events": ev})

    @routes.get("/api/checks")
    async def checks(r):
        since = int(r.query.get("since", 0)); sql = "select * from checks where id>?"; a = [since]
        if r.query.get("run"):
            t = w.one("select started_ts, ended_ts from runs where id=?", (int(r.query["run"]),))
            if t:
                sql += " and ts>=?"; a.append(t["started_ts"])
                if t["ended_ts"]:
                    sql += " and ts<=?"; a.append(t["ended_ts"])
        return J(w.q(sql + " order by id limit 5000", a))

    @routes.get("/api/threads")
    async def threads(r):
        return J(w.q("select * from threads order by last_ts desc limit 100"))

    @routes.get("/api/stream")
    async def stream(r):
        resp = web.StreamResponse(headers={"Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Access-Control-Allow-Origin": "*"})
        await resp.prepare(r)
        eid = w.one("select coalesce(max(id),0) m from events")["m"]; cid = w.one("select coalesce(max(id),0) m from checks")["m"]
        pid = w.one("select coalesce(max(id),0) m from inbox")["m"]
        try:
            while True:
                for ev in w.q("select * from events where id>? order by id limit 200", (eid,)):
                    eid = ev["id"]; await resp.write(f"event: event\ndata: {json.dumps(ev, default=str)}\n\n".encode())
                for ck in w.q("select * from checks where id>? order by id limit 200", (cid,)):
                    cid = ck["id"]; await resp.write(f"event: check\ndata: {json.dumps(ck, default=str)}\n\n".encode())
                for pm in inbox_rows(pid, 50):
                    pid = pm["id"]; await resp.write(f"event: player_msg\ndata: {json.dumps(pm, default=str)}\n\n".encode())
                await resp.write(b": ping\n\n")
                await asyncio.sleep(0.7)
        except (ConnectionResetError, asyncio.CancelledError):
            pass
        return resp

    @routes.post("/api/control")
    async def control(r):
        b = await r.json()
        kw = {}
        if "n_active" in b:
            kw["n_active"] = max(0, min(int(b["n_active"]), len(e.order), MAX_ACTIVE))   # demo cap: 32 keeps decode >= 50 tok/s per NPC
        for k in ("visitors_rate", "work_rate", "turn_pause_s"):
            if k in b:
                kw[k] = float(b[k])
        clock_kw = {}
        if "hour_seconds" in b:
            clock_kw["hour_seconds"] = max(1.0, float(b["hour_seconds"]))
        if "paused" in b:
            clock_kw["paused"] = int(bool(b["paused"]))
        if "seed" in b:
            kw["seed"] = int(b["seed"])
        if clock_kw:
            w.rebase(**clock_kw)
        if kw:
            w.set(**kw)
        w.log("system", text=f"control {b}")
        return J(w.control())

    @routes.post("/api/run/start")
    async def run_start(r):
        b = await r.json() if r.can_read_body else {}
        n = int(b.get("n_active", w.get("n_active"))); seed = int(b.get("seed", w.get("seed")))
        rid = w.x("insert into runs(started_ts,n_active,seed,note) values(?,?,?,?)", (time.time(), n, seed, b.get("note", "")))
        w.set(seed=seed, n_active=max(0, min(n, len(e.order))), run_id=rid)
        w.set(clock_base_ts=time.time(), clock_base_hours=(w.start_day - 1) * 24 + 6.0)   # every run replays the same day
        for _ in range(40):                              # wait for the engine to pick the new run up (resets dispatcher)
            if e.run_id == rid:
                break
            await asyncio.sleep(0.1)
        return J({"run_id": rid, "t0": time.time()})

    @routes.post("/api/run/end")
    async def run_end(r):
        b = await r.json()
        w.x("update runs set ended_ts=? where id=?", (time.time(), int(b["run_id"])))
        return J({"ok": True})

    @routes.post("/api/player/say")
    async def player_say(r):
        b = await r.json()
        pid = game.clean_player(r.headers.get("X-Player"))
        if not b.get("stream"):
            return J(await e.player_say(b["npc"], b["text"], player=pid))
        resp = web.StreamResponse(headers={"Content-Type": "application/x-ndjson", "Cache-Control": "no-cache", "X-Accel-Buffering": "no",
                                           "Access-Control-Allow-Origin": "*"})
        await resp.prepare(r)
        try:
            async for ev in e.player_turn(b["npc"], b["text"], pid):
                await resp.write((json.dumps(ev, default=str) + "\n").encode())
        except (ConnectionResetError, asyncio.CancelledError):
            pass
        return resp

    @routes.post("/api/player/near")
    async def player_near(r):
        b = await r.json()
        if "npcs" in b:      # ambient conversations (town/talk.py): scene / approach for this player
            return J(await e.talk.near(game.clean_player(r.headers.get("X-Player")), b))
        npc = b.get("npc") or ""
        if not w.state(npc): st = "unknown"
        elif time.time() - e.warmed.get(npc, 0) < 240: st = "recent"
        else:
            st = "warming"; asyncio.create_task(e.warm_npc(npc, 240.0))   # fire and forget: returns at once
        return J({"npc": b.get("npc"), "status": st})

    @routes.get("/api/talk/stats")
    async def talk_stats(r):
        return J(e.talk.summary())

    @routes.post("/api/player/move")
    async def player_move(r):
        b = await r.json()
        old = w.get("player") or {}
        place = b.get("place") or None
        if place and place not in content.places():
            return web.json_response({"error": "unknown place"}, status=400)
        t = time.time()
        since = old.get("since") if place == old.get("place") and old.get("since") else t
        talking = old.get("talking_to")
        if talking and (place != old.get("place") or t - (old.get("talk_ts") or 0) > 300):
            talking = None
        w.set(player={"place": place, "x": b.get("x"), "z": b.get("z"), "since": since, "seen": t, "talking_to": talking, "talk_ts": old.get("talk_ts")})
        return J(w.player())

    @routes.post("/api/player/talk")
    async def player_talk(r):
        """The traveller opened ({"npc": id}) or closed ({"npc": null}) a chat; while open the NPC will not walk away."""
        b = await r.json()
        old = w.get("player") or {}
        npc = b.get("npc") or None
        w.set(player={**old, "talking_to": npc, "talk_ts": time.time() if npc else None})
        return J({"talking_to": npc})

    @routes.get("/api/player")
    async def player_get(r):
        p = w.player()
        return J({k: p[k] for k in ("place", "x", "z", "since", "talking_to")})

    def inbox_rows(since, limit=100):
        rows = w.q("select id, ts, from_id, from_name, text, kind from inbox where to_id='player' and id>? and (kind='greet' or read=0) order by id limit ?",
                   (since, limit))
        return [{"id": x["id"], "ts": x["ts"], "npc": x["from_id"], "name": x["from_name"], "text": x["text"], "kind": x["kind"]} for x in rows]

    @routes.get("/api/player/inbox")
    async def player_inbox(r):
        since = r.query.get("since")
        if since is None:   # no cursor: only the latest few, so a fresh client does not replay old greetings
            rows = inbox_rows(0, 1000)[-10:]
            return J(rows)
        return J(inbox_rows(int(since), int(r.query.get("limit", 100))))

    @routes.post("/api/keepers/check")
    async def keepers_check(r):
        b = await r.json() if r.can_read_body else {}
        return J(await e.run_keeper_checks(n=b.get("n"), ids=b.get("ids"), conc=int(b.get("conc", 4))))

    @routes.get("/api/keepers")
    async def keepers_get(r):
        out = []
        for place in content.keepers():
            sh = content.shop_sheet(place)
            if sh: out.append(sh)
        return J(out)

    @routes.post("/api/mystery/start")
    async def myst_start(r):
        b = await r.json() if r.can_read_body else {}
        out = mystery.start(w, b.get("id"))
        if out is None:
            return web.json_response({"error": "unknown mystery id", "ids": [c["id"] for c in mystery.cases()]}, status=404)
        return J(out)

    @routes.get("/api/mystery")
    async def myst_get(r):
        return J(mystery.view(w))

    @routes.post("/api/mystery/solve")
    async def myst_solve(r):
        b = await r.json() if r.can_read_body else {}
        out = mystery.solve(w, b.get("who") or "", b.get("where") or "", b.get("why") or "")
        if out is None:
            return web.json_response({"error": "no active mystery"}, status=409)
        return J(out)

    @routes.post("/api/mystery/abandon")
    async def myst_abandon(r):
        return J(mystery.abandon(w))

    # ---- Escape Sim Park game (per player: X-Player header, default "local")
    def pid_of(r):
        return game.clean_player(r.headers.get("X-Player"))

    async def jbody(r):
        try:
            return await r.json() if r.can_read_body else {}
        except ValueError:
            return {}

    def GJ(o):
        """A game view (or action result) plus the busy metric."""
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
        b = await r.json()
        return J({"result": story.inject_event(w, b.get("event_id"), b.get("text"), b.get("title"), by="player")})

    return routes


async def start(e):
    app = web.Application(middlewares=[cors])
    app.add_routes(start_routes(e))
    app.router.add_route("OPTIONS", "/{tail:.*}", lambda r: web.Response())
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", 8691).start()
    return runner
