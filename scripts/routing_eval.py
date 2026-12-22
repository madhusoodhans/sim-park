"""Routing eval: content/routing_eval.json moments -> town/npc through the dev meter; reads the chosen decision header.
  .venv/bin/python scripts/routing_eval.py [-v]
Expected decision per label comes from LABEL_DECISION (router/make_town_recipes.py ROUTES). Concurrency 2, max_tokens 1."""
import asyncio, json, os, sys
from collections import Counter, defaultdict

import aiohttp

ROOT = os.path.join(os.path.dirname(__file__), "..")
PROXY = os.environ.get("TOWN_PROXY", "http://127.0.0.1:8693")
LABEL_DECISION = {"chatter": "chatter", "trade": "trade", "plan": "plan", "work": "think", "deception": "scheme", "suspicion": "weigh",
                  "threat": "menace", "fear": "fear", "persuasion": "bargain", "emergency": "emergency"}
D = json.load(open(os.path.join(ROOT, "content", "routing_eval.json")))


async def one(s, sem, row):
    body = {"model": "town/npc", "max_tokens": 1, "metadata": {"town_role": "npc"},
            "messages": [{"role": "system", "content": "You are a resident of Questopia."}, {"role": "user", "content": row["text"]}]}
    async with sem:
        for _ in range(2):
            try:
                async with s.post(f"{PROXY}/a/routing-eval/v1/chat/completions", json=body) as r:
                    await r.read()
                    return r.headers.get("x-vsr-selected-decision") or f"none({r.status})"
            except Exception as e:
                err = repr(e)
    return "error"


async def main():
    sem = asyncio.Semaphore(2)
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=120)) as s:
        got = await asyncio.gather(*[one(s, sem, r) for r in D])
    conf = defaultdict(Counter); ok = Counter(); n = Counter()
    for r, g in zip(D, got):
        l = r["label"]; n[l] += 1; conf[l][g] += 1; ok[l] += g == LABEL_DECISION[l]
        if g != LABEL_DECISION[l] and "-v" in sys.argv:
            print(f"  {l:10s} -> {g:10s} {r['text'].splitlines()[-1][:100]}")
    print(f"{'label':11s}{'acc':>6s}  decisions chosen")
    for l in LABEL_DECISION:
        print(f"{l:11s}{100*ok[l]/max(n[l],1):5.0f}%  {dict(conf[l])}")
    tot = sum(ok.values()); N = sum(n.values())
    print(f"SUMMARY routing accuracy {100*tot/N:.1f}% ({tot}/{N})  [target >= 80]")


asyncio.run(main())
