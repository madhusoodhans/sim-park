"""Load check: 16 concurrent streaming chats through the metering proxy; prints telemetry while it runs.

  .venv/bin/python -m telemetry.smoke [n_agents=16] [rounds=2]
"""
import asyncio, json, re, sys, time
from aiohttp import ClientSession, ClientTimeout

PROXY, TEL = "http://127.0.0.1:8683", "http://127.0.0.1:8684"
CHAT = ["Good morning! What's the mood down at the harbour today? Tell me a short story about the gulls.",
        "Hey neighbour, did you hear the bakery ran out of rye bread again? Say something friendly about it.",
        "The fog is thick this morning. Chat with me about how the fishers cope with it."]
LEDGER = ["Here is the counting house ledger: Jan 120.50, Feb 98.25, Mar 143.00, Apr 87.75, May 201.10, Jun 65.40. "
          "Add them up carefully and give the total and the monthly average, showing the arithmetic.",
          "The mill sold 340 sacks at 4.25 silver and 128 sacks at 5.10 silver, minus 87.50 silver in repairs. "
          "Work out the net income step by step."]


async def one(sess, i, rnd):
    agent = f"smoke{i + 1:02d}"
    p = (LEDGER if (i % 4 == 3) else CHAT)[(i + rnd) % (2 if i % 4 == 3 else 3)]
    body = {"model": "town/npc", "stream": True, "max_tokens": 256, "messages": [{"role": "user", "content": p}]}
    async with sess.post(f"{PROXY}/a/{agent}/v1/chat/completions", json=body) as r:
        async for _ in r.content.iter_any(): pass


async def vm(sess, port):
    t = await (await sess.get(f"http://127.0.0.1:{port}/metrics")).text()
    g = lambda n: sum(float(x.rsplit(" ", 1)[1]) for x in re.findall(rf"^{n}\{{.*$", t, re.M))
    return {k: g("vllm:" + k) for k in ("generation_tokens_total", "prompt_tokens_total", "prefix_cache_queries_total", "prefix_cache_hits_total")}


async def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 16
    rounds = int(sys.argv[2]) if len(sys.argv) > 2 else 2
    async with ClientSession(timeout=ClientTimeout(total=600)) as s:
        v0 = {p: await vm(s, p) for p in (8680, 8681)}
        t0 = time.time(); done = asyncio.Event()

        async def work():
            for r in range(rounds): await asyncio.gather(*(one(s, i, r) for i in range(n)))
            done.set()
        w = asyncio.create_task(work())
        print("t(s)  gen_tps(q4/4b)   running q4/4b  KV%(q4/4b)  prefix%(q4)  accept%  GPU%  W   CPU%")
        while not done.is_set():
            await asyncio.sleep(2)
            o = await (await s.get(f"{TEL}/api/overview")).json(); q, b = o["servers"]["qwen4"], o["servers"]["qwen4b"]
            f = lambda x: "-" if x is None else f"{x:.0f}"
            print(f"{time.time() - t0:4.0f}  {f(q['gen_tps']):>6}/{f(b['gen_tps']):<6}  {f(q['running'])}/{f(b['running'])}  "
                  f"{q['kv_usage_pct']:.2f}/{b['kv_usage_pct']:.2f}  {f(q['prefix_hit_pct'])}  {f(q.get('accept_rate_pct'))}  "
                  f"{o['gpu'].get('busy_pct', 0):.0f}  {o['gpu'].get('power_w', 0):.0f}  {o['cpu']['pct']}")
        el = time.time() - t0
        v1 = {p: await vm(s, p) for p in (8680, 8681)}
        print(f"\nwall {el:.1f}s. vLLM deltas (all traffic):")
        for p in v0:
            d = {k: v1[p][k] - v0[p][k] for k in v0[p]}
            print(f"  :{p} gen {d['generation_tokens_total']:.0f} tok ({d['generation_tokens_total'] / el:.0f}/s avg), prompt {d['prompt_tokens_total']:.0f}, "
                  f"prefix hit {100 * d['prefix_cache_hits_total'] / max(1, d['prefix_cache_queries_total']):.1f}%")
        a = await (await s.get(f"{TEL}/api/agents?window={int(el) + 5}")).json()
        sm = [x for x in a["agents"] if x["agent"].startswith("smoke")]
        print(f"  telemetry /api/agents: {sum(x['completion_tokens'] for x in sm)} completion tok across {len(sm)} agents")
        print("\nagent    reqs ctx  cached% ttft50 ttft95 dec50 dec05 models")
        for x in sm:
            print(f"{x['agent']} {x['requests']:>3} {x['ctx_last'] or 0:>5} {x['cached_pct'] or 0:>5.0f} {x['ttft_p50_s'] or 0:>6.2f} {x['ttft_p95_s'] or 0:>6.2f} "
                  f"{x['decode_tps_p50'] or 0:>5.0f} {x['decode_tps_p05'] or 0:>5.0f} {x['route_models']}")
        print("\nrouting:", json.dumps((await (await s.get(f"{TEL}/api/routing?window={int(el) + 5}")).json())["by_decision"]))
asyncio.run(main())
