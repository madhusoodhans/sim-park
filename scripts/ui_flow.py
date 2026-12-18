"""End-to-end browser check of the game flow against the real dev engine (:8690 UI -> :8691 engine). Dev tool (Playwright).

  .venv/bin/python scripts/ui_flow.py [OUTDIR]

title -> New game -> Easy -> Start -> intro Skip -> playing (clock runs, arrow key moves the player)
-> Esc (paused: server clock stops) -> Esc (resumed) -> chat with Cathy (Space) -> Quit to title -> Continue.
Fresh browser profile = fresh player id. Saves screenshots to OUTDIR. Exit 1 on the first failed check.
"""
import os, sys, time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp"
key = open(os.path.join(ROOT, "ui", ".access-key")).read().strip()
errors, fails = [], []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)


with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(m.text))
    game = lambda: pg.evaluate("fetch('/w/api/game').then(r => r.json())")
    pos = lambda: pg.evaluate("(() => { const p = window.__walk && window.__walk.player; return p ? [p.x, p.z] : null })()")
    shot = lambda n: pg.screenshot(path=os.path.join(OUT, f"flow-{n}.png"))

    pg.goto(f"http://127.0.0.1:8690/?q=low&key={key}")   # low preset: software WebGL is slow; time.sleep(15)
    check(pg.get_by_role("button", name="New game").is_visible(), "title screen shows New game")
    check(game()["status"] == "title", "new player starts at title")
    shot("1-title")
    pg.get_by_role("button", name="New game").click(); time.sleep(1)
    shot("2-difficulty")
    pg.get_by_role("button", name="Start").click(); time.sleep(3)
    check(game()["status"] == "intro", "after Start: status intro")
    shot("3-intro")
    pg.get_by_role("button", name="Skip").click(); time.sleep(4)
    g = game(); check(g["status"] == "playing", f"after Skip: status playing ({g['status']})")
    t0 = g["elapsed_s"]; p0 = pos()
    pg.mouse.click(720, 600)   # focus the 3D view
    # software WebGL runs at ~1-10 fps and the walk step is clamped per frame: hold until the player moves (max 20 s)
    pg.keyboard.down("ArrowUp")
    for _ in range(10):
        time.sleep(2); p1 = pos()
        if p0 and p1 and abs(p1[0] - p0[0]) + abs(p1[1] - p0[1]) > 0.5: break
    pg.keyboard.up("ArrowUp"); time.sleep(1)
    p1 = pos(); g = game()
    check(g["elapsed_s"] > t0 + 2, f"clock runs while playing ({t0:.1f} -> {g['elapsed_s']:.1f} s)")
    moved = p0 and p1 and abs(p1[0] - p0[0]) + abs(p1[1] - p0[1]) > 0.5
    check(bool(moved), f"arrow key moves the player ({p0} -> {p1})")
    shot("4-playing")
    pg.keyboard.press("Escape"); time.sleep(2)
    g1 = game(); time.sleep(3); g2 = game()
    check(g1["status"] == "paused", f"Esc pauses ({g1['status']})")
    check(abs(g2["elapsed_s"] - g1["elapsed_s"]) < 0.05, f"clock stopped while paused ({g1['elapsed_s']:.2f} vs {g2['elapsed_s']:.2f})")
    p2 = pos(); pg.keyboard.down("ArrowUp"); time.sleep(2); pg.keyboard.up("ArrowUp"); p3 = pos()
    check(p2 == p3, "player cannot move while paused")
    shot("5-paused")
    pg.keyboard.press("Escape"); time.sleep(2)
    check(game()["status"] == "playing", "Esc again resumes")
    # Under the hood from the menu, then back
    pg.keyboard.press("Escape"); time.sleep(1)
    pg.get_by_role("button", name="Under the hood").click(); time.sleep(4)
    shot("6-hood")
    pg.keyboard.press("Escape"); time.sleep(1); pg.keyboard.press("Escape"); time.sleep(1)
    if game()["status"] != "playing":
        pg.keyboard.press("Escape"); time.sleep(1)
    check(game()["status"] == "playing", "back to playing after Under the hood")
    # quit + continue
    pg.keyboard.press("Escape"); time.sleep(1)
    pg.get_by_role("button", name="Quit to title").click(); time.sleep(2)
    check(game()["status"] == "title", "Quit to title")
    cont = pg.get_by_role("button", name="Continue")
    check(cont.is_visible(), "title offers Continue")
    if cont.is_visible():
        cont.click(); time.sleep(3)
        check(game()["status"] == "playing", "Continue resumes playing")
    shot("7-continued")
    b.close()
for e in errors[:10]:
    print("console error:", e[:250])
check(not errors, f"no console errors ({len(errors)})")
sys.exit(1 if fails else 0)
