# Serving metrics: definitions

This page defines every LLM serving number on the "Behind the scenes" screens (the header, the Machine tab, the Scale charts and the per-NPC cards). The definitions follow the two common open benchmarks:

- vLLM `vllm bench serve` (`vllm/benchmarks/serve.py`, `calculate_metrics`): https://github.com/vllm-project/vllm/blob/main/vllm/benchmarks/serve.py
- NVIDIA GenAI-Perf metrics table: https://docs.nvidia.com/deeplearning/triton-inference-server/user-guide/docs/perf_analyzer/genai-perf/README.html

Both are offline load generators that measure one benchmark run. This dashboard watches a live game instead, so it uses a **rolling 60 s window** where a benchmark would use the full run. The window replaces the benchmark duration in every throughput formula.

## Where the numbers come from

| Source | What it sees | Used for |
|---|---|---|
| Metering proxy (`meter/proxy.py`, :8693) | Every LLM request this game's NPCs and director make, on the way from the agents to the vLLM-SR router | All "this game" metrics |
| vLLM Prometheus `/metrics` (Qwen4 server) | Every client of the vLLM server, including other apps that share the GPU | Metrics labelled "server" or "GPU server" |
| `rocm-smi` | The whole GPU | GPU use, power, VRAM |

The Qwen4 vLLM server can be shared with other deployments (for example the live Sim Park town). That makes the server-wide numbers larger than this game's own numbers. Every value on screen states its scope.

## Per-request measurements (metering proxy)

Every chat request is streamed with `stream_options.include_usage`, and the token counts come from the server's `usage` block. Timestamps are taken at the proxy.

| Field | Definition |
|---|---|
| E2E latency | Time from the request leaving the proxy to the last byte of the reply. vLLM calls this E2EL and GenAI-Perf calls it Request Latency. |
| TTFT | Time from the request leaving the proxy to the first streamed chunk that carries a generated token, meaning non-empty `content`, `reasoning_content`/`reasoning` or `tool_calls`. Role-only and empty chunks do not count. TTFT includes the vLLM-SR router, the queue and prefill. The time to the first byte is also stored, as `ttfb_s`. |
| TPOT | `(E2E − TTFT) / (output_tokens − 1)`, the vLLM `bench serve` definition. The first token is excluded. It is only defined for streamed requests with more than one output token. |
| Output speed per request | `1 / TPOT`, in tok/s. |
| Chunks, max inter-chunk gap | The number of streamed chunks that carry tokens, and the longest gap between two of them. Qwen4 runs MTP speculative decoding, so one chunk can carry several tokens. vLLM `bench serve` records ITL per chunk for the same reason. |
| Output tokens, prompt tokens, cached tokens | `usage.completion_tokens`, `usage.prompt_tokens` and `usage.prompt_tokens_details.cached_tokens`. Output tokens include reasoning tokens. |

Requests that are not streamed have an E2E latency but no TTFT or TPOT.

## Window metrics for this game (`/api/serving`, in the overview as `serving`)

A request counts in the window in which it **finished**: `ts + E2E` falls in the last 60 s. W is the window length, or the time since the first recorded request if that is shorter.

| Metric | Formula | Matches |
|---|---|---|
| Request throughput | completed / W | vLLM `request_throughput`, GenAI-Perf Request Throughput |
| Output token throughput | Σ output tokens / W | vLLM `output_throughput`, GenAI-Perf Output Token Throughput |
| Input token throughput | Σ prompt tokens / W | the input part of vLLM `total_token_throughput` |
| Total token throughput | Σ (prompt + output) / W | vLLM `total_token_throughput` |
| Prefix cache hit | Σ cached / Σ prompt tokens | |
| Prefill computed | Σ (prompt − cached) / W. This is the prefill work the game needed, not the GPU's prefill capacity. | |
| TTFT, TPOT, E2E | mean, p50, p90, p95 and p99 over the requests in W, using linear-interpolation percentiles | vLLM `--percentile-metrics` |
| Output speed per request | 1 / TPOT at p50. "p10" is 1 / TPOT p90, which is the slowest 10% of requests. | |
| Output speed per user | Σ (output − 1) / Σ (E2E − TTFT) | GenAI-Perf Output Token Throughput Per User |
| Mean concurrency in flight | Σ E2E / W | Little's law |
| Mean concurrency generating | Σ (E2E − TTFT) / W | Little's law, generation phase only |
| Goodput | the share (and rate) of requests with TTFT ≤ 3 s **and** TPOT ≤ 20 ms | vLLM `request_goodput` with `--goodput ttft:3000 tpot:20` |
| Tokens per streamed chunk | Σ output tokens / Σ chunks with tokens | close to the MTP mean acceptance length |

**Why total throughput can be lower than one NPC's speed.** Output token throughput averages over the whole window, idle time included. Output speed only counts the time a request is generating. The two are linked: output throughput ≈ mean concurrency generating × output speed per user, plus the first tokens. When fewer than one NPC is generating on average (for example 0.43), the throughput (about 109 tok/s) is well below the speed of a single request (about 250 tok/s). Both numbers are correct. The Machine tab shows this check live.

## Server-wide metrics (vLLM Prometheus, 60 s window)

These are counter deltas over the same 60 s. They cover every client of the server.

| Metric | Formula |
|---|---|
| Server output | Δ `vllm:generation_tokens_total` / Δt |
| Server prompt tokens | Δ `vllm:prompt_tokens_total` / Δt |
| GPU and host prefix hit | Δ `prefix_cache_hits_total` / Δ `prefix_cache_queries_total`, and the same for the `external_` (KV offload) counters, all counted in tokens. The host tier is only asked for the tokens the GPU cache missed, so its hit rate is relative to those tokens. |
| Prompt tokens cached | (Δ GPU hits + Δ host hits) / Δ prompt tokens. The two hit counts are disjoint: the vLLM scheduler sets external queries = prompt tokens − local hits, and vLLM's `prompt_tokens_cached_by_source` is documented to sum to both. |
| Server prefill computed | (Δ prompt − Δ GPU hits − Δ host hits) / Δt |
| TTFT, TPOT, E2E (server) | Δ sum / Δ count of `time_to_first_token_seconds`, `request_time_per_output_token_seconds` and `e2e_request_latency_seconds`. These are server-side and exclude the router and the network. |
| Time per decode step | Δ sum / Δ count of `inter_token_latency_seconds`. vLLM records it once per engine step, and with MTP one step emits several tokens. So this is **not** a per-token latency. Divide it by the acceptance length to compare it with TPOT. |
| MTP acceptance rate | 100 × Δ `spec_decode_num_accepted_tokens` / Δ `spec_decode_num_draft_tokens`, as in vLLM `bench serve` |
| MTP mean acceptance length | 1 + Δ accepted / Δ `spec_decode_num_drafts`, as in vLLM `bench serve` |

The "Last 5 minutes" sparklines on the Machine tab use 1 s samples with rates taken over about 1.5 s. They show short-term movement and are noisier than the 60 s numbers.

## GPU

`GPU use` is rocm-smi `GPU use (%)`, sampled every second and shown as the mean over the last 60 s (the 1 s samples are in the sparkline): the share of time any kernel ran on the GPU, for every app on it. It does not show how much of the GPU's compute is used. A GPU can read 100% while it is far from its peak throughput. `GPU power` is rocm-smi `Current Socket Graphics Package Power (W)`, also a 60 s mean.

## Checks (2026-12-21, dev deployment, GPU shared with the live town)

Over one 60 s window, with 27 requests from this game:

- Output throughput 109 tok/s = 0.432 mean generating × 251 tok/s per user (108.5) + first tokens.
- Proxy TPOT mean 4.00 ms; vLLM server TPOT mean 4.07 ms. The server value covers every client of the shared server, so it matches only while the other clients run a similar load. In a later window with the live town busier, it was 5.19 ms against this game's 4.07 ms.
- Time to first byte and time to first token differed by under 0.1 ms per request. vLLM sends the first chunk together with the first token.
- Tokens per streamed chunk 2.87; vLLM MTP mean acceptance length 2.76.
- Prefix cache hit for this game 92.3% (from `usage`).

## Known limits

- A request is assigned to the window in which it finished. A long request that straddles the window edge puts all of its tokens into the later window.
- TTFT and TPOT are measured at the proxy, so they include the vLLM-SR router and the local network (sub-millisecond on localhost). The vLLM server-side values exclude both.
- With few requests in a window (n is shown), p99 is not meaningful.
- Capacity sweeps recorded before v0.9.2 used the earlier meter definition: decode = output / (E2E − time to first byte), with TTFT to the first byte. Compare those sweeps only with each other.
