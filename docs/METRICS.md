# Serving metrics: definitions

This page defines every LLM serving number on the "Behind the scenes" screens. The definitions follow vLLM's benchmark client, `vllm bench serve` ([serve.py](https://github.com/vllm-project/vllm/blob/main/vllm/benchmarks/serve.py), [request timing](https://github.com/vllm-project/vllm/blob/main/vllm/benchmarks/lib/endpoint_request_func.py)).

Three kinds of number are kept apart, on screen and here:

| Kind | Question it answers | Where |
|---|---|---|
| **Live load** | What did the game ask for in the last 60 s, and how fast was each request served? | Header, Machine tab |
| **Player wait** | How long did a player wait for the first word? | Header, Machine tab |
| **Benchmark capacity** | What can this GPU and server do? | Capacity tab |

Live throughput falls to zero when nobody talks. It never shows what the GPU can do.

## Sources

| Source | What it sees |
|---|---|
| Metering proxy (`meter/proxy.py`, :8693) | Every LLM request that goes through the proxy: villagers, director, overheard scenes and player chats. Hermes context-compression calls go straight to vLLM and are missing here |
| Engine (`town.db`, table `player_turns`) | Every line a player sends |
| This game's vLLM-SR router (`:16190/metrics`) | Routing time and chosen routes |
| vLLM (`:8680/metrics`) | The **whole shared server**: this game and every other client of the GPU |
| `rocm-smi` | The whole GPU |

## One request, measured at the proxy

Durations use a monotonic clock. `ts` is the wall-clock time at which the request was sent.

| Field | Definition |
|---|---|
| TTFT (`ttft_s`) | From just before the request is sent to the router, until the first streamed chunk with a generated token (`content`, `reasoning_content`, `reasoning` or `tool_calls`). Includes router, queue and prefill. Excludes the safety check and the agent |
| Last token (`t_last_s`) | From the same start to the last chunk with a generated token. The usage chunk and the end of the stream do not count |
| E2E latency | `t_last_s`. For replies that are not streamed: the whole reply (`total_s`) |
| TPOT (`tpot_s`) | `(t_last_s − ttft_s) / (output tokens − 1)`. Needs a streamed reply, more than one output token and more than one chunk |
| Speed per request (`decode_tps`) | `1 / TPOT` |
| `total_s` | Until the proxy was finished with the request. Used for concurrency, not as a latency |
| `chunks`, `itl_max_s` | Streamed chunks with tokens, and the longest gap between two. With speculative decoding one chunk holds several tokens, so a gap is **not** a time per token |
| Token counts | The server's `usage` block. Output tokens include reasoning tokens |

### Outcomes

Every request leaves exactly one row.

| `outcome` | Meaning | Counted as |
|---|---|---|
| `ok` | The reply was complete: a `finish_reason`, the usage chunk or `[DONE]` was seen. A caller that hangs up after that is still `ok` | complete |
| `upstream_error` | No connection, or an HTTP error status | failed |
| `stream_error` | The reply broke off, ended too early, or contained an error event (also after HTTP 200) | failed |
| `timeout` | No complete reply in 900 s (`METER_TIMEOUT`), or HTTP 408 or 504 | failed |
| `client_gone` | The caller hung up before the reply was complete. The proxy then closes the request to the model | its own count, not a failure |

`status` is the HTTP status the caller received (502 or 504 if the proxy had to answer itself, empty if the caller left first). Token counts of incomplete replies are not known, so they are not in the throughput.

## Live load of this game (`/api/serving`, and `serving` in the overview)

A request belongs to the window in which it **finished** (`ts + total_s`). W is 60 s, or the time since the first recorded request if that is shorter.

| Metric | Formula |
|---|---|
| Request rate | complete requests / W |
| Output, input and total tokens per second | Σ tokens of complete requests / W. Input includes cached tokens |
| Output throughput, while generating (`busy_output_tps`) | Σ output tokens / busy seconds. Busy seconds are the union of all first-token to last-token spans inside the window, so quiet time is left out. A span that crosses the window edge counts only its share of tokens. `busy_pct` = busy seconds / W |
| Load vs capacity (`load_pct`) | output tokens per second over W / `capacity.output_tps`. The capacity is the highest game-shaped output in the newest `results/bench` file at which every request met TTFT ≤ 3 s and TPOT ≤ 20 ms. This share has to include quiet time: it says how much of the device was used |
| Prefix cache hit | Σ cached / Σ prompt tokens |
| New prompt tokens to compute | Σ (prompt − cached) / W. The work asked for, **not** a prefill speed |
| TTFT, TPOT, E2E | mean, p50, p90, p95, p99 and n over the complete requests |
| Speed per request | 1 / TPOT at p50. "p10" is 1 / TPOT p90: 90% of requests are at least this fast |
| Speed, token-weighted | Σ (output − 1) / Σ (last token − first token) |
| Mean concurrency in flight | Σ `total_s` of all requests / W (Little's law) |
| Mean concurrency generating | Σ (last token − first token) / W |
| Goodput | Streamed requests with TTFT ≤ 3 s **and** TPOT ≤ 20 ms / streamed requests that can be judged. Failures are misses. A `client_gone` request is a miss only if the first token was already late when the caller left; otherwise it is left out. A one-token reply is judged on TTFT alone |
| Tokens per streamed chunk | Σ output tokens / Σ chunks with tokens |

**Percentiles** use linear interpolation between the closest ranks (numpy's default), over the requests of the window. A percentile is shown only with enough samples: p90 from 10, p95 from 20, p99 from 100. Otherwise it is empty. n is always given. A p95 from 20 samples is still rough.

**Why the output rate can be far below one request's speed.** The rate averages over idle time; the speed does not. The header shows the throughput while generating instead, and the rate only against capacity. Output rate ≈ mean concurrency generating × token-weighted speed, plus first tokens and replies that are not streamed. The Machine tab shows this check.

### Older rows

The database is upgraded in place, and old rows stay as they were written.

| Written by | What differs | How it is used |
|---|---|---|
| up to v0.9.1 (`t_last_s` empty) | "TTFT" is the time to the first byte, and the last token was not timed | In throughput; left out of every latency statistic (`legacy_untimed`) |
| after v0.9.1, before v0.9.2 (`outcome` empty) | `tpot_s` and `decode_tps` run to the end of the stream (median 0.6% too high, 32% for replies of 20 tokens or fewer). Broken and cancelled requests are missing (1.6%) | TPOT and E2E are calculated again from `t_last_s`. `legacy_rows` counts them, because failures are missing |
| later | as defined above | |

Do not average the stored columns `tpot_s` and `decode_tps` over a period that includes the upgrade.

## Player wait (`player_wait` in the overview)

From the moment a player's line arrives at the engine to the first visible word of the reply. It includes the safety check, waiting for a busy villager, the agent, the router and the model. The network between browser and engine is not included. The window is one hour, because player lines are rare.

- p50, p95 and n cover lines for which a first word was shown. Lines stopped by the safety check are left out: they get a fixed text at once and would make the wait look shorter.
- All lines are counted by outcome, so lines without an answer stay visible.
- The safety check's own time (median, p95) is shown beside it.

## The router (`router` in the overview)

From differences of the router's counters over the last 60 s (sampled every 5 s).

| Metric | Formula |
|---|---|
| Routing time (mean) | Δ sum / Δ count of `llm_model_routing_latency_seconds` |
| 95% of requests under | The smallest histogram bucket limit that covers 95% of the requests in the window. The buckets are wide (25 to 50 ms), so no exact p95 is given |
| One decision-model signal (mean) | Δ sum / Δ count of `llm_signal_extraction_latency_seconds{signal_type="systemone"}`. One request has several signals |
| Routes per second | Δ `llm_recipe_selections_total`. Not `llm_decision_match_total`, which counts the fallback route `chatter` for every request |

Several router stacks can run on one machine. The collector compares the configuration hash the router reports with the configuration of this game's stack (`router/.vllm-sr/runtime-config.escape.yaml`), or the route names if that file is missing. If they differ, the panel shows an error instead of numbers. `ROUTER_METRICS` sets the address.

## Inside vLLM (`servers.qwen4.w60`)

Differences of vLLM's counters over 60 s. They cover **every client of the shared server**, so they match this game's numbers only if the others run a similar load. All latencies are means.

| Metric | Formula |
|---|---|
| Output, prompt tokens per second | Δ `generation_tokens_total` / Δt, Δ `prompt_tokens_total` / Δt |
| Queue, prefill, decode | Δ sum / Δ count of `request_queue_time_seconds`, `request_prefill_time_seconds`, `request_decode_time_seconds`, recorded when a request finishes |
| TTFT, TPOT, E2E | the same for `time_to_first_token_seconds`, `request_time_per_output_token_seconds`, `e2e_request_latency_seconds`. Without the router |
| Between decode steps | the same for `inter_token_latency_seconds`. One sample per engine step, and a step can give several tokens, so this is not a time per token |
| New prompt tokens / prefill time | Δ `request_prefill_kv_computed_tokens_sum` / Δ `request_prefill_time_seconds_sum`. What one request sees on average. Prefills overlap and short ones have a fixed cost, so this is far below the prefill capacity |
| Prefix cache hits | Δ hits / Δ queries, in tokens. The host tier is asked only for what the GPU cache missed |
| Speculative decoding | acceptance = Δ accepted / Δ drafted tokens; mean acceptance length = 1 + Δ accepted / Δ drafts |

**Restarts.** A counter that starts again from zero is detected (by the server's start time, or because it fell). What was counted before is added back, so no rate can be negative. The Machine tab says when the server restarted inside the window.

The "Last 5 minutes" charts use 1 s samples and are noisier than the 60 s numbers.

## GPU

`GPU use` is `GPU use (%)` from rocm-smi, as a 60 s mean of 1 s samples: the share of time any kernel ran, for every app on the GPU. It does not show how much of the compute is used. `GPU power` is the socket power, also a 60 s mean.

## Benchmark capacity

Measured on 2026-12-22, without the game: vLLM's own client, straight to vLLM, all other traffic paused. The Capacity tab reads `results/bench/2026-12-22-mi300x.json`, which holds the full tables and conditions.

| | |
|---|---|
| Hardware | 1 × AMD Instinct MI300X |
| Server | vLLM 0.35.0rc1.dev342+gc0e35334b, Qwen4-35B-A3B-FP8, MTP with 3 draft tokens, `max-num-seqs 64` |
| Prefill, saturated, uncached prompts of 1K to 16K tokens | 33,000 to 37,000 tok/s |
| Decode, 64 requests generating, about 4.4K tokens of cached context | 5,890 tok/s in total, 92 each |
| Game-shaped requests that meet TTFT ≤ 3 s and TPOT ≤ 20 ms | 16 simultaneous requests (7.7 requests/s). At 32, 48% meet them |

**What this does not show:**
- **How many villagers or players fit.** They pause between requests, so 16 simultaneous requests is not 16 villagers. The full game has not been measured on this version.
- **A speed-up from speculative decoding or from FP8.** Nothing was compared.
- **Latency at a given arrival rate.** The benchmark is closed loop, with short runs. It is not an MLPerf result.

The sweeps in `results/calib/` are superseded: an earlier town and routing setup, one run per level, accuracy judged on 11 to 16 samples, and speed measured from the first byte. In the last one, every level above the single-villager baseline failed the sweep's own rules.

## What is stored, and for how long

- `data/meter.db` holds numbers, names of villagers and routes, and short error reasons. It never holds prompts, replies or the text that the safety check and the judge looked at. Text stored by earlier versions is blanked at the first start.
- Rows are deleted after 30 days (`METER_KEEP_DAYS`, 0 = keep for ever).

## Known limits

- A long request puts all its tokens into the window in which it finished.
- Times are taken at the proxy, on the same machine as the server. In a test with a fake model server and 200 streams started at the same moment, the proxy added about 0.1 s to TTFT p95.
- Tests: `tests/test_metrics_truth.py` compares every value with a fake server whose timing is known.
