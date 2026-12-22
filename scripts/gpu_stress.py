"""Concurrent GPU stress: Qwen4 + Qwen3.5-4B + vela3 at once, to catch cross-process GPU stalls/deadlocks.

  .venv/bin/python scripts/gpu_stress.py [seconds=180] [qwen4_users=32] [qwen4b_users=16] [vela_users=4]

Direct to the vLLM servers and vela3 (not via the router). Every 5 s prints progress counters; a server whose
counter does not move for 20 s while it has work is reported as STALLED. Exit code 1 on any stall.
"""
import asyncio, json, random, sys, time

import aiohttp

DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 180
NQ4, NQB, NV = (int(sys.argv[i]) if len(sys.argv) > i else d for i, d in ((2, 32), (3, 16), (4, 4)))
FILL = "The town clerk logged every permit, fee and repair in the Questopia ledger. " * 400   # ~7k tokens
done = {"q4": 0, "qb": 0, "v": 0}
stop = time.time() + DUR


async def chat(s, port, model, prompt_chars):
    while time.time() < stop:
        p = f"[{random.random()}] " + FILL[:prompt_chars] + "\nSummarise the ledger habits above in detail."
        try:
            async with s.post(f"http://127.0.0.1:{port}/v1/chat/completions", json={
                    "model": model, "messages": [{"role": "user", "content": p}], "max_tokens": 256,
                    "chat_template_kwargs": {"enable_thinking": False}}) as r:
                await r.read()
            done["q4" if port == 8680 else "qb"] += 1
        except Exception as e:
            print("chat err", port, repr(e)[:100]); await asyncio.sleep(1)


async def vela(s):
    while time.time() < stop:
        n = random.choice([200, 1500, 6000, 14000])
        st = (f"[{random.random()}] Ione saw a stranger near the lighthouse. " * 400)[:n]
        try:
            async with s.post("http://127.0.0.1:8682/v1/systemone", json={"state": st, "questions": {
                    "a": {"type": "noul", "instructions": "Is this dangerous?"},
                    "b": {"type": "choice", "instructions": "Which?", "criteria": {"x": None, "y": None}}}}) as r:
                await r.read()
            done["v"] += 1
        except Exception as e:
            print("vela err", repr(e)[:100]); await asyncio.sleep(1)


async def watch():
    last, last_change, stalled = dict(done), {k: time.time() for k in done}, False
    while time.time() < stop:
        await asyncio.sleep(5)
        now = time.time()
        for k in done:
            if done[k] != last[k]:
                last_change[k] = now
            elif now - last_change[k] > 20 and {"q4": NQ4, "qb": NQB, "v": NV}[k] > 0:
                print(f"STALLED {k}: no completion for {now - last_change[k]:.0f} s"); stalled = True
        print(f"{now - stop + DUR:5.0f}s done {done}  (+{ {k: done[k] - last[k] for k in done} })", flush=True)
        last = dict(done)
    return stalled


async def main():
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=300)) as s:
        jobs = [chat(s, 8680, "qwen4-35b-a3b", 28000) for _ in range(NQ4)]
        jobs += [chat(s, 8681, "qwen3.5-4b", 12000) for _ in range(NQB)]
        jobs += [vela(s) for _ in range(NV)]
        w = asyncio.create_task(watch())
        await asyncio.gather(*jobs)
        stalled = await w
    print("RESULT", "STALL" if stalled else "OK", done)
    sys.exit(1 if stalled else 0)


asyncio.run(main())
