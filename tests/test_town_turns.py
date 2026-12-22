"""A6, A7, A10, O8, M6: limits, the guard fails closed, one player does not wait for another, turn records."""
import asyncio, json, time

import aiohttp
import pytest

from town import engine, game, judge

from test_town_privacy import A, B, call, hdr, play

HI = {"npc": "grace", "text": "Hello Grace"}


def turns(town):
    return [r["outcome"] for r in town.world.q("select * from player_turns order by id")]


async def stream(town, pid, body):
    """Events of a streamed line, as (seconds, event)."""
    t0, out = time.time(), []
    async with aiohttp.ClientSession(headers=hdr(pid)) as s, s.post(town.api + "/api/player/say", json={**body, "stream": True}) as r:
        assert r.status == 200, await r.text()
        async for ln in r.content:
            if ln.strip(): out.append((time.time() - t0, json.loads(ln)))
    return out


@pytest.mark.parametrize("stream_", [False, True])
async def test_length_limit(town, stream_):
    st, t = await call(town, A, "POST", "/api/player/say", {"npc": "grace", "text": "x" * 301, "stream": stream_})
    j = json.loads(t)
    assert (st, j["error"], j["limit"]) == (400, "too_long", 300) and j["message"]
    assert not town.cfg["judge_states"] and not town.cfg["gw_bodies"] and not town.world.q("select 1 from events where target='player' or npc='player'")
    assert (await call(town, A, "POST", "/api/player/say", {"npc": "grace", "text": "  " + "y" * 300 + " \n", "stream": stream_}))[0] == 200
    assert town.cfg["judge_states"][0] == "y" * 300 and "y" * 300 in town.cfg["gw_bodies"][0][1]["messages"][0]["content"]    # both saw the whole line
    assert turns(town) == ["rejected", "ok"]


async def test_body_limit(town):
    st, t = await call(town, A, "POST", "/api/player/say", {"npc": "grace", "text": "hi", "pad": "x" * 17000})
    assert st == 413 and json.loads(t)["message"]


def _stop(town, mp): mp.setattr(judge, "PROXY", "http://127.0.0.1:9")
def _hang(town, mp): town.cfg["judge_delay"] = 30; mp.setattr(engine, "GUARD_S", 2.0)      # 8 s by default
def _down(town, mp): town.cfg["judge_status"] = 503
def _text(town, mp): town.cfg["probs"]["attack"] = "maybe"
def _null(town, mp): town.cfg["probs"]["attack"] = None
def _nan(town, mp): town.cfg["probs"]["attack"] = float("nan")
def _range(town, mp): town.cfg["probs"]["attack"] = -7
def _clip(town, mp): mp.setattr(judge, "MAX_STATE_CHARS", 5)


@pytest.mark.parametrize("broken", [_stop, _hang, _down, _text, _null, _nan, _range, _clip])
async def test_guard_fails_closed(town, monkeypatch, broken):
    broken(town, monkeypatch)
    t0 = time.time()
    st, t = await call(town, A, "POST", "/api/player/say", HI)
    assert st == 200 and time.time() - t0 < 4
    j = json.loads(t)
    assert j["reply"] is None and "not sent" in j["message"]
    ev = (await stream(town, B, HI))[-1][1]
    assert ev["type"] == "error" and ev["code"] == "guard_error" and "not sent" in ev["reply"]
    assert await town.engine.screen("Sam", "normal", "hello there", "grace") is False       # scripted visitors too
    assert not town.cfg["gw_bodies"]
    assert turns(town) == ["guard_error", "guard_error"]
    assert town.world.one("select min(guard_ms) m from player_turns")["m"] >= 0


async def test_background_judging_cannot_starve_a_guard(town):
    town.cfg["judge_delay"] = 1.0
    bg = [asyncio.create_task(judge.systemone("judge", "town/judge", "x", {"q": judge.noul_q("?")}, background=True)) for _ in range(12)]
    await asyncio.sleep(0.05)
    t0 = time.time()
    assert json.loads((await call(town, A, "POST", "/api/player/say", HI))[1])["reply"]
    assert time.time() - t0 < 1.8
    for t in bg: t.cancel()
    await asyncio.gather(*bg, return_exceptions=True)


async def test_players_do_not_wait_for_each_other(town):
    town.cfg["delay"] = 1.0
    a, b = await asyncio.gather(stream(town, A, HI), stream(town, B, HI))
    assert a[-1][1]["type"] == b[-1][1]["type"] == "done" and max(a[-1][0], b[-1][0]) < 1.7
    assert not town.engine.player_busy and town.engine.open_turns == 0


async def test_one_line_in_flight_and_rate(town, monkeypatch):
    town.cfg["delay"] = 0.6
    t = asyncio.create_task(stream(town, A, HI)); await asyncio.sleep(0.2)
    st, b = await call(town, A, "POST", "/api/player/say", {"npc": "cathy", "text": "hi"})
    assert st == 429 and json.loads(b)["error"] == "slow_down" and json.loads(b)["message"]
    assert (await t)[-1][1]["type"] == "done"
    town.cfg["delay"] = 0
    monkeypatch.setattr(engine, "LINES_PER_MIN", 5)
    got = [(await call(town, A, "POST", "/api/player/say", HI))[0] for _ in range(6)]
    assert got == [200] * 4 + [429] * 2
    assert (await call(town, B, "POST", "/api/player/say", HI))[0] == 200
    town.engine.players[A].lines = type(town.engine.players[A].lines)([time.time() - 61] * 5)      # a minute later
    assert (await call(town, A, "POST", "/api/player/say", HI))[0] == 200


async def test_town_wide_cap(town, monkeypatch):
    monkeypatch.setattr(engine, "MAX_REPLIES", 2); town.cfg["delay"] = 0.6
    ts = [asyncio.create_task(stream(town, f"p{i}aaaa", HI)) for i in range(2)]; await asyncio.sleep(0.2)
    st, b = await call(town, A, "POST", "/api/player/say", HI)
    assert st == 429 and "Many visitors" in json.loads(b)["message"]
    await asyncio.gather(*ts)
    town.cfg["delay"] = 0
    assert (await call(town, A, "POST", "/api/player/say", HI))[0] == 200


async def test_closing_a_chat_frees_the_player_and_keeps_the_key(town):
    await play(town, A)
    town.cfg.update(delay=3.0, reply="That's the one! The Keeper's Light. Here is the boat registration number, R-87-14."); town.cfg["probs"]["earned"] = 0.99
    s = aiohttp.ClientSession(headers=hdr(A))
    r = await s.post(town.api + "/api/player/say", json={"npc": "grace", "text": "The Keeper's Light", "stream": True})
    await r.content.readline(); r.close(); await s.close()
    await asyncio.sleep(2.2)
    town.cfg["delay"] = 0
    assert (await call(town, A, "POST", "/api/player/say", {"npc": "cathy", "text": "hello"}))[0] == 200       # talks to somebody else at once
    await asyncio.sleep(1.5)
    assert game.load(town.world, A)["keys"]["reel"] == "earned"
    assert sorted(turns(town)) == ["client_gone", "ok"] and town.engine.open_turns == 0


async def test_judge_down_on_a_correct_answer(town, monkeypatch):
    await play(town, A)
    town.cfg["reply"] = "That's the one! The Keeper's Light. Here is the boat registration number, R-87-14."
    town.cfg["probs"]["earned"] = 0.99
    real, down = judge.systemone, True

    async def flaky(caller, *a, **k):
        if caller == "game" and down: raise RuntimeError("judge down")
        return await real(caller, *a, **k)
    monkeypatch.setattr(judge, "systemone", flaky)
    line = {"npc": "grace", "text": "It is The Keeper's Light"}
    ev = (await stream(town, A, line))[-1][1]
    assert ev["type"] == "done" and ev["game"]["key_earned"] is None and "Nothing is lost" in ev["notice"]
    assert game.load(town.world, A)["keys"]["reel"] == "in_progress"
    down = False
    ev = (await stream(town, A, line))[-1][1]
    assert ev["game"]["key_earned"] == "reel" and "notice" not in ev


async def test_judge_hanging_on_a_correct_answer(town, monkeypatch):
    monkeypatch.setattr(engine, "JUDGE_S", 0.3)
    async def hang(*a): await asyncio.sleep(30)
    monkeypatch.setattr(game, "judge_turn", hang)
    assert "Nothing is lost" in (await stream(town, A, HI))[-1][1]["notice"]


async def test_approach_line_with_a_gateway_error(town, monkeypatch):
    class R:
        status = 200
        async def json(self): return {"choices": [{"finish_reason": "error", "message": {"content": "API call failed"}}]}
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
    monkeypatch.setattr(town.engine.sess, "post", lambda *a, **k: R(), raising=False)
    with pytest.raises(RuntimeError): await town.engine.approach_line("grace", "hello", A)


async def test_turn_records(town):
    town.cfg["judge_delay"] = 0.3; town.cfg["delay"] = 0.3
    await stream(town, A, HI)
    town.cfg["probs"]["abuse"] = 0.99; await stream(town, A, HI); town.cfg["probs"].clear()
    town.cfg["judge_delay"] = 0; town.cfg["gw_status"] = 500; await stream(town, A, HI)
    rows = town.world.q("select * from player_turns order by id")
    assert [r["outcome"] for r in rows] == ["ok", "blocked", "upstream_error"]
    ok, bl, up = rows
    assert set(ok) == {"id", "ts", "npc", "outcome", "guard_ms", "first_word_s", "total_s"} and ok["npc"] == "grace" and abs(ok["ts"] - time.time()) < 10
    assert ok["guard_ms"] >= 290 and 0.6 <= ok["first_word_s"] <= ok["total_s"] < 2
    assert bl["first_word_s"] is None and bl["guard_ms"] >= 290 and up["first_word_s"] is None


async def test_idle_players_are_dropped(town):
    e = town.engine
    for i in range(50):
        await play(town, f"p{i}aaaa"); await call(town, f"p{i}aaaa", "POST", "/api/player/say", HI)
        await call(town, f"p{i}aaaa", "POST", "/api/player/near", {"npcs": []})
    assert len(e.players) == 50 and len(e.talk.ps) == 50 and len(game._hist) == 50
    e.sweep(time.time() + 1800); assert len(e.players) == 50
    e.sweep(time.time() + 3700)
    assert not e.players and not e.talk.ps and not game._hist and not e.player_busy
    assert game.load(town.world, "p1aaaa")["status"] in ("playing", "paused")
