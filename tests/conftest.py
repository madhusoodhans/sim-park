"""Test harness: the real engine, engine API and web server on random ports, with a fake Hermes gateway and a fake decision model.
Needs no GPU, no Docker, no internet and none of the live ports. Nothing is read from or written to data/.

    async def test_x(town):
        a = await town.login("Ana")                 # aiohttp session of a logged-in player, through the web server
        async with a.get(town.ui + "/w/api/game") as r: ...
        town.cfg["reply"] = "Good morning."          # what the fake NPC answers (cfg["sse"]: raw stream body, cfg["delay"]: seconds)
        town.cfg["probs"]["attack"] = 0.99            # what the fake decision model answers, per question id
        town.cfg["gw_bodies"], town.cfg["judge_states"]   # what they were sent
"""
import asyncio, hashlib, json, os, sys, tempfile, time, types

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_TMP = tempfile.mkdtemp(prefix="escape-test-")
OWNER_KEY = "test-owner-key-0123456789"
PLAYER_KEY = "test-guest-key-0123456789"      # town.login("Ana", key=town.player_key): a session with the role "player"
for _name, _text in (("town-key", "test-town-key"), ("access-key", OWNER_KEY)):
    with open(os.path.join(_TMP, _name), "w") as _f:
        _f.write(_text)
os.environ.update(TOWN_DB=os.path.join(_TMP, "town.db"), METER_DB=os.path.join(_TMP, "meter.db"), TELEMETRY_DB=os.path.join(_TMP, "telemetry.db"),
                  TOWN_KEY_FILE=os.path.join(_TMP, "town-key"), ESCAPE_KEY_FILE=os.path.join(_TMP, "access-key"), ESCAPE_VISITS=os.path.join(_TMP, "visits.jsonl"),
                  ESCAPE_SESSIONS=os.path.join(_TMP, "sessions.db"), ESCAPE_GUEST_KEYS=os.path.join(_TMP, "guest-keys.json"))
sys.path[:0] = [ROOT, os.path.join(ROOT, "ui")]
sys.dont_write_bytecode = True

import aiohttp
import pytest
import pytest_asyncio
from aiohttp import web

from town import api, engine, game, judge, talk, world
import serve


async def serve_app(app):
    """Start an aiohttp app on a free port. Returns (runner, base url)."""
    run = web.AppRunner(app, shutdown_timeout=0.5)
    await run.setup()
    site = web.TCPSite(run, "127.0.0.1", 0)
    await site.start()
    return run, "http://127.0.0.1:%d" % site._server.sockets[0].getsockname()[1]


def fake_models(cfg):
    """Hermes gateway (/p/<npc>/v1/chat/completions) and Decision API (/a/<caller>/v1/systemone) in one app."""
    async def gateway(r):
        b = await r.json()
        cfg["gw_bodies"].append((r.headers.get("X-Hermes-Session-Id"), b))
        await asyncio.sleep(cfg["delay"])
        if cfg["gw_status"] != 200:
            return web.json_response({"error": {"message": "gateway down"}}, status=cfg["gw_status"])
        if not b.get("stream"):
            return web.json_response({"choices": [{"message": {"content": cfg["reply"]}}]})
        s = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await s.prepare(r)
        await s.write((cfg["sse"] or "data: " + json.dumps({"choices": [{"delta": {"content": cfg["reply"]}}]}) + "\n\ndata: [DONE]\n\n").encode())
        return s

    async def decide(r):
        b = await r.json()
        cfg["judge_states"].append(b["state"])
        await asyncio.sleep(cfg["judge_delay"])
        if cfg["judge_status"] != 200:
            return web.json_response({"error": "down"}, status=cfg["judge_status"])
        return web.json_response({"answers": {k: {"noul": cfg["probs"].get(k, 0.01), "choice": "consistent"} for k in b["questions"]}})

    a = web.Application(client_max_size=64 << 20)
    a.router.add_post("/p/{npc}/v1/chat/completions", gateway)
    a.router.add_post("/a/{caller}/v1/systemone", decide)
    a.router.add_post("/a/{caller}/v1/chat/completions", gateway)      # overheard scenes (town/talk.py)
    return a


@pytest_asyncio.fixture
async def town(tmp_path, monkeypatch):
    cfg = {"reply": "Hello there, nice to meet you on this fine island morning.", "sse": None, "delay": 0.0, "gw_status": 200,
           "probs": {}, "judge_delay": 0.0, "judge_status": 200, "gw_bodies": [], "judge_states": []}
    runners, sessions = [], []
    r, base = await serve_app(fake_models(cfg)); runners.append(r)
    monkeypatch.setattr(engine, "GATEWAY", base); monkeypatch.setattr(engine, "VISITOR_GATEWAY", base)
    monkeypatch.setattr(judge, "PROXY", base); monkeypatch.setattr(talk, "PROXY", base)
    monkeypatch.setattr(engine, "World", lambda: world.World(str(tmp_path / "town.db")))
    monkeypatch.setattr(serve, "VISITS", str(tmp_path / "visits.jsonl"))
    monkeypatch.setattr(serve, "SESSIONS_DB", str(tmp_path / "sessions.db"))
    monkeypatch.setattr(serve, "GUEST_KEYS", str(tmp_path / "guest-keys.json"))
    (tmp_path / "guest-keys.json").write_text(json.dumps({"keys": [{"id": "test", "label": "test", "hash": hashlib.sha256(PLAYER_KEY.encode()).hexdigest(), "created": 0, "expires": time.time() + 86400}]}))
    for m in (game, serve):                         # per-process caches must not leak from one test to the next
        for k, v in vars(m).items():
            if k in ("_hist", "_names", "_genders", "_seen", "_gap", "_stored", "_live", "SEEN", "FAILS") and isinstance(v, dict):
                v.clear()
    e = engine.Engine()
    e.sess = aiohttp.ClientSession(); e.active_ids = set()
    a = web.Application(middlewares=[api.cors]); a.add_routes(api.start_routes(e))
    r, api_url = await serve_app(a); runners.append(r)
    monkeypatch.setitem(serve.UP, "w", api_url)
    monkeypatch.setitem(serve.UP, "t", "http://127.0.0.1:9")     # nothing there: never the live telemetry. A test that needs one sets its own
    r, ui_url = await serve_app(serve.make()); runners.append(r)

    async def login(name="Ana", key=OWNER_KEY, email="", gender="female"):
        s = aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True), connector=aiohttp.TCPConnector(limit=0))
        sessions.append(s)
        async with s.post(ui_url + "/w/api/access", json={"name": name, "email": email, "key": key, "gender": gender}) as r:
            assert r.status == 200, await r.text()
        return s

    yield types.SimpleNamespace(engine=e, world=e.w, api=api_url, ui=ui_url, models=base, cfg=cfg, login=login, owner_key=OWNER_KEY, player_key=PLAYER_KEY, tmp=tmp_path)
    for s in sessions:
        await s.close()
    await e.sess.close()
    for r in reversed(runners):
        await r.cleanup()
    for s in judge._sess.values():
        await s.close()
    judge._sess.clear(); judge._sem.clear()
