"""Browser checks for F1-F4 against tests/fakes/front_server.py (software WebGL, so slow).
  python tests/fakes/front_check.py [f1 f2 f3 f4 ...]      env: UI_PORT (18700)"""
import os, sys, time

from playwright.sync_api import sync_playwright

PORT = int(os.environ.get("UI_PORT", "18700"))
UI, API = f"http://127.0.0.1:{PORT}", f"http://127.0.0.1:{PORT + 1}"
INIT = """(() => {   // count GET /w/api/game and give it a tunnel-like 400 ms, so a refresh can land while a poll is in flight
  const f = window.fetch.bind(window); window.__n = { game: 0, flight: 0, max: 0, inbox0: 0, inbox: 0 };
  window.fetch = async (u, o) => {
    const s = String(u), n = window.__n;
    if (s.includes('/api/player/inbox')) { n.inbox++; if (s.endsWith('since=0')) n.inbox0++; }
    if (!s.endsWith('/w/api/game')) return f(u, o);
    n.game++; n.flight++; n.max = Math.max(n.max, n.flight);
    try { await new Promise((r) => setTimeout(r, 400)); return await f(u, o); } finally { n.flight--; }
  };
  let last = false; window.__toasts = 0;
  new MutationObserver(() => { const on = [...document.querySelectorAll('.w3-toast')].some((e) => e.textContent.includes('says hello')); if (on && !last) window.__toasts++; last = on; })
    .observe(document, { subtree: true, childList: true, characterData: true });
})()"""


def main(which):
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        ctx = b.new_context(viewport={"width": 960, "height": 640})
        ctx.add_init_script(INIT)
        assert ctx.request.post(UI + "/w/api/access", data={"name": "Ana", "key": "test-owner-key-0123456789", "gender": "female"}).ok
        for a in ("new", "start"):
            assert ctx.request.post(f"{UI}/w/api/game/{a}", data={}).ok
        ctx.request.post(API + "/test/active", data={"n": 16})
        pg = ctx.new_page(); pg.set_default_timeout(120000)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(UI + "/?q=low&hooks=1")
        pg.wait_for_function("window.__walk && window.__walk.npc.size > 3", timeout=240000)
        pg.wait_for_selector(".w3-loading", state="detached", timeout=240000)
        pg.evaluate("localStorage.setItem('escape.tutorial','done')")
        time.sleep(5)
        poke = lambda: pg.mouse.move(400 + int(time.time() * 7) % 100, 300)   # the game pauses after 3 idle minutes
        game = lambda: ctx.request.get(UI + "/w/api/game").json()
        if game()["status"] == "paused":
            ctx.request.post(UI + "/w/api/game/resume", data={}); time.sleep(2)

        def beside(dx=1.6):
            return pg.evaluate("""(dx) => { const w = window.__walk, [id, q] = [...w.npc][0]; window.__teleport(q.x + dx, q.z); return id }""", dx)

        for name in which:
            poke()
            if name == "f1":
                def rate(sec):
                    pg.evaluate("window.__n.game = 0; window.__n.max = window.__n.flight")
                    for i in range(sec // 5): poke(); time.sleep(5)
                    return pg.evaluate("[window.__n.game, window.__n.max]")
                print("f1 quiet: %s requests in 30 s, max in flight %s" % tuple(rate(30)))
                for i in range(20):   # 20 refreshes (as a chat reply does), each while a poll is in flight
                    pg.wait_for_function("window.__n.flight > 0", polling=20)
                    pg.evaluate("window.__G.emit('game-refresh')"); time.sleep(0.9)
                time.sleep(3)
                print("f1 after 20 refreshes: %s requests in 30 s, max in flight %s, status %s" % (*rate(30), game()["status"]))
            if name == "f2":
                def sample(tag):
                    g = pg.evaluate("({...window.__gfx(), ...window.__people()})")
                    print(f"f2 {tag}: textures {g['textures']} geometries {g['geometries']} people loaded {g['loaded']} drawn {g['drawn']}", flush=True)

                def wait_people(cond):
                    pg.wait_for_function(cond, polling=500, timeout=200000); time.sleep(8); poke()
                pg.evaluate("window.__teleport(-10, 0, Math.PI / 2)"); time.sleep(20)
                sample("start")
                for i in range(4):
                    ctx.request.post(API + "/test/active", data={"n": 0}); wait_people("window.__people().loaded <= 2")
                    sample(f"cycle {i} empty")
                    ctx.request.post(API + "/test/active", data={"n": 16}); wait_people("window.__people().loaded >= 12"); time.sleep(10)
                    sample(f"cycle {i} full ")
                    if game()["status"] == "paused": ctx.request.post(UI + "/w/api/game/resume", data={})
            if name == "f3":
                pg.evaluate("window.__toasts = 0; window.__n.inbox = 0; window.__n.inbox0 = 0")
                npc = pg.evaluate("[...window.__walk.npc][0][0]")
                ctx.request.post(API + "/test/greet", data={"npc": npc})
                for i in range(5): poke(); time.sleep(5)
                print("f3 one greeting, 25 s: toast shown %s times, inbox reads %s (from 0: %s)" % tuple(pg.evaluate("[window.__toasts, window.__n.inbox, window.__n.inbox0]")))
                time.sleep(8)
                for k in range(3):   # greetings sent at different moments of the 3 s list refresh
                    pg.evaluate("window.__toasts = 0")
                    ctx.request.post(API + "/test/greet", data={"npc": npc}); time.sleep(12 + k)
                    print("f3 new greeting %d: toast shown %s times" % (k, pg.evaluate("window.__toasts")))
                pg.reload(); pg.wait_for_selector(".w3-loading", state="attached", timeout=240000); pg.wait_for_selector(".w3-loading", state="detached", timeout=300000); time.sleep(20)
                print("f3 after reload: old greetings toasted %s times" % pg.evaluate("window.__toasts"))
            if name == "f4":
                focus = lambda: pg.evaluate("(() => { const a = document.activeElement; return a.tagName + (a.closest('.g-chat') ? ' in chat' : '') })()")
                pos = lambda: pg.evaluate("[window.__walk.player.x, window.__walk.player.z]")
                moved = lambda a, z: round(abs(a[0] - z[0]) + abs(a[1] - z[1]), 2)

                def walk(key, sec=5):
                    a = pos(); pg.keyboard.down(key); time.sleep(sec); pg.keyboard.up(key); time.sleep(1); return moved(a, pos())

                def reply(n):
                    pg.wait_for_function(f"document.querySelectorAll('.g-chat .g-msg.npc .g-bub > p').length >= {n} && !document.querySelector('.g-chat .g-typing') && !document.querySelector('.g-chat .g-caret')", polling=300)
                    time.sleep(2)
                for tries in range(3):
                    beside(); time.sleep(3); pg.keyboard.press("Space")
                    try: pg.wait_for_selector(".g-chat input", timeout=15000); break
                    except Exception: pass
                time.sleep(1); print("f4 on open: focus", focus())
                pg.keyboard.type("Hello there"); pg.keyboard.press("Enter"); reply(1)
                print("f4 after reply (Enter): focus", focus())
                pg.keyboard.type("wasd"); v = pg.evaluate("document.querySelector('.g-chat input')?.value")
                print("f4 typing 'wasd' next goes to the box:", repr(v), "; player moved by ArrowUp while chatting:", walk("ArrowUp"), "; chat open:", pg.locator(".g-chat").count())
                if pg.locator(".g-chat").count():
                    pg.locator(".g-chat input").fill("Good day"); pg.locator(".g-chat button[type=submit]").click(); reply(2)
                    print("f4 after reply (Send button): focus", focus())
                    chip = pg.locator(".g-chat .g-chip")
                    if chip.count():
                        chip.first.click(); reply(3); print("f4 after reply (suggestion): focus", focus())
                    pg.keyboard.press("Escape"); time.sleep(2)
                    print("f4 after Escape: chat open", pg.locator(".g-chat").count(), "status", game()["status"], "focus", focus(), "; ArrowUp moves", walk("ArrowUp"), "/ ArrowDown", walk("ArrowDown"))
                    # a reply that arrives while another dialog (the pause menu) is open must leave the focus there
                    beside(); time.sleep(3); pg.keyboard.press("Space"); pg.wait_for_selector(".g-chat input"); time.sleep(1)
                    pg.keyboard.type("One more"); pg.keyboard.press("Enter")
                    pg.evaluate("document.querySelector('.g-chat input').blur()"); pg.keyboard.press("KeyM"); time.sleep(4)
                    print("f4 reply while another overlay (the map) is open: chat open", pg.locator(".g-chat").count(), "focus", focus())
        print("page errors:", errors[:5])
        b.close()


if __name__ == "__main__":
    main(sys.argv[1:] or ["f1", "f2", "f3", "f4"])
