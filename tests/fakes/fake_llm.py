"""Fake vLLM + router metrics with exactly known timing. Behaviour is chosen per request through body["mock"].
    python fake_llm.py <port>     GET /truth: what really happened, per request. POST /reset: a server restart (counters back to zero)."""
import asyncio, json, sys, time
from aiohttp import web
BASE = dict(prompt=0, gen=0, hits=0, ttft_s=0.0, tpot_s=0.0, e2e_s=0.0, n=0, drafts=0, acc=0, prefill_s=0.0, decode_s=0.0, queue_s=0.0, start=1.0)
C = dict(BASE)
TRUTH = []


async def chat(r):
    b = await r.json(); m = {"ttft": .2, "gap": .02, "chunks": 20, "k": 3, "prompt": 6000, "cached": 5000, "mode": "ok", **(b.get("mock") or {})}
    t0 = time.perf_counter(); n = 1 + (m["chunks"] - 1) * m["k"]; rec = {"mode": m["mode"], "out": n, "prompt": m["prompt"], "wall": time.time(), "end": "running", "sent": 0}; TRUTH.append(rec)
    try:
        return await reply(r, b, m, t0, n, rec)
    except (asyncio.CancelledError, ConnectionError):
        rec["end"] = "closed by the caller"; rec["closed_after"] = time.perf_counter() - t0; raise


async def reply(r, b, m, t0, n, rec):
    mode = m["mode"]
    if mode == "http500": await asyncio.sleep(.05); rec["end"] = "500"; return web.json_response({"error": {"message": "boom", "type": "server_error"}}, status=500)
    if mode == "http400": rec["end"] = "400"; return web.json_response({"error": {"message": "1 validation error [type=missing, input_value='SECRET PLAYER TEXT']"}}, status=400)
    if mode == "refuse": r.transport.abort(); return web.Response()
    use = {"prompt_tokens": m["prompt"], "completion_tokens": n, "prompt_tokens_details": {"cached_tokens": m["cached"]}}
    if not b.get("stream"):
        await asyncio.sleep(m["ttft"] + m["gap"] * (m["chunks"] - 1)); rec["e2e"] = time.perf_counter() - t0; rec["end"] = "done"
        return web.json_response({"choices": [{"message": {"role": "assistant", "content": "x " * n}}], "usage": use})
    s = web.StreamResponse(headers={"Content-Type": "text/event-stream", "x-vsr-selected-model": "qwen4-35b-a3b", "x-vsr-selected-decision": "think"}); await s.prepare(r)
    w = lambda d: s.write(b"data: " + json.dumps(d).encode() + b"\n\n")
    if m.get("role_early"): await w({"choices": [{"delta": {"role": "assistant", "content": ""}}]})
    nxt = t0 + m["ttft"]
    for i in range(m["chunks"]):
        await asyncio.sleep(max(0, nxt - time.perf_counter()))
        if i == m["chunks"] // 2:
            if mode == "drop": r.transport.abort(); return s
            if mode == "sse_error": await w({"error": {"message": "engine died", "code": 500}}); await s.write(b"data: [DONE]\n\n"); return s
            if mode == "cut": return s                       # a clean end of the stream, but no finish_reason, usage or [DONE]
            if mode == "hang": await asyncio.sleep(3600)
        await w({"choices": [{"delta": {"content": "a " * (1 if i == 0 else m["k"])}, "finish_reason": None}]}); rec["sent"] += 1
        if i == 0: rec["ttft"] = time.perf_counter() - t0
        nxt += m["gap"]
    rec["e2e"] = time.perf_counter() - t0; rec["tpot"] = (rec["e2e"] - rec["ttft"]) / (n - 1); rec["end"] = "done"
    await w({"choices": [{"delta": {}, "finish_reason": "stop"}]})
    if m.get("tail"): await asyncio.sleep(m["tail"])
    # as vLLM does: the counters are up to date before the caller has the last chunk
    C["prompt"] += m["prompt"]; C["gen"] += n; C["hits"] += m["cached"]; C["ttft_s"] += rec["ttft"]; C["tpot_s"] += rec["tpot"]; C["e2e_s"] += rec["e2e"]; C["n"] += 1
    C["drafts"] += m["chunks"] - 1; C["acc"] += (m["chunks"] - 1) * (m["k"] - 1); C["prefill_s"] += .05; C["queue_s"] += .01; C["decode_s"] += rec["e2e"] - rec["ttft"]
    await w({"choices": [], "usage": use}); await s.write(b"data: [DONE]\n\n")
    if m.get("linger"): await asyncio.sleep(m["linger"])
    return s


async def systemone(r):
    b = await r.json()
    if b.get("fail"): return web.json_response({"error": "down"}, status=503)
    return web.json_response({"answers": {k: {"type": "noul", "noul": .1} for k in b["questions"]}})


async def metrics(r):
    g = lambda n, v: f'vllm:{n}{{engine="0",model_name="q"}} {v}\n'; c = C
    h = lambda n, s: g(n + "_sum", s) + g(n + "_count", c["n"])
    return web.Response(text=f'process_start_time_seconds {c["start"]}\n' + g("prompt_tokens_total", c["prompt"]) + g("generation_tokens_total", c["gen"]) + g("prefix_cache_queries_total", c["prompt"])
        + g("prefix_cache_hits_total", c["hits"]) + g("external_prefix_cache_queries_total", c["prompt"] - c["hits"]) + g("external_prefix_cache_hits_total", 0) + g("num_preemptions_total", 0)
        + g("num_requests_running", 0) + g("num_requests_waiting", 0) + g("spec_decode_num_drafts_total", c["drafts"]) + g("spec_decode_num_draft_tokens_total", 3 * c["drafts"])
        + g("spec_decode_num_accepted_tokens_total", c["acc"]) + h("time_to_first_token_seconds", c["ttft_s"]) + h("request_time_per_output_token_seconds", c["tpot_s"])
        + h("e2e_request_latency_seconds", c["e2e_s"]) + h("request_queue_time_seconds", c["queue_s"]) + h("request_prefill_time_seconds", c["prefill_s"])
        + h("request_decode_time_seconds", c["decode_s"]) + h("request_prefill_kv_computed_tokens", c["prompt"] - c["hits"])
        + h("inter_token_latency_seconds", c["decode_s"]) + g("request_success_total", c["n"]) + g("kv_cache_usage_perc", 0))


async def reset(r):
    if r.query.get("restart"): C.update(BASE, start=C["start"] + 100)
    TRUTH.clear(); return web.json_response({"ok": 1})


if __name__ == "__main__":
    a = web.Application(client_max_size=64 << 20)
    a.router.add_post("/v1/chat/completions", chat); a.router.add_post("/v1/systemone", systemone); a.router.add_get("/metrics", metrics)
    a.router.add_get("/truth", lambda r: _truth()); a.router.add_post("/reset", reset)

    async def _truth(): return web.json_response(TRUTH)
    web.run_app(a, host="127.0.0.1", port=int(sys.argv[1]), access_log=None, print=None, handler_cancellation=True)
