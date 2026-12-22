#!/usr/bin/env python3
"""Start a fresh game in the dev UI and take screenshots for the character checks.
   .venv/bin/python scripts/art/game_shots.py OUT.png "QUERY" [--js CODE] [--wait S] [--keys ArrowUp --hold S] [--hud]
   QUERY: extra URL params, e.g. "lineup=1&lx=-10&lz=0&at=-10,-6&yaw=3.14". Hides the HUD unless --hud."""
import os, sys, time, argparse
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
key = open(os.path.join(ROOT, "ui", ".access-key")).read().strip()
ap = argparse.ArgumentParser(); ap.add_argument("out"); ap.add_argument("query", nargs="?", default="")
ap.add_argument("--js", default=""); ap.add_argument("--wait", type=float, default=15); ap.add_argument("--hold", type=float, default=0); ap.add_argument("--keys", default="ArrowUp"); ap.add_argument("--hud", action="store_true"); ap.add_argument("--q", default="medium"); ap.add_argument("--size", default="1280x800")
ap.add_argument("--js2", default=""); ap.add_argument("--shot2", default="")
a = ap.parse_args(); w, h = (int(x) for x in a.size.split("x")); errs = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": w, "height": h})
    pg.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errs.append(m.text))
    pg.goto(f"http://127.0.0.1:8690/?q={a.q}&hooks=1&key={key}&{a.query}"); time.sleep(12)
    pg.get_by_role("button", name="Play", exact=True).click(); time.sleep(3)
    pg.get_by_role("button", name="Skip intro").click(); time.sleep(1)
    pg.get_by_role("button", name="Start the day").click(); time.sleep(3)
    if not a.hud: pg.add_style_tag(content=".w3-hud,.hud,.game-hud,[class*=hud],[class*=Hud]{display:none!important}")
    pg.mouse.click(w // 2, h // 2); time.sleep(a.wait)
    if a.js: print("js:", pg.evaluate(a.js)); time.sleep(3)
    if a.hold:
        pg.keyboard.down(a.keys); time.sleep(a.hold)
        print("held:", pg.evaluate("(() => { const s = window.__walk; return [s.player.x, s.player.z, s.keys.size] })()"))
        if a.shot2: pg.screenshot(path=a.shot2)
        pg.keyboard.up(a.keys); time.sleep(0.4)
        print("after release (0.4 s):", pg.evaluate("(() => { const s = window.__walk; return [s.player.x, s.player.z] })()"))
    if a.js2: print("js2:", pg.evaluate(a.js2)); time.sleep(2)
    print("people:", pg.evaluate("window.__people && window.__people()"))
    pg.screenshot(path=a.out, timeout=180000); b.close()
for e in errs[:6]: print("console error:", e[:200])
