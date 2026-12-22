"""Leak test: players come, chat and vanish for ESCAPE_SOAK_SECONDS (default 600); afterwards memory, open files and tasks must be back.
Run it: nice -n 10 .venv/bin/python -m pytest -q -s -m slow tests/test_ops_soak.py"""
import asyncio, gc, os, random, time

import aiohttp
import psutil
import pytest

SECONDS, CONC = float(os.environ.get("ESCAPE_SOAK_SECONDS", "600")), int(os.environ.get("ESCAPE_SOAK_PLAYERS", "8"))
MAX_MB, MAX_FDS, MAX_TASKS = 60, 10, 5      # growth from the end of the warm-up to after the load
NPCS = ["grace", "cathy", "karen", "mia", "oliver"]


class Drop(list):
    def append(self, x): pass


@pytest.mark.slow
async def test_nothing_is_left_behind(town):
    town.cfg.update(gw_bodies=Drop(), judge_states=Drop(), delay=0.03)
    n = dict(players=0, chats=0, hangups=0, refused=0, errors=0); me = psutil.Process()

    async def player(i):
        """Log in, start a game, open the live stream, chat with three islanders, hang up on one in five, leave for ever."""
        async with aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True), timeout=aiohttp.ClientTimeout(total=30)) as s:
            async def post(path, b):
                async with s.post(town.ui + "/w/api/" + path, json=b) as r:
                    await r.read(); n["refused"] += r.status == 429; n["errors"] += r.status >= 400 and r.status != 429
            await post("access", {"name": "Soak" + chr(97 + i % 26), "email": "", "key": town.owner_key, "gender": "male"})
            await post("game/new", {}); await post("game/start", {})
            live = await s.get(town.ui + "/w/api/stream"); await live.content.readany()
            for k in range(3):
                npc = random.choice(NPCS); await post("player/near", {"npc": npc}); await post("player/move", {"place": "library", "x": 1, "z": 1})
                async with s.post(town.ui + "/w/api/player/say", json={"npc": npc, "text": f"hello {i} {k} where is the boat key", "stream": True}) as r:
                    n["refused"] += r.status == 429; n["errors"] += r.status >= 500
                    if random.random() < .2: await r.content.readany(); n["hangups"] += 1; r.close()
                    else: await r.read(); n["chats"] += 1
            live.close(); n["players"] += 1

    async def load(seconds):
        end = time.time() + seconds
        async def one(k):
            i = k
            while time.time() < end: await player(i); i += CONC
        await asyncio.gather(*(one(k) for k in range(CONC)))

    async def measure():
        for _ in range(20):      # let closed connections and their handlers go
            gc.collect(); await asyncio.sleep(.25)
        return {"mb": me.memory_info().rss / 2**20, "fds": me.num_fds(), "tasks": len(asyncio.all_tasks())}

    await load(max(5, SECONDS * .15)); a = await measure()
    await load(SECONDS * .85); b = await measure()
    print(f"\nsoak {SECONDS:g} s: {n}\nafter warm-up {a}\nafter load    {b}")
    assert n["errors"] == 0 and n["chats"] > 20, n
    assert b["mb"] - a["mb"] < MAX_MB and b["fds"] - a["fds"] <= MAX_FDS and b["tasks"] - a["tasks"] <= MAX_TASKS
