"""Dev measurement: NPC per-frame motion while the town reshuffles (fake /api/npcs: places flip, people arrive).
  .venv/bin/python scripts/measure_npc.py [SECONDS]"""
import os, sys, time, json, math
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
key = open(os.path.join(ROOT, "ui", ".access-key")).read().strip()
N = float(sys.argv[1]) if len(sys.argv) > 1 else 60
T0 = time.time()
def handler(route):
    r = route.fetch(); d = r.json(); ph = int((time.time() - T0) / 15)
    for i, n in enumerate(d):
        if n["id"] in ("cathy", "pip", "grace") and ph % 2 == 1: n["place"] = "park"      # three people move to the park, then back
        if i % 5 == ph % 5: n["active"] = 0 if ph % 3 == 0 else n["active"]
    route.fulfill(response=r, json=d)
SAMPLER = """() => { window.__rec = [];
 const f = (t) => { const w = window.__walk; const npc = {}; for (const [k, v] of w.npc) npc[k] = [v.x, v.z, v.walking];
   window.__rec.push({ t, p: [w.player.x, w.player.z], npc }); requestAnimationFrame(f); }; requestAnimationFrame(f); }"""
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 800, "height": 500})
    pg.route("**/api/npcs", handler)
    pg.goto(f"http://127.0.0.1:8690/?q=low&hooks=1&key={key}"); time.sleep(12)
    pg.get_by_role("button", name="Play", exact=True).click(); time.sleep(3)
    pg.get_by_role("button", name="Skip intro").click(); time.sleep(1)
    pg.get_by_role("button", name="Start the day").click(); time.sleep(4)
    pg.evaluate(SAMPLER); time.sleep(N)
    rec = pg.evaluate("window.__rec"); b.close()
worst = []; present = {}
for a, c in zip(rec, rec[1:]):
    dt = (c["t"] - a["t"]) / 1000
    for k, v in c["npc"].items():
        if k in a["npc"]:
            d = math.dist(a["npc"][k][:2], v[:2]); worst.append((round(d / dt, 2), round(d, 2), round(dt, 2), k))
        else: present[k] = present.get(k, 0) + 1
    for k in a["npc"]:
        if k not in c["npc"]: present[k + "-gone"] = present.get(k + "-gone", 0) + 1
worst.sort(reverse=True)
print("frames", len(rec), "appear/disappear events:", present)
print("top per-frame speeds m/s (speed, d, dt, id):", worst[:8])
print("walking samples:", sum(1 for r in rec for v in r["npc"].values() if v[2]), "npc count range:", min(len(r["npc"]) for r in rec), max(len(r["npc"]) for r in rec))
print("frames with step > 0.6 m:", sum(1 for w in worst if w[1] > 0.6))
