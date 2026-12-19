#!/usr/bin/env python3
"""Render head-and-shoulders portraits of everybody in cast.json: ui/public/assets/characters/portraits/<id>.webp (256 px).
   Bundles entry.ts with esbuild, serves it with ui/public/assets mounted, drives it with Playwright (software WebGL).
   usage: .venv/bin/python (needs playwright; converts PNG -> WebP with sharp from art-src) scripts/art/portraits/render_portraits.py [id ...]"""
import os, sys, subprocess, threading, http.server, socketserver, functools, json, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
WORK = os.path.join(ROOT, "art-src", "portraits"); os.makedirs(WORK, exist_ok=True)
subprocess.run([f"{ROOT}/ui/node_modules/.bin/esbuild", f"{HERE}/entry.ts", "--bundle", "--format=esm", "--target=es2022", f"--outfile={WORK}/bundle.js", "--log-level=warning", "--loader:.ts=ts", "--define:import.meta.env.BASE_URL=\"/\""], check=True, cwd=f"{ROOT}/ui", env={**os.environ, "NODE_PATH": f"{ROOT}/ui/node_modules"})
open(f"{WORK}/index.html", "w").write('<!doctype html><body style="margin:0"><script type="module" src="bundle.js"></script></body>')
for l, t in (("assets", f"{ROOT}/ui/public/assets"),):
    if not os.path.islink(f"{WORK}/{l}"): os.symlink(t, f"{WORK}/{l}")
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(H, directory=WORK)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
out = f"{ROOT}/ui/public/assets/characters/portraits"; os.makedirs(out, exist_ok=True)
os.makedirs(f"{WORK}/png", exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 512, "height": 512})
    errs = []; pg.on("console", lambda m: m.type in ("error", "warning") and errs.append(m.text)); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{port}/index.html"); pg.wait_for_function("window.ready === true", timeout=60000)
    ids = sys.argv[1:] or pg.evaluate("window.__ids")
    for i in ids:
        try: pg.evaluate(f"window.portrait('{i}')")
        except Exception as e: print("FAILED", i, str(e)[:120]); continue
        pg.locator("canvas").screenshot(path=f"{WORK}/png/{i}.png")
    b.close()
subprocess.run(["node", "-e", "import('sharp').then(async ({default: sharp}) => { const fs = await import('node:fs'); for (const f of fs.readdirSync('portraits/png')) await sharp('portraits/png/' + f).resize(256, 256, { kernel: 'lanczos3' }).webp({ quality: 84 }).toFile('" + out + "/' + f.replace('.png', '.webp')); })"], cwd=f"{ROOT}/art-src", check=True)
for e in errs[:10]: print("console error:", e[:300])
print(len(ids), "portraits ->", out)
