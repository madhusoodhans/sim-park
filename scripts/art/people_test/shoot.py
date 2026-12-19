#!/usr/bin/env python3
"""Bundle entry.tsx and screenshot it: .venv/bin/python scripts/art/people_test/shoot.py OUT.png "ids=a,b&cam=0,1.5,6" [--wait 8] [--js CODE] [--size WxH]"""
import os, sys, subprocess, threading, http.server, socketserver, functools, time, argparse
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
ap = argparse.ArgumentParser(); ap.add_argument("out"); ap.add_argument("query", nargs="?", default=""); ap.add_argument("--wait", type=float, default=8); ap.add_argument("--js", default=""); ap.add_argument("--size", default="1280x720"); ap.add_argument("--js2", default=""); ap.add_argument("--wait2", type=float, default=2)
a = ap.parse_args()
WORK = f"{ROOT}/art-src/people_test"; os.makedirs(WORK, exist_ok=True)
subprocess.run([f"{ROOT}/ui/node_modules/.bin/esbuild", f"{HERE}/entry.tsx", "--bundle", "--format=esm", "--target=es2022", f"--outfile={WORK}/bundle.js", "--log-level=warning", "--jsx=automatic", "--define:import.meta.env.BASE_URL=\"/\"", "--define:process.env.NODE_ENV=\"production\""], check=True, cwd=f"{ROOT}/ui", env={**os.environ, "NODE_PATH": f"{ROOT}/ui/node_modules"})
open(f"{WORK}/index.html", "w").write('<!doctype html><body style="margin:0"><div id="root"></div><script type="module" src="bundle.js"></script></body>')
if not os.path.islink(f"{WORK}/assets"): os.symlink(f"{ROOT}/ui/public/assets", f"{WORK}/assets")
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *x): pass
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(H, directory=WORK)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
w, h = (int(x) for x in a.size.split("x")); errs = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": w, "height": h})
    pg.on("console", lambda m: m.type in ("error", "warning") and errs.append(m.text)); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{port}/index.html?{a.query}"); time.sleep(a.wait)
    if a.js: print("js:", pg.evaluate(a.js)); time.sleep(a.wait2)
    if a.js2: print("js2:", pg.evaluate(a.js2))
    print("people:", pg.evaluate("window.__people && window.__people()"))
    pg.screenshot(path=a.out); b.close()
for e in errs[:10]: print("console:", e[:250])
