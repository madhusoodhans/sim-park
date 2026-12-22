"""G1 idle pause, G2 downtime, G4 day length and the leaderboard."""
import json, os, sys, types

import pytest

from town import engine, game

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))


@pytest.fixture
def clock(monkeypatch):
    """Move the game's wall clock forward without sleeping."""
    import time as real
    off = [0.0]
    monkeypatch.setattr(game, "time", types.SimpleNamespace(time=lambda: real.time() + off[0], strftime=real.strftime, localtime=real.localtime))
    return lambda s: off.__setitem__(0, off[0] + s)


async def post(s, town, path, body=None):
    async with s.post(town.ui + "/w/api/" + path, json=body or {}) as r:
        return await r.json()


async def view(s, town):
    async with s.get(town.ui + "/w/api/game") as r:
        return await r.json()


async def playing(town, name="Ana"):
    s = await town.login(name)
    await post(s, town, "game/new", {"difficulty": "easy"})
    assert (await post(s, town, "game/start"))["status"] == "playing"
    return s


@pytest.mark.parametrize("first", ["game", "inbox", "move"])
async def test_closed_tab_costs_no_days(town, clock, first):
    s = await playing(town)
    clock(20); await view(s, town)
    clock(3600)                       # tab closed for an hour; the first request back may be any of the polls
    if first == "inbox":
        async with s.get(town.ui + "/w/api/player/inbox?since=0") as r: await r.read()
    elif first == "move":
        await post(s, town, "player/move", {"place": None, "x": 0, "z": 0})
    g = await view(s, town)
    assert (g["status"], g["resets"]) == ("paused", 0)
    assert g["elapsed_s"] == pytest.approx(20, abs=2)
    g = await post(s, town, "game/resume")
    clock(5)
    g = await view(s, town)
    assert g["status"] == "playing" and g["elapsed_s"] == pytest.approx(25, abs=2)


async def test_standing_still_is_not_idle(town, clock):
    s = await playing(town)
    for _ in range(5):                # the browser polls while the player reads or waits for a slow reply
        clock(60); g = await view(s, town)
    assert (g["status"], g["resets"]) == ("playing", 1)


async def test_background_read_of_an_absent_player_pauses(town, clock):
    s = await playing(town)
    clock(20); g = await view(s, town)
    clock(3600)
    assert game.get(town.world, town.world.one("select player from game order by updated desc")["player"])["status"] == "paused"
    g = await view(s, town)
    assert (g["status"], g["resets"]) == ("paused", 0) and g["elapsed_s"] == pytest.approx(20, abs=2)


def restart(town):
    """A new engine process on the same database: nothing in memory survives, and nothing was flushed (a crash)."""
    for d in (getattr(game, n, {}) for n in ("_seen", "_gap", "_stored", "_live", "_hist")):
        d.clear()
    engine.Engine()


@pytest.mark.parametrize("down", [30, 1800])
async def test_downtime_is_not_play_time(town, clock, down):
    s = await playing(town)
    for _ in range(4):
        clock(15); await view(s, town)
    clock(down)
    restart(town)
    g = await view(s, town)
    assert (g["status"], g["resets"]) == ("paused", 0)
    assert g["elapsed_s"] == pytest.approx(60, abs=12)     # at most one heartbeat short of what was played


async def test_heartbeat_is_coarse(town, clock):
    s = await playing(town)
    await view(s, town)
    one = lambda: town.world.one("select seen from game")["seen"]
    first = one()
    for _ in range(5):
        clock(1); await view(s, town)
    assert one() == first
    clock(10); await view(s, town)
    assert one() > first + 9


def test_old_database_is_upgraded_in_place(tmp_path, clock):
    import time
    from town import world
    w = world.World(str(tmp_path / "old.db"))
    w.x("create table game(player text primary key, state text, updated real)")     # commit 3a35fb1
    now = time.time()
    st = {"status": "playing", "resets": 2, "acc": 10.0, "run_ts": now - 7200, "loop_seconds": 300.0, "play_prior": 600.0,
          "keys": {}, "events": [], "next_ev": 1, "flags": {}, "ending": None}
    w.x("insert into game values(?,?,?)", ("old", json.dumps(st), now - 7200 + 50))
    game.boot(w); game.boot(w)                                                      # safe to run twice
    got = game.get(w, "old")
    assert (got["status"], got["resets"], got.get("gid", "")) == ("paused", 2, "")
    assert got["acc"] == pytest.approx(60, abs=1)


@pytest.mark.parametrize("value", [1e12, "inf", "nan", 5, "x", [1]])
async def test_client_cannot_set_the_day_length(town, value):
    s = await town.login("Ana")
    g = await post(s, town, "game/new", {"difficulty": "easy", "loop_seconds": value})
    assert g["loop_seconds"] == game.DEFAULT_LOOP
    assert (await view(s, town))["loop_seconds"] == game.DEFAULT_LOOP


async def test_test_flag_allows_a_short_day(town, monkeypatch):
    monkeypatch.setenv("ESCAPE_TEST_LOOP", "1")
    s = await town.login("Ana")
    assert (await post(s, town, "game/new", {"loop_seconds": 6}))["loop_seconds"] == 6
    assert (await view(s, town))["loop_seconds"] == 6


@pytest.mark.parametrize("chosen", [1e12, float("inf"), float("nan")])
async def test_a_save_with_a_chosen_day_length_counts_its_real_time(town, clock, chosen):
    s = await playing(town)
    g = await view(s, town)
    st = game.load(town.world, town.world.one("select player from game order by updated desc")["player"])
    st.update(loop_seconds=chosen, acc=3 * game.DEFAULT_LOOP + 30)
    game.save(town.world, town.world.one("select player from game order by updated desc")["player"], st)
    g = await view(s, town)
    assert g["loop_seconds"] == game.DEFAULT_LOOP and g["resets"] == 3


async def test_odd_client_fields_are_refused(town):
    s = await playing(town)
    for path, body in (("game/new", {"name": 5}), ("game/tutorial", {"step": 1e999}), ("game/new", {"difficulty": "hard"})):
        async with s.post(town.ui + "/w/api/" + path, data=json.dumps(body), headers={"Content-Type": "application/json"}) as r:
            assert r.status == 400 or (r.status == 200 and (await r.json())["ok"] is False), (path, body)      # 400: the web server already refused it


def test_count_impossible_scores(tmp_path, capsys):
    from town import world
    import count_impossible_scores as c
    path = str(tmp_path / "lb.db")
    w = world.World(path)
    assert c.count(path) == {"entries": 0, "impossible": 0, "zero_hours": 0}
    game.record_score(w, "p1", "Cheat", "male", 0, 36000)      # 0 h after ten real hours
    game.record_score(w, "p2", "Honest", "male", 20, 500)
    game.record_score(w, "p3", "Quick", "male", 0, 5)
    assert c.count(path) == {"entries": 3, "impossible": 1, "zero_hours": 2}
    assert w.one("select count(*) n from leaderboard")["n"] == 3
