"""Work tasks are off by default (the villagers here cannot finish one), and a task left open by an older version still runs out."""
import asyncio, time


async def test_open_task_expires_without_new_ones(town):
    e, w = town.engine, town.world
    assert w.get("work_rate") == 0
    e.pools = {"ledger": ["x"], "code": ["x"], "lore": ["x"]}; e.active_ids = {e.order[0]}
    w.x("insert into tasks(ts,npc,task_id,skill,prompt,status,run_id,game_deadline) values(?,?,?,?,?,?,?,?)", (time.time(), e.order[0], "t1", "lore", "p", "open", 0, w.hours() - 1))
    t = asyncio.create_task(e.dispatcher())
    await asyncio.sleep(1.4); t.cancel()
    assert [r["status"] for r in w.q("select status from tasks")] == ["expired"]


async def test_guard_waits_for_a_slow_answer(town):
    """Four checks at once often take 3 to 6 s on the CPU guard: that is slow, not broken."""
    town.cfg["judge_delay"] = 3.5
    s = await town.login("Ana")
    async with s.post(town.ui + "/w/api/player/say", json={"npc": town.engine.order[0], "text": "Good morning!"}) as r:
        assert (await r.json())["reply"] == town.cfg["reply"]
