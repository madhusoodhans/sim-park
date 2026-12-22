#!/usr/bin/env python3
"""Record the README GIFs from the running UI (Playwright + ffmpeg).

  .venv/bin/python scripts/record_gifs.py [--base http://127.0.0.1:8690] [--out docs/media] [--only walk,chat] [--width 960] [--fps 12]

Needs: the stack up (./up.sh), `pip install playwright && playwright install chromium`, and ffmpeg on PATH.
The owner key is read from ui/.access-key at run time. It is never printed, and the key field is switched to
masked with a CSS rule (-webkit-text-security) before it is filled, and the script stops if the mask is missing, so the key never appears in the recording.

One browser session (fresh player) is recorded as a single video; each clip is then cut out by timestamp and converted to a
GIF with an ffmpeg palette (palettegen/paletteuse). Clips longer than --max-seconds are sped up to fit. Every GIF is kept under
--max-mb (the script lowers fps, width and colours until it fits).

Clips -> docs/media/:  onboarding.gif  walk.gif  inspect.gif  chat.gif  map-notebook.gif
Launch args, login and onboarding follow scripts/ui_flow.py (software WebGL via SwiftShader, so no GPU is needed on the recording host).
"""
import argparse, os, shutil, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIPS = ["onboarding", "walk", "inspect", "chat", "map-notebook"]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default="http://127.0.0.1:8690")
    ap.add_argument("--out", default=os.path.join(ROOT, "docs", "media"))
    ap.add_argument("--only", default="", help="comma list of clips: " + ",".join(CLIPS))
    ap.add_argument("--width", type=int, default=960)
    ap.add_argument("--fps", type=int, default=12)
    ap.add_argument("--max-mb", type=float, default=4.0)
    ap.add_argument("--max-seconds", type=float, default=14.0)
    ap.add_argument("--name", default="Alex", help="player name shown in the clips")
    ap.add_argument("--gender", default="Female", choices=["Male", "Female"])
    ap.add_argument("--keep-video", action="store_true", help="keep the raw webm next to the GIFs")
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--walk-hour", type=float, default=11.0, help="wait until this in-game hour (06-18) before the walk clip, so it is bright daylight")
    ap.add_argument("--walk-at", default="", help="x,z[,yaw] to start the walk clip from (default: wherever the player is)")
    a = ap.parse_args()
    want = [c for c in a.only.split(",") if c] or CLIPS
    for c in want:
        if c not in CLIPS: sys.exit(f"unknown clip {c!r}; choose from {CLIPS}")
    if not shutil.which("ffmpeg"): sys.exit("ffmpeg not found on PATH (sudo apt-get install -y ffmpeg)")
    key_path = os.path.join(ROOT, "ui", ".access-key")
    if not os.path.exists(key_path): sys.exit("ui/.access-key not found: run ./install.sh first")
    key = open(key_path).read().strip()
    from playwright.sync_api import sync_playwright
    os.makedirs(a.out, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="gifs-")
    marks = {}; skips = {}   # clip -> (start, end) seconds since the video began
    failed = []

    with sync_playwright() as p:
        b = p.chromium.launch(headless=not a.headed, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        ctx = b.new_context(viewport={"width": 1280, "height": 720}, record_video_dir=tmp, record_video_size={"width": 1280, "height": 720})
        pg = ctx.new_page(); t0 = time.time()
        pg.set_default_timeout(120000)
        now = lambda: time.time() - t0
        game = lambda: pg.evaluate("fetch('/w/api/game').then(r => r.json())")
        pos = lambda: pg.evaluate("(() => { const p = window.__walk && window.__walk.player; return p ? [p.x, p.z] : null })()")

        class clip:
            def __init__(s, name): s.name = name
            def __enter__(s): s.t = now(); print(f"-- {s.name}"); return s
            def __exit__(s, et, ev, tb):
                marks[s.name] = (s.t, now())
                if et: failed.append(s.name); print(f"   FAILED: {et.__name__}: {str(ev)[:200]}")
                return True   # keep going with the next clip

        # 1. onboarding -> title
        with clip("onboarding"):
            pg.goto(a.base + "/?q=low&hooks=1")
            pg.get_by_label("Your name").wait_for(timeout=60000); time.sleep(1.2)
            pg.get_by_label("Your name").press_sequentially(a.name, delay=140)
            pg.get_by_role("radio", name=a.gender, exact=True).click(); time.sleep(.6)
            # mask the key in the video with a CSS rule (React re-renders reset a changed input type, so never rely on type=password)
            pg.add_style_tag(content="input[autocomplete=off], input[autocomplete=off]:focus { -webkit-text-security: disc !important; }")
            kf = pg.get_by_label("Access key")
            if kf.evaluate("e => getComputedStyle(e).webkitTextSecurity") != "disc":
                raise SystemExit("refusing to record: the access key field is not masked")
            kf.press_sequentially(key, delay=25); time.sleep(.8)
            if kf.evaluate("e => getComputedStyle(e).webkitTextSecurity") != "disc":
                raise SystemExit("refusing to record: the access key field lost its mask")
            pg.get_by_role("button", name="Start").click(); t_load = now(); time.sleep(3)
            pg.wait_for_selector(".w3-loading", state="detached", timeout=240000)
            skips["onboarding"] = (t_load + 1.5, now() - 0.5)   # keep ~1.5 s of the loading screen, cut the rest
            pg.get_by_role("button", name="Play", exact=True).wait_for(); time.sleep(3)
        # intro -> day
        pg.get_by_role("button", name="Play", exact=True).click(); time.sleep(3)
        pg.get_by_role("button", name="Skip intro").click(); time.sleep(1)
        pg.get_by_role("button", name="Start the day").click(); time.sleep(4)
        pg.wait_for_selector(".g-hud:not([hidden])", timeout=60000)
        pg.mouse.click(640, 520); time.sleep(1)

        # 2. walking the island
        # before the walk: close the guide panel, wait for bright daylight, go to the start spot
        for _ in range(3):
            if pg.get_by_role("button", name="Skip guide").count(): pg.get_by_role("button", name="Skip guide").click(); time.sleep(1.5)
        g0 = game(); lp = float(g0.get("loop_seconds") or 300)
        wait = max(0.0, (a.walk_hour - 6) / 12 * lp - float(g0.get("elapsed_s") or 0))
        if wait: print(f"   waiting {wait:.0f} s for {a.walk_hour:g}:00 in game"); time.sleep(wait)
        if a.walk_at:
            v = [float(x) for x in a.walk_at.split(",")]
            pg.evaluate(f"window.__teleport({v[0]}, {v[1]}{', ' + str(v[2]) if len(v) > 2 else ''})"); time.sleep(5)
        pg.mouse.click(640, 400)
        with clip("walk"):
            pg.keyboard.down("Shift")
            for k, s in (("ArrowUp", 4), ("ArrowRight", 1.5), ("ArrowUp", 4), ("ArrowLeft", 1.5), ("ArrowUp", 3)):
                pg.keyboard.down(k); time.sleep(s); pg.keyboard.up(k)
            pg.keyboard.up("Shift"); time.sleep(1)

        # 3. inspecting a clue
        with clip("inspect"):
            spots = pg.evaluate("window.__clueSpots ? window.__clueSpots() : []")
            sp = next((q for q in spots if q["id"] == "board_library"), spots[0] if spots else None)
            if not sp: raise RuntimeError("no clue spots registered")
            pg.evaluate(f"window.__teleport({sp['x']}, {sp['z']})"); time.sleep(3)
            pg.mouse.click(640, 520); pg.keyboard.press("KeyE")
            for _ in range(30):
                if pg.evaluate("window.__inspectK && window.__inspectK()") > 0.99: break
                time.sleep(1)
            time.sleep(3); pg.keyboard.press("KeyA"); time.sleep(2)

        # 4. chatting with an islander (the first key holder)
        with clip("chat"):
            holder = next((k["holder"] for k in game()["keys"] if k["status"] != "earned"), None)
            hp = pg.evaluate(f"(() => {{ const p = window.__L && window.__L.npc.get({holder!r}); return p ? [p.x, p.z] : null }})()") if holder else None
            if not hp: raise RuntimeError("could not find the first key holder")
            pg.evaluate(f"window.__teleport({hp[0] + 1.6}, {hp[1]})"); time.sleep(4)
            pg.mouse.click(640, 520); pg.keyboard.press("KeyE"); time.sleep(2)
            box = pg.locator("input[aria-label^='Message ']").first
            box.wait_for(timeout=60000); time.sleep(1)
            box.press_sequentially("How can I help?", delay=90); time.sleep(.5); box.press("Enter")
            # wait for the islander's reply to stream in (the LLM answers in a few seconds to a minute)
            for _ in range(90):
                time.sleep(1)
                if pg.locator(".g-msg.npc").count() > 0: break
            time.sleep(6)
            pg.keyboard.press("Escape"); time.sleep(1.5)
        if game()["status"] == "paused": pg.keyboard.press("Escape"); time.sleep(1)

        # 5. notebook and map
        with clip("map-notebook"):
            pg.mouse.click(640, 520); pg.keyboard.press("KeyN"); time.sleep(2.5)
            for _ in range(3): pg.keyboard.press("ArrowRight"); time.sleep(1.5)
            pg.keyboard.press("KeyN"); time.sleep(1.5)
            pg.keyboard.press("KeyM"); time.sleep(4)
            pg.keyboard.press("KeyA"); time.sleep(1)
        video = pg.video
        ctx.close(); b.close()
        webm = video.path()

    def convert(src, dst, start, end, skip=None):
        dur = max(end - start, 1.0); cut = ""
        if skip and start < skip[0] < skip[1] < end:   # drop a stretch (e.g. the loading screen); times are relative to -ss start
            cut = f"select='not(between(t\\,{skip[0] - start:.2f}\\,{skip[1] - start:.2f}))',setpts=N/(25*TB),"
            eff = dur - (skip[1] - skip[0])
        else:
            eff = dur
        speed = max(1.0, eff / a.max_seconds)
        fps, width, colors = a.fps, a.width, 128
        for _ in range(6):
            vf = (f"{cut}fps={fps},scale={width}:-1:flags=lanczos,setpts=PTS/{speed:.3f},split[x][y];"
                  f"[x]palettegen=max_colors={colors}:stats_mode=diff[p];[y][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle")
            r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{start:.2f}", "-t", f"{dur:.2f}", "-i", src, "-vf", vf, "-loop", "0", dst], capture_output=True, text=True)
            if r.returncode: raise RuntimeError(r.stderr[-300:])
            mb = os.path.getsize(dst) / 1e6
            if mb <= a.max_mb: return mb
            fps, width, colors = max(6, fps - 2), int(width * .85), max(48, colors - 24)
        return mb

    for name in want:
        if name not in marks or name in failed: continue
        s, e = marks[name]
        mb = convert(webm, os.path.join(a.out, name + ".gif"), s, e, skips.get(name))
        print(f"   {name}.gif {mb:.2f} MB ({e - s:.0f} s raw)")
    if a.keep_video: shutil.copy(webm, os.path.join(a.out, "session.webm"))
    shutil.rmtree(tmp, ignore_errors=True)
    if failed: sys.exit("clips failed: " + ", ".join(failed))


if __name__ == "__main__":
    main()
