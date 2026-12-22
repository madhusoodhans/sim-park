"""Serves web/ on 127.0.0.1:8690 and proxies /t/* -> telemetry :8694, /w/* -> town engine :8691 (SSE streamed).

Who may do what: every browser that gives a valid key gets its own server-side session (data/sessions.db). The cookie holds a random id, the
database only its hash. The owner key gives the role "owner" (everything); guest keys (data/guest-keys.json, scripts/guest_keys.py) give
"player", who may call only the paths in PLAYER. The engine and telemetry learn who is asking from X-Player and X-Role, set here and only here."""
import asyncio, re, hashlib, hmac, html as _html, ipaddress, json, math, os, secrets, sqlite3, sys, threading, time
from urllib.parse import quote, urlsplit
import aiohttp
from aiohttp import web
from yarl import URL

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(os.path.dirname(ROOT), "web")
DATA = os.path.join(os.path.dirname(ROOT), "data")
UP = {"t": os.environ.get("ESCAPE_TELEMETRY_URL", "http://127.0.0.1:8694"), "w": os.environ.get("ESCAPE_TOWN_URL", "http://127.0.0.1:8691")}
KEY = open(os.environ.get("ESCAPE_KEY_FILE", os.path.join(ROOT, ".access-key"))).read().strip()
COOKIE = "escape_session"
VISITS = os.environ.get("ESCAPE_VISITS", os.path.join(DATA, "visits.jsonl"))  # internal only: not under web/, never served
ACCESS_JSON = os.environ.get("ESCAPE_ACCESS_JSON", os.path.join(os.path.dirname(ROOT), "content", "access.json"))
GUEST_KEYS = os.environ.get("ESCAPE_GUEST_KEYS", os.path.join(DATA, "guest-keys.json"))
SESSIONS_DB = os.environ.get("ESCAPE_SESSIONS", os.path.join(DATA, "sessions.db"))
KEEP_DAYS = float(os.environ.get("ESCAPE_KEEP_DAYS", "30"))           # visit log and ended sessions; 0 = keep for ever
OWNER_TTL = 14 * 86400
PER_KEY = 5000                                                        # live sessions one key can have: bounds the table
STREAMS_EACH = int(os.environ.get("ESCAPE_STREAMS_PER_PLAYER", "12"))  # live streams per player: one per tab, two for the owner's "Behind the scenes"
STREAMS_ALL = int(os.environ.get("ESCAPE_MAX_STREAMS", "600"))
BUSY_EACH = 40                                                        # other requests one player can have waiting at the same time
BODY_MAX, TEXT_MAX = 16 * 1024, 300
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
NAME_RE = re.compile(r"[^\W\d_](?:[^\W\d_]|[ -]){1,9}")

# What a player may call, exactly as the UI calls it. Everything else is 403, so a new route is closed until it is listed here.
PLAYER = {
    ("w", "GET"): {"api/world", "api/npcs", "api/events", "api/stream", "api/keepers", "api/leaderboard", "api/access/me", "api/game", "api/game/content", "api/player/inbox"},
    ("w", "POST"): {"api/player/say", "api/player/near", "api/player/move", "api/player/talk"} | {"api/game/" + x for x in (
        "new", "start", "pause", "resume", "quit", "boat", "clue", "tutorial", "settings")},
    ("t", "GET"): {"api/overview", "api/agents", "api/serving", "api/timeseries", "api/routing", "api/router_config", "api/capacity"},   # numbers only: no decisions, no stream
}
PLAYER_NPC = re.compile(r"api/npc/[a-z0-9]+")                          # one villager's public card (not /mind)
PLAIN = re.compile(r"[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*")                # every real route looks like this: no dots, escapes, empty parts or trailing slash
STREAMS = {("w", "api/stream"), ("t", "api/stream")}
SAY = ("w", "api/player/say")
LIMITS = {SAY: 300, ("w", "api/keepers/check"): 1800}                  # seconds; everything else NORMAL
NORMAL = 20
FORWARD = {"accept", "accept-language", "content-type", "last-event-id", "user-agent"}   # nothing else goes upstream: no cookie, no client-sent X-Player or X-Role


def warn(*a):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, file=sys.stderr, flush=True)


def err(status, error, message, **kw):
    return web.json_response({"error": error, "message": message, **kw}, status=status, headers={"Cache-Control": "no-store"})


# ------------------------------------------------------------ keys
def sha(s):
    return hashlib.sha256(s.encode("utf-8", "replace")).hexdigest()


OWNER_ID = "owner-" + sha("id:" + KEY)[:12]   # a new owner key ends the old owner sessions
_FILES: dict = {}   # path -> (stat, parsed json)


def read_json(path):
    """A small JSON object, read again only when the file changed. A broken file keeps the last good content (a missing one is empty)."""
    try:
        st = os.stat(path); sig = (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        sig = None
    old = _FILES.get(path)
    if old and old[0] == sig:
        return old[1]
    d = {}
    if sig:
        try:
            d = json.load(open(path))
            if not isinstance(d, dict): raise ValueError("not an object")
            if path == ACCESS_JSON and d.get("keys"):
                warn(f"{path} still lists guest keys. That file is in git: move them with scripts/guest_keys.py. They work as player keys until then.")
        except (OSError, ValueError) as e:
            warn(f"cannot read {path}: {e.__class__.__name__}"); d = old[1] if old else {}
    _FILES[path] = (sig, d)
    return d


def keys():
    """key id -> {hash, role, expires}. Read on every check, so adding, revoking and expiry work without a restart."""
    out, now = {OWNER_ID: {"hash": sha(KEY), "role": "owner", "expires": math.inf}}, time.time()
    for k in read_json(GUEST_KEYS).get("keys") or []:
        if isinstance(k, dict) and k.get("id") and k.get("hash") and not k.get("revoked") and isinstance(k.get("expires"), (int, float)) and k["expires"] > now:
            out["guest-" + str(k["id"])] = {"hash": str(k["hash"]), "role": "player", "expires": k["expires"]}
    old = read_json(ACCESS_JSON).get("keys")
    for k in old if isinstance(old, list) else []:
        k = str(k).strip()
        if k and k != KEY:
            out["old-" + sha("id:" + k)[:12]] = {"hash": sha(k), "role": "player", "expires": math.inf}
    return out


def key_ok(k):
    """The id of the key that was typed, or None."""
    h, hit = sha(k.strip() if isinstance(k, str) else ""), None
    for i, v in keys().items():
        if hmac.compare_digest(h, v["hash"]): hit = hit or i
    return hit


def guest_ttl():
    try:
        h = float(read_json(ACCESS_JSON).get("ttl_hours", 48))
    except (TypeError, ValueError):
        h = 48.0
    return 3600 * (h if 0 < h < 1e6 else 48.0)


# ------------------------------------------------------------ sessions
class Sessions:
    """hash of the cookie -> {player, key_id, role, created, expires}. Reads come from memory; the SQLite file is there to survive a restart."""
    def __init__(self, path):
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        os.close(os.open(path, os.O_CREAT | os.O_RDWR, 0o600)); os.chmod(path, 0o600)   # before SQLite makes its -wal file with the same mode
        self.lock = threading.Lock()
        self.db = sqlite3.connect(path, isolation_level=None, check_same_thread=False, timeout=5)
        self.db.execute("pragma journal_mode=wal"); self.db.execute("pragma synchronous=normal")
        self.db.execute("create table if not exists sessions(id_hash text primary key, player text not null, key_id text not null, role text not null, created real not null, expires real not null)")
        self.rows = {r[0]: dict(zip(("player", "key_id", "role", "created", "expires"), r[1:])) for r in self.db.execute("select id_hash, player, key_id, role, created, expires from sessions")}

    def close(self):
        """Under the lock: closing the connection while a thread still writes through it crashes the whole process."""
        with self.lock:
            if self.db is not None: self.db.close(); self.db = None

    def _write(self, sql, rows):
        with self.lock:
            if self.db is None: return       # the server is stopping
            try:
                self.db.execute("begin"); self.db.executemany(sql, rows); self.db.execute("commit")
            except sqlite3.Error as e:
                warn("sessions.db:", e)      # the session still works until the next restart
                if self.db.in_transaction: self.db.execute("rollback")

    def find(self, cookie):
        """(hash, row) of the cookie, also when it has ended; (None, None) for one we never gave out."""
        h = sha(cookie) if cookie and len(cookie) < 200 else None
        return (h, self.rows[h]) if h in self.rows else (None, None)

    def valid(self, h, ks=None):
        r = self.rows.get(h)
        return bool(r and r["expires"] > time.time() and r["key_id"] in (ks if ks is not None else keys()))

    async def new(self, key_id, old=None):
        """A session for this key. `old`: hash of the session the browser came with; it proves who is playing, so the player id stays."""
        k, now, player = keys()[key_id], time.time(), self.rows[old]["player"] if old in self.rows else secrets.token_hex(8)
        cookie = secrets.token_urlsafe(32); h = sha(cookie)
        r = {"player": player, "key_id": key_id, "role": k["role"], "created": now, "expires": min(k["expires"], now + (OWNER_TTL if k["role"] == "owner" else guest_ttl()))}
        self.rows[h] = r
        await asyncio.to_thread(self._write, "insert into sessions values(?,?,?,?,?,?)", [(h, *r.values())])
        if old in self.rows:
            await self.drop([old])
        return cookie, h, r

    async def drop(self, hs):
        for h in hs: self.rows.pop(h, None)
        await asyncio.to_thread(self._write, "delete from sessions where id_hash=?", [(h,) for h in hs])

    def full(self, key_id):
        now = time.time()
        return sum(r["key_id"] == key_id and r["expires"] > now for r in self.rows.values()) >= PER_KEY


def session(req):
    """(hash, row) of a request that may come in, else (None, None)."""
    h, r = req.app["sessions"].find(req.cookies.get(COOKIE, ""))
    return (h, r) if h and req.app["sessions"].valid(h) else (None, None)


async def sign_in(req, resp, key_id):
    """New session on `resp`. A browser that had one (also an ended one) keeps its player id; the old escape_vid cookie counts for nothing."""
    st = req.app["sessions"]
    cookie, _, r = await st.new(key_id, st.find(req.cookies.get(COOKIE, ""))[0])
    life = r["expires"] - r["created"] + (KEEP_DAYS or 365) * 86400    # the cookie outlives the session, so that a late return still finds its game
    resp.set_cookie(COOKIE, cookie, httponly=True, samesite="Lax", secure=is_https(req), max_age=int(life), path="/")
    if "escape_vid" in req.cookies:
        resp.del_cookie("escape_vid", path="/")
    log_visit(req, "login", r["player"])
    return r


# ------------------------------------------------------------ visit log: no chat text, no full address
SEEN: dict = {}  # player id -> last logged page view
_log_lock = threading.Lock()


def short_ip(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return "?"
    a = getattr(a, "ipv4_mapped", None) or a
    return str(a) if a.is_loopback else str(ipaddress.ip_network(f"{a}/{24 if a.version == 4 else 48}", strict=False).network_address)


def write_log(rec):
    try:
        with _log_lock, os.fdopen(os.open(VISITS, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600), "a") as f:
            f.write(json.dumps({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), **rec}) + "\n")
    except OSError as e:
        warn("visit log:", e)


def log_visit(req, event, player=""):
    write_log({"event": event, "visitor": player, "ip": short_ip(client_ip(req)), "country": re.sub(r"[^A-Z0-9]", "", req.headers.get("CF-IPCountry", ""))[:2],
               "ua": req.headers.get("User-Agent", "")[:160], "path": req.path[:120]})


QUIET = {"api/player/move", "api/player/near"}  # sent every few seconds while walking: not logged


def log_action(req, rest, player, b):
    if req.method != "POST" or rest in QUIET:
        return
    rec = {"event": "action", "visitor": player, "ip": short_ip(client_ip(req)), "action": rest}
    if isinstance(b, dict):
        if "npc" in b: rec["npc"] = str(b["npc"])[:40]
        if rest == "api/control": rec["control"] = {k: b[k] for k in ("n_active", "visitors_rate", "work_rate", "turn_pause_s", "hour_seconds", "paused", "seed") if isinstance(b.get(k), (int, float))}
    write_log(rec)


def trim_visits():
    """Drop lines older than KEEP_DAYS (runs in a thread; only the last step holds the lock)."""
    if not KEEP_DAYS or not os.path.exists(VISITS):
        return
    os.chmod(VISITS, 0o600)
    cut = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(time.time() - KEEP_DAYS * 86400))
    tmp, dropped, size = VISITS + ".tmp", 0, 0
    with open(VISITS, "rb") as f, os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as out:
        for ln in f:
            if not ln.endswith(b"\n"): break
            size += len(ln)
            m = re.search(rb'"ts": "([0-9: -]{19})"', ln)
            if m and m[1].decode() < cut: dropped += 1
            else: out.write(ln)
        if dropped:
            out.flush()
            with _log_lock:
                f.seek(size); out.write(f.read()); out.flush()    # what was logged meanwhile
                os.replace(tmp, VISITS)
    if not dropped:
        os.remove(tmp)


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
HOP = {"connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "host", "upgrade", "set-cookie", "server", "date"}


# ------------------------------------------------------------ request bodies
class Bad(Exception):
    def __init__(self, resp): self.resp = resp


def _num(kind):
    def f(s):
        v = kind(s)
        if not abs(v) <= 1e15: raise ValueError("number out of range")   # also catches 1e999 = inf
        return v
    return f


def _const(s): raise ValueError(s)   # NaN, Infinity: Python's json would take them


async def read_body(req):
    """The JSON object in a request body ({} when empty). Raises Bad with the answer for the player."""
    try:
        async with asyncio.timeout(NORMAL):
            raw = await req.read()
    except web.HTTPRequestEntityTooLarge:
        raise Bad(err(413, "too_large", "That is too much text to send."))
    except asyncio.TimeoutError:
        raise Bad(err(408, "timeout", "Sending took too long. Try again."))
    try:
        b = json.loads(raw.decode("utf-8"), parse_int=_num(int), parse_float=_num(float), parse_constant=_const) if raw.strip() else {}
        json.dumps(b, ensure_ascii=False).encode()    # lone surrogates cannot be stored
        if not isinstance(b, dict): raise ValueError("not an object")
    except (ValueError, RecursionError):
        raise Bad(err(400, "bad_request", "The game did not understand that request."))
    return b


def check_say(b):
    if not isinstance(b.get("text"), str) or not isinstance(b.get("npc"), str):
        raise Bad(err(400, "bad_request", "The game did not understand that request."))
    b["text"] = b["text"].strip()
    if len(b["text"]) > TEXT_MAX:
        raise Bad(err(400, "too_long", f"That is too long. Use at most {TEXT_MAX} characters.", limit=TEXT_MAX))


# ------------------------------------------------------------ proxy
def may(role, svc, method, rest):
    if role == "owner":
        return method in ("GET", "POST")
    return rest in PLAYER.get((svc, method), ()) or (svc == "w" and method == "GET" and PLAYER_NPC.fullmatch(rest) is not None)


def end_stream(ent):
    """Close a live stream from outside its handler: the upstream side first, then the browser's if that did not finish it."""
    if ent["up"] is not None: ent["up"].close()
    t = ent["req"].transport
    if t is not None: asyncio.get_running_loop().call_later(1, lambda: ent["open"] and t.abort())


async def proxy(req: web.Request):
    svc, rest = req.match_info["svc"], req.match_info["rest"]
    h, me = session(req)
    if not me:
        return no_access(req)
    # the path is judged exactly as it was sent and as it is forwarded: anything encoded, dotted or doubled is not a route
    plain = PLAIN.fullmatch(rest) is not None and req.raw_path.split("?", 1)[0] == f"/{svc}/{rest}"
    if not plain or not may(me["role"], svc, req.method, rest):
        return err(403, "forbidden", "Only the host can do that.") if me["role"] != "owner" else err(400, "bad_request", "No such path.")
    player, route, app = me["player"], (svc, rest), req.app
    hdrs = {k: v for k, v in req.headers.items() if k.lower() in FORWARD}
    hdrs["X-Player"], hdrs["X-Role"] = player, me["role"]
    data = None
    if req.method == "POST":
        try:
            b = await read_body(req)
            if route == SAY: check_say(b)
        except Bad as e:
            return e.resp
        if svc == "w": log_action(req, rest, player, b)
        data = json.dumps(b).encode(); hdrs = {k: v for k, v in hdrs.items() if k.lower() != "content-type"} | {"Content-Type": "application/json"}
    live = route in STREAMS
    if live:
        mine = app["streams"].setdefault(player, [])
        if len(mine) >= STREAMS_EACH or sum(map(len, app["streams"].values())) >= STREAMS_ALL:   # refused, not swapped for an old one: the UI backs off, and tabs do not push each other out
            if not mine: app["streams"].pop(player, None)
            return web.json_response({"error": "slow_down", "message": "Too many open tabs. Close some of them."}, status=429, headers={"Retry-After": "30"})
        ent = {"sess": h, "up": None, "req": req, "open": True}; mine.append(ent)
        limit = aiohttp.ClientTimeout(total=None, sock_connect=5, sock_read=60)       # both streams send something every second
    else:
        if app["busy"].get(player, 0) >= BUSY_EACH:
            return err(429, "slow_down", "Too many requests at once. Wait a moment.")
        app["busy"][player] = app["busy"].get(player, 0) + 1
        limit = aiohttp.ClientTimeout(total=LIMITS.get(route, NORMAL), sock_connect=5)
    resp = None
    try:
        async with app["sess"].request(req.method, f"{UP[svc]}/{rest}", params=req.query, data=data, headers=hdrs, timeout=limit, allow_redirects=False) as up:
            out = {k: v for k, v in up.headers.items() if k.lower() not in HOP and not k.lower().startswith("access-control-")}
            if not live and route != SAY:
                return web.Response(status=up.status, headers=out, body=await up.read())
            if live:
                ent["up"] = up
                out.update({"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
                if app["state"]["closing"] or not app["sessions"].valid(h): return no_access(req)   # ended while the stream was being opened
            resp = web.StreamResponse(status=up.status, headers=out)
            await resp.prepare(req)
            async for chunk in up.content.iter_any():
                await resp.write(chunk)
            return resp
    except ConnectionResetError:        # the browser left
        return resp or web.Response(status=499)
    except (aiohttp.ClientError, asyncio.TimeoutError) as e:
        late = isinstance(e, asyncio.TimeoutError)
        if resp is None or not resp.prepared:
            return err(504, "timeout", "The game server took too long. Try again.") if late else err(502, f"upstream unavailable: {e.__class__.__name__}", "The game server did not answer. Try again in a moment.")
        if not live:                    # a reply that broke off: say so in the reply's own format
            try: await resp.write((json.dumps({"type": "error", "error": "The reply was cut off. Try again."}) + "\n").encode())
            except ConnectionResetError: pass
        return resp
    finally:
        if live:
            ent["open"] = False; mine.remove(ent)
            if not mine: app["streams"].pop(player, None)
        else:
            app["busy"][player] -= 1
            if not app["busy"][player]: del app["busy"][player]


def client_ip(req):
    return req.headers.get("CF-Connecting-IP") or req.remote or "?"


def is_https(req):
    return req.headers.get("X-Forwarded-Proto", "").lower() == "https" or "CF-Ray" in req.headers or req.secure


def safe_next(n):
    """`n` if it is a path on this site, else "/". Browsers drop tabs and newlines and read a backslash as a slash, so those are refused."""
    def ok(x): return x.startswith("/") and not x.startswith("//") and not re.search(r"[\x00-\x20\x7f\\]", x) and not any(urlsplit(x)[:2])
    try:
        return n if isinstance(n, str) and len(n) < 2000 and ok(n) and ok(str(URL(n))) else "/"     # the second check is on what the Location header will say
    except ValueError:
        return "/"


def same_origin(req):
    """Browsers say where a request comes from. Local scripts send neither header and are let through."""
    site, origin = req.headers.get("Sec-Fetch-Site"), req.headers.get("Origin")
    if site: return site in ("same-origin", "none")
    return origin is None or urlsplit(origin).netloc.lower() == req.host.lower()


# CF-Connecting-IP is set by Cloudflare. A client that reaches the port directly can fake it, but the port is on 127.0.0.1 only.
def fail_key(ip):
    try:
        return str(ipaddress.ip_network(f"{ip}/64", strict=False)) if ":" in ip else ip[:45]    # one IPv6 customer has a whole /64
    except ValueError:
        return "?"


def throttled(ip):
    return sum(time.time() - t < 600 for t in FAILS.get(fail_key(ip), ())) >= 10


def failed(ip):
    if len(FAILS) >= 5000: tidy(FAILS, 600, lambda v: v[-1])
    k = fail_key(ip); FAILS[k] = (FAILS.get(k, []) + [time.time()])[-10:]


def tidy(d, age, at=lambda v: v, most=4000):
    """Keep a dictionary of times small: drop what is old, then the oldest."""
    for k in [k for k, v in d.items() if time.time() - at(v) > age]: del d[k]
    for k in sorted(d, key=lambda k: at(d[k]))[:max(0, len(d) - most)]: del d[k]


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
    kid = key_ok(form.get("key", ""))
    if not kid:
        failed(ip)
        log_visit(req, "login_failed")
        return login_page(nxt, "That key is not right.", 401)
    if req.app["sessions"].full(kid):
        return login_page(nxt, FULL, 429)
    FAILS.pop(fail_key(ip), None)
    resp = web.HTTPSeeOther(nxt)
    await sign_in(req, resp, kid)
    raise resp


FULL = "Too many players are using this key. Ask the host for another one."


async def access(req):
    """GET: is this browser through the gate (its name and role). POST {name,email,key,gender}: validate, open a session, keep name + email."""
    sess: aiohttp.ClientSession = req.app["sess"]
    st = req.app["sessions"]
    if req.method == "GET":
        _, me = session(req)
        out = {"ok": bool(me), "name": "", "gender": "male", "role": me["role"] if me else None, "keep_days": KEEP_DAYS}
        if me:
            if me["role"] == "owner": out["player"] = me["player"]      # for the host's own test scripts
            try:
                async with sess.get(UP["w"] + "/api/access/me", headers={"X-Player": me["player"], "X-Role": me["role"]}, timeout=aiohttp.ClientTimeout(total=NORMAL)) as r:
                    j = await r.json(); out["name"] = j.get("name", ""); out["gender"] = j.get("gender", "male")
            except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
                pass
        return web.json_response(out, headers={"Cache-Control": "no-store"})
    if req.method != "POST":
        raise web.HTTPMethodNotAllowed(req.method, ["GET", "POST"])
    try:
        b = await read_body(req)
    except Bad as e:
        return e.resp
    name = re.sub(r"\s+", " ", str(b.get("name", "")).strip())
    email = str(b.get("email", "")).strip()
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
    kid = key_ok(b.get("key"))
    if not kid:
        failed(ip)
        log_visit(req, "login_failed")
        return web.json_response({"ok": False, "field": "key", "reason": "That key is not valid."}, status=401)
    if st.full(kid):
        return web.json_response({"ok": False, "field": "key", "reason": FULL}, status=429)
    FAILS.pop(fail_key(ip), None)
    resp = web.json_response({})
    me = await sign_in(req, resp, kid)
    try:
        async with sess.post(UP["w"] + "/api/access/record", json={"name": name, "email": email, "gender": gender}, headers={"X-Player": me["player"], "X-Role": me["role"]},
                             timeout=aiohttp.ClientTimeout(total=NORMAL)) as r:
            await r.read()
            if r.status >= 500: raise aiohttp.ClientError(r.status)
    except (aiohttp.ClientError, asyncio.TimeoutError):
        bad = web.json_response({"ok": False, "field": "key", "reason": "The game is starting up. Try again in a moment."}, status=502)
        bad.cookies.update(resp.cookies)      # the player id is made: a second try keeps it
        return bad
    resp.text = json.dumps({"ok": True, "name": name, "gender": gender, "role": me["role"]})
    return resp


def no_access(req):
    if req.method == "GET" and "text/html" in req.headers.get("Accept", ""):
        raise web.HTTPSeeOther("/login?next=" + quote(req.path_qs, safe=""))
    body = {"error": "access key required"}
    if req.cookies.get(COOKIE): body["reason"] = "expired"               # the UI says "Your access has ended"
    return web.json_response(body, status=401, headers={"Cache-Control": "no-store"})


@web.middleware
async def gate(req, handler):
    """Refuses cross-site posts, takes ?key= links and counts page views. The page and its assets load for everyone (the app shows the access
    form itself); /w and /t are checked in proxy()."""
    if req.method not in ("GET", "HEAD", "OPTIONS") and not same_origin(req):
        return err(403, "forbidden", "That request came from another site.")
    qk = req.query.get("key")
    if qk is None or req.method != "GET" or req.path == "/login":
        if req.path in ("/", "/index.html"):
            _, me = session(req)
            if me and time.time() - SEEN.get(me["player"], 0) > 1800:  # one "visit" per visitor per 30 min
                if len(SEEN) >= 5000: tidy(SEEN, 1800)
                SEEN[me["player"]] = time.time(); log_visit(req, "visit", me["player"])
        return await handler(req)
    # shareable link: ?key=... opens a session, then drops the key from the URL
    ip, kid, (_, me) = client_ip(req), None, session(req)
    if not throttled(ip):
        kid = key_ok(qk)
        if not kid: failed(ip)
    if kid and req.app["sessions"].full(kid): kid = None
    if not kid and not me:
        raise web.HTTPSeeOther("/login?next=" + quote(safe_next(req.path), safe=""))
    resp = web.HTTPSeeOther(safe_next(str(req.rel_url.without_query_params("key"))))
    if kid and (not me or (me["role"] != "owner" and keys()[kid]["role"] == "owner")):     # a link cannot take rights away from a running session
        await sign_in(req, resp, kid)
    raise resp


async def headers(req, resp):
    for k, v in (("X-Content-Type-Options", "nosniff"), ("Content-Security-Policy", "frame-ancestors 'self'"), ("X-Frame-Options", "SAMEORIGIN"), ("Referrer-Policy", "same-origin")):
        resp.headers.setdefault(k, v)


async def index(req):
    return web.FileResponse(os.path.join(WEB, "index.html"), headers={"Cache-Control": "no-cache"})


async def upkeep(app):
    """Every second: end live streams whose session is over (key revoked or expired). Every hour: tidy up."""
    n = 0
    while True:
        try:
            if n % 3600 == 0:
                tidy(SEEN, 1800); tidy(FAILS, 600, lambda v: v[-1])
                if KEEP_DAYS:
                    cut = time.time() - KEEP_DAYS * 86400
                    await app["sessions"].drop([h for h, r in app["sessions"].rows.items() if r["expires"] < cut])
                await asyncio.to_thread(trim_visits)
            ks = keys()
            for ent in [x for l in app["streams"].values() for x in l]:
                if not app["sessions"].valid(ent["sess"], ks): end_stream(ent)
        except Exception as e:
            warn("upkeep:", repr(e))
        n += 1
        await asyncio.sleep(1)


async def on_start(app):
    app["sessions"] = Sessions(SESSIONS_DB)
    # no connection limit: the default of 100 is used up by 100 open streams, and then nobody gets an answer
    app["sess"] = aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=0), cookie_jar=aiohttp.DummyCookieJar())
    app["upkeep"] = asyncio.create_task(upkeep(app))


async def on_shutdown(app):
    app["state"]["closing"] = True
    for ent in [x for l in app["streams"].values() for x in l]: end_stream(ent)


async def on_stop(app):
    app["upkeep"].cancel()
    await app["sess"].close()
    app["sessions"].close()


def make():
    app = web.Application(middlewares=[gate], client_max_size=BODY_MAX)
    app["streams"], app["busy"], app["state"] = {}, {}, {"closing": False}     # player id -> open streams / requests in progress
    app.on_startup.append(on_start)
    app.on_shutdown.append(on_shutdown)
    app.on_cleanup.append(on_stop)
    app.on_response_prepare.append(headers)
    app.router.add_route("GET", "/login", login)
    app.router.add_route("POST", "/login", login)
    app.router.add_route("*", "/w/api/access", access)
    app.router.add_route("*", "/{svc:[tw]}/{rest:.*}", proxy)
    app.router.add_get("/", index)
    if os.path.isdir(WEB):
        app.router.add_static("/", WEB, follow_symlinks=False)
    return app


def more_files():
    """Each live stream needs two sockets; the usual soft limit of 1024 open files is too close to that."""
    import resource
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    want = 8192 if hard == resource.RLIM_INFINITY else min(8192, hard)
    if soft != resource.RLIM_INFINITY and soft < want: resource.setrlimit(resource.RLIMIT_NOFILE, (want, hard))


if __name__ == "__main__":
    more_files()
    web.run_app(make(), host="127.0.0.1", port=int(os.environ.get("ESCAPE_UI_PORT", "8690")), print=None, shutdown_timeout=5)
