"""World state in SQLite (data/town.db, WAL). Shared by the MCP server, engine and API (separate processes)."""
import json, math, os, sqlite3, threading, time

from . import content, schema

ROOT = content.ROOT
DB = os.environ.get("TOWN_DB", os.path.join(ROOT, "data", "town.db"))
SCHEMA = """
create table if not exists events(id integer primary key, ts real, day int, hour real, kind text, npc text, target text, place text, text text, data_json text, player text);
create table if not exists npc_state(npc text primary key, active int, place text, activity text, mood text, money real, updated_ts real);
create table if not exists checks(id integer primary key, ts real, npc text, kind text, passed int, score real, detail_json text, n_active int, player text);
create table if not exists runs(id integer primary key, started_ts real, ended_ts real, n_active int, seed int, note text);
create table if not exists control(k text primary key, v text);
create table if not exists inbox(id integer primary key, ts real, to_id text, from_id text, from_name text, text text, kind text, read int default 0, player text);
create table if not exists inventory(npc text, item text, qty real, primary key(npc, item));
create table if not exists relationships(a text, b text, score real, note text, primary key(a, b));
create table if not exists threads(id integer primary key, ts real, last_ts real, title text, status text, npcs text, summary text);
create table if not exists tasks(id integer primary key, ts real, npc text, task_id text, skill text, prompt text, status text, answer text, graded_ts real, run_id int, game_deadline real);
create table if not exists visitors(id integer primary key, ts real, vid text, name text, kind text, place text, target text, state text, line_idx int);
create table if not exists presence(player text primary key, place text, x real, z real, since real, seen real, talking_to text, talk_ts real, mystery text, mystery_k int default 0);
create table if not exists player_turns(id integer primary key, ts real, npc text, outcome text, guard_ms real, first_word_s real, total_s real);
create index if not exists inbox_to on inbox(to_id, read);
create index if not exists tasks_npc on tasks(npc, status);
"""
# After the upgrade, because some need the new column. An index on (x) also holds the rowid, so it serves "where x=? order by id" too.
INDEXES = """
drop index if exists ev_ts;
create index if not exists ev_npc on events(npc);
create index if not exists ev_target on events(target);
create index if not exists ev_kind on events(kind);
create index if not exists ev_time on events(ts);
create index if not exists ck_kind on checks(kind, passed);
create index if not exists inbox_player on inbox(player);
create index if not exists vis_state on visitors(state);
create index if not exists vis_vid on visitors(vid);
create index if not exists threads_title on threads(title);
create index if not exists turns_ts on player_turns(ts);
create index if not exists presence_place on presence(place);
create index if not exists presence_talk on presence(talking_to);
"""
# Private rows (events, checks, inbox): `player` is the player they belong to, NULL = public. HIDDEN = private, but nobody's: only the owner sees it.
# It is not a valid player id (game.clean_player), so no player can own such a row.
HIDDEN = "?"
# What a player may read: their own rows and public ones. Rows about "the player" without an id are never public, whoever wrote them.
VISIBLE = "(player=? or (player is null and coalesce(npc,'')<>'player' and coalesce(target,'')<>'player'))"
# Rows from before the column existed that involve a player, or may quote one (tool queries and errors of a chat, judged lines).
OLD_PRIVATE = {
    "events": "npc='player' or target='player' or kind in ('system','scene','approach') or data_json like '%\"player\"%'",
    "checks": "kind<>'guard' or detail_json like '%\"player\"%'",
    "inbox": "to_id='player' or from_id='player'"}
KEEP_TABLES = ("events", "checks", "inbox", "visitors", "tasks", "player_turns")
DEFAULTS = {"n_active": 3, "hour_seconds": 300, "paused": 0, "visitors_rate": 0.2, "work_rate": 0.0, "turn_pause_s": 8.0,  # dev: light load on the shared GPU (6 NPCs took ~37% of Qwen4 requests)
            # work_rate 0: no work tasks. The villagers here have no tools to finish one, so every task ran out and kept its "WORK TASK" line in the prompt all day,
            # which sent 82% of the requests to the slow "think" route.
            "run_id": 0, "seed": 7,
            "clock_base_ts": None, "clock_base_hours": None, "event_banner": ""}


def _finite(v):
    return not isinstance(v, float) or math.isfinite(v)


class World:
    def __init__(self, path=DB):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.path = path
        self.db = sqlite3.connect(path, isolation_level=None, check_same_thread=False, timeout=30)
        self.db.row_factory = sqlite3.Row
        self.db.execute("pragma journal_mode=wal"); self.db.execute("pragma synchronous=normal")
        self.db.execute("pragma busy_timeout=30000")
        schema.guard(self.db, os.path.basename(path), schema.TOWN)
        self.lock = threading.RLock()
        with self.lock:
            self.db.executescript(SCHEMA)
            self._upgrade()
            self.db.executescript(INDEXES)
            for r in self.db.execute("select k, v from control").fetchall():      # a NaN stored by an older version would stop the clock
                if not _finite(json.loads(r["v"])): self.db.execute("delete from control where k in (?,?)", (r["k"], "clock_base_ts" if r["k"] == "clock_base_hours" else r["k"]))
        self.start_day = content.town().get("start_day", 1)
        if self.get("clock_base_ts") is None:
            self.set(clock_base_ts=time.time(), clock_base_hours=(self.start_day - 1) * 24 + 6.0, paused=0)

    def _upgrade(self):
        """Databases from before private rows existed: add the column and hide the old rows in one transaction (several processes open this file)."""
        self.db.execute("begin immediate")
        try:
            for t, cond in OLD_PRIVATE.items():
                if not any(r["name"] == "player" for r in self.db.execute(f"pragma table_info({t})")):
                    self.db.execute(f"alter table {t} add column player text")
                    self.db.execute(f"update {t} set player=? where {cond}", (HIDDEN,))
            self.db.execute("commit")
        except BaseException:
            self.db.execute("rollback"); raise

    # ---- generic
    def q(self, sql, args=()):
        with self.lock:
            return [dict(r) for r in self.db.execute(sql, args).fetchall()]

    def one(self, sql, args=()):
        r = self.q(sql, args)
        return r[0] if r else None

    def x(self, sql, args=()):
        with self.lock:
            return self.db.execute(sql, args).lastrowid

    # ---- control + clock
    def get(self, k, default=None):
        r = self.one("select v from control where k=?", (k,))
        if r is None:
            return DEFAULTS.get(k, default)
        v = json.loads(r["v"])
        return v if _finite(v) else DEFAULTS.get(k, default)

    def set(self, **kw):
        for k, v in kw.items():
            self.x("insert into control(k,v) values(?,?) on conflict(k) do update set v=excluded.v", (k, json.dumps(v)))

    def control(self):
        return {k: self.get(k) for k in ("n_active", "hour_seconds", "paused", "visitors_rate", "work_rate", "turn_pause_s", "run_id", "seed", "event_banner")}

    def hours(self):
        base_ts, base_h = self.get("clock_base_ts") or time.time(), self.get("clock_base_hours")
        if base_h is None: base_h = (self.start_day - 1) * 24 + 6.0
        if self.get("paused"):
            return base_h
        return base_h + (time.time() - base_ts) / max(1.0, float(self.get("hour_seconds")))

    def rebase(self, **kw):
        """Change clock-affecting controls without jumping game time."""
        h = self.hours()
        self.set(clock_base_ts=time.time(), clock_base_hours=h, **kw)

    def clock(self):
        h = self.hours()
        return {"day": int(h // 24) + 1, "hour": round(h % 24, 2), "hours": h}

    def hhmm(self):
        c = self.clock(); return f"Day {c['day']}, {int(c['hour']):02d}:{int((c['hour'] % 1) * 60):02d}"

    # ---- events
    def log(self, kind, npc=None, target=None, place=None, text="", player=None, **data):
        """player: whose private row this is (None = public). Anything a player typed, or was told, is private."""
        c = self.clock()
        if place is None and npc:
            s = self.one("select place from npc_state where npc=?", (npc,))
            place = s["place"] if s else None
        return self.x("insert into events(ts,day,hour,kind,npc,target,place,text,data_json,player) values(?,?,?,?,?,?,?,?,?,?)",
                      (time.time(), c["day"], c["hour"], kind, npc, target, place, text, json.dumps(data) if data else None, player))

    def check(self, npc, kind, passed, score=None, player=None, **detail):
        return self.x("insert into checks(ts,npc,kind,passed,score,detail_json,n_active,player) values(?,?,?,?,?,?,?,?)",
                      (time.time(), npc, kind, int(bool(passed)), score, json.dumps(detail), self.get("n_active"), player))

    # ---- npcs
    def init_npcs(self):
        for n in content.npcs_all():
            if not self.one("select 1 from npc_state where npc=?", (n["id"],)):
                self.x("insert into npc_state values(?,?,?,?,?,?,?)",
                       (n["id"], 0, n.get("home") or n.get("work") or "market", "idle", "neutral", 20.0, time.time()))

    def state(self, npc):
        return self.one("select * from npc_state where npc=?", (npc,))

    def set_state(self, npc, **kw):
        kw["updated_ts"] = time.time()
        self.x(f"update npc_state set {','.join(k + '=?' for k in kw)} where npc=?", (*kw.values(), npc))

    def here(self, place, exclude=None):
        return [r["npc"] for r in self.q("select npc from npc_state where place=? and active=1 and npc<>?", (place, exclude or ""))]

    # ---- players (travellers walking the 3D town): one presence row each
    def player(self, player="local"):
        return self.one("select * from presence where player=?", (player,)) or dict.fromkeys(
            ("place", "x", "z", "since", "seen", "talking_to", "talk_ts", "mystery")) | {"player": player, "mystery_k": 0}

    def set_player(self, player, **kw):
        self.x("insert or ignore into presence(player,seen) values(?,?)", (player, time.time()))
        self.x(f"update presence set {','.join(k + '=?' for k in kw)} where player=?", (*kw.values(), player))

    def players_at(self, place, fresh=45.0):
        """Players standing at `place` whose client reported in the last `fresh` seconds: [{player, since}]."""
        return self.q("select player, since from presence where place=? and seen>?", (place, time.time() - fresh)) if place else []

    def in_chat(self, npc, fresh=120.0):
        """True while some player has a chat with this NPC open."""
        return bool(self.one("select 1 from presence where talking_to=? and talk_ts>?", (npc, time.time() - fresh)))

    # ---- inbox
    def send(self, to_id, from_id, from_name, text, kind="say", player=None, read=0):
        return self.x("insert into inbox(ts,to_id,from_id,from_name,text,kind,player,read) values(?,?,?,?,?,?,?,?)",
                      (time.time(), to_id, from_id, from_name, text, kind, player, read))

    def take_inbox(self, npc, limit=6):
        rows = self.q("select * from inbox where to_id=? and read=0 and from_id<>'player' order by id limit ?", (npc, limit))
        if rows:
            self.x(f"update inbox set read=1 where id in ({','.join(str(r['id']) for r in rows)})")
        return rows

    # ---- money / inventory
    def inv(self, npc):
        return {r["item"]: r["qty"] for r in self.q("select item,qty from inventory where npc=? and qty>0", (npc,))}

    def add_item(self, npc, item, qty):
        self.x("insert into inventory values(?,?,?) on conflict(npc,item) do update set qty=qty+excluded.qty", (npc, item, qty))

    # ---- retention
    def prune(self, days, batch=500, pause=0.05, stop=None):
        """Delete rows older than `days` (0 = keep for ever), oldest first and in small batches so nobody waits. Runs in a thread, on its own
        connection. Never touches game, access_log or leaderboard. Returns {table: rows deleted}."""
        out = {}
        if days <= 0: return out
        cut = time.time() - days * 86400
        db = sqlite3.connect(self.path, isolation_level=None, timeout=30)
        try:
            for t in KEEP_TABLES + ("presence",):
                # ids follow time, so the oldest rows are the first ones: no scan. Presence is small and is updated in place.
                sql = (f"delete from {t} where id in (select id from {t} order by id limit {int(batch)}) and coalesce(ts,0)<?" if t != "presence"
                       else f"delete from presence where rowid in (select rowid from presence where seen<? limit {int(batch)})")
                n = 0
                while not (stop and stop()):
                    k = db.execute(sql, (cut,)).rowcount
                    if k <= 0: break
                    n += k; time.sleep(pause)
                out[t] = n
        finally:
            db.close()
        return out
