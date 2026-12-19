#!/usr/bin/env python3
"""Check the Phase 2 conversation features through the dev engine API (:8691) with throw-away test players.

  .venv/bin/python scripts/talk_check.py [--api http://127.0.0.1:8691] [--tutorial 2]

1. Player A: overheard scene at City Hall (Gideon + Laura), polled until the scene arrives; the same near call again is rate limited.
2. Player B at the same stage: the scene comes from the cache at once (no model call).
3. Player A after 30 s of play: a helper walks up (approach). A short answer goes through /api/player/say in the same session.
4. Cathy's first chat for N fresh players: prints the reply and whether it mentions the yellow beanie.
Prints the lines, the engine's talk stats, and the meter requests added during the run. Exit 0 when everything worked."""
import argparse, json, random, sqlite3, sys, time, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("--api", default="http://127.0.0.1:8691"); ap.add_argument("--tutorial", type=int, default=2)
a = ap.parse_args()


def http(path, body=None, player="local", timeout=180):
    req = urllib.request.Request(a.api + path, data=json.dumps(body if body is not None else {}).encode() if body is not None or path.endswith(("/new", "/start")) else None,
                                 headers={"Content-Type": "application/json", "X-Player": player}, method="POST" if body is not None or path.endswith(("/new", "/start")) else "GET")
    return json.load(urllib.request.urlopen(req, timeout=timeout))


def new_player(tag):
    pid = f"talk-{tag}-{random.randrange(16**5):05x}"
    http("/api/game/new", {"difficulty": "easy"}, pid); g = http("/api/game/start", None, pid)
    assert g["status"] == "playing", g
    return pid


def poll(pid, npcs, kind, tries=30, gap=1.5):
    for i in range(tries):
        r = http("/api/player/near", {"npcs": npcs}, pid)
        if r.get(kind): return r
        time.sleep(gap)
    return r


def meter_count(t0):
    c = sqlite3.connect("file:data/meter.db?mode=ro", uri=True)
    n = c.execute("select count(*) from req where ts>=? and path like '%chat%'", (t0,)).fetchone()[0]
    sc = c.execute("select count(*) from req where ts>=? and agent='scene'", (t0,)).fetchone()[0]
    return n, sc


ok = True
t_all = time.time()
st0 = http("/api/talk/stats")
# 1. scene
A = new_player("a")
npcs = [{"id": "gideon", "d": 8.0}, {"id": "laura", "d": 9.5}]
t0 = time.time()
r = poll(A, npcs, "scene", tries=40)
sc = r.get("scene")
print(f"== scene for A ({time.time() - t0:.1f} s, cached={sc and sc['cached']}, kind={sc and sc['kind']})")
for ln in (sc or {}).get("lines", []): print(f"   {ln['name']}: {ln['text']}")
ok &= bool(sc) and len(sc["lines"]) >= 3
again = http("/api/player/near", {"npcs": npcs}, A)
print("   second near call right after:", {k: bool(v) for k, v in again.items() if k in ("scene", "approach", "pending")})
ok &= not again.get("scene")
# 2. cache for another player at the same stage
B = new_player("b")
t0 = time.time()
rb = http("/api/player/near", {"npcs": npcs}, B)
scb = rb.get("scene")
print(f"== scene for B: cached={scb and scb['cached']} in {time.time() - t0:.2f} s (same lines: {bool(scb) and scb['lines'] == sc['lines']})")
ok &= bool(scb) and scb["cached"]
# 3. approach after 30 s of play (fresh player, so it is not mixed up with the scene polling above)
A = new_player("c"); t_play = time.time()
wait = 33
print(f"== waiting {wait:.0f} s of play time for the first approach")
time.sleep(wait)
cands = [{"id": "richard", "d": 14.0}, {"id": "emma", "d": 25.0}, {"id": "pip", "d": 20.0}]
t0 = time.time()
r = poll(A, cands, "approach", tries=40, gap=2)
ap_ = r.get("approach")
print(f"== approach for A ({time.time() - t0:.1f} s): {ap_ and ap_['name']} ({ap_ and ap_['kind']}): {ap_ and ap_['line']}")
ok &= bool(ap_)
if ap_:
    rep = http("/api/player/say", {"npc": ap_["npc"], "text": "Yes please, I am looking for the boat registration number. Can you help?"}, A, timeout=120)
    print("   you answer yes ->", ap_["name"], ":", rep.get("reply"))
    ok &= bool(rep.get("reply"))
    again = http("/api/player/near", {"npcs": cands}, A)
    print("   another approach right away?", bool(again.get("approach")), "(must be False)")
    ok &= not again.get("approach") and not again.get("pending")
# 4. Cathy's tutorial
hits = 0
for i in range(a.tutorial):
    P = new_player(f"t{i}")
    rep = http("/api/player/say", {"npc": "cathy", "text": random.choice(["Hello", "Hi there, where am I?", "Good morning"])}, P, timeout=120)
    txt = rep.get("reply") or ""
    b = "beanie" in txt.lower()
    hits += b
    print(f"== Cathy first chat {i + 1}: beanie={b}: {txt}")
print(f"   tutorial beanie mention: {hits}/{a.tutorial}")
ok &= hits == a.tutorial
st1 = http("/api/talk/stats")
n, sc_n = meter_count(t_all)
mins = (time.time() - t_all) / 60
print(f"== talk stats: scenes generated +{st1['scenes_generated'] - st0['scenes_generated']}, cached +{st1['scenes_cached'] - st0['scenes_cached']}, "
      f"approaches +{st1['approaches'] - st0['approaches']}, errors +{st1['errors'] - st0['errors']}; scene p50 {st1['scene_ms']['p50']} ms, approach p50 {st1['approach_ms']['p50']} ms")
print(f"== meter: {n} chat requests in {mins:.1f} min ({sc_n} from scene generation); the rest are the approach / chat turns above")
print("OK" if ok else "FAILED")
sys.exit(0 if ok else 1)
