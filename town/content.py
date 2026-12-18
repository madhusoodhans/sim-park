"""Loaders for content/ (read-only ground truth). Falls back to town/tests/fixtures when content/ is incomplete."""
import csv, functools, glob, json, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CONTENT = os.environ.get("TOWN_CONTENT", os.path.join(ROOT, "content"))
FIX = os.path.join(os.path.dirname(__file__), "tests", "fixtures")


def path(name):
    p = os.path.join(CONTENT, name)
    if os.path.exists(p):
        return p
    return os.path.join(FIX, name)


def load(name, default=None):
    p = path(name)
    if not os.path.exists(p):
        return default
    return json.load(open(p))


@functools.lru_cache(None)
def town():
    return load("town.json", {"name": "Sim Park", "places": [], "start_day": 1})


@functools.lru_cache(None)
def npcs_all():
    d = load("npcs.json", [])
    return d["npcs"] if isinstance(d, dict) else d


def npcs():
    return sorted([n for n in npcs_all() if n["id"] != "director" and n.get("role") != "director"],
                  key=lambda n: (n.get("tier", 9), n["id"]))


def npc(i):
    return next((n for n in npcs_all() if n["id"] == i), None)


def places():
    return [p["id"] for p in town().get("places", [])]


def place_name(pid):
    return next((p.get("name", pid) for p in town().get("places", []) if p["id"] == pid), pid)


def resolve_place(s):
    """Map a free-text place to a place id (id, name, or substring)."""
    s = (s or "").strip().lower()
    for p in town().get("places", []):
        if s in (p["id"].lower(), p.get("name", "").lower()):
            return p["id"]
    for p in town().get("places", []):
        if s and (s in p["id"].lower() or s in p.get("name", "").lower() or p.get("name", "").lower() in s):
            return p["id"]
    return None


@functools.lru_cache(None)
def tasks():
    out = {"ledger": [], "code": [], "lore": []}
    for t in load("ledger_tasks.json", []):
        out["ledger"].append(t)
    for t in load("code_tasks.json", []):
        t.setdefault("skill", "code"); out["code"].append(t)
    for q in load("lore_qa.json", []):
        out["lore"].append({"id": q["id"], "skill": "lore", "prompt": f"Archive question (book: {q['book']}): {q['question']}",
                            "accept": q["accept"], "answer": q["answer"], "book": q["book"]})
    return out


def task(tid):
    for lst in tasks().values():
        for t in lst:
            if t["id"] == tid:
                return t


def events():
    return load("events.json", [])


def visitors():
    return load("visitors.json", [])


def world_facts():
    d = load("world_facts.json", [])
    return [f if isinstance(f, str) else (f.get("fact") or f.get("text") or json.dumps(f)) for f in d]


def _tok(s):
    return set(re.findall(r"[a-z0-9]{3,}", s.lower()))


def relevant_facts(text, k=4):
    t = _tok(text)
    sc = sorted(((len(t & _tok(f)), f) for f in world_facts()), reverse=True)
    return [f for s, f in sc[:k] if s > 0]


@functools.lru_cache(None)
def books():
    out = {}
    for p in glob.glob(os.path.join(CONTENT, "lore", "*.md")) + glob.glob(os.path.join(FIX, "lore", "*.md")):
        out.setdefault(os.path.splitext(os.path.basename(p))[0].lower(), p)
    return out


def book_names():
    return sorted(books())


def read_book(book, query, k=3, maxc=1400):
    b = re.sub(r"\.md$", "", (book or "").lower().replace(" ", "_"))
    p = books().get(b) or next((v for kk, v in books().items() if b in kk or kk in b), None)
    paths = [p] if p else list(books().values())   # unknown book: search all
    q = _tok(query or "")
    scored = []
    for pp in paths:
        txt = open(pp).read()
        for para in re.split(r"\n\s*\n", txt):
            para = para.strip()
            if len(para) < 20:
                continue
            scored.append((len(q & _tok(para)), para))
    scored.sort(key=lambda x: -x[0])
    hits = [p_ for s, p_ in scored[:k] if s > 0] or [p_ for s, p_ in scored[:1]]
    return "\n\n".join(hits)[:maxc * k] if hits else "No such book."


def ledger_path(name):
    n = os.path.splitext(os.path.basename(name))[0]
    for d in (os.path.join(CONTENT, "ledgers"), os.path.join(FIX, "ledgers")):
        p = os.path.join(d, n + ".csv")
        if os.path.exists(p):
            return p


def ledger_names():
    s = set()
    for d in (os.path.join(CONTENT, "ledgers"), os.path.join(FIX, "ledgers")):
        s |= {os.path.splitext(f)[0] for f in glob.glob(os.path.join(d, "*.csv")) and [os.path.basename(x) for x in glob.glob(os.path.join(d, "*.csv"))]}
    return sorted(s)


def read_ledger(name, flt=None, maxrows=25):
    p = ledger_path(name or "")
    if not p:
        return f"No such ledger. Ledgers: {', '.join(ledger_names())}"
    rows = list(csv.DictReader(open(p)))
    if flt:
        m = re.match(r"\s*(\w+)\s*(=|==|~|contains)\s*(.+)$", flt)
        if m:
            col, op, val = m.groups(); val = val.strip().strip("'\"").lower()
            rows = [r for r in rows if (val in str(r.get(col, "")).lower() if op in ("~", "contains") else str(r.get(col, "")).lower() == val)]
        else:
            rows = [r for r in rows if flt.lower() in " ".join(r.values()).lower()]
    sums = {}
    for c in (rows[0].keys() if rows else []):
        try:
            sums[c] = round(sum(float(r[c]) for r in rows), 4)
        except (ValueError, TypeError):
            pass
    head = ",".join(rows[0].keys()) if rows else ""
    lines = [",".join(str(v) for v in r.values()) for r in rows[:maxrows]]
    more = f"\n... {len(rows) - maxrows} more rows" if len(rows) > maxrows else ""
    return f"{len(rows)} rows. columns: {head}\n" + "\n".join(lines) + more + f"\nColumn sums over all {len(rows)} rows: {json.dumps(sums)}"


# ---- shop keepers (one per place, content/keepers.json)
def keepers():
    return load("keepers.json", {})


def keeper_of(npc_id):
    """The place this NPC keeps by day, or None."""
    return next((p for p, k in keepers().items() if k.get("npc") == npc_id), None)


def shop_sheet(place):
    k = keepers().get(place)
    if not k:
        return None
    return {"place": place, "place_name": place_name(place), "npc": k["npc"], "npc_name": (npc(k["npc"]) or {}).get("name", k["npc"]),
            "title": k.get("title"), "hours": k.get("hours"), "items": k.get("items", []), "notes": k.get("notes", [])}


def keeper_qa():
    return load("keeper_qa.json", [])


DAY_START, DAY_END = 7.0, 19.0


def is_day(hour):
    return DAY_START <= hour < DAY_END


# ---- Escape Sim Park (content/escape.json)
@functools.lru_cache(None)
def escape():
    return load("escape.json", {"keys": [], "villains": []})


def stations():
    """npc id -> {"place", "activity"} for key holders and villains: they stay at their place all game long."""
    e = escape()
    out = {k["holder"]: {"place": k["place"], "activity": k.get("holder_activity") or f"minding the {place_name(k['place'])}"} for k in e.get("keys", [])}
    for v in e.get("villains", []):
        out[v["id"]] = {"place": v["place"], "activity": v.get("activity") or "keeping busy"}
    for c in e.get("companions", []):     # helpers who stand at a place so that every key place has 2+ people (ambient scenes)
        out.setdefault(c["id"], {"place": c["place"], "activity": c.get("activity") or "keeping busy"})
    return out
