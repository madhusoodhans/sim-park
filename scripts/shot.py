"""Screenshot the dev UI (:8690) after logging in with ui/.access-key. Dev tool (needs `pip install playwright` in .venv).

  .venv/bin/python scripts/shot.py OUT.png [PATH] [--wait SECONDS] [--size 1440x900] [--keys "Escape,KeyW"] [--js "code"]

PATH defaults to "/". --keys presses keys (Playwright key names, comma separated) after the wait, then waits 1 s.
--js runs JavaScript in the page after the wait (before keys). WebGL runs on SwiftShader (software), so 3D is slow but renders.
Prints the console errors it saw.
"""
import argparse, os, time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument("out"); ap.add_argument("path", nargs="?", default="/")
ap.add_argument("--wait", type=float, default=8.0); ap.add_argument("--size", default="1440x900")
ap.add_argument("--keys", default=""); ap.add_argument("--js", default="")
a = ap.parse_args()
key = open(os.path.join(ROOT, "ui", ".access-key")).read().strip()
w, h = (int(x) for x in a.size.split("x"))
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": w, "height": h})
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("pageerror", lambda e: errors.append(str(e)))
    sep = "&" if "?" in a.path else "?"
    pg.goto(f"http://127.0.0.1:8690{a.path}{sep}hooks=1&key={key}")
    time.sleep(a.wait)
    if a.js:
        print("js:", pg.evaluate(a.js))
    for k in [k for k in a.keys.split(",") if k]:
        pg.keyboard.press(k); time.sleep(0.4)
    if a.keys:
        time.sleep(1)
    pg.screenshot(path=a.out)
    b.close()
print("saved", a.out)
for e in errors[:20]:
    print("console error:", e[:300])
