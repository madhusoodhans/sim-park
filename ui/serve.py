"""Serves web/ on 127.0.0.1:8690 and proxies /t/* -> telemetry :8694, /w/* -> town engine :8691 (SSE streamed)."""
import asyncio, re, hashlib, hmac, html as _html, json, os, secrets, time
from urllib.parse import quote
import aiohttp
from aiohttp import web

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(os.path.dirname(ROOT), "web")
UP = {"t": "http://127.0.0.1:8694", "w": "http://127.0.0.1:8691"}
KEY = open(os.path.join(ROOT, ".access-key")).read().strip()
COOKIE = "escape_session"
TOKEN = hmac.new(KEY.encode(), b"escape-ui-session-v1", hashlib.sha256).hexdigest()
VISITS = os.path.join(os.path.dirname(ROOT), "data", "visits.jsonl")  # internal only: not under web/, never served
ACCESS_JSON = os.path.join(os.path.dirname(ROOT), "content", "access.json")
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
NAME_RE = re.compile(r"[^\W\d_](?:[^\W\d_]|[ -]){1,9}")
SEEN: dict = {}  # visitor id -> last logged page view


def log_visit(req, event, vid=None):
    rec = {"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "event": event, "visitor": vid or req.cookies.get("escape_vid", "")[:12],
           "ip": client_ip(req), "country": req.headers.get("CF-IPCountry", ""), "ua": req.headers.get("User-Agent", "")[:160], "path": req.path}
    new = not os.path.exists(VISITS)
    with open(VISITS, "a") as f:
        f.write(json.dumps(rec) + "\n")
    if new:
        os.chmod(VISITS, 0o600)


FAILS: dict = {}  # ip -> [timestamps of failed key attempts]
OPEN = {"/login", "/favicon.ico"}
LOGIN_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Questopia - access key</title><style>
:root{color-scheme:light dark;--bg:#f6f5f2;--fg:#1d1d1b;--mut:#6b6a66;--bd:#dcdad4;--ac:#2f6f5e;--card:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#141413;--fg:#ecebe7;--mut:#9a9893;--bd:#33322f;--ac:#5fb39b;--card:#1e1e1c}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
form{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:28px;width:min(360px,90vw)}
h1{font-size:20px;font-weight:500;margin:0 0 4px}p{color:var(--mut);margin:0 0 18px}
input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--bd);border-radius:8px;background:transparent;color:var(--fg);font:inherit}
button{margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;background:var(--ac);color:#fff;font:inherit;font-weight:500;cursor:pointer}
.err{color:#c0392b;margin:10px 0 0;font-size:14px}</style></head><body>
<form method="post" action="/login"><h1>Questopia</h1><p>Enter the access key to visit the town.</p>
<input type="hidden" name="next" value="__NEXT__">
<input name="key" type="password" autocomplete="current-password" placeholder="Access key" autofocus required aria-label="Access key">
<button type="submit">Enter</button>__ERR__</form></body></html>"""
HOP = {"connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "host", "upgrade"}


QUIET = {"api/player/move", "api/player/near"}  # sent every few seconds while walking: not logged


def log_action(req, rest, body):
    if req.method != "POST" or rest in QUIET:
        return
    rec = {"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "event": "action", "visitor": req.cookies.get("escape_vid", "")[:12],
           "ip": client_ip(req), "action": rest}
    try:
        b = json.loads(body or b"{}")
        if isinstance(b, dict):
            if "npc" in b: rec["npc"] = str(b["npc"])[:40]
            if "text" in b: rec["text"] = str(b["text"])[:300]
            if rest == "api/control": rec["control"] = {k: v for k, v in b.items()}
    except Exception:
        pass
    try:
        with open(VISITS, "a") as f:
            f.write(json.dumps(rec, default=str) + "\n")
    except OSError:
        pass


async def proxy(req: web.Request):
    base = UP[req.match_info["svc"]]
    url = f"{base}/{req.match_info['rest']}"
    body = await req.read() if req.can_read_body else None
    if req.match_info["svc"] == "w":
        log_action(req, req.match_info["rest"], body)
    hdrs = {k: v for k, v in req.headers.items() if k.lower() not in HOP and k.lower() != "x-player"}
    if req.match_info["svc"] == "w":
        hdrs["X-Player"] = req.cookies.get("escape_vid", "") or "local"  # per-player game state (client-sent X-Player is never trusted)
    sess: aiohttp.ClientSession = req.app["sess"]
    try:
        async with sess.request(req.method, url, params=req.query, data=body, headers=hdrs) as up:
            out = {k: v for k, v in up.headers.items() if k.lower() not in HOP}
            resp = web.StreamResponse(status=up.status, headers=out)
            if "text/event-stream" in up.headers.get("Content-Type", ""):
                resp.headers["Cache-Control"] = "no-cache"
                resp.headers["X-Accel-Buffering"] = "no"
            await resp.prepare(req)
            try:
                async for chunk in up.content.iter_any():
                    await resp.write(chunk)
            except (ConnectionResetError, asyncio.CancelledError):
                pass
            return resp
    except (aiohttp.ClientError, asyncio.TimeoutError) as e:
        return web.json_response({"error": f"upstream unavailable: {e.__class__.__name__}"}, status=502)


def client_ip(req):
    return req.headers.get("CF-Connecting-IP") or req.remote or "?"


def is_https(req):
    return req.headers.get("X-Forwarded-Proto", "").lower() == "https" or "CF-Ray" in req.headers or req.secure


def safe_next(n):
    n = n or "/"
    return n if n.startswith("/") and not n.startswith("//") and "\\" not in n else "/"


def set_session(req, resp):
    vid = req.cookies.get("escape_vid") or secrets.token_hex(6)
    resp.set_cookie("escape_vid", vid, httponly=True, samesite="Lax", secure=is_https(req), max_age=365 * 86400, path="/")
    log_visit(req, "login", vid)
    resp.set_cookie(COOKIE, TOKEN, httponly=True, samesite="Lax", secure=is_https(req), max_age=14 * 86400, path="/")


def throttled(ip):
    now = time.time()
    FAILS[ip] = [t for t in FAILS.get(ip, []) if now - t < 600]
    return len(FAILS[ip]) >= 10


def login_page(nxt="/", err="", status=200):
    page = LOGIN_HTML.replace("__NEXT__", _html.escape(nxt, quote=True))
    page = page.replace("__ERR__", f'<p class="err" role="alert">{err}</p>' if err else "")
    return web.Response(text=page, content_type="text/html", status=status, headers={"Cache-Control": "no-store"})


async def login(req):
    if req.method == "GET":
        return login_page(safe_next(req.query.get("next")))
    ip = client_ip(req)
    form = await req.post()
    nxt = safe_next(form.get("next"))
    if throttled(ip):
        return login_page(nxt, "Too many attempts. Try again in a few minutes.", 429)
    if not key_ok(form.get("key", "")):
        FAILS.setdefault(ip, []).append(time.time())
        log_visit(req, "login_failed")
        return login_page(nxt, "That key is not right.", 401)
    FAILS.pop(ip, None)
    resp = web.HTTPSeeOther(nxt)
    set_session(req, resp)
    raise resp


def valid_keys():
    """The owner key plus any extra keys listed in content/access.json (re-read on each attempt, so keys can be added live)."""
    ks = [KEY]
    try:
        ks += [str(k).strip() for k in json.load(open(ACCESS_JSON)).get("keys", []) if str(k).strip()]
    except (OSError, ValueError):
        pass
    return ks


def key_ok(k):
    k = (k or "").strip().encode()
    ok = False
    for v in valid_keys():
        ok |= hmac.compare_digest(k, v.encode())
    return ok


async def access(req):
    """GET: is this browser through the gate (and its name). POST {name,email,key}: validate all three, set the cookie, keep name + email."""
    sess: aiohttp.ClientSession = req.app["sess"]
    vid = req.cookies.get("escape_vid") or secrets.token_hex(6)
    if req.method == "GET":
        ok = hmac.compare_digest(req.cookies.get(COOKIE, "").encode(), TOKEN.encode())
        name, gender = "", "male"
        if ok:
            try:
                async with sess.get(UP["w"] + "/api/access/me", headers={"X-Player": vid}) as r:
                    j = await r.json(); name = j.get("name", ""); gender = j.get("gender", "male")
            except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
                pass
        return web.json_response({"ok": ok, "name": name, "gender": gender})
    try:
        b = await req.json()
    except ValueError:
        b = {}
    name = re.sub(r"\s+", " ", str(b.get("name", "")).strip())
    email = str(b.get("email", "")).strip()
    key = str(b.get("key", ""))
    gender = str(b.get("gender", "")).strip().lower()
    if gender not in ("male", "female"):
        return web.json_response({"ok": False, "field": "gender", "reason": "Choose Male or Female."}, status=400)
    if not (2 <= len(name) <= 10 and NAME_RE.fullmatch(name)):
        return web.json_response({"ok": False, "field": "name", "reason": "Use 2 to 10 letters, spaces or -."}, status=400)
    if email and (len(email) > 120 or not EMAIL_RE.match(email)):
        return web.json_response({"ok": False, "field": "email", "reason": "That email does not look right (or leave it blank)."}, status=400)
    ip = client_ip(req)
    if throttled(ip):
        return web.json_response({"ok": False, "field": "key", "reason": "Too many attempts. Try again in a few minutes."}, status=429)
    if not key_ok(key):
        FAILS.setdefault(ip, []).append(time.time())
        log_visit(req, "login_failed")
        return web.json_response({"ok": False, "field": "key", "reason": "That key is not valid."}, status=401)
    FAILS.pop(ip, None)
    try:
        async with sess.post(UP["w"] + "/api/access/record", json={"name": name, "email": email, "gender": gender}, headers={"X-Player": vid}) as r:
            await r.read()
    except (aiohttp.ClientError, asyncio.TimeoutError):
        return web.json_response({"ok": False, "field": "key", "reason": "The game is starting up. Try again in a moment."}, status=502)
    resp = web.json_response({"ok": True, "name": name, "gender": gender})
    resp.set_cookie("escape_vid", vid, httponly=True, samesite="Lax", secure=is_https(req), max_age=365 * 86400, path="/")
    log_visit(req, "login", vid)
    resp.set_cookie(COOKIE, TOKEN, httponly=True, samesite="Lax", secure=is_https(req), max_age=14 * 86400, path="/")
    return resp


@web.middleware
async def gate(req, handler):
    if req.path in OPEN:
        return await handler(req)
    if req.path == "/w/api/access":      # the access form talks to this unauthenticated
        return await handler(req)
    if not req.path.startswith(("/t/", "/w/")) and req.query.get("key") is None:   # the page and its assets load for everyone: the app shows the access form itself
        return await handler(req)
    if hmac.compare_digest(req.cookies.get(COOKIE, "").encode(), TOKEN.encode()):
        if req.path in ("/", "/index.html"):
            vid = req.cookies.get("escape_vid", "")
            if time.time() - SEEN.get(vid, 0) > 1800:  # one "visit" per visitor per 30 min
                SEEN[vid] = time.time(); log_visit(req, "visit")
        return await handler(req)
    qk = req.query.get("key")
    if qk is not None:  # shareable link: ?key=... sets the cookie, then drops the key from the URL
        ip = client_ip(req)
        if not throttled(ip) and key_ok(qk):
            q = {k: v for k, v in req.query.items() if k != "key"}
            loc = req.path + ("?" + "&".join(f"{quote(k)}={quote(v)}" for k, v in q.items()) if q else "")
            resp = web.HTTPSeeOther(loc)
            set_session(req, resp)
            raise resp
        FAILS.setdefault(ip, []).append(time.time())
    if req.path in ("/", "/index.html") or (req.method == "GET" and "text/html" in req.headers.get("Accept", "")):
        raise web.HTTPSeeOther("/login?next=" + quote(req.path_qs, safe=""))
    return web.json_response({"error": "access key required"}, status=401)


async def index(req):
    return web.FileResponse(os.path.join(WEB, "index.html"), headers={"Cache-Control": "no-cache"})


async def on_start(app):
    app["sess"] = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None, sock_connect=5, sock_read=None))


async def on_stop(app):
    await app["sess"].close()


def make():
    app = web.Application(middlewares=[gate])
    app.on_startup.append(on_start)
    app.on_cleanup.append(on_stop)
    app.router.add_route("GET", "/login", login)
    app.router.add_route("POST", "/login", login)
    app.router.add_route("*", "/w/api/access", access)
    app.router.add_route("*", "/{svc:[tw]}/{rest:.*}", proxy)
    app.router.add_get("/", index)
    if os.path.isdir(WEB):
        app.router.add_static("/", WEB, follow_symlinks=False)
    return app


if __name__ == "__main__":
    web.run_app(make(), host="127.0.0.1", port=8690, print=None)
