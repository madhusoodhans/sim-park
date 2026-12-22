"""A private copy of the game for browser checks: real engine API and web server (this worktree's web/), fake models, fresh temp databases.
Fixed ports in 187xx, never the live ones.   python tests/fakes/front_server.py [UI_PORT]   (log in with the key printed)"""
import asyncio, inspect, os, sys

UI = int(sys.argv[1]) if len(sys.argv) > 1 else 18700
API, MODELS, DEAD = UI + 1, UI + 2, "http://127.0.0.1:18799"
# nothing may fall back to a live default port
for k in ("ESCAPE_TELEMETRY_URL", "TOWN_PROXY", "TOWN_GATEWAY", "TOWN_VISITOR_GATEWAY"):
    os.environ[k] = DEAD
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import conftest as h                                   # sets temp paths for every database and key
import aiohttp
from aiohttp import web


async def serve_on(app, port):
    run = web.AppRunner(app, shutdown_timeout=0.5); await run.setup()
    await web.TCPSite(run, "127.0.0.1", port).start()


async def main():
    cfg = {"reply": "Hello there, nice to meet you on this fine island morning.", "sse": None, "delay": float(os.environ.get("FAKE_DELAY", "1")),
           "gw_status": 200, "probs": {}, "judge_delay": 0.0, "judge_status": 200, "gw_bodies": [], "judge_states": []}
    base = "http://127.0.0.1:%d" % MODELS
    await serve_on(h.fake_models(cfg), MODELS)
    h.engine.GATEWAY = h.engine.VISITOR_GATEWAY = h.judge.PROXY = h.talk.PROXY = base
    e = h.engine.Engine(); e.sess = aiohttp.ClientSession(); e.active_ids = set()
    def villagers(n):                                  # the engine loop is not running: put them in or out ourselves
        e.w.db.execute("update npc_state set active=0"); e.w.db.commit()
        for nid in e.order[:n]:
            e.w.set_state(nid, active=1)
    villagers(int(os.environ.get("FAKE_NPCS", "16")))
    a = web.Application(middlewares=[h.api.cors]); a.add_routes(h.api.start_routes(e))

    async def greet(r):                                # test hook: a villager greets the player
        b = await r.json(); args = ("player", b["npc"], b["npc"].title(), b.get("text", "Ahoy!"), "greet")
        if "player" not in inspect.signature(e.w.send).parameters: e.w.send(*args)
        else:                                          # greetings are private: one copy for each player with a game
            for row in e.w.q("select player from game"): e.w.send(*args, player=row["player"])
        return web.json_response({"ok": True})

    async def active(r):                               # test hook: how many villagers are out
        villagers(int((await r.json())["n"])); return web.json_response({"ok": True})
    a.router.add_post("/test/greet", greet); a.router.add_post("/test/active", active)
    await serve_on(a, API)
    h.serve.UP["w"] = "http://127.0.0.1:%d" % API
    await serve_on(h.serve.make(), UI)
    print("ui http://127.0.0.1:%d  key %s" % (UI, h.OWNER_KEY), flush=True)
    await asyncio.Event().wait()


asyncio.run(main())
