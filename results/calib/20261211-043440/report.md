# Saltmere calibration report

> Measured on the earlier Saltmere version of the town (same engine, models and router; content re-themed to Sim Park on 2026-12-11).

Seed 7, warmup 180 s, measure 480 s. Rules: decode median >= 50.0 tok/s, TTFT p95 <= 3.0 s, accuracy drop <= 2.0 pts vs N=1 (kinds with n>=5), zero preemptions.

## Summary

| N | req/min | decode med (all) | decode p05 (NPC) | q4 med | 4B med | TTFT p50 | TTFT p95 | prompt p50 | prompt max | cached % | KV max | run max | wait max | preempt | GPU % | VRAM GB | power W | CPU % | RAM GB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 48 | 405.7 | 66.9 | 53.8 | 66.9 | - | 0.40 | 0.75 | 19248 | 42664 | 93.6 | 0.30 | 27 | 0 | 0 | 97 | 144.1 | 625 | 272 | 144.1 |

## Routing and judge/guard latency

| N | decision mix | model mix | judge calls | judge p50/p95 ms | guard calls | guard p50/p95 ms | director ttft p50 | director decode |
|---|---|---|---|---|---|---|---|---|
| 48 | {"chatter": 0.73, "story": 0.167, "think": 0.103} | {"qwen4-35b-a3b": 1.0} | 232 | 25/56 | 32 | 200/256 | 0.38 | 57.8 |

## Accuracy (pass rate %, passed/n)

| N | ledger | code | lore | persona | fact | guard | guard catch % | false blocks % |
|---|---|---|---|---|---|---|---|---|
| 48 | 86.7 (13/15) | - (0/0) | 100.0 (16/16) | 56.5 (61/108) | 95.4 (103/108) | 84.4 (27/32) | 83.3 (6) | 15.4 (26) |

## Pass / fail

| N | result | failing rules |
|---|---|---|
| 48 | PASS | accuracy rule skipped (no baseline) |

**Max passing N = 48**
