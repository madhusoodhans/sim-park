"""ui/serve.py under load and with bad input: streams, time limits, bodies, redirects, cross-site posts, the visit log."""
import asyncio, json, os, signal, socket, stat, subprocess, sys, time

import aiohttp
import pytest
from aiohttp import web

import serve
from conftest import ROOT, serve_app


async def test_300_open_streams_do_not_stop_the_site(town):
    held = []
    for i in range(38):
        s = await town.login("Ana", key=town.player_key)
        for _ in range(8):
            r = await asyncio.wait_for(s.get(town.ui + "/w/api/stream"), 10); assert r.status == 200; held.append(r)
    assert len(held) > 300
    t = time.time()
    async with s.get(town.ui + "/w/api/world", timeout=aiohttp.ClientTimeout(total=5)) as r: assert r.status == 200
    assert time.time() - t < 1
    for r in held: r.close()


async def test_stream_cap_per_player_and_release(town):
    a, b = await town.login("Ana", key=town.player_key), await town.login("Ben", key=town.player_key)
    held = [await a.get(town.ui + "/w/api/stream") for _ in range(serve.STREAMS_EACH)]
    async with a.get(town.ui + "/w/api/stream") as r:
        assert r.status == 429 and (await r.json())["error"] == "slow_down"
    async with a.get(town.ui + "/w/api/game") as r: assert r.status == 200
    async with b.get(town.ui + "/w/api/stream") as r: assert r.status == 200
    held.pop().close()
    for _ in range(40):
        r = await a.get(town.ui + "/w/api/stream")
        if r.status == 200: break
        r.close(); await asyncio.sleep(0.1)
    assert r.status == 200
    r.close()
    for r in held: r.close()


async def test_slow_upstream_gets_an_answer(town, monkeypatch):
    async def h(r): await asyncio.sleep(5); return web.json_response({})
    a = web.Application(); a.router.add_get("/api/world", h); run, url = await serve_app(a)
    s = await town.login("Ana"); monkeypatch.setitem(serve.UP, "w", url); monkeypatch.setattr(serve, "NORMAL", 0.3)
    async with s.get(town.ui + "/w/api/world") as r:
        assert r.status == 504 and (await r.json())["message"]
    await run.cleanup()


BAD = ['{"x": NaN}', '{"x": Infinity}', '{"x": -Infinity}', '{"x": 1e999}', '{"x": 1e16}', '{"x": %s}' % ("9" * 400), '[1]', '"x"', 'null', '{', '{"npc": "a", "text": "\\ud800"}',
       "[" * 9000, '{"a":' * 3000]


@pytest.mark.parametrize("role", ["owner", "player"])
async def test_bad_json_is_400(town, role):
    s = await town.login("Ana", key=town.owner_key if role == "owner" else town.player_key)
    for path in (["/w/api/control"] if role == "owner" else []) + ["/w/api/player/move", "/w/api/player/say", "/w/api/game/new", "/w/api/access"]:
        for b in BAD + [b'{"x": "\xff"}']:
            async with s.post(town.ui + path, data=b, headers={"Content-Type": "application/json"}) as r:
                j = await r.json(); assert r.status == 400 and j["error"] == "bad_request" and j["message"], (path, b[:30], r.status)
    async with s.get(town.ui + "/w/api/world") as r: json.loads(await r.text(), parse_constant=lambda c: pytest.fail(c))


async def test_line_and_body_limits(town):
    s = await town.login("Ana", key=town.player_key); npc = town.engine.order[0]
    async def say(**b):
        async with s.post(town.ui + "/w/api/player/say", json=b) as r: return r.status, await r.json()
    st, j = await say(npc=npc, text="x" * 301)
    assert st == 400 and j["error"] == "too_long" and j["limit"] == 300 and j["message"]
    assert not town.cfg["judge_states"] and not town.cfg["gw_bodies"]
    assert (await say(npc=npc, text="  " + "y" * 300 + " \n"))[0] == 200
    assert (await say(npc=npc, text=5))[0] == 400 and (await say(text="hi"))[0] == 400
    st, j = await say(npc=npc, text="hi", pad="z" * 17000); assert st == 413 and j["message"]


REDIRECTS = ["//evil.example", "/\\evil.example", "\\\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "\t//evil.example", " //evil.example", "https://evil.example",
             "https:evil.example", "javascript:alert(1)", "evil.example", "/x\n//y", "///evil.example", "/.//evil.example", "/x/..//evil.example", "", "/\x00/evil", "//evil.example:x", "http://[", "/\\/evil.example"]


@pytest.mark.parametrize("n", REDIRECTS)
async def test_login_redirect_stays_here(town, n):
    async with aiohttp.ClientSession() as c:
        async with c.post(town.ui + "/login", data={"key": town.owner_key, "next": n}, allow_redirects=False) as r:
            loc = r.headers["Location"]
            assert r.status == 303 and loc.startswith("/") and not loc.startswith("//") and "\\" not in loc


async def test_encoded_redirects_and_good_ones(town):
    async with aiohttp.ClientSession() as c:
        from yarl import URL
        for q in ("/%09/evil.example", "/%0a/evil.example", "%2f%2fevil.example", "/%5cevil.example", "%09//evil.example"):
            async with c.get(URL(town.ui + "/login?next=" + q, encoded=True)) as r: assert 'name="next" value="/"' in await r.text(), q
        async with c.get(URL(town.ui + "//evil.example?key=" + town.owner_key, encoded=True), allow_redirects=False) as r:
            assert not r.headers.get("Location", "/").startswith("//")
    assert serve.safe_next("/?view=town&x=1") == "/?view=town&x=1" and serve.safe_next("/w/api/game") == "/w/api/game"


async def test_cross_site_posts(town):
    s = await town.login("Ana"); u = town.ui + "/w/api/game/new"; host = town.ui.split("//")[1]
    for h, want in (({}, 200), ({"Origin": town.ui}, 200), ({"Origin": "https://evil.example"}, 403), ({"Origin": "null"}, 403), ({"Sec-Fetch-Site": "same-origin"}, 200),
                    ({"Sec-Fetch-Site": "cross-site"}, 403), ({"Sec-Fetch-Site": "same-site"}, 403), ({"Sec-Fetch-Site": "cross-site", "Origin": "http://" + host}, 403)):
        async with s.post(u, json={}, headers=h) as r: assert r.status == want, h
    async with s.post(town.ui + "/login", data={"key": town.owner_key}, headers={"Origin": "https://evil.example"}, allow_redirects=False) as r: assert r.status == 403


async def test_security_headers(town):
    async with aiohttp.ClientSession() as c:
        for p in ("/", "/login", "/w/api/game"):
            async with c.get(town.ui + p) as r:
                assert r.headers["X-Content-Type-Options"] == "nosniff" and "frame-ancestors" in r.headers["Content-Security-Policy"] and r.headers["Referrer-Policy"] == "same-origin"


async def test_visit_log_has_no_text_and_no_full_address(town):
    s = await town.login("Ana", key=town.player_key); npc = town.engine.order[0]
    async with s.post(town.ui + "/w/api/player/say", json={"npc": npc, "text": "canary words"}, headers={"CF-Connecting-IP": "203.0.113.77"}) as r: assert r.status == 200
    async with s.get(town.ui + "/", headers={"CF-Connecting-IP": "2001:db8:1:2::3"}) as r: pass
    f = town.tmp / "visits.jsonl"; rows = [json.loads(x) for x in f.read_text().splitlines()]
    assert "canary" not in f.read_text() and "113.77" not in f.read_text() and "1:2::3" not in f.read_text()
    assert {r["ip"] for r in rows} == {"127.0.0.1", "203.0.113.0", "2001:db8:1::"} and len({r["visitor"] for r in rows}) == 1
    assert [r["event"] for r in rows] == ["login", "action", "visit"] and stat.S_IMODE(os.stat(f).st_mode) == 0o600
    p = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "visitors.py"), "--actions"], env={**os.environ, "ESCAPE_VISITS": str(f)}, capture_output=True, text=True, timeout=20)
    assert p.returncode == 0 and "1 visitors" in p.stdout and "api/player/say" in p.stdout


def test_trim_visits(tmp_path, monkeypatch):
    f = tmp_path / "v.jsonl"; monkeypatch.setattr(serve, "VISITS", str(f)); monkeypatch.setattr(serve, "KEEP_DAYS", 30)
    day = lambda d: time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(time.time() - d * 86400))
    f.write_text("".join(json.dumps({"ts": day(d), "n": d}) + "\n" for d in (90, 31, 29, 0))); os.chmod(f, 0o644)
    serve.trim_visits()
    assert [json.loads(x)["n"] for x in f.read_text().splitlines()] == [29, 0] and stat.S_IMODE(os.stat(f).st_mode) == 0o600 and os.listdir(tmp_path) == ["v.jsonl"]
    monkeypatch.setattr(serve, "KEEP_DAYS", 0); f.write_text(json.dumps({"ts": day(90)}) + "\n"); serve.trim_visits(); assert f.read_text()


async def test_login_throttle_is_bounded(town):
    async with aiohttp.ClientSession() as c:
        for i in range(11):
            async with c.post(town.ui + "/w/api/access", json={"name": "Eve", "gender": "male", "key": "wrong-key"}, headers={"CF-Connecting-IP": f"2001:db8:5:6::{i}"}) as r: st = r.status
        assert st == 429
    now = time.time()
    serve.FAILS.clear()
    for i in range(12000): serve.failed(f"10.{i >> 16}.{i >> 8 & 255}.{i & 255}")
    assert len(serve.FAILS) <= 5000


async def test_server_stops_with_streams_open(tmp_path):
    """The real process: SIGTERM ends it within 3 s although streams are open."""
    async def h(r):
        s = web.StreamResponse(headers={"Content-Type": "text/event-stream"}); await s.prepare(r)
        while True: await s.write(b": ping\n\n"); await asyncio.sleep(0.2)
    async def rec(r): return web.json_response({})
    a = web.Application(); a.router.add_get("/api/stream", h); a.router.add_post("/api/access/record", rec)
    run, url = await serve_app(a)
    with socket.socket() as k: k.bind(("127.0.0.1", 0)); port = k.getsockname()[1]
    p = subprocess.Popen([sys.executable, os.path.join(ROOT, "ui", "serve.py")], env={**os.environ, "ESCAPE_TOWN_URL": url, "ESCAPE_TELEMETRY_URL": url, "ESCAPE_UI_PORT": str(port),
                         "ESCAPE_SESSIONS": str(tmp_path / "s.db"), "ESCAPE_VISITS": str(tmp_path / "v.jsonl")})
    try:
        async with aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True)) as c:
            for _ in range(100):
                try:
                    async with c.post(f"http://127.0.0.1:{port}/w/api/access", json={"name": "Ana", "gender": "female", "key": "test-owner-key-0123456789"}) as r: assert r.status == 200; break
                except aiohttp.ClientConnectorError: await asyncio.sleep(0.1)
            held = [await c.get(f"http://127.0.0.1:{port}/w/api/stream") for _ in range(5)]
            t = time.time(); p.send_signal(signal.SIGTERM)
            await asyncio.to_thread(p.wait, 10)
            assert time.time() - t < 3
            for r in held: r.close()
    finally:
        if p.poll() is None: p.kill()
        await run.cleanup()
