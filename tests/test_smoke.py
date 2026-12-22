"""The harness itself: a player can log in, start a game and talk to a villager."""


async def test_login_play_and_talk(town):
    s = await town.login("Ana")
    async with s.post(town.ui + "/w/api/game/new", json={"difficulty": "easy"}) as r:
        assert r.status == 200, await r.text()
    async with s.post(town.ui + "/w/api/game/start", json={}) as r:
        assert (await r.json())["status"] == "playing"
    npc = town.engine.order[0]
    async with s.post(town.ui + "/w/api/player/say", json={"npc": npc, "text": "Good morning!"}) as r:
        assert (await r.json())["reply"] == town.cfg["reply"]


async def test_no_key_no_api(town):
    import aiohttp
    async with aiohttp.ClientSession() as s, s.get(town.ui + "/w/api/world") as r:
        assert r.status == 401


async def test_world_tells_the_villager_limit(town):
    """The Settings slider and the Scale buttons read it. Without it they offered 16 and 32, which the server cuts to its own limit."""
    s = await town.login("Ana")
    async with s.get(town.ui + "/w/api/world") as r: assert (await r.json())["max_active"] == 8
