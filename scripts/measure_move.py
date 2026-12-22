"""Dev measurement: hold ArrowUp for N s (player keeps moving?), record NPC per-frame jumps, check pause on hidden tab.
  .venv/bin/python scripts/measure_move.py [SECONDS]"""
import os, sys, time, json
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
key = open(os.path.join(ROOT, "ui", ".access-key")).read().strip()
N = float(sys.argv[1]) if len(sys.argv) > 1 else 30
SAMPLER = """() => { window.__rec = []; let last = performance.now();
 const f = (t) => { const w = window.__walk; const npc = {}; for (const [k, v] of w.npc) npc[k] = [v.x, v.z];
   window.__rec.push({ t, p: [w.player.x, w.player.z], npc, keys: w.keys.size }); requestAnimationFrame(f); }; requestAnimationFrame(f); }"""
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 960, "height": 600})
    game = lambda: pg.evaluate("fetch('/w/api/game').then(r => r.json())")
    pg.goto(f"http://127.0.0.1:8690/?q=low&hooks=1&key={key}"); time.sleep(12)
    pg.get_by_role("button", name="Play", exact=True).click(); time.sleep(3)
    pg.get_by_role("button", name="Skip intro").click(); time.sleep(1)
    pg.get_by_role("button", name="Start the day").click(); time.sleep(4)
    print("status", game()["status"])
    pg.mouse.click(480, 400)
    pg.evaluate(SAMPLER)
    pg.keyboard.down("ArrowUp")
    t0 = time.time()
    while time.time() - t0 < N: time.sleep(1)
    pg.keyboard.up("ArrowUp")
    rec = pg.evaluate("window.__rec")
    # player progress in 5 s buckets
    import math
    t_start = rec[0]["t"]; buckets = {}
    for a, c in zip(rec, rec[1:]):
        k = int((c["t"] - t_start) / 5000); buckets[k] = buckets.get(k, 0) + math.dist(a["p"], c["p"])
    print("player metres per 5s bucket:", [round(buckets[k], 1) for k in sorted(buckets)])
    print("player start/end:", [round(v, 1) for v in rec[0]["p"]], [round(v, 1) for v in rec[-1]["p"]])
    print("keys held at end of each ~5s:", [r["keys"] for r in rec[::max(1, len(rec)//8)]])
    # NPC jumps
    worst = []
    for a, c in zip(rec, rec[1:]):
        dt = (c["t"] - a["t"]) / 1000
        for k, v in c["npc"].items():
            if k in a["npc"]:
                d = math.dist(a["npc"][k], v)
                if dt > 0: worst.append((d / dt, d, dt, k))
    worst.sort(reverse=True); print("frames", len(rec), "top NPC speeds (m/s, d, dt, id):", [tuple(round(x, 2) if not isinstance(x, str) else x for x in w) for w in worst[:6]])
    # hidden tab
    g0 = game(); print("day/elapsed before hide", g0["day"], g0["elapsed_s"], g0["status"])
    pg.evaluate("Object.defineProperty(document, 'hidden', {value: true, configurable: true}); Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true}); document.dispatchEvent(new Event('visibilitychange'))")
    time.sleep(6); g1 = game(); print("after hide 6s:", g1["status"], g1["elapsed_s"])
    b.close()
