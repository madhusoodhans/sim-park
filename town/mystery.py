"""Visitor mystery mode: hand-written cases (content/mysteries.json), state per player in the world DB (table presence).
No LLM / D3 calls anywhere: clue lines ride in the existing visitor prompt, detection is keyword overlap, solving is string matching."""
import json, random, re, time

from . import content


def _norm(s):
    s = (s or "").lower().replace("'", "").replace("’", "")
    return " " + re.sub(r"[^a-z0-9]+", " ", s).strip() + " "


def cases():
    return content.load("mysteries.json", {}).get("mysteries", [])


def epoch(w, player):
    return int(w.player(player)["mystery_k"] or 0)


def bump(w, player):
    """New mystery epoch: visitor_sid appends -m<k>, so keepers get fresh sessions with this player."""
    w.set_player(player, mystery_k=epoch(w, player) + 1)


def case(cid):
    return next((c for c in cases() if c["id"] == cid), None)


def _npc_name(i):
    return (content.npc(i) or {}).get("name", i)


def _place_of(npc):
    p = content.keeper_of(npc)
    return {"place": p, "place_name": content.place_name(p)} if p else {"place": None, "place_name": None}


def _state(w, player):
    return json.loads(w.player(player)["mystery"] or "null")


def _save(w, player, st):
    w.set_player(player, mystery=json.dumps(st))


def _visit_list(c):
    seen, out = set(), []
    for cl in c["clues"] + c.get("herrings", []):
        if cl["npc"] not in seen:
            seen.add(cl["npc"])
            out.append({"npc": cl["npc"], "name": _npc_name(cl["npc"]), **_place_of(cl["npc"])})
    return out


def start(w, cid=None, player="local"):
    cs = cases()
    c = case(cid) if cid else random.choice(cs)
    if not c:
        return None
    st = {"id": c["id"], "status": "active", "started_ts": time.time(), "found": {}, "attempts": 0}
    _save(w, player, st)
    bump(w, player)
    w.log("director", npc="director", text=c.get("event") or f"Word spreads: {c['title']}.", player=player, op="mystery_start", mystery=c["id"])
    return {"id": c["id"], "title": c["title"], "intro": c["intro"], "visit": _visit_list(c), "n_clues": len(c["clues"]), "started_ts": st["started_ts"]}


def _case_list():
    return [{"id": c["id"], "title": c["title"]} for c in cases()]


def view(w, player="local"):
    out = _view(w, player)
    out["cases"] = _case_list()
    return out


def _view(w, player):
    st = _state(w, player)
    if not st:
        return {"active": False, "status": "none"}
    c = case(st["id"])
    if not c:
        return {"active": False, "status": "none"}
    end = st.get("ended_ts") or time.time()
    clues = [{"id": cl["id"], "npc": cl["npc"], "name": _npc_name(cl["npc"]), **_place_of(cl["npc"]), "note": cl["note"], "found_ts": st["found"][cl["id"]]}
             for cl in c["clues"] if cl["id"] in st["found"]]
    clues.sort(key=lambda x: x["found_ts"])
    out = {"active": st["status"] == "active", "status": st["status"], "id": c["id"], "title": c["title"], "intro": c["intro"],
           "started_ts": st["started_ts"], "elapsed_s": round(end - st["started_ts"], 1), "attempts": st.get("attempts", 0),
           "clues_found": clues, "n_found": len(clues), "n_clues": len(c["clues"]), "visit": _visit_list(c)}
    if st["status"] in ("solved", "abandoned"):
        out["reveal"] = reveal(c)
    return out


def reveal(c):
    return {"culprit": c["culprit"], "where": c["where"], "why": c["motive"]}


def abandon(w, player="local"):
    st = _state(w, player)
    if not st or st["status"] != "active":
        return {"ok": False, "status": st["status"] if st else "none"}
    st.update(status="abandoned", ended_ts=time.time())
    _save(w, player, st)
    bump(w, player)
    return {"ok": True, "status": "abandoned", "reveal": reveal(case(st["id"]))}


def _has(text, phrases):
    return any(_norm(p).strip() and _norm(p) in text for p in phrases)


def solve(w, who="", where="", why="", player="local"):
    st = _state(w, player)
    if not st or st["status"] != "active":
        return None
    c = case(st["id"])
    st["attempts"] = st.get("attempts", 0) + 1
    nw, nwh, ny = _norm(who), _norm(where), _norm(why)
    who_ok = _has(nw, [c["culprit"]] + c.get("aliases", []))
    where_ok = _has(nwh, c.get("where_keywords", [])) if nwh.strip() else None
    why_ok = _has(ny, c.get("why_keywords", [])) if ny.strip() else None
    extras_ok = all(x is not False for x in (where_ok, why_ok))
    if who_ok and extras_ok:
        res = "correct"
    elif who_ok or where_ok or why_ok:
        res = "partly"
    else:
        res = "wrong"
    hint = None
    if res == "correct":
        st.update(status="solved", ended_ts=time.time(), solved_ts=time.time())
    else:
        if who_ok:
            bad = [n for n, x in (("where it is now", where_ok), ("why they did it", why_ok)) if x is False]
            hint = "You have the right person, but check " + " and ".join(bad) + "."
        else:
            miss = [cl for cl in c["clues"] if cl["id"] not in st["found"]]
            if miss:
                m = miss[0]
                hint = f"You have not yet heard what {_npc_name(m['npc'])} at the {_place_of(m['npc'])['place_name']} knows."
            else:
                hint = c["hint_general"]
    _save(w, player, st)
    if res == "correct":
        bump(w, player)
    out = {"result": res, "who_ok": who_ok, "where_ok": where_ok, "why_ok": why_ok, "hint": hint, "attempts": st["attempts"],
           "elapsed_s": round((st.get("ended_ts") or time.time()) - st["started_ts"], 1)}
    if res == "correct":
        out["reveal"] = reveal(c)
        out["status"] = "solved"
    else:
        out["status"] = "active"
    return out


def prompt_line(w, npc, player="local"):
    """One short line for the keeper's visitor prompt, only for keepers holding clues (unfound ones) or a red herring. '' otherwise."""
    st = _state(w, player)
    if not st or st["status"] != "active":
        return ""
    c = case(st["id"])
    facts = [cl["text"] for cl in c["clues"] if cl["npc"] == npc and cl["id"] not in st["found"]]
    facts += [h["text"] for h in c.get("herrings", []) if h["npc"] == npc]
    if not facts:
        return ""
    return f" Something you know about {c['title']}: " + "; ".join(facts) + ". Share it only if the visitor asks about it."


def detect(w, npc, reply, player="local"):
    """Keyword-overlap check of the keeper's reply; marks and returns newly found clues (dicts) for this npc."""
    st = _state(w, player)
    if not st or st["status"] != "active" or not reply:
        return []
    c = case(st["id"])
    t = _norm(reply)
    new = []
    for cl in c["clues"]:
        if cl["npc"] != npc or cl["id"] in st["found"]:
            continue
        hits = sum(1 for k in cl["keywords"] if _norm(k).strip() in t)
        if hits >= cl.get("min", 2):
            st["found"][cl["id"]] = time.time()
            new.append({"id": cl["id"], "npc": npc, "name": _npc_name(npc), **_place_of(npc), "note": cl["note"]})
    if new:
        _save(w, player, st)
        for n in new:
            w.log("system", npc=npc, text=f"mystery clue found: {n['id']}", player=player, op="mystery_clue", mystery=c["id"])
        n_found = len(st["found"])
        for n in new:
            n["n_found"] = n_found; n["n_clues"] = len(c["clues"])
    return new
