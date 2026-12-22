"""O13, S4, S3, A9: malformed input, bounded reads, indexes, retention, shutdown, the visitor home."""
import asyncio, json, os, signal, socket, sqlite3, subprocess, sys, time

import aiohttp
import pytest
import yaml

from town import api, visitor_home, world

from conftest import ROOT, fake_models, serve_app
from test_town_privacy import A, call

RAW = [("say", b"{"), ("say", b"[1]"), ("say", b'"x"'), ("say", b"\xff\xfe"), ("say", b"[" * 9000), ("say", b"{}"), ("say", b'{"npc":"grace"}'), ("say", b'{"text":"hi"}'),
       ("say", b'{"npc":"grace","text":5}'), ("say", b'{"npc":["grace"],"text":"hi"}'), ("say", b'{"npc":"nobody","text":"hi"}'), ("say", b'{"npc":"director","text":"hi"}'),
       ("say", b'{"npc":"grace","text":"  "}'), ("say", b'{"npc":"grace","text":"\\ud800"}'), ("say", b'{"npc":"nobody","text":"hi","stream":true}'),
       ("move", b"[]"), ("move", b'{"place":5}'), ("move", b'{"place":"atlantis"}'), ("move", b'{"x":"abc"}'), ("move", b'{"x":NaN}'), ("move", b'{"x":1e999}'),
       ("talk", b'{"npc":"nobody"}'), ("talk", b"3"), ("near", b'{"npcs":5}'), ("near", b"null")]


@pytest.mark.parametrize("path,raw", RAW)
async def test_player_routes_refuse_malformed_input(town, path, raw):
    async with aiohttp.ClientSession(headers={"X-Player": A}) as s, s.post(f"{town.api}/api/player/{path}", data=raw) as r:
        j = await r.json()
        assert r.status == 400 and j["error"] == "bad_request" and j["message"]


@pytest.mark.parametrize("path,b", [("game/new", {"name": 5}), ("game/new", {"difficulty": ["easy"]}), ("game/settings", {"gender": 5}), ("game/clue", {"id": 7}),
                                    ("access/record", {"name": 5}), ("mystery/start", {"id": 5}), ("mystery/solve", {"who": ["x"]}), ("control", {"n_active": "x"}),
                                    ("control", {"n_active": None}), ("control", {"visitors_rate": "nan"}), ("control", {"hour_seconds": "inf"}), ("control", {"turn_pause_s": {}}),
                                    ("run/start", {"n_active": "x"}), ("run/end", {}), ("director/event", {"text": 5}), ("keepers/check", {"conc": "x"}), ("keepers/check", {"ids": 5})])
async def test_other_routes_refuse_malformed_input(town, path, b):
    st, t = await call(town, "boss", "POST", "/api/" + path, b, role="owner")
    assert st == 400 and json.loads(t)["message"], t


async def test_queries_are_checked_and_clamped(town):
    w = town.world
    w.db.executemany("insert into events(ts,kind,npc,text) values(?,'say','grace','x')", [(time.time(),)] * 1200)
    for q in ("since=abc", "limit=1.5", "before=x", "limit=nan"):
        assert (await call(town, A, "GET", "/api/events?" + q))[0] == 400, q
    assert (await call(town, A, "GET", "/api/player/inbox?since=x"))[0] == 400
    for q in ("limit=-1", "limit=999999", "limit=" + "9" * 30, "since=-5", "since=" + "9" * 30):
        st, t = await call(town, A, "GET", "/api/events?" + q)
        assert st == 200 and len(json.loads(t)) <= 500, q


async def test_control_is_clamped_and_json_is_valid(town):
    st, t = await call(town, "boss", "POST", "/api/control", {"n_active": 999, "visitors_rate": -3, "turn_pause_s": 0, "hour_seconds": 0}, role="owner")
    j = json.loads(t)
    assert st == 200 and j["n_active"] <= api.MAX_ACTIVE and j["visitors_rate"] == 0 and j["turn_pause_s"] > 0 and j["hour_seconds"] >= 1
    town.world.x("insert or replace into control values('turn_pause_s','NaN'),('visitors_rate','Infinity')")          # stored by an older version, engine running
    town.world.x("insert into events(ts,kind,npc,text,hour) values(9e999,'say','grace','x',9e999)")
    for p in ("/api/world", "/api/events"):
        json.loads((await call(town, A, "GET", p))[1], parse_constant=lambda c: pytest.fail(c))


async def test_nan_clock_is_repaired(tmp_path):
    p = str(tmp_path / "t.db"); w = world.World(p)
    w.x("update control set v='NaN' where k='clock_base_hours'")
    assert w.clock()["hour"] >= 0
    assert world.World(p).clock()["day"] == 1


def test_frequent_queries_use_indexes(tmp_path):
    w = world.World(str(tmp_path / "t.db")); seen = []
    q = w.q
    def spy(sql, a=()):
        seen.append((sql, a)); return q(sql, a)
    w.q = spy
    w.init_npcs()
    from town import engine, story
    e = engine.Engine.__new__(engine.Engine); e.w = w
    e.recap("grace"); story.summary(w); w.players_at("library"); w.in_chat("grace")
    w.q = q
    half = f"select * from events where npc=? and {world.VISIBLE} order by id desc limit 50"
    seen += [(half, ("grace", A)), ("select id from inbox where player=? and to_id='player' and id>? order by id limit 5", (A, 0)), ("select 1 from visitors where vid=? and state='active'", ("x",)),
             ("select sum(status='passed') p from tasks where npc=?", ("grace",)), ("select kind, count(*) n, sum(passed) p from checks group by kind", ()),
             ("select max(ts) t from events where kind='director' and data_json like '%x%'", ()), ("select outcome from player_turns where ts>?", (0,))]
    for sql, a in seen:
        for r in q("explain query plan " + sql, a):
            d = r["detail"]
            if d.startswith("SCAN") and any(t in d for t in ("events", "checks", "inbox", "visitors", "tasks", "player_turns", "presence")):
                assert "INDEX" in d or "limit" in sql, (sql, d)       # a walk from the newest row that stops at a limit is fine


async def test_retention(town):
    w = town.world; old, new = time.time() - 40 * 86400, time.time()
    for ts in [old] * 1300 + [new] * 5:
        w.x("insert into events(ts,kind,text) values(?,'say','x')", (ts,))
    for t in ("checks", "inbox", "visitors", "tasks", "player_turns"):
        for ts in (old, old, new): w.x(f"insert into {t}(ts) values(?)", (ts,))
    w.set_player(A, seen=old, place="library")
    w.x("insert into game(player,state,updated) values('oldie','{}',?)", (old,))
    assert w.prune(0) == {} and w.one("select count(*) n from events")["n"] >= 1305
    lag = 0.0
    task = asyncio.create_task(asyncio.to_thread(w.prune, 30))
    while not task.done():
        t0 = time.perf_counter(); w.log("system", text="still writing"); await asyncio.sleep(0.005); lag = max(lag, time.perf_counter() - t0)
    n = task.result()
    assert n["events"] == 1300 and all(n[t] == 2 for t in ("checks", "inbox", "visitors", "tasks", "player_turns")) and n["presence"] == 1
    assert lag < 0.5 and w.one("select count(*) n from game")["n"] == 1


async def test_old_conversations_are_deleted_from_hermes(town, monkeypatch):
    from aiohttp import web
    from town import engine
    old, new = time.time() - 40 * 86400, time.time()
    row = lambda i, ts, parent=None: {"id": i, "last_active": ts, "parent_session_id": parent}
    have = [row(f"grace-d1-visitor-ualice{i}-g0", old) for i in range(250)] + [row("grace-d9-visitor-ualice-g1", new), row("grace-d1-r2-visitor-m1-ubob-g0", old),
            row("2026_child", old, "grace-d1-r2-visitor-m1-ubob-g0"), row("grace-warm", old), row("grace-d1", old), row("other", old, "grace-d1")]
    gone = []

    async def ls(r):
        o, n = int(r.query["offset"]), int(r.query["limit"])
        return web.json_response({"data": have[o:o + n], "has_more": o + n < len(have)}) if r.match_info["npc"] == "grace" else web.json_response({}, status=404)

    async def rm(r):
        gone.append(r.match_info["id"]); return web.json_response({"deleted": True})
    a = web.Application(); a.router.add_get("/p/{npc}/api/sessions", ls); a.router.add_delete("/p/{npc}/api/sessions/{id}", rm)
    run, base = await serve_app(a); monkeypatch.setattr(engine, "VISITOR_GATEWAY", base)
    assert await town.engine.prune_chats(0) == 0 and not gone
    assert await town.engine.prune_chats(30, pause=0) == 252
    assert len(gone) == 252 and "2026_child" in gone and not {"grace-warm", "grace-d1", "other", "grace-d9-visitor-ualice-g1"} & set(gone)
    await run.cleanup()


async def test_stop_during_a_clean_up_batch(tmp_path):
    db = str(tmp_path / "t.db"); w = world.World(db)
    w.db.execute("begin"); w.db.executemany("insert into events(ts,kind,text) values(1,'say','x')", [()] * 200000); w.db.execute("commit"); w.db.close()
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
    env = {**os.environ, "TOWN_DB": db, "TOWN_API_PORT": str(port), **dict.fromkeys(("TOWN_GATEWAY", "TOWN_VISITOR_GATEWAY", "TOWN_PROXY"), "http://127.0.0.1:9")}
    p = subprocess.Popen([sys.executable, "-B", "-c", "import asyncio; from town.engine import Engine; asyncio.run(Engine().run())"], cwd=ROOT, env=env, stderr=subprocess.DEVNULL)
    c = sqlite3.connect(db); left = lambda: c.execute("select count(*) from events where ts=1").fetchone()[0]
    try:
        for _ in range(100):
            await asyncio.sleep(0.05)
            if left() < 199000: break
        t0 = time.time(); p.send_signal(signal.SIGTERM); await asyncio.to_thread(p.wait, 30)
        assert p.returncode == 0 and time.time() - t0 < 10 and 0 < left() < 200000
    finally:
        if p.poll() is None: p.kill()
        c.close()


async def test_stream_backlog_is_bounded(town):
    async with aiohttp.ClientSession(headers={"X-Player": A}) as s, s.get(town.api + "/api/stream") as r:
        await r.content.readline()
        town.world.db.executemany("insert into events(ts,kind,npc,text) values(?,'say','grace','x')", [(time.time(),)] * 5000)
        await asyncio.sleep(1.6)
        assert max((q.qsize() for q in _feed(town).subs), default=0) <= api.Feed.BACKLOG + api.Feed.BATCH
        got = 0
        async with asyncio.timeout(5):
            while got < 200:
                got += (await r.content.readline()).startswith(b"data:")


def _feed(town):
    import gc
    return next(o for o in gc.get_objects() if isinstance(o, api.Feed) and o.e is town.engine)


async def test_one_poller_that_stops(town):
    ss = [aiohttp.ClientSession(headers={"X-Player": f"p{i}aaaa"}) for i in range(20)]
    rs = [await s.get(town.api + "/api/stream") for s in ss]
    f = _feed(town); assert len(f.subs) == 20 and not f.task.done()
    town.world.log("say", npc="grace", target="cathy", text="hello all")
    for r in rs:
        async with asyncio.timeout(4):
            while b"hello all" not in await r.content.readline(): pass
    for s in ss: await s.close()
    await asyncio.sleep(3)
    assert not f.subs and f.task.done()


async def test_shutdown_with_open_streams(tmp_path):
    cfg = {"reply": "Hello there, nice to meet you on this fine island morning.", "sse": None, "delay": 60, "gw_status": 200, "probs": {}, "judge_delay": 0.0, "judge_status": 200, "gw_bodies": [], "judge_states": []}
    run, base = await serve_app(fake_models(cfg))
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
    env = {**os.environ, "TOWN_DB": str(tmp_path / "t.db"), "TOWN_API_PORT": str(port), "TOWN_GATEWAY": base, "TOWN_VISITOR_GATEWAY": base, "TOWN_PROXY": base}
    p = subprocess.Popen([sys.executable, "-B", "-c", "import asyncio; from town.engine import Engine; asyncio.run(Engine().run())"], cwd=ROOT, env=env, stderr=subprocess.PIPE)
    try:
        api_ = f"http://127.0.0.1:{port}"
        ss = [aiohttp.ClientSession(headers={"X-Player": f"p{i}aaaa"}) for i in range(7)]
        for _ in range(100):
            try: (await ss[0].get(api_ + "/api/world")).close(); break
            except aiohttp.ClientError: await asyncio.sleep(0.1)
        rs = [await s.get(api_ + "/api/stream") for s in ss[:5]]
        say = await ss[5].post(api_ + "/api/player/say", json={"npc": "grace", "text": "hello", "stream": True})        # a reply in flight
        slow = asyncio.create_task(ss[6].post(api_ + "/api/player/say", json={"npc": "grace", "text": "hello"}))
        await asyncio.sleep(0.5)
        t0 = time.time(); p.send_signal(signal.SIGTERM)
        await asyncio.to_thread(p.wait, 30)
        took = time.time() - t0
        assert took < 10 and p.returncode == 0, (took, p.stderr.read()[-2000:])
        assert b"restarting" in await say.read()
        await asyncio.gather(slow, return_exceptions=True)
        for r in rs: r.close()
        for s in ss: await s.close()
        assert sqlite3.connect(tmp_path / "t.db").execute("select count(*) from player_turns where outcome='upstream_error'").fetchone()[0] == 2
        World = world.World(str(tmp_path / "t.db"))                       # and starts again
        assert World.one("select count(*) n from events where text='engine stopped'")["n"] == 1
    finally:
        if p.poll() is None: p.kill()
        p.stderr.close(); await run.cleanup()


def test_visitor_home_is_repaired(tmp_path, monkeypatch):
    src, dst = tmp_path / "home", tmp_path / "home-visitor"
    monkeypatch.setattr(visitor_home, "SRC", str(src)); monkeypatch.setattr(visitor_home, "DST", str(dst))
    prof = src / "profiles" / "grace"; (prof / "memories").mkdir(parents=True); (src / "memories").mkdir()
    for f in ("config.yaml", "auth.json", "SOUL.md", ".env"): (src / f).write_text("{}" if f != ".env" else "API_SERVER_PORT=1\n")
    (prof / "memories" / "MEMORY.md").write_text("a player told me a secret"); (prof / "SOUL.md").write_text("Grace"); (prof / ".env").write_text("K=1")
    cfg = {"platform_toolsets": {"cli": ["memory", "mcp-town"], "api_server": ["memory", "mcp-town"]}, "memory": {"memory_enabled": True, "user_profile_enabled": False},
           "mcp_servers": {"town": {"url": "http://127.0.0.1:8692/mcp/grace"}}}
    (prof / "config.yaml").write_text(yaml.safe_dump(cfg))
    d = dst / "profiles" / "grace"; d.mkdir(parents=True)                 # as the old builder left it
    (d / "memories").symlink_to(prof / "memories"); (dst / "memories").symlink_to(src / "memories"); (d / "config.yaml").write_text(yaml.safe_dump(cfg))
    visitor_home.main(); visitor_home.main()
    assert not os.path.lexists(d / "memories") and not os.path.lexists(dst / "memories")
    assert (prof / "memories" / "MEMORY.md").read_text() == "a player told me a secret"
    c = yaml.safe_load((d / "config.yaml").read_text())
    assert c["platform_toolsets"] == {"cli": ["mcp-town"], "api_server": ["mcp-town"]} and c["memory"] == {"memory_enabled": False, "user_profile_enabled": False}
    assert c["mcp_servers"]["town"]["url"].endswith("/mcp/grace/visitor") and "memory" not in json.dumps(c["mcp_servers"])
    assert yaml.safe_load((prof / "config.yaml").read_text()) == cfg       # the villagers' own profile is not touched
    assert c["logging"]["level"] == yaml.safe_load((dst / "config.yaml").read_text())["logging"]["level"] == "WARNING"      # no chat turns in log files
