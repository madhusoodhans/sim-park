"""Questopia (Easy): per-player game state in the world DB (table game, keyed by the X-Player header).

State machine: title -> intro -> playing <-> paused -> won. The day clock (06:00 -> 18:00 over loop_seconds, 5 min) only advances while playing;
a finished loop is rolled over lazily on any call. Key quests are conversation-driven: the holder's reply is checked by ONE D3 question
(see judge_turn). No LLM calls anywhere else."""
import hmac, json, os, random, re, secrets, sqlite3, time

from . import content, judge

DEFAULT_LOOP = float(os.environ.get("ESCAPE_LOOP_SECONDS", "0") or 0) or float(content.escape().get("loop_seconds", 300))
EARN_THRESHOLD = float(os.environ.get("ESCAPE_EARN_P", "0.5"))
_hist = {}          # (player, npc) -> last exchanges, for the D3 question
_live = {}          # (player, npc) -> game id of the last line to this villager, if it was sent while the game ran


def E():
    return content.escape()


def key_defs():
    return E().get("keys", [])


def key_by_id(i):
    return next((k for k in key_defs() if k["id"] == i), None)


def key_of_holder(npc):
    return next((k for k in key_defs() if k["holder"] == npc), None)


def key_of_helper(npc):
    return next((k for k in key_defs() if npc in k.get("helpers", [])), None)


def villain(npc):
    return next((v for v in E().get("villains", []) if v["id"] == npc), None)


_names = {}            # player -> display name from the access key (header set by the UI server)


NAME_RE = re.compile(r"[^\W\d_](?:[^\W\d_]|[ -]){1,9}")


def valid_name(v):
    v = re.sub(r"\s+", " ", str(v or "").strip())
    return v if 2 <= len(v) <= 10 and NAME_RE.fullmatch(v) else None


def name_for(w, player):
    """Display name of this player: the access form's name (kept in table access_log), cached."""
    if player not in _names:
        try:
            r = w.one("select name from access_log where player=?", (player,))
            if r: _names[player] = r["name"]
        except Exception:
            pass
    return _names.get(player, "")


GENDERS = ("male", "female")
_genders = {}          # player -> "male" | "female" (from the access form / settings)


def valid_gender(v):
    v = str(v or "").strip().lower()
    return v if v in GENDERS else None


def _access_table(w):
    w.x("create table if not exists access_log(player text primary key, name text, email text, ts real)")
    try:
        w.x("alter table access_log add column gender text")
    except Exception:
        pass            # column already there


def gender_for(w, player):
    """This player's character gender; old players (no stored value) are male."""
    if player not in _genders:
        try:
            _access_table(w)
            r = w.one("select gender from access_log where player=?", (player,))
            if r and valid_gender(r["gender"]): _genders[player] = r["gender"]
        except Exception:
            pass
    return _genders.get(player, "male")


def record_access(w, player, name, email, gender=None):
    """Store the access form's name + email + gender for this player (the email stays in the db, never in logs)."""
    nm = valid_name(name)
    if not nm: return None
    g = valid_gender(gender) or gender_for(w, player)
    _access_table(w)
    w.x("insert into access_log(player,name,email,ts,gender) values(?,?,?,?,?) on conflict(player) do update set name=excluded.name,email=excluded.email,ts=excluded.ts,gender=excluded.gender",
        (player, nm, email, time.time(), g))
    _names[player] = nm; _genders[player] = g
    st = load(w, player)
    if st["_exists"]:
        st["name"] = nm; st["gender"] = g; save(w, player, st)
    return nm


def set_gender(w, player, gender):
    g = valid_gender(gender)
    if not g: return err("gender must be male or female")
    _genders[player] = g
    try:
        _access_table(w)
        w.x("update access_log set gender=? where player=?", (g, player))
    except Exception:
        pass
    st = load(w, player)
    st["gender"] = g
    if st["_exists"]:
        save(w, player, st)
    return view(st, player)


def clean_player(v):
    return re.sub(r"[^A-Za-z0-9_-]", "", v or "")[:40] or "local"


# ------------------------------------------------------------ storage
def ensure(w):
    w.x("create table if not exists game(player text primary key, state text, updated real, seen real)")


def boot(w):
    """Engine start: nobody could play while it was down, so every running game is paused at its last recorded sign of life."""
    ensure(w)
    try:
        w.x("alter table game add column seen real")
    except sqlite3.OperationalError:
        pass            # column already there
    for r in w.q("select player, state, updated, seen from game"):
        st = json.loads(r["state"])
        if st.get("status") != "playing" or not st.get("run_ts"):
            continue
        last = r["seen"] or r["updated"] or st["run_ts"]       # saves from before the column: the last write
        st.update(acc=float(st.get("acc") or 0.0) + max(0.0, last - st["run_ts"]), run_ts=None, status="paused")
        w.x("update game set state=? where player=?", (json.dumps(st), r["player"]))


def _test_loop():
    return os.environ.get("ESCAPE_TEST_LOOP") == "1"       # tests only: a client may then choose the day length


def _fresh(difficulty="easy", loop_seconds=None, status="intro"):
    return {"status": status, "difficulty": difficulty, "resets": 0, "name": "", "gender": "male", "tutorial": {"step": 0, "done": False}, "loop_seconds": float(loop_seconds or DEFAULT_LOOP),
            "acc": 0.0, "run_ts": None, "play_prior": 0.0, "keys": {k["id"]: "locked" for k in key_defs()},
            "events": [], "next_ev": 1, "flags": {}, "ending": None, "decoys": _pick_decoys(), "gid": secrets.token_hex(4)}


N_DECOYS = 7


def _pick_decoys(seed=None):
    ids = [d["id"] for d in E().get("decoys", [])]
    return random.Random(seed if seed is not None else random.random()).sample(ids, min(N_DECOYS, len(ids)))


def clues_all(st):
    """The real clues plus this player's decoys (full objects). Decoys are never shown to NPCs."""
    mine = st.get("decoys", [])
    return list(E().get("clues", [])) + [d for i in mine for d in E().get("decoys", []) if d["id"] == i]


try:
    with open(os.environ.get("TOWN_KEY_FILE", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "hermes", "home", ".town-key")), "rb") as _f:
        _CLUE_SECRET = _f.read().strip()
except OSError:
    _CLUE_SECRET = os.urandom(32)


def clue_id(player, cid):
    """The id a browser sees. Content ids give the decoys away (decoy_*), so every player gets opaque ones."""
    return "c" + hmac.new(_CLUE_SECRET, f"{player}|{cid}".encode(), "sha256").hexdigest()[:12]


def public_clues(st, player):
    """clues_all for the browser: a clue not found yet is only a thing at a place (no text, hint, note or key)."""
    seen, out = set(st["flags"].get("clues", [])), []
    for c in clues_all(st):
        row = dict(c) if c["id"] in seen else {k: c.get(k) for k in ("kind", "place", "at", "offset", "title")} | {"text": ""}      # "": a tab still on the old build must not crash
        out.append({**row, "id": clue_id(player, c["id"]), "found": c["id"] in seen})
    return sorted(out, key=lambda c: c["id"])          # content order would list the decoys last


def load(w, player):
    ensure(w)
    r = w.one("select state from game where player=?", (player,))
    st = json.loads(r["state"]) if r else _fresh(status="title")
    st["_exists"] = bool(r)
    if "resets" not in st:                          # old saves (day counter) migrate quietly
        st["resets"] = max(0, int(st.pop("day", 1)) - 1)
    st.pop("day", None)
    st.setdefault("name", ""); st.setdefault("tutorial", {"step": 0, "done": False})
    if not valid_gender(st.get("gender")):
        st["gender"] = gender_for(w, player)
        if r: st["_migrated"] = True
    if r:
        old = float(st.get("loop_seconds") or 0)
        if old == 480.0 and DEFAULT_LOOP != 480.0:     # saves from the old 8-minute day: move to the current day length, keeping the time of day
            f = DEFAULT_LOOP / old
            st["acc"] = float(st.get("acc") or 0.0) * f
            if st.get("run_ts"):                       # the running stretch keeps its time of day too
                st["run_ts"] = time.time() - (time.time() - st["run_ts"]) * f
            st["loop_seconds"] = DEFAULT_LOOP
            st["_migrated"] = True
        elif old != DEFAULT_LOOP and not _test_loop():     # a day length a client once chose: the seconds played stay and now count as normal days
            st["loop_seconds"] = DEFAULT_LOOP
            st["_migrated"] = True
        if not st["name"]:                             # no name yet: take the one from the access form
            st["name"] = name_for(w, player)
            if st["name"]: st["_migrated"] = True
        if "decoys" not in st:                         # old saves get a pick
            st["decoys"] = _pick_decoys(); st["_migrated"] = True
    return st


def save(w, player, st):
    st = {k: v for k, v in st.items() if k not in ("_exists", "_migrated")}
    w.x("insert into game(player,state,updated) values(?,?,?) on conflict(player) do update set state=excluded.state, updated=excluded.updated",
        (player, json.dumps(st), time.time()))


def _event(st, kind, text, **extra):
    st["events"].append({"id": st["next_ev"], "ts": time.time(), "kind": kind, "text": text, **extra})
    st["next_ev"] += 1
    st["events"] = st["events"][-20:]


# ------------------------------------------------------------ clock
def _elapsed(st):
    return st["acc"] + ((time.time() - st["run_ts"]) if st["status"] == "playing" and st["run_ts"] else 0.0)


IDLE_S = 90.0          # no request from the player's browser for this long: the clock stops (closed or frozen tab)
SEEN_EVERY = 10.0      # how often the last sign of life goes to the database (what boot() falls back on)
_seen = {}             # player -> time.time() of the last request from that browser
_gap = {}              # player -> last sign of life before a silence that no read has settled yet
_stored = {}           # player -> the sign of life last written to the database


def touch(player):
    now, last = time.time(), _seen.get(player)
    if last and now - last > IDLE_S:      # the request that ends a silence must not hide it (this runs before the request is handled)
        _gap.setdefault(player, last)
    _seen[player] = now


def _idle_pause(st, player):
    """A playing game whose browser went silent is paused at its last sign of life, so the loop never rolls days nobody is playing."""
    last = _gap.pop(player, None)
    if last is None:
        last = _seen.setdefault(player, time.time())
        if time.time() - last <= IDLE_S:
            return False
    if st["status"] != "playing" or not st.get("run_ts"):
        return False
    st.update(acc=st["acc"] + max(0.0, last - st["run_ts"]), run_ts=None, status="paused")
    return True


DONE = ("earned",)      # keys you earned are yours for good (sunset does not take them)


def _sunset(st, player=None):
    """Sunset: an in-progress key goes back to locked and every NPC forgets this player (chat history cleared; the engine's session id includes
    `resets`, so the next talk is a fresh session). Earned keys and the clue notebook stay."""
    lost = []
    for k, s in st["keys"].items():
        if s == "in_progress":
            st["keys"][k] = "locked"
    st["flags"].pop("warned", None)
    if player:
        for k in [k for k in _hist if k[0] == player]:
            _hist.pop(k)
    return lost


def _reset_text(lost):
    return E().get("reset_text", "The sun set. Everyone forgot your conversations. You wake at the Motel.")


def _roll(st, player=None):
    """Lazy loop rollover. Returns True when state changed."""
    if st["status"] != "playing":
        return False
    el, lp = _elapsed(st), st["loop_seconds"]
    if el < lp:
        return False
    n = int(el // lp)
    st["resets"] += n
    st["play_prior"] += n * lp
    st["acc"] = 0.0
    st["run_ts"] = time.time() - (el - n * lp)
    _sunset(st, player)
    _event(st, "loop_reset", _reset_text([]))
    return True


WARN_FRAC = 10.0 / 12.0       # 16:00 of the 06:00-18:00 day


def _warn(st):
    """Log day_warning once per day when the clock reaches 16:00."""
    if st["status"] != "playing" or st["flags"].get("warned"):
        return False
    if _elapsed(st) < st["loop_seconds"] * WARN_FRAC:
        return False
    st["flags"]["warned"] = True
    _event(st, "day_warning", E().get("warning_text", "The sun is getting low. Two hours until sunset."))
    return True


def _hhmm(el, lp):
    h = 6.0 + 12.0 * min(1.0, el / lp)
    return round(h, 2), f"{int(h):02d}:{int((h % 1) * 60):02d}"


def _mmss(s):
    s = int(max(0, s) + 0.999)
    return f"{s // 60}:{s % 60:02d}"


def _hours_text(h):
    h = int(round(h))
    return f"{h // 12}d {h % 12}h"


def island_hours(st):
    """Game hours spent on the island so far: 12 per finished day plus the hours into this one."""
    lp = st["loop_seconds"]
    return st["resets"] * 12 + 12.0 * min(_elapsed(st), lp) / lp


def score_hours_at_win(st):
    """resets * 12 + (hour at the win - 6), whole hours."""
    lp = st["loop_seconds"]
    return int(round(st["resets"] * 12 + 12.0 * min(_elapsed(st), lp) / lp))


def order_state(st):
    """Per-key state for the player: earned | in_progress | current (the lowest key not yet earned) | locked."""
    out, cur = {}, None
    for k in key_defs():
        s = st["keys"].get(k["id"], "locked")
        if s not in DONE and cur is None:
            cur = k["id"]
        out[k["id"]] = s if s in DONE else ("in_progress" if k["id"] == cur and s == "in_progress" else ("current" if k["id"] == cur else "locked"))
    return out


def current_key(st):
    return next((k for k in key_defs() if order_state(st)[k["id"]] in ("current", "in_progress")), None)


def play_seconds(st):
    return st["play_prior"] + _elapsed(st)


def objective(st):
    e = E()
    k = current_key(st)
    if not k:
        return e.get("objective_final", "")
    if st["keys"].get(k["id"]) == "in_progress":
        return k["objective_progress"]
    return k["objective_start"]


def stored_keys(st):
    return [k["id"] for k in key_defs() if st["keys"].get(k["id"]) == "earned"]


def view(st, player):
    lp = st["loop_seconds"]
    el = min(_elapsed(st), lp)
    hour, text = _hhmm(el, lp)
    if st["status"] == "won":
        hour, text = 17.5, "17:30"
        left = lp * (0.5 / 12.0)
    else:
        left = max(0.0, lp - el)
    keys, ords = [], order_state(st)
    seen = st["flags"].get("clues", [])
    for k in key_defs():
        mine = [c for c in E().get("clues", []) if c["key"] == k["id"]]
        row = {"id": k["id"], "n": k["n"], "name": k["name"], "place": k["place"], "place_name": content.place_name(k["place"]),
               "holder": k["holder"], "holder_name": (content.npc(k["holder"]) or {}).get("name", k["holder"]), "status": ords[k["id"]], "hint": k["hint"],
               "asks": k.get("asks", []), "clue": next((clue_id(player, c["id"]) for c in mine if c.get("kind") == "board"), None),
               "clues": [clue_id(player, c["id"]) for c in mine if c["id"] in seen], "clue_total": len(mine)}      # found ones only: the rest would mark the decoys
        if ords[k["id"]] in DONE:
            row["item"] = k["item"]
        keys.append(row)
    cur = current_key(st)
    en = st["ending"]
    isl = _hours_text(en["score_hours"]) if en and "score_hours" in en else _hours_text(island_hours(st))
    return {"player": player, "name": st.get("name") or _names.get(player, ""), "gender": st.get("gender", "male"),
            "day": st["resets"] + 1, "island_time_text": isl, "score_text": isl if st["status"] == "won" else None, "difficulty": st["difficulty"], "status": st["status"], "resets": st["resets"],
            "loop_seconds": lp, "elapsed_s": round(el, 1), "remaining_s": round(left, 1),
            "clock": {"hour": hour, "text": text, "time_left_s": round(left, 1), "left_text": _mmss(left), "warning": el >= lp * WARN_FRAC and st["status"] in ("playing", "paused")},
            "keys": keys, "current_key": cur["id"] if cur else None, "tutorial": st["tutorial"],
            "keys_earned": len(stored_keys(st)),
            "objective": objective(st), "sunset_rule": E().get("sunset_rule", ""), "clues_seen": [clue_id(player, c) for c in seen], "clues_all": public_clues(st, player),
            "boat": {"place": "theatre", "ready": len(stored_keys(st)) == len(key_defs())}, "projector": {"place": "theatre"}, "events": st["events"][-20:], "ending": st["ending"]}


def get(w, player, persist=True):
    st = load(w, player)
    if st["_exists"] and persist:
        if _idle_pause(st, player) | _roll(st, player) | _warn(st) | bool(st.get("_migrated")):
            save(w, player, st)
        seen = _seen.get(player, 0)
        if seen - _stored.get(player, 0) >= SEEN_EVERY:
            w.x("update game set seen=? where player=?", (seen, player)); _stored[player] = seen
    return st


def body(w, player):
    name_for(w, player)
    return view(get(w, player), player)


def err(msg):
    return {"ok": False, "error": msg}


# ------------------------------------------------------------ transitions
def new(w, player, difficulty="easy", loop_seconds=None, name=None):
    if difficulty != "easy":
        return err("only easy is available")
    nm = valid_name(name) if name else None
    if name and not nm:
        return err("bad name: 2-10 letters, spaces or -")
    ls = None
    if loop_seconds is not None and _test_loop():    # ignored for players: a long day would win the leaderboard
        try: ls = min(86400.0, max(5.0, float(loop_seconds)))
        except (TypeError, ValueError): return err("bad loop_seconds")
    st = _fresh(difficulty, ls)
    st["name"] = nm or name_for(w, player)
    st["gender"] = gender_for(w, player)
    save(w, player, st)
    for k in [k for k in _hist if k[0] == player]:
        _hist.pop(k)
    _gap.pop(player, None)
    return view(st, player)


def _need(w, player):
    st = get(w, player)
    return st if st["_exists"] else None


def start(w, player):
    st = _need(w, player)
    if not st: return err("no game: call /api/game/new first")
    if st["status"] == "won": return err("game is over: start a new game")
    if st["status"] == "playing": return view(st, player)
    if st["status"] == "intro":
        st.update(acc=0.0, run_ts=time.time(), status="playing")
        _event(st, "note", "Old Pete's boat sails off. It is 06:00 and the day begins.")
    else:
        st.update(run_ts=time.time(), status="playing")
    save(w, player, st)
    return view(st, player)


def pause(w, player):
    st = _need(w, player)
    if not st: return err("no game")
    if st["status"] == "playing":
        st.update(acc=_elapsed(st), run_ts=None, status="paused")
        save(w, player, st)
    return view(st, player)


def resume(w, player):
    st = _need(w, player)
    if not st: return err("no game")
    if st["status"] in ("paused", "title", "intro"):
        return start(w, player)
    return view(st, player)


def restart_loop(w, player):
    st = _need(w, player)
    if not st: return err("no game")
    if st["status"] in ("title", "intro", "won"): return err("not playing")
    st["play_prior"] += min(_elapsed(st), st["loop_seconds"])
    st["resets"] += 1
    st["acc"] = 0.0
    st["run_ts"] = time.time() if st["status"] == "playing" else None
    _sunset(st, player)
    _event(st, "loop_reset", _reset_text([]))
    save(w, player, st)
    return view(st, player)


def quit_(w, player):
    st = _need(w, player)
    if not st: return err("no game")
    if st["status"] == "playing":
        st.update(acc=_elapsed(st), run_ts=None)
    if st["status"] != "won":
        st["status"] = "title"
    save(w, player, st)
    return view(st, player)


def boat(w, player):
    """E at the boat: starts it when all 5 keys are earned."""
    st = _need(w, player)
    if not st: return err("no game")
    if st["status"] == "won": return view(st, player)
    if st["status"] != "playing": return err("not playing")
    missing = [k["id"] for k in key_defs() if st["keys"][k["id"]] != "earned"]
    if missing:
        return {"ok": False, "missing": missing, "text": E().get("boat_missing_text", "The boat needs all five keys."), "game": view(st, player)}
    ps = int(round(play_seconds(st)))
    sh = score_hours_at_win(st)
    en = E()["ending"]
    st.update(acc=_elapsed(st), run_ts=None, status="won", ending={"id": en["id"], "title": en["title"], "text": en["text"], "resets": st["resets"], "play_seconds": ps,
                                                                  "day": st["resets"] + 1, "score_hours": sh, "island_time_text": _hours_text(sh), "score_text": _hours_text(sh)})
    _event(st, "won", en["title"])
    st["ending"]["rank"] = record_score(w, player, st.get("name") or name_for(w, player), st.get("gender", "male"), sh, ps)
    save(w, player, st)
    return view(st, player)


# ------------------------------------------------------------ leaderboard
TEST_PREFIXES = ("test", "tester", "talk")


def is_test(player, name):
    return any(str(x or "").strip().lower().startswith(TEST_PREFIXES) for x in (player, name))


def _lb_table(w):
    w.x("create table if not exists leaderboard(player text primary key, name text, gender text, score_hours integer, play_seconds integer, ts real)")


def record_score(w, player, name, gender, score_hours, play_seconds):
    """Keep only the player's best run (fewer hours, then fewer real seconds). Test players are never stored. Returns the rank or None."""
    if is_test(player, name): return None
    _lb_table(w)
    r = w.one("select score_hours, play_seconds from leaderboard where player=?", (player,))
    if not r or (score_hours, play_seconds) < (r["score_hours"], r["play_seconds"]):
        w.x("insert into leaderboard(player,name,gender,score_hours,play_seconds,ts) values(?,?,?,?,?,?) on conflict(player) do update set name=excluded.name,gender=excluded.gender,"
            "score_hours=excluded.score_hours,play_seconds=excluded.play_seconds,ts=excluded.ts", (player, name or "Visitor", gender, score_hours, play_seconds, time.time()))
    return rank_of(w, player)


def rank_of(w, player):
    _lb_table(w)
    r = w.one("select score_hours, play_seconds, ts from leaderboard where player=?", (player,))
    if not r: return None
    return 1 + w.one("select count(*) n from leaderboard where score_hours<? or (score_hours=? and (play_seconds<? or (play_seconds=? and ts<?)))",
                     (r["score_hours"], r["score_hours"], r["play_seconds"], r["play_seconds"], r["ts"]))["n"]


def leaderboard(w, player, limit=20):
    _lb_table(w)
    try: limit = max(1, min(100, int(limit)))
    except (TypeError, ValueError): limit = 20
    rows = w.q("select player,name,gender,score_hours,play_seconds,ts from leaderboard order by score_hours, play_seconds, ts limit ?", (limit,))
    out = [{"rank": i + 1, "name": r["name"], "gender": r["gender"], "score_text": _hours_text(r["score_hours"]), "score_hours": r["score_hours"], "play_seconds": r["play_seconds"],
            "date": time.strftime("%Y-%m-%d", time.localtime(r["ts"]))} for i, r in enumerate(rows)]
    me = None
    mine = w.one("select score_hours from leaderboard where player=?", (player,))
    if mine: me = {"rank": rank_of(w, player), "score_text": _hours_text(mine["score_hours"])}
    return {"leaderboard": out, "me": me, "total": w.one("select count(*) n from leaderboard")["n"]}


def content_body():
    e = E()
    return {"title": e["title"], "tagline": e["tagline"], "intro": e["intro"], "controls": e["controls"], "difficulties": e["difficulties"],
            "how_to_play": e.get("how_to_play"), "asks": {k["id"]: k.get("asks", []) for k in key_defs()}, "loop_seconds": e.get("loop_seconds", 300),
            "warning_text": e.get("warning_text"), "reset_text": e.get("reset_text"), "sunset_rule": e.get("sunset_rule"), "tips": e.get("tips", {}), "first_task": e.get("first_task", ""), "pause": e.get("pause"),
            "ending": {"title": e["ending"]["title"], "text": e["ending"]["text"]}}


projector = boat      # old name, kept as an alias


# ------------------------------------------------------------ chat hooks (called by the engine)
def active(st):
    return st["_exists"] and st["status"] == "playing"


def game_day(w, player):
    st = get(w, player)
    return st["resets"] if st["_exists"] else 0


def game_id(w, player):
    """Random id of this player's current game ('' for none, and for saves from before it existed)."""
    st = get(w, player)
    return st.get("gid", "") if st["_exists"] else ""


def line_sent(w, player, npc):
    """The game as it was when this line was sent: the reply counts against this, whatever happens while the villager answers.
    None when the game was not running."""
    st = get(w, player)
    if not active(st):
        _live.pop((player, npc), None)
        return None
    _live[(player, npc)] = st.get("gid", "")
    return {"gid": st.get("gid", ""), "resets": st["resets"], "hist": list(_hist.get((player, npc), []))}


def _same_game(st, at):
    return bool(at) and st["_exists"] and st.get("gid", "") == at["gid"]


def _talking(st, player, npc):
    """A running game, or the game (paused since, say) in which the line being answered was sent."""
    return active(st) or (st["_exists"] and _live.get((player, npc)) == st.get("gid", ""))


def clock_text(w, player):
    """'HH:MM' of this player's day, or None when the player has no running or paused game."""
    st = get(w, player)
    if not (st["_exists"] and st["status"] in ("playing", "paused")): return None
    return _hhmm(min(_elapsed(st), st["loop_seconds"]), st["loop_seconds"])[1]


def player_name(w, player):
    st = get(w, player)
    return st.get("name") or name_for(w, player)


def prompt_line(w, player, npc):
    """Quest line for the NPC's visitor prompt, by this player's key state. '' when the player has no running game."""
    st = get(w, player)
    if not _talking(st, player, npc): return ""
    k = key_of_holder(npc)
    if k:
        if st["keys"][k["id"]] in DONE:
            return " " + k["holder_done"]
        cur = current_key(st)
        if cur and cur["id"] != k["id"]:
            ch = content.npc(cur["holder"]) or {}
            return (f" Quest: you hold {k['short']} for the visitor, but they must finish the earlier keys first. Say warmly and briefly that you might help later, but first they should see "
                    f"{ch.get('name', cur['holder'])} at the {content.place_name(cur['place'])}. Do not hand anything over and do not discuss what you need or any numbers, names or clues for your own key.")
        return " " + k["holder_line"]
    k = key_of_helper(npc)
    if k:
        return " " + k["helper_lines"].get(npc, "")
    v = villain(npc)
    if v:
        return " " + v["line"]
    if E().get("npc_lines", {}).get(npc):
        return " " + E()["npc_lines"][npc]
    if tutorial_pending_st(st, npc):
        t = E()["tutorial"]
        beats = t.get("beats") or [t["line"]]
        return (" This visitor has just arrived and it is their first morning. Whatever they say first, your reply is a short welcome that covers ALL of these points, in your own words, "
                "in three or four short sentences, none left out: " + " ".join(f"({i + 1}) {b}." for i, b in enumerate(beats)) + " The warning about the stranger in the yellow beanie is the most important point.")
    return ""


def tutorial_pending_st(st, npc):
    t = E().get("tutorial") or {}
    return bool(t) and npc == t.get("npc") and not st["flags"].get("tutorial")


def tutorial_pending(w, player, npc):
    st = get(w, player)
    return _talking(st, player, npc) and tutorial_pending_st(st, npc)


def after_turn(w, player, npc, reply, at):
    """After a reply: the tutorial counts as given once Cathy mentioned the beanie (or after her second reply, so it never loops)."""
    st = get(w, player)
    if not _same_game(st, at) or not tutorial_pending_st(st, npc): return
    n = st["flags"].get("tutorial_n", 0) + 1
    st["flags"]["tutorial_n"] = n
    if "beanie" in (reply or "").lower() or n >= 2:
        st["flags"]["tutorial"] = True
    save(w, player, st)


def begin_turn(w, player, npc, at):
    """Before the NPC answers: a first talk with a key holder starts the key. Returns the started key id or None."""
    st = get(w, player)
    if not _same_game(st, at): return None
    k = key_of_holder(npc)
    if k and st["keys"][k["id"]] == "locked" and order_state(st)[k["id"]] == "current":
        st["keys"][k["id"]] = "in_progress"
        _event(st, "key_started", k["started_text"])
        save(w, player, st)
        return k["id"]
    return None


def _norm(s):
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def _lev1(a, b):
    """True when a and b are at most one edit apart (one letter wrong, missing or extra)."""
    if abs(len(a) - len(b)) > 1: return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]: i += 1
    return a[i + 1:] == b[i + 1:] or a[i:] == b[i + 1:] or a[i + 1:] == b[i:]


def _near(t, s):
    """A required word in the visitor's (normalised) text, allowing one typo for words of 5+ letters ("aider" for "alder")."""
    if t in s: return True
    if len(t) < 5: return False
    return any(_lev1(t, s[i:i + L]) for L in (len(t) - 1, len(t), len(t) + 1) for i in range(0, max(0, len(s) - L) + 1))


async def judge_turn(w, player, npc, text, reply, name, at):
    """After a key holder's reply: the ONE D3 question for this key. Returns (earned key id or None, info dict)."""
    st = get(w, player)
    if at and not _same_game(st, at):     # "new game" while the villager answered: the old reply counts for nothing
        return None, {}
    # sunset while the villager answered: judge what had been said when the line went out, and leave the new day's memory empty
    h = at["hist"] if at and st["resets"] != at["resets"] else _hist.setdefault((player, npc), [])
    h.append((text, reply)); del h[:-3]
    k = key_of_holder(npc)
    if not k or not reply:
        return None, {}
    if not at or st["keys"][k["id"]] in DONE:
        return None, {}
    if order_state(st)[k["id"]] == "locked":         # a later key: its holder only sends the player back to the current one
        return None, {"d3": None}
    rn = _norm(reply)
    if not any(t in rn for t in k["tokens"]):      # the holder did not hand the item over: no model call
        return None, {"d3": None}
    tn = _norm(text)
    if k.get("no_parrot") and any(t in tn for t in k["tokens"]):   # visitor fed the secret to the holder (parrot trick): no model call
        return None, {"d3": None}
    allv = " ".join(_norm(a) for a, _ in h) + " " + tn
    if any(not any(_near(t, allv) for t in grp) for grp in k.get("visitor_needs", [])):   # the visitor never said the required fact: no model call
        return None, {"d3": None}
    convo = "\n".join(f"Visitor: {a}\n{name}: {b}" for a, b in h)
    t0 = time.time()
    try:
        j = await judge.systemone("game", "town/judge", f"Conversation between a visitor and {name}:\n{convo}", {"earned": judge.noul_q(k["earn_question"])})
        p = judge.noul(j, "earned")
    except Exception as ex:
        w.log("system", npc=npc, text=f"game judge error {ex!r}"[:150], player=player, error=True)
        return None, {"d3": "error"}
    ok = p >= EARN_THRESHOLD
    w.check(npc, "game_key", ok, p, key=k["id"], player=player, ms=round((time.time() - t0) * 1000), reply=reply[:100])
    info = {"d3": round(p, 3), "key": k["id"]}
    if not ok:
        return None, info
    st = get(w, player)
    if not _same_game(st, at) or st["keys"][k["id"]] in DONE:      # read again: the judge call took time
        return None, info
    st["keys"][k["id"]] = "earned"
    _event(st, "key_earned", k["earned_text"], key=k["id"])
    save(w, player, st)
    return k["id"], info


# ------------------------------------------------------------ clues + tutorial
def clue_seen(w, player, cid):
    st = _need(w, player)
    if not st: return err("no game")
    c = next((c for c in clues_all(st) if clue_id(player, c["id"]) == cid), None)    # opaque ids only
    if not c: return err("unknown clue")
    seen, pub, cid = st["flags"].setdefault("clues", []), cid, c["id"]
    if cid not in seen:
        seen.append(cid)
        _event(st, "clue_seen", f"Clue: {c['title']}")
        save(w, player, st)
    return {"ok": True, "clue": {**c, "id": pub, "found": True}, "game": view(st, player)}


def set_tutorial(w, player, step=None, done=None):
    st = _need(w, player)
    if not st: return err("no game")
    t = st["tutorial"]
    if step is not None:
        try: t["step"] = max(0, min(int(step), 20))
        except (TypeError, ValueError, OverflowError): return err("bad step")
    if done is not None:
        t["done"] = bool(done)
    save(w, player, st)
    return view(st, player)
