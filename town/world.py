"""World state in SQLite (data/town.db, WAL). Shared by the MCP server, engine and API (separate processes)."""
import json, os, sqlite3, threading, time

from . import content

ROOT = content.ROOT
DB = os.environ.get("TOWN_DB", os.path.join(ROOT, "data", "town.db"))
SCHEMA = """
create table if not exists events(id integer primary key, ts real, day int, hour real, kind text, npc text, target text, place text, text text, data_json text);
create table if not exists npc_state(npc text primary key, active int, place text, activity text, mood text, money real, updated_ts real);
create table if not exists checks(id integer primary key, ts real, npc text, kind text, passed int, score real, detail_json text, n_active int);
create table if not exists runs(id integer primary key, started_ts real, ended_ts real, n_active int, seed int, note text);
create table if not exists control(k text primary key, v text);
create table if not exists inbox(id integer primary key, ts real, to_id text, from_id text, from_name text, text text, kind text, read int default 0);
create table if not exists inventory(npc text, item text, qty real, primary key(npc, item));
create table if not exists relationships(a text, b text, score real, note text, primary key(a, b));
create table if not exists threads(id integer primary key, ts real, last_ts real, title text, status text, npcs text, summary text);
create table if not exists tasks(id integer primary key, ts real, npc text, task_id text, skill text, prompt text, status text, answer text, graded_ts real, run_id int, game_deadline real);
create table if not exists visitors(id integer primary key, ts real, vid text, name text, kind text, place text, target text, state text, line_idx int);
create index if not exists ev_ts on events(id);
create index if not exists inbox_to on inbox(to_id, read);
create index if not exists tasks_npc on tasks(npc, status);
"""
DEFAULTS = {"n_active": 3, "hour_seconds": 300, "paused": 0, "visitors_rate": 0.2, "work_rate": 1.0, "turn_pause_s": 8.0,  # dev: light load on the shared GPU (6 NPCs took ~37% of Qwen4 requests)
            "run_id": 0, "seed": 7,
            "clock_base_ts": None, "clock_base_hours": None, "event_banner": ""}


class World:
    def __init__(self, path=DB):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.db = sqlite3.connect(path, isolation_level=None, check_same_thread=False, timeout=30)
        self.db.row_factory = sqlite3.Row
        self.db.execute("pragma journal_mode=wal"); self.db.execute("pragma synchronous=normal")
        self.db.execute("pragma busy_timeout=30000")
        self.lock = threading.RLock()
        with self.lock:
            self.db.executescript(SCHEMA)
        self.start_day = content.town().get("start_day", 1)
        if self.get("clock_base_ts") is None:
            self.set(clock_base_ts=time.time(), clock_base_hours=(self.start_day - 1) * 24 + 6.0, paused=0)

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
        return v

    def set(self, **kw):
        for k, v in kw.items():
            self.x("insert into control(k,v) values(?,?) on conflict(k) do update set v=excluded.v", (k, json.dumps(v)))

    def control(self):
        return {k: self.get(k) for k in ("n_active", "hour_seconds", "paused", "visitors_rate", "work_rate", "turn_pause_s", "run_id", "seed", "event_banner")}

    def hours(self):
        base_ts, base_h = self.get("clock_base_ts"), self.get("clock_base_hours")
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
    def log(self, kind, npc=None, target=None, place=None, text="", **data):
        c = self.clock()
        if place is None and npc:
            s = self.one("select place from npc_state where npc=?", (npc,))
            place = s["place"] if s else None
        return self.x("insert into events(ts,day,hour,kind,npc,target,place,text,data_json) values(?,?,?,?,?,?,?,?,?)",
                      (time.time(), c["day"], c["hour"], kind, npc, target, place, text, json.dumps(data) if data else None))

    def check(self, npc, kind, passed, score=None, **detail):
        return self.x("insert into checks(ts,npc,kind,passed,score,detail_json,n_active) values(?,?,?,?,?,?,?)",
                      (time.time(), npc, kind, int(bool(passed)), score, json.dumps(detail), self.get("n_active")))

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

    # ---- the player (a traveller walking the 3D town); one row of presence in control table key "player"
    def player(self):
        p = self.get("player") or {}
        return {"place": p.get("place"), "x": p.get("x"), "z": p.get("z"), "since": p.get("since"), "seen": p.get("seen"),
                "talking_to": p.get("talking_to")}

    def player_here(self, place, fresh=45.0):
        """True when the player is standing at `place` and the client reported in the last `fresh` seconds."""
        p = self.player()
        return bool(p["place"]) and p["place"] == place and p["seen"] and time.time() - p["seen"] < fresh

    # ---- inbox
    def send(self, to_id, from_id, from_name, text, kind="say"):
        return self.x("insert into inbox(ts,to_id,from_id,from_name,text,kind) values(?,?,?,?,?,?)",
                      (time.time(), to_id, from_id, from_name, text, kind))

    def take_inbox(self, npc, limit=6):
        rows = self.q("select * from inbox where to_id=? and read=0 order by id limit ?", (npc, limit))
        if rows:
            self.x(f"update inbox set read=1 where id in ({','.join(str(r['id']) for r in rows)})")
        return rows

    # ---- money / inventory
    def inv(self, npc):
        return {r["item"]: r["qty"] for r in self.q("select item,qty from inventory where npc=? and qty>0", (npc,))}

    def add_item(self, npc, item, qty):
        self.x("insert into inventory values(?,?,?) on conflict(npc,item) do update set qty=qty+excluded.qty", (npc, item, qty))
