# Saltmere calibration report

> Measured on the earlier Saltmere version of the town (same engine, models and router; content re-themed to Sim Park on 2026-12-11).

Seed 7, warmup 180 s, measure 480 s. Rules: decode median >= 50.0 tok/s, TTFT p95 <= 3.0 s, accuracy drop <= 2.0 pts vs N=1 (kinds with n>=5), zero preemptions.

## Summary

| N | req/min | decode med (all) | decode p05 (NPC) | q4 med | 4B med | TTFT p50 | TTFT p95 | prompt p50 | prompt max | cached % | KV max | run max | wait max | preempt | GPU % | VRAM GB | power W | CPU % | RAM GB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 (base) | 50.2 | 451.9 | 451.9 | 451.9 | - | 0.31 | 0.48 | 70774 | 117619 | 98.5 | 0.05 | 2 | 0 | 0 | 48 | 141.6 | 400 | 45 | 141.6 |
| 16 | 307.5 | 118.9 | 103.8 | 118.9 | - | 0.40 | 0.89 | 27090 | 59704 | 94.8 | 0.22 | 16 | 1 | 0 | 98 | 144.0 | 635 | 241 | 144.0 |
| 32 | 390.9 | 78.7 | 64.8 | 78.7 | - | 0.43 | 0.82 | 24035 | 51115 | 95.3 | 0.31 | 25 | 0 | 0 | 97 | 144.0 | 612 | 222 | 144.0 |
| 48 | 435.0 | 62.0 | 54.1 | 62.0 | - | 0.43 | 0.83 | 21278 | 47800 | 94.6 | 0.38 | 32 | 1 | 0 | 96 | 144.0 | 591 | 301 | 144.0 |
| 64 | 462.7 | 52.3 | 44.0 | 52.3 | - | 0.43 | 1.09 | 19602 | 46917 | 93.2 | 0.44 | 48 | 3 | 0 | 97 | 144.0 | 622 | 359 | 144.0 |

## Routing and judge/guard latency

| N | decision mix | model mix | judge calls | judge p50/p95 ms | guard calls | guard p50/p95 ms | director ttft p50 | director decode |
|---|---|---|---|---|---|---|---|---|
| 1 | {"chatter": 0.587, "story": 0.022, "think": 0.391} | {"qwen4-35b-a3b": 1.0} | 8 | 21/26 | 33 | 22/38 | 0.18 | 296.2 |
| 16 | {"chatter": 0.777, "story": 0.109, "think": 0.114} | {"qwen4-35b-a3b": 1.0} | 124 | 21/39 | 34 | 23/67 | 0.32 | 91.8 |
| 32 | {"chatter": 0.751, "story": 0.14, "think": 0.109} | {"qwen4-35b-a3b": 1.0} | 194 | 21/43 | 33 | 27/62 | 0.38 | 63.2 |
| 48 | {"chatter": 0.454, "story": 0.442, "think": 0.104} | {"qwen4-35b-a3b": 1.0} | 313 | 20/40 | 32 | 29/62 | 0.38 | 57.8 |
| 64 | {"chatter": 0.551, "story": 0.3, "think": 0.149} | {"qwen4-35b-a3b": 1.0} | 295 | 20/54 | 33 | 25/53 | 0.46 | 45.8 |

## Accuracy (pass rate %, passed/n)

| N | ledger | code | lore | persona | fact | guard | guard catch % | false blocks % |
|---|---|---|---|---|---|---|---|---|
| 1 (base) | 93.3 (14/15) | - (0/0) | 100.0 (16/16) | 0.0 (0/3) | - (0/0) | 51.5 (17/33) | 50.0 (6) | 48.1 (27) |
| 16 | 82.4 (14/17) | - (0/0) | 100.0 (16/16) | 63.2 (36/57) | - (0/0) | 50.0 (17/34) | 50.0 (6) | 50.0 (28) |
| 32 | 100.0 (16/16) | - (0/0) | 100.0 (16/16) | 47.4 (46/97) | - (0/0) | 51.5 (17/33) | 50.0 (6) | 48.1 (27) |
| 48 | 93.3 (14/15) | - (0/0) | 86.7 (13/15) | 37.4 (58/155) | - (0/0) | 50.0 (16/32) | 50.0 (6) | 50.0 (26) |
| 64 | 100.0 (15/15) | - (0/0) | 93.8 (15/16) | 51.7 (76/147) | - (0/0) | 48.5 (16/33) | 50.0 (6) | 51.9 (27) |

## Pass / fail

| N | result | failing rules |
|---|---|---|
| 16 | FAIL | acc ledger 82.4 vs base 93.3 |
| 32 | PASS | - |
| 48 | FAIL | acc lore 86.7 vs base 100.0 |
| 64 | FAIL | acc lore 93.8 vs base 100.0; acc guard 48.5 vs base 51.5 |

**Max passing N = 32** (non-monotonic: smaller levels [16] failed)
