"""Escape Sim Park (Easy): per-player game state in the world DB (table game, keyed by the X-Player header).

State machine: title -> intro -> playing <-> paused -> won. The loop clock (06:00 -> 24:00 over loop_seconds) only advances while playing;
a finished loop is rolled over lazily on any call. Key quests are conversation-driven: the holder's reply is checked by ONE D3 question
(see judge_turn). No LLM calls anywhere else."""
import json, os, re, time

from . import content, judge

DEFAULT_LOOP = float(os.environ.get("ESCAPE_LOOP_SECONDS", "0") or 0) or float(content.escape().get("loop_seconds", 480))
EARN_THRESHOLD = float(os.environ.get("ESCAPE_EARN_P", "0.5"))
_hist = {}          # (player, npc) -> last exchanges, for the D3 question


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


def clean_player(v):
    return re.sub(r"[^A-Za-z0-9_-]", "", v or "")[:40] or "local"


# ------------------------------------------------------------ storage
def ensure(w):
    w.x("create table if not exists game(player text primary key, state text, updated real)")


def _fresh(difficulty="easy", loop_seconds=None, status="intro"):
    return {"status": status, "difficulty": difficulty, "day": 1, "loop_seconds": float(loop_seconds or DEFAULT_LOOP),
            "acc": 0.0, "run_ts": None, "play_prior": 0.0, "keys": {k["id"]: "locked" for k in key_defs()},
            "events": [], "next_ev": 1, "flags": {}, "ending": None}


def load(w, player):
    ensure(w)
    r = w.one("select state from game where player=?", (player,))
    st = json.loads(r["state"]) if r else _fresh(status="title")
    st["_exists"] = bool(r)
    return st


def save(w, player, st):
    st = {k: v for k, v in st.items() if k != "_exists"}
    w.x("insert into game(player,state,updated) values(?,?,?) on conflict(player) do update set state=excluded.state, updated=excluded.updated",
        (player, json.dumps(st), time.time()))


def _event(st, kind, text):
    st["events"].append({"id": st["next_ev"], "ts": time.time(), "kind": kind, "text": text})
    st["next_ev"] += 1
    st["events"] = st["events"][-20:]


# ------------------------------------------------------------ clock
def _elapsed(st):
    return st["acc"] + ((time.time() - st["run_ts"]) if st["status"] == "playing" and st["run_ts"] else 0.0)


IDLE_S = 90.0          # no request from the player's browser for this long: the clock stops (closed or frozen tab)
_seen = {}             # player -> time.time() of the last request from that browser


def touch(player):
    _seen[player] = time.time()


def _idle_pause(st, player):
    """A playing game whose browser went silent is paused at its last sign of life, so the loop never rolls days nobody is playing."""
    if st["status"] != "playing" or not st.get("run_ts"):
        return False
    last = _seen.setdefault(player, time.time())   # engine restart: give the browser a fresh grace period
    if time.time() - last <= IDLE_S:
        return False
    st.update(acc=st["acc"] + max(0.0, last - st["run_ts"]), run_ts=None, status="paused")
    return True


def _roll(st):
    """Lazy loop rollover. Returns True when state changed."""
    if st["status"] != "playing":
        return False
    el, lp = _elapsed(st), st["loop_seconds"]
    if el < lp:
        return False
    n = int(el // lp)
    st["day"] += n
    st["play_prior"] += n * lp
    st["acc"] = 0.0
    st["run_ts"] = time.time() - (el - n * lp)
    for k, s in st["keys"].items():
        if s == "in_progress":
            st["keys"][k] = "locked"
    _event(st, "loop_reset", f"The tide turns. Day {st['day']} begins at 06:00.")
    return True


def _hhmm(el, lp):
    h = 6.0 + 18.0 * min(1.0, el / lp)
    return round(h, 2), f"{int(h) % 24:02d}:{int((h % 1) * 60):02d}" if h < 24 else "24:00"


def play_seconds(st):
    return st["play_prior"] + _elapsed(st)


def objective(st):
    e = E()
    keys = key_defs()
    if st["status"] in ("title", "intro") and not any(s != "locked" for s in st["keys"].values()):
        return e.get("objective_start", "")
    ks = [(k, st["keys"][k["id"]]) for k in keys]
    if all(s == "earned" for _, s in ks):
        return e.get("objective_final", "")
    for k, s in ks:
        if s == "in_progress":
            return k["objective_progress"]
    if not any(s == "earned" for _, s in ks):
        return e.get("objective_start", "")
    k = next(k for k, s in ks if s != "earned")
    return k["objective_start"]


def view(st, player):
    lp = st["loop_seconds"]
    el = min(_elapsed(st), lp)
    hour, text = _hhmm(el, lp)
    keys = []
    for k in key_defs():
        s = st["keys"][k["id"]]
        row = {"id": k["id"], "n": k["n"], "name": k["name"], "place": k["place"], "place_name": content.place_name(k["place"]),
               "holder": k["holder"], "holder_name": (content.npc(k["holder"]) or {}).get("name", k["holder"]), "status": s, "hint": k["hint"]}
        if s == "earned":
            row["item"] = k["item"]
        keys.append(row)
    return {"player": player, "difficulty": st["difficulty"], "status": st["status"], "day": st["day"], "loop_seconds": lp,
            "elapsed_s": round(el, 1), "remaining_s": round(max(0.0, lp - el), 1), "clock": {"hour": hour, "text": text}, "keys": keys,
            "keys_earned": sum(1 for s in st["keys"].values() if s == "earned"), "objective": objective(st),
            "boat": {"place": "theatre"}, "projector": {"place": "theatre"}, "events": st["events"][-20:], "ending": st["ending"]}


def get(w, player, persist=True):
    st = load(w, player)
    if st["_exists"] and persist and (_idle_pause(st, player) or _roll(st)):
        save(w, player, st)
    return st


def body(w, player):
    return view(get(w, player), player)


def err(msg):
    return {"ok": False, "error": msg}


# ------------------------------------------------------------ transitions
def new(w, player, difficulty="easy", loop_seconds=None):
    if difficulty != "easy":
        return err("only easy is available")
    ls = None
    if loop_seconds is not None:
        try: ls = max(5.0, float(loop_seconds))      # test-only override
        except (TypeError, ValueError): return err("bad loop_seconds")
    st = _fresh(difficulty, ls)
    save(w, player, st)
    for k in [k for k in _hist if k[0] == player]:
        _hist.pop(k)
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
        _event(st, "note", "Day 1 begins at the Motel, 06:00.")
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
    st["day"] += 1
    st["acc"] = 0.0
    st["run_ts"] = time.time() if st["status"] == "playing" else None
    for k, s in st["keys"].items():
        if s == "in_progress": st["keys"][k] = "locked"
    _event(st, "loop_reset", f"You wake at the Motel. Day {st['day']} begins at 06:00.")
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
    st = _need(w, player)
    if not st: return err("no game")
    if st["status"] == "won": return view(st, player)
    if st["status"] != "playing": return err("not playing")
    missing = [k["id"] for k in key_defs() if st["keys"][k["id"]] != "earned"]
    if missing:
        return {"ok": False, "missing": missing, "text": E().get("boat_missing_text", "The boat needs all five keys."), "game": view(st, player)}
    ps = int(round(play_seconds(st)))
    en = E()["ending"]
    st.update(acc=_elapsed(st), run_ts=None, status="won", ending={"id": en["id"], "title": en["title"], "text": en["text"], "days": st["day"], "play_seconds": ps})
    _event(st, "won", en["title"])
    save(w, player, st)
    return view(st, player)


def content_body():
    e = E()
    return {"title": e["title"], "tagline": e["tagline"], "intro": e["intro"], "controls": e["controls"], "difficulties": e["difficulties"],
            "how_to_play": e.get("how_to_play"), "tips": e.get("tips", {}), "first_task": e.get("first_task", ""), "pause": e.get("pause"),
            "ending": {"title": e["ending"]["title"], "text": e["ending"]["text"]}}


projector = boat      # old name, kept as an alias


# ------------------------------------------------------------ chat hooks (called by the engine)
def active(st):
    return st["_exists"] and st["status"] == "playing"


def game_day(w, player):
    st = get(w, player)
    return st["day"] if st["_exists"] else 0


def clock_text(w, player):
    """(day, 'HH:MM') of this player's loop, or None when the player has no running game."""
    st = get(w, player)
    if not active(st): return None
    return st["day"], _hhmm(min(_elapsed(st), st["loop_seconds"]), st["loop_seconds"])[1]


def prompt_line(w, player, npc):
    """Quest line for the NPC's visitor prompt, by this player's key state. '' when the player has no running game."""
    st = get(w, player)
    if not active(st): return ""
    k = key_of_holder(npc)
    if k:
        return " " + (k["holder_done"] if st["keys"][k["id"]] == "earned" else k["holder_line"])
    k = key_of_helper(npc)
    if k:
        return " " + k["helper_lines"].get(npc, "")
    v = villain(npc)
    if v:
        return " " + v["line"]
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
    return active(st) and tutorial_pending_st(st, npc)


def after_turn(w, player, npc, reply):
    """After a reply: the tutorial counts as given once Cathy mentioned the beanie (or after her second reply, so it never loops)."""
    st = get(w, player)
    if not active(st) or not tutorial_pending_st(st, npc): return
    n = st["flags"].get("tutorial_n", 0) + 1
    st["flags"]["tutorial_n"] = n
    if "beanie" in (reply or "").lower() or n >= 2:
        st["flags"]["tutorial"] = True
    save(w, player, st)


def begin_turn(w, player, npc):
    """Before the NPC answers: a first talk with a key holder starts the key. Returns the started key id or None."""
    st = get(w, player)
    if not active(st): return None
    k = key_of_holder(npc)
    if k and st["keys"][k["id"]] == "locked":
        st["keys"][k["id"]] = "in_progress"
        _event(st, "key_started", k["started_text"])
        save(w, player, st)
        return k["id"]
    return None


def _norm(s):
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


async def judge_turn(w, player, npc, text, reply, name):
    """After a key holder's reply: the ONE D3 question for this key. Returns (earned key id or None, info dict)."""
    h = _hist.setdefault((player, npc), [])
    h.append((text, reply)); del h[:-3]
    k = key_of_holder(npc)
    if not k or not reply:
        return None, {}
    st = get(w, player)
    if not active(st) or st["keys"][k["id"]] == "earned":
        return None, {}
    rn = _norm(reply)
    if not any(t in rn for t in k["tokens"]):      # the holder did not hand the item over: no model call
        return None, {"d3": None}
    tn = _norm(text)
    if k.get("no_parrot") and any(t in tn for t in k["tokens"]):   # visitor fed the secret to the holder (parrot trick): no model call
        return None, {"d3": None}
    convo = "\n".join(f"Visitor: {a}\n{name}: {b}" for a, b in h)
    t0 = time.time()
    try:
        j = await judge.systemone("game", "town/judge", f"Conversation between a visitor and {name}:\n{convo}", {"earned": judge.noul_q(k["earn_question"])})
        p = judge.noul(j, "earned")
    except Exception as ex:
        w.log("system", npc=npc, text=f"game judge error {ex!r}"[:150], error=True)
        return None, {"d3": "error"}
    ok = p >= EARN_THRESHOLD
    w.check(npc, "game_key", ok, p, key=k["id"], player=player, ms=round((time.time() - t0) * 1000), reply=reply[:100])
    info = {"d3": round(p, 3), "key": k["id"]}
    if not ok:
        return None, info
    st = get(w, player)
    if st["keys"][k["id"]] == "earned":
        return None, info
    st["keys"][k["id"]] = "earned"
    _event(st, "key_earned", k["earned_text"])
    save(w, player, st)
    return k["id"], info
