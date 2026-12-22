"""Who may do what through ui/serve.py: roles, the allow-list, the session cookie, keys."""
import asyncio, json, os, re, sqlite3, stat, subprocess, sys, time

import aiohttp
import pytest
from aiohttp import web

import serve
from conftest import ROOT, serve_app
from town import api
from telemetry import collector

# written out by hand on purpose: a route that is added to the engine or the collector must show up here before a player may call it
OPEN_TO_PLAYERS = {("GET", "/w/api/" + p) for p in ("world", "npcs", "npc/{id}", "events", "stream", "keepers", "leaderboard", "access/me", "game", "game/content", "player/inbox")} \
    | {("POST", "/w/api/" + p) for p in ("player/say", "player/near", "player/move", "player/talk", "game/new", "game/start", "game/pause", "game/resume",
                                         "game/quit", "game/boat", "game/clue", "game/tutorial", "game/settings")} \
    | {("GET", "/t/api/" + p) for p in ("overview", "agents", "serving", "timeseries", "routing", "router_config", "capacity")}
OWNER_ONLY = {("POST", "/w/api/control"), ("POST", "/w/api/run/start"), ("POST", "/w/api/run/end"), ("POST", "/w/api/director/event"), ("POST", "/w/api/keepers/check"),
              ("GET", "/w/api/checks"), ("GET", "/w/api/npc/{id}/mind"), ("GET", "/w/api/threads"), ("GET", "/t/api/decisions"), ("GET", "/t/api/stream")}


def real_routes(town):
    out = {(r.method, "/w" + r.path) for r in api.start_routes(town.engine)}
    return out | {(r.method, "/t" + r.resource.canonical) for r in collector.app.router.routes() if r.method != "HEAD"}


@pytest.fixture
async def echo(town, monkeypatch):
    """Both upstreams replaced by one that records what reached it."""
    seen = []
    async def h(r):
        seen.append((r.method, r.raw_path, dict(r.headers), await r.read()))
        return web.json_response({"ok": True}, headers={"Access-Control-Allow-Origin": "*", "Set-Cookie": "x=1"})
    a = web.Application(); a.router.add_route("*", "/{p:.*}", h)
    run, url = await serve_app(a)
    monkeypatch.setitem(serve.UP, "w", url); monkeypatch.setitem(serve.UP, "t", url)
    yield seen
    await run.cleanup()


async def test_every_route_not_listed_is_refused_to_a_player(town, echo):
    routes = real_routes(town)
    assert OPEN_TO_PLAYERS <= routes and OWNER_ONLY <= routes
    s = await town.login("Ana", key=town.player_key); o = await town.login("Host")
    echo.clear(); wrong = []
    for m, p in sorted(routes):
        path = p.replace("{id}", "cathy")
        async with s.request(m, town.ui + path, json={"npc": "cathy", "text": "hi"} if m == "POST" else None) as r:
            if r.status != (200 if (m, p) in OPEN_TO_PLAYERS else 403): wrong.append((m, p, r.status))
        async with o.request(m, town.ui + path, json={"npc": "cathy", "text": "hi"} if m == "POST" else None) as r:
            if r.status != 200: wrong.append(("owner", m, p, r.status))
    assert not wrong
    # what came through carries our identity, never a player on a closed route
    assert {h["X-Role"] for _, _, h, _ in echo} == {"player", "owner"}
    assert len([1 for x in echo if x[2]["X-Role"] == "player"]) == len(OPEN_TO_PLAYERS)


async def test_methods_and_path_tricks(town, echo):
    s = await town.login("Ana", key=town.player_key); echo.clear()
    port = int(town.ui.rsplit(":", 1)[1]); jar = s.cookie_jar.filter_cookies(town.ui)
    cookie = "; ".join(f"{k}={v.value}" for k, v in jar.items())
    async def raw(method, path, extra=""):
        rd, wr = await asyncio.open_connection("127.0.0.1", port)
        wr.write(f"{method} {path} HTTP/1.1\r\nHost: x\r\nCookie: {cookie}\r\nConnection: close\r\nContent-Length: 2\r\n{extra}\r\n{{}}".encode()); await wr.drain()
        out = await asyncio.wait_for(rd.read(), 5); wr.close()
        return int(out.split(b" ", 2)[1])
    tricks = ["/w/api/control", "/w/api/control/", "/w//api/control", "//w/api/control", "/w/api//control", "/w/api/./control", "/w/api/game/../control", "/w/api/game/%2e%2e/control",
              "/w/api/game/%2E%2E%2Fcontrol", "/w/api%2Fcontrol", "/w/api/%63ontrol", "/%77/api/control", "/w/api/game%2F..%2Fcontrol", "/w/api/game/new/%2e%2e/%2e%2e/control",
              "/w/api/control%00", "/w/api/control%0a", "/w/api/control;x", "/w/api/control%3Fx", "/w/api/control%23", "/w/api/%2563ontrol", "/w/API/control", "/w\\api\\control",
              "/w/%2e%2e/w/api/control", "/t/../w/api/control", "/w/api/npc/cathy/mind", "/w/api/npc/cathy%2Fmind", "/w/api/npc/cathy/../cathy/mind", "/w/api/npc/", "http://x/w/api/control"]
    for t in tricks:
        for m in ("POST", "GET"):
            st = await raw(m, t)
            assert st in (400, 403, 404, 405), (m, t, st)
    for m in ("HEAD", "OPTIONS", "PUT", "DELETE", "PATCH", "TRACE", "QUERY"):
        assert await raw(m, "/w/api/game") in (400, 403, 405), m
    assert await raw("GET", "/w/api/control", "X-HTTP-Method-Override: POST\r\n") == 403
    assert not echo
    assert await raw("GET", "/w/api/game", "X-HTTP-Method-Override: POST\r\n") == 200
    assert echo[-1][0] == "GET" and not any("override" in k.lower() for k in echo[-1][2])


async def test_identity_headers_are_ours(town, echo):
    s = await town.login("Ana", key=town.player_key); echo.clear()
    async with s.get(town.ui + "/w/api/game", headers=[("X-Player", "victim"), ("x-player", "victim2"), ("X-ROLE", "owner"), ("x-role", "owner")]) as r:
        assert r.status == 200 and "Access-Control-Allow-Origin" not in r.headers and "x" not in r.cookies
    h = {k.lower(): v for k, v in echo[-1][2].items()}
    assert h["x-role"] == "player" and re.fullmatch(r"[0-9a-f]{16}", h["x-player"]) and "cookie" not in h
    assert len([k for k in echo[-1][2] if k.lower() in ("x-player", "x-role")]) == 2


async def me(town, s):
    async with s.get(town.ui + "/w/api/access") as r:
        return await r.json()


async def test_edited_and_old_cookies_get_nothing(town):
    s = await town.login("Ana")
    good = s.cookie_jar.filter_cookies(town.ui)[serve.COOKIE].value
    assert len(good) >= 22      # 128 bits
    import hashlib, hmac
    old_token = hmac.new(town.owner_key.encode(), b"escape-ui-session-v1", hashlib.sha256).hexdigest()
    pid = (await me(town, s))["player"]
    async with aiohttp.ClientSession() as c:
        for v in (good[:-1] + ("A" if good[-1] != "A" else "B"), old_token, serve.sha(good), "", pid):
            for path in ("/w/api/game", "/t/api/overview", "/w/api/stream"):
                async with c.get(town.ui + path, headers={"Cookie": f"{serve.COOKIE}={v}; escape_vid={pid}"}) as r:
                    assert r.status == 401, (v, path)
    # an old escape_vid is not taken over at login either
    async with aiohttp.ClientSession(cookies={"escape_vid": pid}) as c:
        async with c.post(town.ui + "/w/api/access", json={"name": "Eve", "gender": "female", "key": town.owner_key}, headers={"Cookie": f"escape_vid={pid}"}) as r:
            new = r.cookies[serve.COOKIE].value
            assert r.cookies[serve.COOKIE]["httponly"] and r.cookies[serve.COOKIE]["samesite"] == "Lax"
        async with c.get(town.ui + "/w/api/access", headers={"Cookie": f"{serve.COOKIE}={new}"}) as r:
            assert (await r.json())["player"] != pid


async def test_two_browsers_are_two_players_and_login_again_keeps_the_game(town):
    a, b = await town.login("Ana"), await town.login("Ben")
    pa, pb = (await me(town, a))["player"], (await me(town, b))["player"]
    assert pa != pb
    old = a.cookie_jar.filter_cookies(town.ui)[serve.COOKIE].value
    async with a.post(town.ui + "/w/api/access", json={"name": "Ana", "gender": "female", "key": town.player_key}) as r:
        assert (await r.json())["role"] == "player"
    j = await me(town, a)
    assert j["role"] == "player" and "player" not in j
    assert [r["player"] for r in serve_rows(town)].count(pa) == 1
    async with aiohttp.ClientSession() as c, c.get(town.ui + "/w/api/game", headers={"Cookie": f"{serve.COOKIE}={old}"}) as r:
        assert r.status == 401


def serve_rows(town):
    c = sqlite3.connect(town.tmp / "sessions.db"); c.row_factory = sqlite3.Row
    try: return [dict(r) for r in c.execute("select * from sessions")]
    finally: c.close()


async def test_sessions_file(town):
    s = await town.login("Ana", key=town.player_key)
    cookie = s.cookie_jar.filter_cookies(town.ui)[serve.COOKIE].value
    f = town.tmp / "sessions.db"
    assert stat.S_IMODE(os.stat(f).st_mode) == 0o600
    assert all(stat.S_IMODE(os.stat(p).st_mode) == 0o600 for p in town.tmp.glob("sessions.db*"))
    assert not any(cookie.encode() in p.read_bytes() for p in town.tmp.glob("sessions.db*"))
    run, url = await serve_app(serve.make())             # a second web server on the same file = a restart
    try:
        async with aiohttp.ClientSession() as c, c.get(url + "/w/api/access", headers={"Cookie": f"{serve.COOKIE}={cookie}"}) as r:
            assert (await r.json())["role"] == "player"
    finally:
        await run.cleanup()


def keys_file(town, **change):
    p = town.tmp / "guest-keys.json"; d = json.loads(p.read_text()); d["keys"][0].update(change)
    q = town.tmp / "k.tmp"; q.write_text(json.dumps(d)); os.replace(q, p)


@pytest.mark.parametrize("change", [{"revoked": 1}, {"expires": 1}])
async def test_revoked_or_expired_key_ends_sessions_and_streams(town, change):
    s = await town.login("Ana", key=town.player_key); o = await town.login("Host")
    st, so = await s.get(town.ui + "/w/api/stream"), await o.get(town.ui + "/w/api/stream")
    assert st.status == so.status == 200
    await st.content.readany()
    keys_file(town, **change)
    async with s.get(town.ui + "/w/api/game") as r:
        assert r.status == 401 and (await r.json())["reason"] == "expired"
    async def drain():
        try:
            while await st.content.readany(): pass
        except aiohttp.ClientError: pass
    await asyncio.wait_for(drain(), 4)
    async with o.get(town.ui + "/w/api/game") as r: assert r.status == 200      # the owner is not touched
    assert not so.content.at_eof()
    async with s.post(town.ui + "/w/api/access", json={"name": "Ana", "gender": "female", "key": town.player_key}) as r: assert r.status == 401
    so.close()


async def test_guest_session_length_follows_ttl_hours_and_return_keeps_the_game(town, monkeypatch, tmp_path):
    f = tmp_path / "access.json"; f.write_text('{"keys": [], "ttl_hours": 2}'); monkeypatch.setattr(serve, "ACCESS_JSON", str(f))
    s = await town.login("Ana", key=town.player_key)
    row = serve_rows(town)[0]
    assert abs(row["expires"] - row["created"] - 7200) < 1
    real = time.time
    monkeypatch.setattr(serve.time, "time", lambda: real() + 7300)
    async with s.get(town.ui + "/w/api/game") as r: assert r.status == 401
    async with s.post(town.ui + "/w/api/access", json={"name": "Ana", "gender": "female", "key": town.player_key}) as r: assert r.status == 200
    assert [r["player"] for r in serve_rows(town)] == [row["player"]]


async def test_keys_still_in_access_json_work_as_player_with_a_warning(town, monkeypatch, tmp_path, capsys):
    f = tmp_path / "access.json"; f.write_text('{"keys": ["maple-otter-41"]}'); monkeypatch.setattr(serve, "ACCESS_JSON", str(f))
    s = await town.login("Ana", key="maple-otter-41")
    assert (await me(town, s))["role"] == "player"
    e = capsys.readouterr().err
    assert "guest keys" in e and "maple" not in e
    f.write_text('{"keys": [] }')
    async with s.get(town.ui + "/w/api/game") as r: assert r.status == 401


async def test_guest_key_script(town):
    f = town.tmp / "keys2.json"; env = {**os.environ, "ESCAPE_GUEST_KEYS": str(f)}
    run = lambda *a: subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "guest_keys.py"), *a], env=env, capture_output=True, text=True, timeout=20)
    out = run("add", "Friday", "--days", "2").stdout; key = out.strip().splitlines()[-1]; kid = re.search(r"id (\w+)", out)[1]
    assert stat.S_IMODE(os.stat(f).st_mode) == 0o600 and key not in f.read_text() and "Friday" in run("list").stdout
    os.replace(f, town.tmp / "guest-keys.json"); s = await town.login("Ana", key=key); os.replace(town.tmp / "guest-keys.json", f)
    assert run("revoke", kid).returncode == 0 and "revoked" in run("list").stdout and run("revoke", "nope").returncode != 0
    os.replace(f, town.tmp / "guest-keys.json")
    async with s.get(town.ui + "/w/api/game") as r: assert r.status == 401


async def test_key_link(town):
    async with aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True)) as c:
        async with c.get(town.ui + "/?q=low&key=" + town.player_key, allow_redirects=False) as r:
            assert r.status == 303 and r.headers["Location"] == "/?q=low"
        assert (await me(town, c))["role"] == "player"
        async with c.get(town.ui + "/?key=" + town.owner_key, allow_redirects=False) as r: assert r.status == 303
        assert (await me(town, c))["role"] == "owner"
        async with c.get(town.ui + "/?key=" + town.player_key, allow_redirects=False) as r: assert r.status == 303
        assert (await me(town, c))["role"] == "owner"
