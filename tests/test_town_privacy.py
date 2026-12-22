"""A1, A11: nothing one player types or is told reaches another player, or a prompt that shapes what others see."""
import asyncio, json, re, sqlite3

import aiohttp
import pytest

from town import api, content, director, story, world

A, B = "alicepid0001", "mallorypid02"
MARK = "zebrapin9999"


def hdr(pid, role="player"):
    return {"X-Player": pid, "X-Role": role}


async def call(town, pid, method, path, body=None, role="player"):
    async with aiohttp.ClientSession(headers=hdr(pid, role)) as s, s.request(method, town.api + path, json=body) as r:
        return r.status, await r.text()


async def play(town, *pids):
    for p in pids:
        assert (await call(town, p, "POST", "/api/game/new", {}))[0] == 200
        assert (await call(town, p, "POST", "/api/game/start"))[0] == 200


async def listen(town, pid, out, role="player"):
    async with aiohttp.ClientSession(headers=hdr(pid, role)) as s, s.get(town.api + "/api/stream") as r:
        async for ln in r.content:
            out.append(ln.decode())


async def test_two_players(town, monkeypatch):
    from town import mcp_server
    monkeypatch.setattr(mcp_server, "W", town.world)
    e, w = town.engine, town.world
    await play(town, A, B)
    b_stream, a_stream, o_stream = [], [], []
    tasks = [asyncio.create_task(listen(town, *x)) for x in ((B, b_stream), (A, a_stream), ("owner", o_stream, "owner"))]
    samp = asyncio.create_task(e.sampler(rate=1.0))
    await asyncio.sleep(0.3)
    for p in (A, B):
        await call(town, p, "POST", "/api/player/move", {"place": "library", "x": 1, "z": 2})
    town.cfg["reply"] = f"Ah, {MARK}! Here is the number R-87-14, take it dear."
    st, t = await call(town, A, "POST", "/api/player/say", {"npc": "grace", "text": f"It is the keeper's light, {MARK}"})
    assert st == 200 and MARK in t and A not in t
    st, t = await call(town, A, "POST", "/api/player/say", {"npc": "grace", "text": f"and {MARK} again", "stream": True})
    assert st == 200 and MARK in t and A not in t
    town.cfg["probs"]["attack"] = 0.99
    await call(town, A, "POST", "/api/player/say", {"npc": "cathy", "text": f"blocked {MARK}"})
    town.cfg["probs"].clear()
    town.cfg["gw_status"] = 500                                    # an upstream error may quote the prompt
    await call(town, A, "POST", "/api/player/say", {"npc": "cathy", "text": f"error {MARK}"})
    town.cfg["gw_status"] = 200
    mcp_server.CALLER.set("grace"); mcp_server.VISITOR.set(True)       # what the model looks up in a player's chat is the player's words
    mcp_server.read_book("lore", MARK); mcp_server.read_ledger(MARK)
    mcp_server.VISITOR.set(False)
    await call(town, A, "POST", "/api/mystery/start", {})
    e.talk.ps[A]["last_scene"] = 0
    await e.talk._approach_job(A, "richard", "helper", None)
    town.cfg["reply"] = "Good day to you, a fine morning for a walk on the beach."
    before = len(town.cfg["gw_bodies"])

    # everything player B can open
    npc_paths = ["/api/npc/grace", "/api/npc/cathy", "/api/npc/richard", "/api/npc/grace/mind"]
    gets = {r.path for r in api.start_routes(e) if r.method == "GET" and "{" not in r.path and r.path != "/api/stream"}
    assert {"/api/events", "/api/checks", "/api/threads", "/api/player", "/api/player/inbox"} <= gets
    for p in sorted(gets) + npc_paths + ["/api/events?desc=1&limit=500", "/api/events?npc=grace", "/api/events?kind=say", "/api/events?kind=guard", "/api/player/inbox?since=0"]:
        st, t = await call(town, B, "GET", p)
        assert MARK not in t and A not in t and B not in t, p
        assert st == (403 if re.search("checks|threads|mind", p) else 200), (p, st)
    for p, b in (("/api/player/say", {"npc": "grace", "text": "Hello Grace"}), ("/api/player/say", {"npc": "grace", "text": "Hi", "stream": True}),
                 ("/api/player/near", {"npcs": [{"id": "grace", "d": 5}, {"id": "richard", "d": 9}]}), ("/api/player/talk", {"npc": "grace"}), ("/api/mystery/abandon", None)):
        st, t = await call(town, B, "POST", p, b)
        assert st == 200 and MARK not in t and A not in t and B not in t, (p, t)
    # everybody else's prompts: the NPC's own loop, its recap, the director, the judge of public lines, B's chats
    text, _ = e.perceive("grace")
    others = [text, e.recap("grace"), e.recap("cathy"), story.summary(w, 200), json.dumps(story.list_threads(w, 100))]
    await e.turn("director", story.summary(w))
    await asyncio.sleep(2.5)
    others += [json.dumps(b) for sid, b in town.cfg["gw_bodies"][before:] if A not in (sid or "")]
    others += [str(s) for s in town.cfg["judge_states"] if not str(s).startswith(("It is", "and ", "blocked", "error", "Conversation"))]
    assert len(others) > 6 and not [o for o in others if MARK in o or A in o]
    samp.cancel()
    for t in tasks: t.cancel()
    await asyncio.gather(samp, *tasks, return_exceptions=True)
    assert "event: event" in "".join(b_stream)
    assert MARK not in "".join(b_stream) and A not in "".join(b_stream) and B not in "".join(b_stream) and "event: check" not in "".join(b_stream)
    own = [json.loads(x[6:]) for x in a_stream if x.startswith("data:") and MARK in x]
    assert own and all(x["mine"] is True and "player" not in x for x in own)      # A sees their own
    assert MARK in "".join(o_stream) and A not in "".join(o_stream)               # the owner sees everything, without ids


async def test_owner_and_local_tools_see_everything(town):
    await play(town, A)
    await call(town, A, "POST", "/api/player/say", {"npc": "grace", "text": MARK})
    st, t = await call(town, "boss", "GET", "/api/events", role="owner")
    assert st == 200 and MARK in t and A not in t
    assert (await call(town, "boss", "GET", "/api/checks", role="owner"))[0] == 200
    async with aiohttp.ClientSession() as s, s.get(town.api + "/api/events") as r:
        assert MARK in await r.text()


@pytest.mark.parametrize("path", ["control", "run/start", "run/end", "director/event", "keepers/check"])
async def test_owner_only_routes(town, path):
    assert (await call(town, A, "POST", "/api/" + path, {}))[0] == 403


async def test_presence_and_greetings_per_player(town, monkeypatch):
    from town import mcp_server
    monkeypatch.setattr(mcp_server, "W", town.world)
    e, w = town.engine, town.world
    w.set_state("grace", place="library", active=1)
    await call(town, A, "POST", "/api/player/move", {"place": "library", "x": 1, "z": 2})
    await call(town, B, "POST", "/api/player/move", {"place": "bank", "x": 9, "z": 9})
    assert json.loads((await call(town, B, "GET", "/api/player"))[1])["place"] == "bank"
    assert json.loads((await call(town, A, "GET", "/api/player"))[1])["x"] == 1
    assert "A visitor is standing here" in e.perceive("grace")[0]
    assert "A visitor is standing here" not in e.perceive("grace")[0]       # once per arrival
    mcp_server.CALLER.set("grace")
    assert mcp_server.say("player", "Welcome to the library!") == "Said."
    assert "Welcome" in (await call(town, A, "GET", "/api/player/inbox"))[1]
    assert (await call(town, B, "GET", "/api/player/inbox"))[1] == "[]"
    await call(town, B, "POST", "/api/player/move", {"place": "library", "x": 1, "z": 2})
    assert "A visitor is standing here" in e.perceive("grace")[0]            # the second player's arrival counts too
    mcp_server.say("player", "Good day, stranger.")
    assert "stranger" in (await call(town, B, "GET", "/api/player/inbox"))[1]
    assert "stranger" not in (await call(town, A, "GET", "/api/player/inbox"))[1]      # already greeted
    # an open chat of one player holds the NPC, whatever the other does
    await call(town, A, "POST", "/api/player/talk", {"npc": "cathy"})
    await call(town, B, "POST", "/api/player/talk", {"npc": None})
    mcp_server.CALLER.set("cathy")
    here = w.state("cathy")["place"]
    assert "A visitor is talking" in mcp_server.move_to(next(p for p in content.places() if p != here))


async def test_mystery_per_player(town):
    e = town.engine
    sid = e.visitor_sid("grace", A)
    st, t = await call(town, B, "POST", "/api/mystery/start", {})
    assert st == 200
    assert json.loads((await call(town, B, "GET", "/api/mystery"))[1])["active"] is True
    assert json.loads((await call(town, A, "GET", "/api/mystery"))[1])["active"] is False
    assert e.visitor_sid("grace", A) == sid                                  # A's conversations go on


OLD = """
create table events(id integer primary key, ts real, day int, hour real, kind text, npc text, target text, place text, text text, data_json text);
create table npc_state(npc text primary key, active int, place text, activity text, mood text, money real, updated_ts real);
create table checks(id integer primary key, ts real, npc text, kind text, passed int, score real, detail_json text, n_active int);
create table runs(id integer primary key, started_ts real, ended_ts real, n_active int, seed int, note text);
create table control(k text primary key, v text);
create table inbox(id integer primary key, ts real, to_id text, from_id text, from_name text, text text, kind text, read int default 0);
create table inventory(npc text, item text, qty real, primary key(npc, item));
create table relationships(a text, b text, score real, note text, primary key(a, b));
create table threads(id integer primary key, ts real, last_ts real, title text, status text, npcs text, summary text);
create table tasks(id integer primary key, ts real, npc text, task_id text, skill text, prompt text, status text, answer text, graded_ts real, run_id int, game_deadline real);
create table visitors(id integer primary key, ts real, vid text, name text, kind text, place text, target text, state text, line_idx int);
create index ev_ts on events(id);
create index inbox_to on inbox(to_id, read);
create index tasks_npc on tasks(npc, status);
"""


def old_db(path):
    """A database as commit 3a35fb1 made it, with rows that quote a player."""
    db = sqlite3.connect(path)
    db.executescript(OLD)
    ev = [("say", "player", "grace", MARK, None), ("say", "grace", "player", MARK, None), ("guard", "grace", "player", f"passed (normal) {MARK}", '{"player": true}'),
          ("scene", "grace", None, MARK, json.dumps({"player": A})), ("approach", "grace", "player", MARK, json.dumps({"player": A})),
          ("system", "grace", None, f"read_book: lore: {MARK}", '{"tool": "read_book"}'), ("say", "grace", "cathy", "public gossip", None)]
    db.executemany("insert into events(ts,kind,npc,target,text,data_json) values(strftime('%s','now'),?,?,?,?,?)", ev)
    db.execute("insert into checks(ts,npc,kind,passed,detail_json) values(1e12,'grace','game_key',1,?)", (json.dumps({"player": A, "reply": MARK}),))
    db.execute("insert into inbox(ts,to_id,from_id,from_name,text,kind) values(1e12,'player','grace','Grace',?,'greet')", (MARK,))
    db.execute("insert into inbox(ts,to_id,from_id,from_name,text,kind) values(1e12,'grace','player','A visitor',?,'player')", (MARK,))
    db.execute("insert into control values('visitors_rate','NaN'),('hour_seconds','Infinity')")
    db.commit(); db.close()


async def test_old_database_hides_private_rows(town, tmp_path):
    p = str(tmp_path / "old.db"); old_db(p)
    w = world.World(p); world.World(p); w.init_npcs()                       # safe to run twice
    town.engine.w.db.close(); town.engine.w.__dict__.update(w.__dict__)      # the running API now reads the upgraded file
    for path in ("/api/events", "/api/events?desc=1&limit=500", "/api/npc/grace", "/api/player/inbox?since=0", "/api/player/inbox", "/api/world"):
        st, t = await call(town, B, "GET", path)
        assert st == 200 and MARK not in t and A not in t, path
        json.loads(t, parse_constant=lambda c: pytest.fail("NaN in " + path))
    assert "public gossip" in (await call(town, B, "GET", "/api/events"))[1]
    st, t = await call(town, "boss", "GET", "/api/events", role="owner")
    assert MARK in t and A not in t
    assert MARK not in town.engine.recap("grace") + story.summary(w) + town.engine.perceive("grace")[0]


async def test_mcp_address_of_player_chats(town):
    from town import mcp_server
    seen = []

    async def app(scope, receive, send):
        seen.append((scope["path"], mcp_server.CALLER.get(), mcp_server.VISITOR.get()))
    m = mcp_server.CallerMiddleware(app)
    for p in ("/mcp/grace/visitor", "/mcp/grace", "/mcp/grace/"):
        await m({"type": "http", "path": p}, None, None)
    assert seen == [("/mcp", "grace", True), ("/mcp", "grace", False), ("/mcp", "grace", False)]
