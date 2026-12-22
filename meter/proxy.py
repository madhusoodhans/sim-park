"""Metering proxy: /a/<agent>/v1/... -> vLLM-SR router. Records one row per LLM request (agent, route, tokens, timing, outcome).

  .venv/bin/python -m meter.proxy        (listens 127.0.0.1:8693, upstream http://127.0.0.1:15899)

Rows go to data/meter.db (table req) and to an in-memory ring served at GET /recent?since=<id>.
Streaming requests get stream_options.include_usage so usage arrives in the last chunk.
Every request leaves exactly one row, also when it fails or the client leaves (column outcome). Definitions: docs/METRICS.md.
All database work happens in one writer thread, so it never delays a stream. No prompt, reply or decision text is stored.
"""
import asyncio, json, os, queue, re, resource, sqlite3, threading, time
from types import SimpleNamespace
from aiohttp import web, ClientError, ClientSession, ClientTimeout, TCPConnector
from town import schema

UP = os.environ.get("METER_UPSTREAM", "http://127.0.0.1:15899")
PORT = int(os.environ.get("METER_PORT", "8693"))
DB = os.environ.get("METER_DB", os.path.join(os.path.dirname(__file__), "..", "data", "meter.db"))
KEEP_DAYS = float(os.environ.get("METER_KEEP_DAYS", "30"))   # rows older than this are deleted; 0 = keep for ever
TIMEOUT_S = float(os.environ.get("METER_TIMEOUT", "900"))    # whole request
BATCH = 500                                                  # rows per clean-up step
os.makedirs(os.path.dirname(os.path.abspath(DB)), exist_ok=True)


def open_db(path):
    """Open the database and upgrade it in place. Safe to run on a database of any earlier version, any number of times."""
    c = sqlite3.connect(path, isolation_level=None, check_same_thread=False, timeout=30)
    c.execute("pragma journal_mode=wal"); c.execute("pragma synchronous=normal")
    schema.guard(c, "meter.db", schema.METER)
    c.execute("pragma secure_delete=on")      # blanked and deleted text must not stay readable in free pages
    c.execute("""create table if not exists req(id integer primary key, ts real, agent text, path text, status int,
      decision text, model text, recipe text, replay_id text, prompt_tokens int, cached_tokens int, completion_tokens int,
      reasoning_tokens int, ttft_s real, total_s real, decode_tps real, stream int, error text)""")
    # per-request serving metrics (vLLM `bench serve` definitions, see docs/METRICS.md). outcome came last (v0.9.2); NULL = row written before it existed
    for col, typ in (("ttfb_s", "real"), ("tpot_s", "real"), ("chunks", "int"), ("itl_max_s", "real"), ("t_last_s", "real"), ("outcome", "text")):
        try: c.execute(f"alter table req add column {col} {typ}")
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e): raise
    c.execute("""create table if not exists dec(id integer primary key, ts real, agent text, model text, qids text, qtypes text,
      answers text, routing text, ms real, status int, state text)""")
    # the dashboard asks for "started since" and "finished since" every 2 seconds
    c.execute("create index if not exists req_ts on req(ts)")
    c.execute("create index if not exists req_end on req(ts + total_s)")
    c.execute("create index if not exists dec_ts on dec(ts)")
    return c


db = open_db(DB)
RING, DRING = [], []
INFLIGHT = {}   # rid -> {"agent", "since", "decision", "phase"}; entries are always removed in a finally block
RID = [0]
STOPPING = []
HOP = {"host", "content-length", "transfer-encoding", "connection", "content-encoding"}


def clean_up():
    """One round of clean-up, a small batch per step (generator), so neither the game nor the writer waits for it."""
    # versions before v0.9.2 kept the first 300 characters of every guard and judge input here: player chats
    hi = db.execute("select coalesce(max(id), 0) from dec").fetchone()[0]; n = 0
    while hi > 0:
        n += db.execute("update dec set state=null where id>? and id<=? and state is not null", (hi - BATCH, hi)).rowcount; hi -= BATCH
        yield
    if n:
        print(f"meter: blanked the stored text of {n} old decision rows", flush=True)
        db.execute("vacuum")                  # once: page splits left stale copies of the text in the file. Rows wait in the queue meanwhile
        db.execute("pragma wal_checkpoint(truncate)").fetchall()
    while KEEP_DAYS > 0:
        cut, n = time.time() - KEEP_DAYS * 86400, 0
        for t in ("req", "dec"):
            n += db.execute(f"delete from {t} where id in (select id from {t} where ts<? order by ts limit {BATCH})", (cut,)).rowcount
        if not n: return
        yield


class Writer(threading.Thread):
    """The only user of the database connection: it also closes it. (Closing it from another thread during a statement crashes Python.)
    The event loop hands rows over with a queue and never waits."""
    def __init__(self, loop):
        super().__init__(name="meter-db", daemon=True)
        self.q, self.loop, self.lost = queue.SimpleQueue(), loop, 0

    def put(self, table, row): self.q.put((table, row))

    def insert(self, table, row):
        cols = ",".join(row)
        row["id"] = db.execute(f"insert into {table}({cols}) values({','.join('?' * len(row))})", list(row.values())).lastrowid

    def save(self, items):
        try:
            db.execute("begin")
            for it in items: self.insert(*it)
            db.execute("commit")
        except Exception:                    # one bad row must not take the others with it
            if db.in_transaction: db.execute("rollback")
            good = []
            for t, r in items:
                r.pop("id", None)
                try: self.insert(t, r); good.append((t, r))
                except Exception as e: self.lost += 1; print("meter: row lost:", repr(e)[:200], flush=True)
            items = good
        try: self.loop.call_soon_threadsafe(self.show, items)
        except RuntimeError: pass            # the loop is closed: we are stopping

    @staticmethod
    def show(items):
        for t, r in items: (RING if t == "req" else DRING).append(r)
        del RING[:-5000]; del DRING[:-5000]

    def run(self):
        job, due, stop = None, 0.0, False
        while not stop:
            if job is None and time.monotonic() >= due: job = clean_up()
            items = []
            try:
                items.append(self.q.get(timeout=0.02 if job else 60))
                while len(items) < 200: items.append(self.q.get_nowait())
            except queue.Empty: pass
            stop = None in items
            items = [i for i in items if i]
            if items: self.save(items)
            if job and not stop:
                try: next(job)
                except StopIteration: job, due = None, time.monotonic() + 3600
                except Exception as e: job, due = None, time.monotonic() + 600; print("meter: clean-up failed:", repr(e)[:200], flush=True)
        db.close()

    def finish(self):
        """Save what is queued and end. Always waits for the thread; a long clean-up statement is interrupted (it is done again at the next start)."""
        self.q.put(None); self.join(5)
        while self.is_alive():
            try: db.interrupt()
            except sqlite3.ProgrammingError: pass     # just closed
            self.join(1)


class ClientGone(Exception): pass


def errtext(b):
    """Short reason for the error column. Never the request itself: validation errors quote their input."""
    try:
        e = json.loads(b); e = e.get("error") or e.get("detail") or e
        msg = e if isinstance(e, str) else f"{e.get('type') or e.get('code') or ''} {e.get('message') or ''}".strip() if isinstance(e, dict) else "invalid request"
    except Exception:
        msg = bytes(b[:160]).decode(errors="replace")
    return re.split(r"['\"]?\binput(?:_value)?['\"]?\s*[=:]", str(msg))[0].strip()[:200]


def sse(s, chunk, t):
    """Read the server-sent events in one network chunk that arrived at time t."""
    s.buf += chunk
    *lines, rest = s.buf.split(b"\n"); s.buf = bytearray(rest)
    for ln in lines:
        if not ln.startswith(b"data:"): continue
        d = ln[5:].strip()
        if d == b"[DONE]": s.final = True; continue
        try: j = json.loads(d)
        except ValueError: continue
        if not isinstance(j, dict): continue
        if j.get("error"): s.bad = errtext(d) or "error event"
        if j.get("usage"): s.usage = j["usage"]; s.final = s.final or not j.get("choices")   # the usage chunk of its own is the last one
        tok = False
        for c in j.get("choices") or []:
            dl = c.get("delta") or {}
            tok = tok or bool(dl.get("content") or dl.get("reasoning_content") or dl.get("reasoning") or dl.get("tool_calls"))
            fr = c.get("finish_reason")
            if fr in ("error", "abort"): s.bad = f"finish_reason {fr}"
            elif fr: s.final = True
        if tok:
            if s.first is None: s.first = t       # TTFT: request sent -> first chunk with a generated token
            else: s.gap = max(s.gap or 0.0, t - s.last)
            s.last = t; s.chunks += 1


def outcome(s):
    """ok, upstream_error, stream_error, client_gone or timeout, and the reason."""
    if s.h and s.status >= 400: return ("timeout" if s.status in (408, 504) else "upstream_error"), errtext(s.buf) or f"HTTP {s.status}"
    if s.bad: return "stream_error", s.bad
    if s.final: return "ok", None                 # the reply was complete; a client that hangs up now is not a failure
    if s.failed: return s.failed
    return "stream_error", "the reply ended before it was complete"


def finish(s, agent, rest, is_chat, wr):
    """Runs exactly once per request, from the finally block of handle(). No await: it must also work while being cancelled."""
    total = time.perf_counter() - s.t0
    if s.is_dec:
        try: dj = json.loads(s.buf) if s.status == 200 else {}
        except Exception: dj = {}
        dj = dj if isinstance(dj, dict) else {}
        qs = s.dreq.get("questions"); qs = qs if isinstance(qs, dict) else {}
        # state (what was judged) is a player's chat: never stored
        wr.put("dec", dict(ts=s.ts, agent=agent, model=s.dreq.get("model"), qids=json.dumps(list(qs)),
                           qtypes=json.dumps([q.get("type") if isinstance(q, dict) else None for q in qs.values()]),
                           answers=json.dumps(dj.get("answers")), routing=json.dumps(dj.get("routing")), ms=round(total * 1000, 1), status=s.status))
    if is_chat:
        if not s.stream and s.status and s.status < 400:
            try:
                j = json.loads(s.buf); s.usage = j.get("usage") or {}
                if j.get("error"): s.bad = errtext(s.buf) or "error in the reply"
                elif j.get("choices"): s.final = True
            except Exception: pass
        oc, err = outcome(s)
        u = s.usage; ct = u.get("completion_tokens"); rel = lambda t: None if t is None else t - s.t0
        # TPOT (vLLM bench serve): (time of the last token - time of the first) / (output tokens - 1). Output speed per request = 1 / TPOT.
        # Only streamed requests have token times. The usage chunk and the end of the stream are not tokens and do not count.
        tpot = (s.last - s.first) / (ct - 1) if oc == "ok" and s.first is not None and (ct or 0) > 1 and s.last > s.first else None
        wr.put("req", dict(ts=s.ts, agent=agent, path=rest, status=s.status, decision=s.h.get("x-vsr-selected-decision"),
                           model=s.h.get("x-vsr-selected-model"), recipe=s.h.get("x-vsr-selected-recipe"), replay_id=s.h.get("x-vsr-replay-id"),
                           prompt_tokens=u.get("prompt_tokens"), cached_tokens=(u.get("prompt_tokens_details") or {}).get("cached_tokens"),
                           completion_tokens=ct, reasoning_tokens=(u.get("completion_tokens_details") or {}).get("reasoning_tokens"),
                           ttft_s=rel(s.first), total_s=total, decode_tps=round(1 / tpot, 1) if tpot else None, stream=int(s.stream), error=err,
                           ttfb_s=rel(s.ttfb), tpot_s=tpot, chunks=s.chunks, itl_max_s=s.gap, t_last_s=rel(s.last), outcome=oc))


async def handle(req: web.Request):
    RID[0] += 1; rid = RID[0]
    agent, rest = req.match_info["agent"], req.match_info["rest"]
    is_chat = rest.endswith("chat/completions") and req.method == "POST"
    # perf_counter for durations (it never jumps), the wall clock only for ts
    s = SimpleNamespace(t0=time.perf_counter(), ts=time.time(), status=None, h={}, stream=False, usage={}, buf=bytearray(), first=None, last=None, ttfb=None,
                        chunks=0, gap=None, final=False, bad=None, failed=None, dreq={}, is_dec=rest.rstrip("/").endswith("systemone") and req.method == "POST", out=None)
    try:
        return await relay(req, s, rid, agent, rest, is_chat)
    except ClientGone:
        s.failed = ("client_gone", "the client closed the connection")
        return s.out or web.Response(status=499)
    except asyncio.CancelledError:               # the client closed the connection, or the meter is being stopped
        s.failed = ("stream_error", "the meter was stopped") if STOPPING else ("client_gone", "the client closed the connection")
        raise
    except (ClientError, OSError) as e:          # TimeoutError is an OSError
        late = isinstance(e, TimeoutError)
        s.failed = ("timeout", f"no complete reply in {TIMEOUT_S:.0f} s") if late else ("stream_error" if s.status else "upstream_error", type(e).__name__)
        if s.out is not None:                    # the reply has begun: break the connection, so the client sees that it is cut off
            if req.transport: req.transport.close()
            return s.out
        s.status = 504 if late else 502
        return web.json_response({"error": {"message": "The model server did not answer in time." if late else "The model server could not be reached.", "type": s.failed[0]}}, status=s.status)
    finally:
        INFLIGHT.pop(rid, None)
        finish(s, agent, rest, is_chat, req.app["writer"])


async def relay(req, s, rid, agent, rest, is_chat):
    try: body = await req.read()
    except (ConnectionError, ClientError) as e: raise ClientGone from e
    if s.is_dec and body:
        try: s.dreq = json.loads(body)
        except Exception: pass
        s.dreq = s.dreq if isinstance(s.dreq, dict) else {}
    if is_chat and body:
        try: j = json.loads(body)
        except ValueError: j = None              # not ours to judge: the model server answers 400
        if isinstance(j, dict):
            s.stream = bool(j.get("stream"))
            if s.stream: j["stream_options"] = {**(j.get("stream_options") or {}), "include_usage": True}
            j["metadata"] = {"town_agent": agent, **(j.get("metadata") or {})}
            body = json.dumps(j).encode()
            if os.environ.get("METER_DUMP"):
                open(os.path.join(os.path.dirname(DB), f"last_{agent}.json"), "wb").write(body)
    hdrs = {k: v for k, v in req.headers.items() if k.lower() not in HOP}
    hdrs["x-town-agent"] = agent
    s.t0, s.ts = time.perf_counter(), time.time()
    if is_chat: INFLIGHT[rid] = {"agent": agent, "since": s.ts, "decision": None, "phase": "prefill"}
    async with req.app["sess"].request(req.method, f"{UP}/{rest}", data=body, headers=hdrs, params=req.query) as up:
        chunks = up.content.iter_any()
        try:
            s.status, s.h = up.status, {k.lower(): v for k, v in up.headers.items()}
            if is_chat: INFLIGHT[rid]["decision"] = s.h.get("x-vsr-selected-decision")
            out = web.StreamResponse(status=up.status, headers={k: v for k, v in up.headers.items() if k.lower() not in HOP})
            events = is_chat and s.stream and up.status < 400
            try:
                try: await out.prepare(req)
                except ConnectionError as e: raise ClientGone from e
                s.out = out
                async for chunk in chunks:
                    t = time.perf_counter()
                    if s.ttfb is None: s.ttfb = t
                    if events:
                        sse(s, chunk, t)
                        if s.first is not None: INFLIGHT[rid]["phase"] = "decoding"
                    elif is_chat or s.is_dec: s.buf += chunk
                    try: await out.write(chunk)
                    except ConnectionError as e: raise ClientGone from e
                if events and s.buf: sse(s, b"\n", time.perf_counter())    # a last line without a line end
                try: await out.write_eof()
                except ConnectionError as e: raise ClientGone from e
            except (ClientGone, asyncio.CancelledError):
                # The reply is complete but its token counts are still on the way (they come in a chunk of their own): fetch them, briefly
                if events and s.final and not s.usage:
                    try:
                        async with asyncio.timeout(1):
                            async for chunk in chunks:
                                sse(s, chunk, time.perf_counter())
                                if s.usage: break
                    except Exception: pass
                raise
        finally:
            if not up.content.at_eof(): up.close()    # stop the generation: nobody is reading it
    return out


async def recent(req):
    since = int(req.query.get("since") or 0)
    return web.json_response([r for r in RING if r["id"] > since])


async def inflight(req):
    out = {}
    for r in list(INFLIGHT.values()):
        o = out.get(r["agent"])
        if o is None: out[r["agent"]] = {"since": r["since"], "decision": r["decision"], "phase": r["phase"], "count": 1, "decoding": int(r["phase"] == "decoding")}; continue
        o["count"] += 1; o["since"] = min(o["since"], r["since"]); o["decision"] = o["decision"] or r["decision"]
        if r["phase"] == "decoding": o["phase"] = "decoding"; o["decoding"] += 1
    return web.json_response(out)


async def recent_dec(req):
    since = int(req.query.get("since") or 0)
    return web.json_response([r for r in DRING if r["id"] > since])


async def health(req):
    w = req.app["writer"]
    return web.json_response({"ok": w.is_alive(), "queued_rows": w.q.qsize(), "lost_rows": w.lost, "in_flight": len(INFLIGHT)})


async def start(app):
    # no connection limit: the default of 100 made request 101 wait here, which looked like a slow model
    app["sess"] = ClientSession(timeout=ClientTimeout(total=TIMEOUT_S), connector=TCPConnector(limit=0))
    app["writer"] = Writer(asyncio.get_running_loop()); app["writer"].start()


async def stopping(app): STOPPING.append(True)


async def stop(app):
    await app["sess"].close()
    await asyncio.to_thread(app["writer"].finish)


app = web.Application(client_max_size=64 * 1024 * 1024)
app.on_startup.append(start); app.on_shutdown.append(stopping); app.on_cleanup.append(stop)
app.router.add_get("/health", health)
app.router.add_get("/recent", recent)
app.router.add_get("/recent_dec", recent_dec)
app.router.add_get("/inflight", inflight)
app.router.add_route("*", "/a/{agent}/{rest:.*}", handle)
if __name__ == "__main__":
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)     # two sockets per stream
    want = 65536 if hard == resource.RLIM_INFINITY else min(65536, hard)
    if soft != resource.RLIM_INFINITY and soft < want: resource.setrlimit(resource.RLIMIT_NOFILE, (want, hard))
    # handler_cancellation: notice at once that a client left, also while it still waits for the first token
    web.run_app(app, host="127.0.0.1", port=PORT, access_log=None, handler_cancellation=True)
