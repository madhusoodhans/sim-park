"""F5: the browser never receives the text, hint or note of a clue this player has not found, and decoys do not show."""
import json

from town import content, game


def secrets_of(c):
    return [json.dumps(c[k])[1:-1] for k in ("text", "solution_hint", "note") if c.get(k)]


def all_clues():
    e = content.escape()
    return e["clues"] + e["decoys"]


async def bodies(s, town):
    out = []
    for p in ("/w/api/game", "/w/api/game/content", "/w/api/game/leaderboard", "/w/api/access/me"):
        async with s.get(town.ui + p) as r:
            out.append(await r.text())
    return out


async def post(s, town, path, body=None):
    async with s.post(town.ui + path, json=body or {}) as r:
        return await r.json()


async def test_unfound_clues_are_not_sent(town):
    s = await town.login("Ana")
    seen = await bodies(s, town)                                   # title screen
    for p in ("new", "start"):
        seen.append(json.dumps(await post(s, town, "/w/api/game/" + p)))
    seen += await bodies(s, town)
    blob = "\n".join(seen)
    assert [x for c in all_clues() for x in secrets_of(c) if x in blob] == []
    assert [c["id"] for c in all_clues() if c["id"] in blob] == []   # no id says which is a decoy
    g = json.loads((await bodies(s, town))[0])
    assert len(g["clues_all"]) == len(content.escape()["clues"]) + game.N_DECOYS
    assert {tuple(sorted(c)) for c in g["clues_all"]} == {("at", "found", "id", "kind", "offset", "place", "text", "title")}
    assert {c["text"] for c in g["clues_all"]} == {""}
    assert [k["clue_total"] for k in g["keys"]] == [sum(c["key"] == k["id"] for c in content.escape()["clues"]) for k in g["keys"]]
    assert all(k["clues"] == [] for k in g["keys"])


async def test_found_clue_is_sent_once_read(town):
    s = await town.login("Ana")
    await post(s, town, "/w/api/game/new"); g = await post(s, town, "/w/api/game/start")
    one = next(c for c in g["clues_all"] if c["title"] == "Library shelf list")
    assert (await post(s, town, "/w/api/game/clue", {"id": "board_library"}))["ok"] is False   # content ids are not accepted
    r = await post(s, town, "/w/api/game/clue", {"id": one["id"]})
    real = next(c for c in content.escape()["clues"] if c["id"] == "board_library")
    assert r["ok"] and r["clue"]["text"] == real["text"] and r["clue"]["id"] == one["id"]
    assert r["game"]["clues_seen"] == [one["id"]]
    got = {c["id"]: c for c in r["game"]["clues_all"]}
    assert got[one["id"]]["found"] and got[one["id"]]["solution_hint"] == real["solution_hint"]
    assert [c["id"] for c in got.values() if c["text"]] == [one["id"]]
    assert r["game"]["keys"][0]["clues"] == [one["id"]]


async def test_old_save_keeps_its_read_clues(town):
    s = await town.login("Ana")
    await post(s, town, "/w/api/game/new")
    pid = town.world.one("select player from game")["player"]
    st = game.load(town.world, pid); st["flags"]["clues"] = ["note_library"]; game.save(town.world, pid, st)   # as commit 3a35fb1 stored it
    g = json.loads((await bodies(s, town))[0])
    found = [c for c in g["clues_all"] if c["found"]]
    assert [c["title"] for c in found] == ["Note dropped on the east beach"] and g["clues_seen"] == [found[0]["id"]]


async def test_ids_differ_between_players(town):
    a, b = await town.login("Ana"), await town.login("Bo")
    ga, gb = await post(a, town, "/w/api/game/new"), await post(b, town, "/w/api/game/new")
    assert not {c["id"] for c in ga["clues_all"]} & {c["id"] for c in gb["clues_all"]}
