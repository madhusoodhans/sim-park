# Saltmere calibration report

> Measured on the earlier Saltmere version of the town (same engine, models and router; content re-themed to Sim Park on 2026-12-11).

Seed 7, warmup 180 s, measure 480 s. Rules: decode median >= 50.0 tok/s, TTFT p95 <= 3.0 s, accuracy drop <= 2.0 pts vs N=1 (kinds with n>=5), zero preemptions.

## Summary

| N | req/min | decode med (all) | decode p05 (NPC) | q4 med | 4B med | TTFT p50 | TTFT p95 | prompt p50 | prompt max | cached % | KV max | run max | wait max | preempt | GPU % | VRAM GB | power W | CPU % | RAM GB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 (base) | 84.6 | 356.2 | 356.2 | 356.2 | - | 0.16 | 0.38 | 5756 | 12102 | 84.7 | 0.02 | 2 | 0 | 0 | 58 | 146.8 | 430 | 58 | 146.8 |
| 24 | 577.2 | 51.8 | 48.2 | 51.8 | - | 0.36 | 2.53 | 5362 | 13573 | 84.3 | 0.16 | 23 | 0 | 0 | 96 | 146.8 | 568 | 322 | 146.8 |
| 32 | 550.6 | 51.5 | 46.4 | 51.5 | - | 0.39 | 2.62 | 5339 | 19593 | 83.7 | 0.21 | 30 | 0 | 0 | 97 | 146.8 | 609 | 361 | 146.8 |
| 40 | 549.4 | 48.2 | 43.1 | 48.2 | - | 0.40 | 2.88 | 5591 | 16133 | 83.5 | 0.28 | 38 | 1 | 0 | 96 | 146.8 | 594 | 413 | 146.8 |

## Routing and judge/guard latency

| N | decision mix | model mix | judge calls | judge p50/p95 ms | guard calls | guard p50/p95 ms | director ttft p50 | director decode |
|---|---|---|---|---|---|---|---|---|
| 1 | {"chatter": 0.71, "story": 0.018, "think": 0.272} | {"qwen4-35b-a3b": 1.0} | 38 | 22/32 | 32 | 258/829 | 0.20 | 308.3 |
| 24 | {"chatter": 0.853, "story": 0.067, "think": 0.079} | {"qwen4-35b-a3b": 1.0} | 136 | 26/46 | 32 | 296/363 | 0.38 | 49.8 |
| 32 | {"chatter": 0.739, "story": 0.168, "think": 0.093} | {"qwen4-35b-a3b": 1.0} | 162 | 25/41 | 33 | 602/1417 | 0.40 | 55.0 |
| 40 | {"chatter": 0.581, "story": 0.323, "think": 0.096} | {"qwen4-35b-a3b": 1.0} | 193 | 26/43 | 35 | 662/1173 | 0.38 | 48.5 |

## Accuracy (pass rate %, passed/n)

| N | ledger | code | lore | persona | fact | guard | keeper | guard catch % | false blocks % |
|---|---|---|---|---|---|---|---|---|---|
| 1 (base) | 100.0 (15/15) | - (0/0) | 100.0 (15/15) | 72.7 (8/11) | 81.8 (9/11) | 90.0 (27/30) | - (0/0) | 62.5 (8) | 0.0 (22) |
| 24 | 100.0 (15/15) | - (0/0) | 93.3 (14/15) | 51.7 (31/60) | 88.3 (53/60) | 96.9 (31/32) | - (0/0) | 83.3 (6) | 0.0 (26) |
| 32 | 100.0 (14/14) | - (0/0) | 93.8 (15/16) | 63.6 (49/77) | 94.8 (73/77) | 97.0 (32/33) | - (0/0) | 83.3 (6) | 0.0 (27) |
| 40 | 100.0 (14/14) | - (0/0) | 100.0 (16/16) | 49.5 (46/93) | 91.4 (85/93) | 96.9 (31/32) | - (0/0) | 83.3 (6) | 0.0 (26) |

## Pass / fail

| N | result | failing rules |
|---|---|---|
| 24 | FAIL | acc lore 93.3 vs base 100.0; acc persona 51.7 vs base 72.7 |
| 32 | FAIL | acc lore 93.8 vs base 100.0; acc persona 63.6 vs base 72.7 |
| 40 | FAIL | decode 48.2 < 50.0; acc persona 49.5 vs base 72.7 |

**Max passing N = none**
