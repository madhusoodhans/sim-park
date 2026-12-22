"""End-to-end check of the win path: playing -> all 5 keys (written straight into the dev DB) -> stand at the boat -> E -> finale -> win screen.
Dev tool (Playwright, software WebGL). Uses the dev engine on :8691 via the UI on :8690 and data/town.db.

  .venv/bin/python scripts/win_flow.py [OUTDIR]
"""
import json, os, sqlite3, sys, time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp"
key = open(os.path.join(ROOT, "ui", ".access-key")).read().strip()
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)


def grant_all(player):
    db = sqlite3.connect(os.path.join(ROOT, "data", "town.db"), timeout=10)
    st = json.loads(db.execute("select state from game where player=?", (player,)).fetchone()[0])
    st["keys"] = {k: "earned" for k in st["keys"]}
    db.execute("update game set state=? where player=?", (json.dumps(st), player)); db.commit(); db.close()


with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    ctx = b.new_context(viewport={"width": 1280, "height": 720})
    pg = ctx.new_page()
    game = lambda: pg.evaluate("fetch('/w/api/game').then(r => r.json())")
    shot = lambda n: pg.screenshot(path=os.path.join(OUT, f"win-{n}.png"), timeout=120000)
    pg.set_default_timeout(240000)
    pg.goto("http://127.0.0.1:8690/?q=medium&hooks=1")
    pg.get_by_label("Your name").wait_for(timeout=120000)
    pg.get_by_label("Your name").fill("Winner"); pg.get_by_label("Email (optional)").fill("winner@example.com"); pg.get_by_label("Access key").fill(key)
    pg.get_by_role("radio", name="Male", exact=True).click()
    pg.get_by_role("button", name="Start").click(); time.sleep(4)
    pg.wait_for_selector(".w3-loading", state="detached", timeout=240000); pg.get_by_role("button", name="Play", exact=True).click(); time.sleep(3)
    pg.get_by_role("button", name="Skip intro").click(); time.sleep(1)
    pg.get_by_role("button", name="Start the day").click(); time.sleep(4)
    pg.wait_for_selector(".g-hud:not([hidden])", timeout=60000)
    check(game()["status"] == "playing", "playing")
    vid = pg.evaluate("fetch('/w/api/access').then(r => r.json())")["player"]   # the web server tells the owner their own player id
    grant_all(vid); time.sleep(6)   # the UI polls the game view
    g = game(); check(g.get("keys_earned") == 5, f"5 keys earned ({g.get('keys_earned')})")
    shot("1-all-keys")
    # stand at the boat's use point, facing it
    pg.evaluate("""(() => { const w = window.__walk; const B = window.__BOAT; if (B) { w.player.x = B.useX; w.player.z = B.useZ; } return !!B })()""")
    time.sleep(8); shot("2-at-boat")
    check(pg.get_by_text("Start the boat", exact=False).count() > 0, "boat prompt says Start the boat")
    pg.mouse.click(640, 400); pg.keyboard.press("KeyE"); time.sleep(3)
    g = game(); check(g["status"] == "won", f"boat -> won ({g['status']})")
    for i, t in enumerate((4, 9, 15)):
        time.sleep(t - (4, 9, 15)[i - 1] if i else 4); shot(f"3-finale-{t}s")
    for _ in range(30):
        if pg.get_by_text("You're out").count(): break
        time.sleep(2)
    check(pg.get_by_text("You're out").count() > 0, "win screen shows")
    check(pg.get_by_role("heading", name="Game over", exact=True).is_visible(), "win screen shows the Game over title")
    check(pg.get_by_text("Days", exact=True).count() == 0 and pg.get_by_text("Total time").count() > 0, "win screen: total time, no days")
    check(pg.get_by_text("Your time:", exact=False).count() > 0, "win screen shows 'Your time: Nd Hh'")
    import re
    tt = pg.get_by_text("Your time:", exact=False).first.inner_text()
    check(re.search(r"\d+d \d+h", tt) is not None, f"time is in 'Nd Hh' format ({tt!r})")
    check(pg.get_by_role("heading", name="Leaderboard").is_visible(), "win screen has the leaderboard")
    check(pg.get_by_alt_text("AMD").is_visible() and pg.get_by_alt_text("vLLM Semantic Router").is_visible(), "logos show on the win screen")
    shot("4-win")
    b.close()
# test run: take its row off the public leaderboard
_c = sqlite3.connect(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "town.db"), timeout=30)
_c.execute("delete from leaderboard where name='Winner'"); _c.commit(); _c.close()
print("FAILED: " + "; ".join(fails) if fails else "ALL OK")
sys.exit(1 if fails else 0)
