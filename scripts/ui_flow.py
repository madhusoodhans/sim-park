"""End-to-end browser check of the game flow against the real dev engine (:8690 UI -> :8691 engine). Dev tool (Playwright).

  .venv/bin/python scripts/ui_flow.py [OUTDIR]

onboarding form (name, email, key, Male/Female cards) -> title (logos, Leaderboard) -> Play -> cold open -> Skip intro -> How to play -> Start the day -> playing (clock runs, arrow key moves the player)
-> Esc (paused: server clock stops) -> Esc (resumed) -> chat with Cathy (Space) -> Behind the scenes -> Quit to title -> Continue.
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
    pg.set_default_timeout(120000)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(m.text))
    game = lambda: pg.evaluate("fetch('/w/api/game').then(r => r.json())")
    pos = lambda: pg.evaluate("(() => { const p = window.__walk && window.__walk.player; return p ? [p.x, p.z] : null })()")
    shot = lambda n: pg.screenshot(path=os.path.join(OUT, f"flow-{n}.png"), timeout=150000)

    # onboarding: a fresh browser has no cookie, so the form shows first (3 fields, inline validation, wrong key under the key field)
    pg.goto("http://127.0.0.1:8690/?q=low")
    pg.get_by_label("Your name").wait_for(timeout=60000)
    check(pg.get_by_label("Access key").is_visible() and pg.get_by_label("Email (optional)").is_visible(), "onboarding form shows name, email and key")
    check(pg.get_by_role("radio", name="Male", exact=True).is_visible() and pg.get_by_role("radio", name="Female", exact=True).is_visible(), "onboarding shows the Male and Female cards")
    check(pg.get_by_alt_text("AMD").is_visible() and pg.get_by_alt_text("vLLM Semantic Router").is_visible(), "both logos show on the onboarding screen")
    shot("0a-onboarding")
    pg.get_by_label("Your name").fill("A"); pg.get_by_label("Email (optional)").fill("nope"); pg.get_by_label("Access key").fill("x"); pg.get_by_role("button", name="Start").click(); time.sleep(.5)
    check(pg.get_by_text("Use at least 2 characters").is_visible() and pg.get_by_text("Enter a valid email").is_visible(), "inline validation messages")
    check(pg.get_by_text("Choose Male or Female").is_visible(), "a missing character choice is flagged")
    shot("0b-onboarding-errors")
    pg.get_by_label("Your name").fill("Tester-Ann"); pg.get_by_label("Email (optional)").fill("tester@example.com"); pg.get_by_label("Access key").fill("wrong-key-123")
    pg.get_by_role("radio", name="Female", exact=True).click(); time.sleep(.3)
    check(pg.get_by_role("radio", name="Female", exact=True).get_attribute("aria-checked") == "true", "Female card selects")
    pg.get_by_role("button", name="Start").click(); time.sleep(2)
    check(pg.get_by_text("That key is not valid").is_visible(), "wrong key: error under the key field")
    shot("0c-onboarding-bad-key")
    pg.get_by_label("Access key").fill(key); pg.get_by_role("button", name="Start").click(); time.sleep(4)
    pg.wait_for_selector(".w3-loading", state="detached", timeout=240000)
    check(pg.get_by_role("button", name="Play", exact=True).is_visible(), "title screen shows Play")
    check(game()["status"] == "title", "new player starts at title")
    check(pg.get_by_text("Welcome").count() > 0, "title greets the player by name")
    check(pg.get_by_role("button", name="Leaderboard").is_visible(), "title has a Leaderboard button")
    check(pg.get_by_alt_text("AMD").is_visible() and pg.get_by_alt_text("vLLM Semantic Router").is_visible(), "both logos show on the title screen")
    shot("1-title")
    pg.get_by_role("button", name="Leaderboard").click(); time.sleep(1.5)
    check(pg.get_by_role("dialog", name="Leaderboard").is_visible(), "Leaderboard opens from the title")
    shot("1b-leaderboard")
    pg.keyboard.press("Escape"); time.sleep(.8)
    pg.get_by_role("button", name="Play", exact=True).click(); time.sleep(3)
    check(game()["status"] == "intro", "after Play: status intro")
    shot("2-cold-open")
    pg.get_by_role("button", name="Skip intro").click(); time.sleep(1)
    check(pg.get_by_role("button", name="Start the day").is_visible(), "How to play card shows Start the day")
    shot("3-how-to-play")
    pg.get_by_role("button", name="Start the day").click(); time.sleep(4)
    pg.wait_for_selector(".g-hud:not([hidden])", timeout=60000)   # the HUD stays hidden during the arrival cutscene
    g = game(); check(g["status"] == "playing", f"after Start the day: status playing ({g['status']})")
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
    check(pg.get_by_text("Day 1", exact=False).count() > 0, "HUD shows the day (Day 1)")
    br = lambda alt: pg.get_by_alt_text(alt).bounding_box()
    boxes = {"vllm": br("vLLM Semantic Router"), "amd": br("AMD"), "clock": pg.locator(".g-hud-l").bounding_box(), "pause": pg.locator(".g-hud-pause").bounding_box(), "nb": pg.locator(".g-hud-nb").bounding_box(), "keys": pg.locator(".g-hud-keys").bounding_box()}
    hit = lambda a, c: a["x"] < c["x"] + c["width"] and c["x"] < a["x"] + a["width"] and a["y"] < c["y"] + c["height"] and c["y"] < a["y"] + a["height"]
    check(all(boxes.values()), "logos and HUD items all visible")
    bad = [f"{p}/{q}" for p, q in (("vllm", "clock"), ("vllm", "keys"), ("amd", "pause"), ("amd", "nb"), ("amd", "keys"), ("vllm", "amd"), ("pause", "nb")) if boxes[p] and boxes[q] and hit(boxes[p], boxes[q])]
    check(not bad, f"logos do not overlap HUD items ({bad})")
    check(pg.get_by_text("left", exact=False).count() > 0, "HUD shows time left until sunset")
    shot("4-playing")
    # guided first key: stand next to the first holder; the guide card and the "Talk to" prompt must not overlap
    gk = game(); holder = next((k["holder"] for k in gk["keys"] if k["status"] != "earned"), None)
    check(pg.locator(".g-guide").count() > 0, "guide card is showing for a first-time player")
    hp = pg.evaluate(f"(() => {{ const p = window.__L && window.__L.npc.get({holder!r}); return p ? [p.x, p.z] : null }})()") if holder else None
    if hp:
        pg.evaluate(f"window.__teleport({hp[0] + 1.6}, {hp[1]})")
        for _ in range(30):
            if pg.locator(".g-prompt").count() and pg.locator(".g-prompt").first.is_visible(): break
            time.sleep(1)
        time.sleep(1)
        gb, prb = pg.locator(".g-guide").first.bounding_box(), pg.locator(".g-prompt").first.bounding_box()
        check(bool(gb and prb) and not hit(gb, prb) and prb["y"] + prb["height"] <= gb["y"] + 1, f"interaction prompt sits above the guide card (prompt bottom {prb and prb['y'] + prb['height']:.0f}, guide top {gb and gb['y']:.0f})")
        shot("4a-guide-and-prompt")
    else:
        check(False, "found the first holder's position")
    # notebook: N opens (clock stops), arrows flip, N closes
    pg.mouse.click(720, 600); pg.keyboard.press("KeyN"); time.sleep(2)
    check(pg.get_by_role("dialog", name="Your notebook").is_visible(), "N opens the notebook")
    n1 = game(); time.sleep(3); n2 = game()
    check(n1["status"] == "paused" and abs(n2["elapsed_s"] - n1["elapsed_s"]) < 0.05, f"notebook pauses the clock ({n1['status']})")
    check(pg.get_by_text("page 1 of 6").is_visible(), "notebook starts on page 1 of 6 (5 keys + other notes)")
    shot("4c-notebook-key1")
    pg.keyboard.press("ArrowRight"); time.sleep(.6)
    check(pg.get_by_text("page 2 of 6").is_visible(), "right arrow flips to page 2")
    pg.keyboard.press("KeyD"); time.sleep(.6); pg.keyboard.press("ArrowRight"); time.sleep(.4); pg.keyboard.press("ArrowRight"); time.sleep(.4); pg.keyboard.press("ArrowRight"); time.sleep(.6)
    check(pg.get_by_text("page 6 of 6").is_visible() and pg.get_by_role("heading", name="Other notes", exact=False).is_visible(), "D and arrows reach the Other notes page")
    shot("4d-notebook-other")
    pg.keyboard.press("ArrowLeft"); time.sleep(.5); pg.keyboard.press("KeyA"); time.sleep(.5)
    check(pg.get_by_text("page 4 of 6").is_visible(), "left arrow and A flip back")
    shot("4e-notebook-key4")
    pg.keyboard.press("KeyN"); time.sleep(2)
    check(not pg.get_by_role("dialog", name="Your notebook").is_visible(), "N closes the notebook")
    check(game()["status"] == "playing", "closing the notebook resumes the clock")
    pg.keyboard.press("KeyN"); time.sleep(1.5); pg.keyboard.press("Escape"); time.sleep(2)
    check(not pg.get_by_role("dialog", name="Your notebook").is_visible() and game()["status"] == "playing", "Esc closes the notebook (not the pause menu)")
    pg.keyboard.press("KeyM"); time.sleep(2)
    check(pg.get_by_role("dialog", name="Map").is_visible(), "M opens the big map")
    shot("4b-map")
    pg.keyboard.press("KeyA"); time.sleep(1)
    check(not pg.get_by_role("dialog", name="Map").is_visible(), "A closes the map")
    pg.keyboard.press("Escape"); time.sleep(2)
    g1 = game(); time.sleep(3); g2 = game()
    check(g1["status"] == "paused", f"Esc pauses ({g1['status']})")
    check(abs(g2["elapsed_s"] - g1["elapsed_s"]) < 0.05, f"clock stopped while paused ({g1['elapsed_s']:.2f} vs {g2['elapsed_s']:.2f})")
    p2 = pos(); pg.keyboard.down("ArrowUp"); time.sleep(2); pg.keyboard.up("ArrowUp"); p3 = pos()
    check(p2 == p3, "player cannot move while paused")
    shot("5-paused")
    check(pg.get_by_alt_text("AMD").is_visible(), "logos stay on the pause menu")
    check(pg.get_by_text("↑↓ move · S select · A back").first.is_visible(), "menu shows the keyboard legend")
    for b_ in ("Resume", "Instructions", "Map", "Controls", "Settings", "Behind the scenes", "Exit"): check(pg.get_by_role("button", name=b_, exact=True).is_visible(), f"pause menu has {b_}")
    bm = pg.get_by_role("button", name="Map", exact=True).bounding_box(); bi = pg.get_by_role("button", name="Instructions", exact=True).bounding_box()
    check(abs(bi["x"] - bm["x"]) < 4 and bm["y"] > bi["y"], "pause menu is one vertical list")
    pg.get_by_role("button", name="Settings", exact=True).click(); time.sleep(.8)
    check(pg.get_by_role("radio", name="On").count() > 0 and pg.get_by_text("Music").count() > 0, "Settings has sound and music")
    check(pg.get_by_text("Villagers out and about").count() > 0, "Settings has the villagers setting")
    shot("5a-settings")
    pg.keyboard.press("KeyA"); time.sleep(.8)
    pg.get_by_role("button", name="Resume").focus()
    pg.keyboard.press("ArrowDown"); time.sleep(.3)
    pg.keyboard.press("KeyS"); time.sleep(1)   # S selects the focused item (Instructions)
    check(pg.locator(".g-pauselist .g-btn", has_text="Your notebook").is_visible(), "arrows + S open Instructions")
    check(pg.get_by_role("button", name="Leaderboard").is_visible(), "Instructions has the Leaderboard")
    pg.get_by_role("button", name="Leaderboard").click(); time.sleep(1.5)
    check(pg.get_by_role("dialog", name="Leaderboard").is_visible(), "Instructions -> Leaderboard")
    shot("5b-leaderboard")
    pg.keyboard.press("KeyA"); time.sleep(.8)
    pg.locator(".g-pauselist .g-btn", has_text="Your notebook").click(); time.sleep(1.5)
    check(pg.get_by_role("dialog", name="Your notebook").is_visible(), "Instructions -> Your notebook")
    pg.keyboard.press("KeyN"); time.sleep(2)
    check(game()["status"] == "playing", "closing the notebook opened from the pause menu resumes the game")
    pg.keyboard.press("Escape"); time.sleep(2)   # pause menu again (top level)
    check(game()["status"] == "paused", "Esc pauses again after the notebook")
    pg.keyboard.press("Escape"); time.sleep(2)
    check(game()["status"] == "playing", "Esc again resumes")
    # inspect view: stand at a board and a scattered clue, E flies the camera in (no dialog), the HUD hides, A flies back
    for cid in ("board_library", "rocks_beach"):
        spots = pg.evaluate("window.__clueSpots ? window.__clueSpots() : []")
        sp = next((q for q in spots if q["id"] == cid), None)
        check(sp is not None, f"{cid} is registered in the world")
        if not sp: continue
        pg.evaluate(f"window.__teleport({sp['x']}, {sp['z']})"); time.sleep(4)
        pg.mouse.click(720, 600); pg.keyboard.press("KeyE")
        for _ in range(30):
            if pg.evaluate("window.__inspecting") == cid: break
            time.sleep(1)
        check(pg.evaluate("window.__inspecting") == cid, f"E at {cid} enters the inspect view")
        for _ in range(30):
            if pg.evaluate("window.__inspectK()") > 0.99: break
            time.sleep(1)
        time.sleep(1); shot(f"7a-inspect-{cid}")
        check(pg.get_by_role("dialog", name="Clue").count() == 0, "no clue dialog (the camera is the view)")
        check(pg.locator(".g-hud").first.is_hidden() and pg.locator(".g-inspect-hint").is_visible(), "HUD hidden, only the back hint shows")
        p4 = pos(); pg.keyboard.down("ArrowUp"); time.sleep(1.5); pg.keyboard.up("ArrowUp")
        check(pos() == p4, "cannot walk while inspecting")
        pg.keyboard.press("KeyA")
        for _ in range(30):
            if pg.evaluate("window.__inspecting") is None and pg.evaluate("window.__inspectK()") == 0: break
            time.sleep(1)
        check(pg.evaluate("window.__inspecting") is None, "A leaves the inspect view")
        check(pg.locator(".g-hud").first.is_visible() and game()["status"] == "playing", "HUD is back and the game is still playing")
        check(cid in (game().get("clues_seen") or []), f"{cid} is in clues_seen (clue seen posted)")
    gs = game(); check(len(gs.get("clues_all") or []) >= 13, f"game view lists clues_all ({len(gs.get('clues_all') or [])})")
    check("board_library" in (gs.get("clues_seen") or []), "clues_seen has the board that was read")
    # Behind the scenes from the menu, then back
    pg.keyboard.press("Escape"); time.sleep(1)
    pg.get_by_role("button", name="Behind the scenes").click(); time.sleep(4)
    shot("6-behind")
    pg.keyboard.press("Escape"); time.sleep(1); pg.keyboard.press("Escape"); time.sleep(1)
    if game()["status"] != "playing":
        pg.keyboard.press("Escape"); time.sleep(1)
    check(game()["status"] == "playing", "back to playing after Behind the scenes")
    # quit + continue
    pg.keyboard.press("Escape"); time.sleep(1)
    pg.get_by_role("button", name="Exit", exact=True).click(); time.sleep(.8)
    pg.get_by_role("button", name="Quit to title (progress is saved)").click(); time.sleep(2)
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
