"""Metering proxy: /a/<agent>/v1/... -> vLLM-SR router. Records one row per LLM request (agent, route, tokens, timing).

  .venv/bin/python -m meter.proxy        (listens 127.0.0.1:8693, upstream http://127.0.0.1:15899)

Rows go to data/meter.db (table req) and to an in-memory ring served at GET /recent?since=<id>.
Streaming requests get stream_options.include_usage so usage arrives in the last chunk.
"""
import asyncio, json, os, sqlite3, time
from aiohttp import web, ClientSession, ClientTimeout

UP = os.environ.get("METER_UPSTREAM", "http://127.0.0.1:15899")
PORT = int(os.environ.get("METER_PORT", "8693"))
DB = os.environ.get("METER_DB", os.path.join(os.path.dirname(__file__), "..", "data", "meter.db"))
os.makedirs(os.path.dirname(DB), exist_ok=True)
db = sqlite3.connect(DB, isolation_level=None, check_same_thread=False)
db.execute("pragma journal_mode=wal")
db.execute("""create table if not exists req(id integer primary key, ts real, agent text, path text, status int,
  decision text, model text, recipe text, replay_id text, prompt_tokens int, cached_tokens int, completion_tokens int,
  reasoning_tokens int, ttft_s real, total_s real, decode_tps real, stream int, error text)""")
# per-request serving metrics (vLLM `bench serve` / GenAI-Perf definitions, see docs/METRICS.md); added in v0.9.2
for _c, _t in (("ttfb_s", "real"), ("tpot_s", "real"), ("chunks", "int"), ("itl_max_s", "real"), ("t_last_s", "real")):
    try: db.execute(f"alter table req add column {_c} {_t}")
    except sqlite3.OperationalError: pass
db.execute("""create table if not exists dec(id integer primary key, ts real, agent text, model text, qids text, qtypes text,
  answers text, routing text, ms real, status int, state text)""")
DRING, DNEXT = [], [db.execute("select coalesce(max(id),0) from dec").fetchone()[0] + 1]
RING, NEXT = [], [db.execute("select coalesce(max(id),0) from req").fetchone()[0] + 1]
INFLIGHT = {}   # rid -> {"agent", "since", "decision", "phase"}; entries are always removed in a finally block
RID = [0]
HOP = {"host", "content-length", "transfer-encoding", "connection", "content-encoding"}


def record(row):
    row["id"] = NEXT[0]; NEXT[0] += 1
    cols = ",".join(row); db.execute(f"insert into req({cols}) values({','.join('?' * len(row))})", list(row.values()))
    RING.append(row); del RING[:-5000]


def record_dec(row):
    row["id"] = DNEXT[0]; DNEXT[0] += 1
    cols = ",".join(row); db.execute(f"insert into dec({cols}) values({','.join('?' * len(row))})", list(row.values()))
    DRING.append(row); del DRING[:-5000]


async def handle(req: web.Request):
    RID[0] += 1; rid = RID[0]
    try:
        return await _handle(req, rid)
    finally:
        INFLIGHT.pop(rid, None)


async def _handle(req: web.Request, rid):
    agent, rest = req.match_info["agent"], req.match_info["rest"]
    body = await req.read()
    is_chat = rest.endswith("chat/completions") and req.method == "POST"
    stream = False
    is_dec = rest.rstrip("/").endswith("systemone") and req.method == "POST"
    dreq = {}
    if is_dec and body:
        try: dreq = json.loads(body)
        except Exception: dreq = {}
    if is_chat and body:
        j = json.loads(body); stream = bool(j.get("stream"))
        if stream:
            j.setdefault("stream_options", {})["include_usage"] = True
        j.setdefault("metadata", {}).setdefault("town_agent", agent)
        body = json.dumps(j).encode()
        if os.environ.get("METER_DUMP"):
            open(os.path.join(os.path.dirname(DB), f"last_{agent}.json"), "wb").write(body)
    hdrs = {k: v for k, v in req.headers.items() if k.lower() not in HOP}
    hdrs["x-town-agent"] = agent
    t0 = time.time(); ttft = None; ttfb = None; usage = {}; err = None
    tok_t = []   # arrival time of every streamed chunk that carries generated tokens (content, reasoning or tool calls)
    sess: ClientSession = req.app["sess"]
    if is_chat: INFLIGHT[rid] = {"agent": agent, "since": t0, "decision": None, "phase": "prefill"}
    async with sess.request(req.method, f"{UP}/{rest}", data=body, headers=hdrs, params=req.query) as up:
        h = {k.lower(): v for k, v in up.headers.items()}
        if rid in INFLIGHT: INFLIGHT[rid]["decision"] = h.get("x-vsr-selected-decision")
        out = web.StreamResponse(status=up.status, headers={k: v for k, v in up.headers.items() if k.lower() not in HOP})
        await out.prepare(req)
        buf = b""
        async for chunk in up.content.iter_any():
            if ttfb is None and is_chat:
                ttfb = time.time() - t0
            await out.write(chunk)
            if is_dec:
                buf += chunk
            if is_chat:
                buf += chunk
                if not stream:
                    continue
                *lines, buf = buf.split(b"\n")
                for ln in lines:
                    if not ln.startswith(b"data: {"):
                        continue
                    try:
                        j = json.loads(ln[6:])
                    except Exception:
                        continue
                    if j.get("usage"): usage = j["usage"]
                    dl = ((j.get("choices") or [{}])[0] or {}).get("delta") or {}
                    if dl.get("content") or dl.get("reasoning_content") or dl.get("reasoning") or dl.get("tool_calls"):
                        tok_t.append(time.time())
                        if ttft is None:
                            ttft = tok_t[0] - t0   # TTFT: request sent -> first chunk with a generated token
                            if rid in INFLIGHT: INFLIGHT[rid]["phase"] = "decoding"
        await out.write_eof()
    total = time.time() - t0
    if is_dec:
        try: dj = json.loads(buf)
        except Exception: dj = {}
        qs = dreq.get("questions") or {}
        st = dreq.get("state"); st = st if isinstance(st, str) else json.dumps(st)
        qs = qs if isinstance(qs, dict) else {}
        record_dec(dict(ts=t0, agent=agent, model=dreq.get("model"), qids=json.dumps(list(qs)),
                        qtypes=json.dumps([(q or {}).get("type") for q in qs.values()]),
                        answers=json.dumps(dj.get("answers")), routing=json.dumps(dj.get("routing")),
                        ms=round(total * 1000, 1), status=up.status, state=(st or "")[:300]))
    if is_chat:
        if not stream:
            try:
                usage = json.loads(buf).get("usage") or {}
            except Exception as e:
                err = f"parse: {e}"
        if up.status >= 400:
            err = buf[:300].decode(errors="replace")
        ct = usage.get("completion_tokens") or 0
        # TPOT (vLLM bench serve): (E2E latency - TTFT) / (output tokens - 1); the first token is excluded. Output speed per request = 1 / TPOT.
        # Only streamed requests have a TTFT; a non-streamed reply has no token timing, so TPOT and speed stay empty.
        tpot = (total - ttft) / (ct - 1) if stream and ttft is not None and ct > 1 and total > ttft else None
        gaps = [b - a for a, b in zip(tok_t, tok_t[1:])]
        record(dict(ts=t0, agent=agent, path=rest, status=up.status, decision=h.get("x-vsr-selected-decision"),
                    model=h.get("x-vsr-selected-model"), recipe=h.get("x-vsr-selected-recipe"), replay_id=h.get("x-vsr-replay-id"),
                    prompt_tokens=usage.get("prompt_tokens"), cached_tokens=(usage.get("prompt_tokens_details") or {}).get("cached_tokens"),
                    completion_tokens=ct, reasoning_tokens=(usage.get("completion_tokens_details") or {}).get("reasoning_tokens"),
                    ttft_s=ttft, total_s=total, decode_tps=round(1 / tpot, 1) if tpot else None, stream=int(stream), error=err,
                    ttfb_s=ttfb, tpot_s=tpot, chunks=len(tok_t), itl_max_s=max(gaps) if gaps else None, t_last_s=(tok_t[-1] - t0) if tok_t else None))
    return out


async def recent(req):
    since = int(req.query.get("since", 0))
    return web.json_response([r for r in RING if r["id"] > since])


async def inflight(req):
    out = {}
    for r in list(INFLIGHT.values()):
        o = out.get(r["agent"])
        if o is None: out[r["agent"]] = {"since": r["since"], "decision": r["decision"], "phase": r["phase"], "count": 1}; continue
        o["count"] += 1; o["since"] = min(o["since"], r["since"]); o["decision"] = o["decision"] or r["decision"]
        if r["phase"] == "decoding": o["phase"] = "decoding"
    return web.json_response(out)


async def recent_dec(req):
    since = int(req.query.get("since", 0))
    return web.json_response([r for r in DRING if r["id"] > since])


async def start(app):
    app["sess"] = ClientSession(timeout=ClientTimeout(total=900))


app = web.Application(client_max_size=64 * 1024 * 1024)
app.on_startup.append(start)
app.router.add_get("/recent", recent)
app.router.add_get("/recent_dec", recent_dec)
app.router.add_get("/inflight", inflight)
app.router.add_route("*", "/a/{agent}/{rest:.*}", handle)
if __name__ == "__main__":
    web.run_app(app, host="127.0.0.1", port=PORT, access_log=None)
