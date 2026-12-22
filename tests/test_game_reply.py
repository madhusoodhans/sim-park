"""G3 the line counts against the game it was sent in, G5 errors inside a reply stream, G6 a new game starts with strangers."""
import asyncio, json

import pytest

from town import engine, game

HOLDER = game.key_defs()[0]["holder"]
KEY = game.key_defs()[0]
RIGHT = "It is The Keeper's Light, the lighthouse book about the keeper."
HANDS = "Oh wonderful, here you go: " + " ".join(KEY["tokens"][:1]) + ", take it with my thanks."


async def playing(town, name="Ana"):
    s = await town.login(name)
    g = await act(s, town, "new")
    assert (await act(s, town, "start"))["status"] == "playing"
    town.cfg["reply"] = HANDS
    town.cfg["probs"]["earned"] = 0.99
    return s, town.world.one("select player from game order by updated desc")["player"]


async def act(s, town, path):
    async with s.post(town.ui + "/w/api/game/" + path, json={}) as r:
        return await r.json()


async def say(s, town, npc=HOLDER, text=RIGHT):
    async with s.post(town.ui + "/w/api/player/say", json={"npc": npc, "text": text}) as r:
        return await r.json()


async def in_flight(town, s, **kw):
    """Send the right answer and return once the villager is composing the reply."""
    town.cfg["delay"] = 0.5
    n = len(town.cfg["gw_bodies"])
    task = asyncio.create_task(say(s, town, **kw))
    while len(town.cfg["gw_bodies"]) == n:
        await asyncio.sleep(0.01)
    return task


def earned(town, player):
    st = game.load(town.world, player)
    return st["keys"][KEY["id"]], [e["kind"] for e in st["events"]].count("key_earned")


async def test_control_right_answer_earns_the_key(town):
    s, p = await playing(town)
    assert (await say(s, town))["game"]["key_earned"] == KEY["id"]


@pytest.mark.parametrize("what", ["pause", "quit", "restart_loop"])
async def test_key_survives_what_happens_during_the_reply(town, what):
    s, p = await playing(town)
    task = await in_flight(town, s)
    await act(s, town, what)
    assert (await task)["game"]["key_earned"] == KEY["id"]
    assert earned(town, p) == ("earned", 1)


async def test_sunset_during_the_reply_keeps_the_key_and_forgets_the_rest(town):
    s, p = await playing(town)
    task = await in_flight(town, s)
    st = game.load(town.world, p); st["acc"] = st["loop_seconds"] + 1; game.save(town.world, p, st)
    assert (await task)["game"]["key_earned"] == KEY["id"]
    assert earned(town, p) == ("earned", 1) and game.load(town.world, p)["resets"] == 1
    assert not game._hist.get((p, HOLDER))


async def test_new_game_during_the_reply_gets_nothing(town):
    s, p = await playing(town)
    task = await in_flight(town, s)
    await act(s, town, "new"); await act(s, town, "start")
    assert (await task)["game"]["key_earned"] is None
    assert earned(town, p)[0] == "locked" and not game._hist.get((p, HOLDER))


async def test_new_game_while_the_judge_thinks_gets_nothing(town):
    s, p = await playing(town)
    town.cfg["judge_delay"] = 0.5
    task = asyncio.create_task(say(s, town))
    while not any("Conversation between" in x for x in town.cfg["judge_states"]):
        await asyncio.sleep(0.01)
    await act(s, town, "new"); await act(s, town, "start")
    assert (await task)["game"]["key_earned"] is None
    assert earned(town, p) == ("locked", 0)


async def test_line_sent_while_paused_does_not_count(town):
    s, p = await playing(town)
    await act(s, town, "pause")
    assert (await say(s, town))["game"]["key_earned"] is None


async def test_pause_before_the_villager_starts_still_counts(town):
    s, p = await playing(town)
    town.cfg["judge_delay"] = 0.4                  # the guard is slow: the player switches window before the turn begins
    task = asyncio.create_task(say(s, town))
    while not town.cfg["judge_states"]:
        await asyncio.sleep(0.01)
    await act(s, town, "pause")
    assert (await task)["game"]["key_earned"] == KEY["id"]
    assert KEY["holder_line"] in town.cfg["gw_bodies"][-1][1]["messages"][0]["content"]


async def test_two_replies_at_once_earn_one_key(town):
    s, p = await playing(town)
    at = game.line_sent(town.world, p, HOLDER)
    town.cfg["judge_delay"] = 0.2
    args = (town.world, p, HOLDER, RIGHT, HANDS, "Grace", at)
    out = await asyncio.gather(game.judge_turn(*args), game.judge_turn(*args))
    assert sorted(str(o[0]) for o in out) == sorted([KEY["id"], "None"])
    assert earned(town, p) == ("earned", 1)


# ------------------------------------------------------------ G5
def data(o):
    return "data: " + (o if isinstance(o, str) else json.dumps(o)) + "\n\n"


def text(t):
    return data({"choices": [{"delta": {"content": t}}]})


LONG = "Well now, I have heard that one before. The harbour clock was slow again this morning, you know. "
BROKEN = [data({"error": {"message": "upstream 500"}}),
          "event: error\n" + data({"message": "boom"}),
          "event: error\n" + data("plain words"),
          data({"choices": [{"delta": {}, "finish_reason": "error"}], "error": {"message": "agent died"}}),
          data({"choices": [{"delta": {}, "finish_reason": "error"}]}),
          "", data({"choices": [{"delta": {}, "finish_reason": "stop"}]}), text("   ")]


async def stream(s, town):
    async with s.post(town.ui + "/w/api/player/say", json={"npc": HOLDER, "text": RIGHT, "stream": True}) as r:
        return [json.loads(x) for x in (await r.text()).splitlines() if x]


@pytest.fixture
def no_wait(monkeypatch):
    """The retry's 2 s pause, skipped."""
    real = asyncio.sleep

    async def sleep(s, *a):
        await real(0 if s == 2 else s, *a)
    monkeypatch.setattr(engine.asyncio, "sleep", sleep)


@pytest.mark.parametrize("before", ["", "Hm. ", LONG])
@pytest.mark.parametrize("bad", BROKEN)
async def test_failed_reply_stream_is_an_error_not_a_reply(town, no_wait, bad, before):
    if before and bad in ("", text("   "), data({"choices": [{"delta": {}, "finish_reason": "stop"}]})):
        pytest.skip("a stream that ends normally after text is a reply")
    s, p = await playing(town)
    town.cfg["sse"] = (text(before) if before else "") + bad + data("[DONE]")
    ev = await stream(s, town)
    assert ev[-1]["type"] == "error" and "didn't catch that" in ev[-1]["reply"], ev
    assert not any(e["type"] == "done" for e in ev)
    shown = "".join(e.get("text", "") for e in ev if e["type"] == "token")
    assert shown == (LONG if before == LONG else "")
    assert len(town.cfg["gw_bodies"]) == (1 if before == LONG else 2)     # the normal retry, unless text is already on screen
    assert earned(town, p)[1] == 0
    out = await say(s, town)                                              # the non-streaming form reports it too
    assert out["reply"] is None and "didn't catch that" in out["error"]


async def test_cut_off_reply_is_still_a_reply(town):
    s, p = await playing(town)
    town.cfg["sse"] = text(LONG) + data({"choices": [{"delta": {}, "finish_reason": "length"}], "error": {"message": "truncated"}}) + data("[DONE]")
    assert (await say(s, town))["reply"].strip() == LONG.strip()


async def test_a_line_sent_with_say_is_the_reply(town):
    s, p = await playing(town)
    town.cfg["sse"] = data("[DONE]")
    town.cfg["delay"] = 0.3
    task = asyncio.create_task(say(s, town))
    while not town.cfg["gw_bodies"]:
        await asyncio.sleep(0.01)
    town.world.send("player", HOLDER, "Grace", "Hello from the say tool.", "say", player=p)
    assert (await task)["reply"] == "Hello from the say tool."


# ------------------------------------------------------------ G6
async def test_new_game_gets_a_new_session(town):
    s, p = await playing(town)
    sids = []
    for _ in range(2):
        await say(s, town, text="Good morning!")
        await say(s, town, text="Good morning again!")
        sids.append({x[0] for x in town.cfg["gw_bodies"][-2:]})
        await act(s, town, "new"); await act(s, town, "start")
    assert len(sids[0]) == len(sids[1]) == 1 and sids[0] != sids[1]
    assert all(f"-u{p}-" in x for ids in sids for x in ids)


async def test_old_save_keeps_its_session_name(town):
    s, p = await playing(town)
    st = game.load(town.world, p); del st["gid"]; game.save(town.world, p, st)
    assert town.engine.visitor_sid(HOLDER, p).endswith(f"-u{p}-g0")
    assert (await say(s, town))["game"]["key_earned"] == KEY["id"]
