"""Concurrent GPU stress: Qwen4 + pico at once, to catch cross-process GPU stalls/deadlocks. Loads the GPU fully: never next to a live game.

  .venv/bin/python scripts/gpu_stress.py [seconds=180] [qwen4_users=32] [pico_users=4]

Direct to vLLM and the pico server (not via the router). Every 5 s prints progress counters; a server whose
counter does not move for 20 s while it has work is reported as STALLED. Only HTTP 200
counts as progress. Exit code 1 on any stall or if a server never answered. The result also goes to results/gpu_stress/<time>.json.
"""
import asyncio, json, os, random, sys, time

import aiohttp

DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 180
NQ4, NV = (int(sys.argv[i]) if len(sys.argv) > i else d for i, d in ((2, 32), (3, 4)))
Q4, PICO = os.environ.get("QWEN4_URL", "http://127.0.0.1:8680"), os.environ.get("PICO_URL", "http://127.0.0.1:8682")
STALL_S, OUT = float(os.environ.get("STALL_S", "20")), os.environ.get("STRESS_OUT", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "results", "gpu_stress"))
FILL = "The town clerk logged every permit, fee and repair in the Questopia ledger. " * 400   # ~7k tokens
done, errors = {"q4": 0, "v": 0}, {"q4": 0, "v": 0}
stop = time.time() + DUR


async def chat(s, model, prompt_chars):
    while time.time() < stop:
        p = f"[{random.random()}] " + FILL[:prompt_chars] + "\nSummarise the ledger habits above in detail."
        try:
            async with s.post(Q4 + "/v1/chat/completions", json={
                    "model": model, "messages": [{"role": "user", "content": p}], "max_tokens": 256,
                    "chat_template_kwargs": {"enable_thinking": False}}) as r:
                await r.read(); r.raise_for_status()
            done["q4"] += 1
        except Exception as e:
            errors["q4"] += 1; print("chat err", repr(e)[:100]); await asyncio.sleep(1)


async def vela(s):
    while time.time() < stop:
        n = random.choice([200, 1500, 6000, 14000])
        st = (f"[{random.random()}] Ione saw a stranger near the lighthouse. " * 400)[:n]
        try:
            async with s.post(PICO + "/v1/systemone", json={"state": st, "questions": {
                    "a": {"type": "noul", "instructions": "Is this dangerous?"},
                    "b": {"type": "choice", "instructions": "Which?", "criteria": {"x": None, "y": None}}}}) as r:
                await r.read(); r.raise_for_status()
            done["v"] += 1
        except Exception as e:
            errors["v"] += 1; print("vela err", repr(e)[:100]); await asyncio.sleep(1)


async def watch():
    last, last_change, stalled = dict(done), {k: time.time() for k in done}, False
    while time.time() < stop:
        await asyncio.sleep(5)
        now = time.time()
        for k in done:
            if done[k] != last[k]:
                last_change[k] = now
            elif now - last_change[k] > STALL_S and {"q4": NQ4, "v": NV}[k] > 0:
                print(f"STALLED {k}: no completion for {now - last_change[k]:.0f} s"); stalled = True
        print(f"{now - stop + DUR:5.0f}s done {done}  (+{ {k: done[k] - last[k] for k in done} })", flush=True)
        last = dict(done)
    return stalled


async def main():
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=300)) as s:
        jobs = [chat(s, "qwen4-35b-a3b", 28000) for _ in range(NQ4)]
        jobs += [vela(s) for _ in range(NV)]
        w = asyncio.create_task(watch())
        await asyncio.gather(*jobs)
        stalled = await w
    dead = [k for k, n in (("q4", NQ4), ("v", NV)) if n and not done[k]]
    res = {"result": "STALL" if stalled else "NO ANSWER" if dead else "OK", "seconds": DUR, "users": {"q4": NQ4, "v": NV}, "done": done, "errors": errors}
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, time.strftime("%Y%m%d-%H%M%S") + ".json"), "w") as f: json.dump(res, f)
    print("RESULT", res["result"], done, "errors", errors)
    sys.exit(0 if res["result"] == "OK" else 1)


asyncio.run(main())
