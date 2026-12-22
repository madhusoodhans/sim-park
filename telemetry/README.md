# Questopia telemetry

Collector and API on `127.0.0.1:8694`. Start or restart with `telemetry/run.sh` (pid in `data/telemetry.pid`, log in `logs/telemetry.log`). Load check: `.venv/bin/python -m telemetry.smoke [agents] [rounds]`.

Samples every 1 s into `data/telemetry.db` (WAL). Table `samples(ts, metric, value)` keeps raw 1 s data for 6 h. Older data is averaged into `samples_1m` (1-minute buckets, kept 14 days) by a job that runs every 10 minutes. Definitions of all serving metrics: `docs/METRICS.md`.

Counters that start again from zero (a restarted server) are carried on, so no rate is negative.

## Metrics

All metric names work with `/api/timeseries?metric=`. Call it with no `metric` to list the names seen in the last 2 minutes.

| Metric | Source | Formula |
|---|---|---|
| `gpu.busy_pct`, `gpu.vram_used_gb`, `gpu.vram_total_gb`, `gpu.vram_pct`, `gpu.power_w` | `rocm-smi --showuse --showmeminfo vram --showpower --json`, in a thread; every 1 s, every 2 s if the call takes more than 1 s | Direct. VRAM bytes / 2^30 |
| `cpu.pct`, `cpu.max_core_pct` | psutil `cpu_percent(percpu=True)` | `cpu.pct` is the mean over cores, which is the total |
| `ram.used_gb`, `ram.available_gb`, `ram.shared_gb` | `/proc/meminfo` | used = MemTotal - MemAvailable. `shared` is `Shmem`, which includes the pinned memory of the KV CPU offload |
| `ctr.<qwen4\|pico\|router>_gb` | `docker stats --no-stream`, every 10 s | Container memory (page cache included) |
| `<s>.running`, `<s>.waiting` | `vllm:num_requests_running`, `vllm:num_requests_waiting` | Gauges. `<s>` is `qwen4` (:8680); it is the only vLLM server (the 4B is gone) |
| `<s>.kv_pct` | `vllm:kv_cache_usage_perc` | x 100 |
| `<s>.prefix_hit_pct` | `vllm:prefix_cache_hits_total` / `vllm:prefix_cache_queries_total` | delta hits / delta queries (no value when there were no queries) |
| `<s>.host_prefix_hit_pct` | `vllm:external_prefix_cache_hits_total` / `..._queries_total` | The same, for the CPU-offload tier |
| `<s>.prompt_tps`, `<s>.gen_tps` | `vllm:prompt_tokens_total`, `vllm:generation_tokens_total` | Counter delta / dt |
| `<s>.preemptions`, `<s>.preempt_rate` | `vllm:num_preemptions_total` | Total, and per second |
| `qwen4.accept_rate_pct` | `vllm:spec_decode_num_accepted_tokens_total` / `vllm:spec_decode_num_draft_tokens_total` | delta ratio x 100 |
| `qwen4.mean_accepted_len` | `..._accepted_tokens_total` / `vllm:spec_decode_num_drafts_total` | 1 + delta accepted / delta drafts (the 1 is the bonus token) |
| `<s>.ttft_ms`, `<s>.itl_ms` | `vllm:time_to_first_token_seconds_{sum,count}`, `vllm:inter_token_latency_seconds_{sum,count}` | Mean over the interval: delta sum / delta count. Percentiles per agent come from the meter rows |
| `qwen4.offload_usage_pct`, `offload_resident_pct` | `vllm:kv_offload_cpu_cache_usage_perc`, `..._resident_perc` | x 100 |
| `qwen4.offload_to_cpu_mb_s`, `offload_from_cpu_mb_s` | `vllm:kv_offload_total_bytes_total{transfer_type=GPU_to_CPU\|CPU_to_GPU}` | Delta / dt |
| `router.dec.<decision>_per_s`, `router.model.<model>_per_s` | This game's router, `ROUTER_METRICS` (default `:16190/metrics`): `llm_recipe_selections_total{decision}`, `llm_model_requests_total{model}` | Counter rate, every 5 s |
| `live.in_flight`, `live.generating` | Proxy `/inflight` | Requests of this game now, every second |
| `router.signal_latency_ms` | `llm_signal_extraction_latency_seconds_{sum,count}{signal_type="systemone"}` | Mean per interval (the D3 call inside the router) |
| `router.routing_latency_ms` | `llm_model_routing_latency_seconds_{sum,count}` | Mean per interval |

Notes:
- `d3` in `/api/overview`: calls per second and latency p50/p95 over the last 60 s from `meter.db` table `dec`; `gpu` = entrypoint `town/judge` (pico on GPU), `cpu_guard` = `town/guard` (Vela on CPU). `n` and `errors` count all and failed calls. The router's own D3 signal calls (turn, hard) are not in `dec`; their mean latency is `router.signal_latency_ms_mean`.
- In `/api/overview` the rates use a 5 s window so they do not flicker. The stored time series use 1 s deltas.
- `vllm:time_to_first_token` and `inter_token_latency` histogram buckets are not used. Only sums and counts are.
- Per-agent numbers come from `data/meter.db` (tables `req`, `dec`). `place`, `activity`, `mood` come from `data/town.db` table `npc_state`. If the table is missing, the `town` field is left out.

## Endpoints

All return JSON. CORS is open for `localhost` and `127.0.0.1` origins. `window` takes seconds or `30s`, `5m`, `1h`, `1d`.

`GET /api/overview`
```json
{"ts": 1796894526.2,
 "gpu": {"busy_pct": 100.0, "vram_used_gb": 169.1, "vram_total_gb": 191.69, "vram_pct": 88.2, "power_w": 704.0, "sample_age_s": 0.9},
 "cpu": {"pct": 12.4, "max_core_pct": 100.0, "cores": 20},
 "ram": {"total_gb": 235.95, "available_gb": 96.4, "used_gb": 139.5, "pinned_shared_gb": 104.2, "containers_gb": {"qwen4": 114.8, "pico": 3.4, "router": 8.6}},
 "servers": {"qwen4": {"up": true, "running": 4, "waiting": 0, "kv_usage_pct": 2.16, "preemptions_total": 0, "prompt_tps": 90, "gen_tps": 219,
                       "prefix_hit_pct": 12.0, "host_prefix_hit_pct": 0, "accept_rate_pct": 41.0, "mean_accepted_len": 2.2, "ttft_ms": 800, "itl_ms": 9,
                       "offload": {"cpu_cache_gb": 64.0, "cpu_cache_tokens": 2850029, "usage_pct": 0, "resident_pct": 0.37}}},
 "router": {"window_s": 60.1, "requests": 31, "requests_per_s": 0.516, "routing_latency_ms_mean": 24.1, "routing_latency_ms_p95_below": 50.0, "signal_latency_ms_mean": 21.0, "signals": 62,
            "decisions_per_s": {"router.dec.think_per_s": 0.4}, "decisions_total": {"chatter": 54, "think": 2}, "models_total": {"qwen4-35b-a3b": 56}},
 "totals": {"gen_tps": 1179, "prompt_tps": 300, "running": 16, "waiting": 0},
 "serving": {"see": "/api/serving"}, "player_wait": {"window_s": 3600, "available": true, "lines": 41, "outcomes": {"ok": 40, "blocked": 1}, "first_word_s": {"p50": 1.9, "p95": 4.2, "n": 40}, "guard_ms": {"p50": 350}},
 "d3": {"gpu": {"calls_per_s": 0.23, "n": 14, "errors": 0, "ms_p50": 24.7, "ms_p95": 43.5}, "cpu_guard": {"calls_per_s": 0.05, "ms_p50": 182.8, "ms_p95": 217.4}}}
```

`GET /api/agents?window=60`: one entry per agent with traffic in the window, plus every NPC in `npc_state`.
```json
{"agent": "smoke04", "requests": 2, "errors": 0, "client_gone": 0, "ctx_last": 98, "ctx_max": 98, "ctx_fill_pct": 0.07, "ctx_fill_max_pct": 0.07,
 "last_model": "qwen4-35b-a3b", "cached_pct": 0.0, "ttft_p50_s": 2.7, "ttft_p95_s": 3.07, "decode_tps_p50": 145, "decode_tps_p05": 112,
 "completion_tokens": 512, "prompt_tokens": 196, "route_decisions": {"chatter": 1, "think": 1}, "route_models": {"qwen3.5-4b": 1, "qwen4-35b-a3b": 1},
 "judge_calls": 0, "guard_calls": 0, "dec_calls": 0, "last_ts": 1796894547.5, "town": {"place": "bakery", "activity": "baking", "mood": "calm", "active": 1}}
```
Context fill is `prompt_tokens / 131072` (Qwen4). `ttft_*` uses streaming requests only. `decode_tps_*` is 1 / TPOT; `p05` is the slow tail. p95 and p05 are null below 20 requests.

`GET /api/timeseries?metric=qwen4.gen_tps&window=5m` returns `{"metric", "window_s", "step_s", "points": [[ts, value], ...]}`, at most about 600 points. Windows over 6 h read the 1-minute table.

`GET /api/routing?window=5m` returns `{"flows": [{"decision": "chatter", "model": "qwen3.5-4b", "count": 32, "ttft_s_mean": ..., "decode_tps_mean": ...}], "by_decision", "by_model", "d3_calls": [{"entrypoint": "town/judge", "count": 1, "ms_mean": 73.5}], "recent": [last 30 requests], "router": {...}}`.

`GET /api/decisions?since=<id>&limit=200` returns the D3 / Vela calls with `id, ts, agent (caller), model (entrypoint), qids, qtypes, answers, routing, ms, status, outcome`. The text that was judged is never stored or returned. Example: `"outcome": "stalled=0.66"`.

`GET /api/stream` is SSE. `event: overview` every second, plus `event: req` (new meter rows, a list) and `event: dec` (new decision rows) when there are any. It starts from the current end of the tables.

`GET /api/health` returns `{"ok": true, "gpu_age_s", "servers": {"qwen4": true}, "router_ok": true}`.

`GET /api/capacity` returns `{"benchmark": <newest file in results/bench>, "max_active": 8, "sweeps": [{"id", "label", "superseded", "levels": [row]}], "sweeps_note"}`. The benchmark carries its date, hardware, versions, conditions and tables. `sweeps` are the old full-game runs in `results/calib/` (columns of `levels.csv`; `passed` is always false for superseded sweeps).

`GET /api/serving?window=60` returns the live load of this game (at most 24 h). `docs/METRICS.md` defines every field.

`GET /api/router_config` parses `router/config.yaml`: `{"recipes": [{"name", "entrypoint", "signals": [{"name", "type", "question", "options", "threshold"}], "decisions": [{"name", "priority", "when", "model", "thinking"}]}], "models": [{"name", "where": "GPU"|"CPU", "what"}]}`.

## Metering proxy

Every chat request leaves one row in `data/meter.db` table `req`, with `outcome` = `ok`, `upstream_error`, `stream_error`, `client_gone` or `timeout`. `POST /a/<agent>/v1/systemone` leaves one row in `dec(id, ts, agent, model, qids, qtypes, answers, routing, ms, status, state)`. `state` is always empty: it used to hold the judged text. Rows are deleted after `METER_KEEP_DAYS` (30). `GET :8693/recent?since=<id>` and `/recent_dec?since=<id>` serve the newest rows from memory; `GET :8693/health` shows waiting and lost rows.

## Live (in-flight) additions

The collector polls the proxy's `GET :8693/inflight` every second. `/api/overview` has `live: {"generating": <requests>, "in_flight": <requests>, "agents": {agent: {"since_s", "phase": "prefill"|"decoding", "decision"}}}` and `totals.tokens: {gen_tps, prompt_tps, prompt_cached_pct, prompt_computed_tps}` (computed = prompt - cached tokens, GPU and host). Each `/api/agents` entry has `live` (`"generating"` = decoding, `"prefill"`, or null) and `last_turn_ago_s`. The NPC mind endpoint lives on the town API (`:8691/api/npc/<id>/mind`, see CONTRACT.md).
