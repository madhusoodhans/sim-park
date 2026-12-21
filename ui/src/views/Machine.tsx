import { CartesianGrid, ReferenceLine, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MetricCard } from "@/components/arc/metric-card/metric-card";
import { fmt } from "../api";
import { useStore } from "../store";
import { Bar, Panel, PollState, SparkTile, useSeries } from "../ui";
import { Scale } from "./Scale";

function GenChart({ awake }: { awake: number }) {
  const live = useSeries("live.generating");
  const run = useSeries("qwen4.running");
  const gen = live.length > 2 ? live : run;
  const data = gen.map((p) => ({ t: p.t, v: p.v }));
  const tip = { background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" };
  const ax = { fill: "var(--text-secondary)", fontSize: 12 };
  return (
    <Panel title="Who is on the GPU" sub={`NPCs generating at each moment, against the ${awake} awake. ${live.length > 2 ? "" : "Showing requests running in vLLM."} The rest are between steps: reading a tool result, walking, or pausing.`}>
      <div className="chart-h">
        {data.length < 3 ? <div className="note">Collecting samples.</div> : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
              <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={(v) => new Date(v * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} tick={ax} minTickGap={70} label={{ value: "Time", position: "insideBottom", offset: -10, fill: "var(--text-secondary)", fontSize: 12 }} />
              <YAxis tick={ax} width={46} domain={[0, Math.max(awake, 8)]} label={{ value: "NPCs", angle: -90, position: "insideLeft", fill: "var(--text-secondary)", fontSize: 12 }} />
              <Tooltip contentStyle={tip} labelFormatter={(v) => new Date(Number(v) * 1000).toLocaleTimeString("en-GB")} formatter={(v: number) => [fmt(v, 0), "Generating"]} />
              <Line type="stepAfter" dataKey="v" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <ReferenceLine y={awake} stroke="var(--text-muted)" strokeDasharray="5 4" label={{ value: `${awake} awake`, position: "insideTopRight", fill: "var(--text-secondary)", fontSize: 12 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** every serving metric for this game over one window, with its definition (vLLM bench serve / GenAI-Perf; docs/METRICS.md) */
function ServingTable({ sv, w }: { sv: any; w: any }) {
  if (!sv) return null;
  const W = `${fmt(sv.window_s, 0)} s`, d = (v: any, n = 1) => (v == null ? "-" : fmt(v, n));
  const dist = (x: any, n = 1, u = "") => (x ? `${d(x.p50, n)} / ${d(x.p90, n)} / ${d(x.p99, n)}${u}` : "-");
  const rows: [string, string, string][] = [
    ["Requests completed", `${sv.completed} (${d(sv.request_tps, 2)} req/s), ${sv.errors} errors`, "Requests of this game that finished in the window; request throughput = completed / window."],
    ["Output token throughput", `${d(sv.output_tps, 1)} tok/s`, "Σ output tokens / window."],
    ["Input token throughput", `${d(sv.input_tps, 0)} tok/s`, "Σ prompt tokens / window."],
    ["Prefix cache hit", `${d(sv.prompt_cached_pct, 1)}%`, "Σ cached prompt tokens / Σ prompt tokens (usage.prompt_tokens_details.cached_tokens)."],
    ["Prefill computed", `${d(sv.prefill_computed_tps, 0)} tok/s`, "Σ (prompt − cached) tokens / window: prefill work actually done for this game."],
    ["TTFT p50 / p90 / p99", dist(sv.ttft_s, 3, " s"), "Request sent → first chunk with a generated token, at the metering proxy (includes router, queue, prefill). Streamed requests."],
    ["TPOT p50 / p90 / p99", dist(sv.tpot_ms, 2, " ms"), "(E2E − TTFT) / (output tokens − 1), per request; first token excluded."],
    ["Output speed per request", sv.speed_per_request_tps ? `${d(sv.speed_per_request_tps.p50, 0)} tok/s median, ${d(sv.speed_per_request_tps.p10, 0)} at p10` : "-", "1 / TPOT. p10 is the slowest 10% of requests (1 / TPOT p90)."],
    ["Output speed per user", `${d(sv.speed_per_user_tps, 0)} tok/s`, "Σ (output tokens − 1) / Σ (E2E − TTFT): token-weighted generation speed (GenAI-Perf)."],
    ["E2E latency p50 / p90 / p99", dist(sv.e2e_s, 2, " s"), "Request sent → last byte of the reply."],
    ["Mean concurrency", `${d(sv.concurrency_in_flight, 2)} in flight, ${d(sv.concurrency_generating, 2)} generating`, "Σ E2E / window and Σ (E2E − TTFT) / window (Little's law)."],
    ["Consistency check", `${d(sv.concurrency_generating, 2)} × ${d(sv.speed_per_user_tps, 0)} = ${d((sv.concurrency_generating ?? 0) * (sv.speed_per_user_tps ?? 0), 0)} tok/s`, "Mean generating × speed per user ≈ output throughput (minus first tokens)."],
    ["Goodput", `${d(sv.goodput_pct, 1)}% (${d(sv.goodput_rps, 2)} req/s)`, `Share of requests meeting both goals: TTFT ≤ ${sv.slo?.ttft_s} s and TPOT ≤ ${(sv.slo?.tpot_s ?? 0) * 1000} ms.`],
    ["Tokens per streamed chunk", d(sv.tokens_per_chunk, 2), `Output tokens / chunks with tokens. Close to the MTP acceptance length (${d(w?.spec_acceptance_len, 2)}).`],
    ["Server TPOT (vLLM)", `${d(w?.tpot_ms, 2)} ms`, "vllm:request_time_per_output_token_seconds, all clients of the server, same window. Matches this game's TPOT only when the other clients run a similar load."],
  ];
  return (
    <Panel title="Serving metrics" sub={`This game's LLM requests, last ${W}, measured at the metering proxy. Definitions follow vLLM bench serve and NVIDIA GenAI-Perf.`}>
      <table className="tbl small">
        <thead><tr><th>Metric</th><th className="r">Value</th><th>Definition</th></tr></thead>
        <tbody>{rows.map(([k, v, def]) => <tr key={k}><td>{k}</td><td className="r num">{v}</td><td className="muted">{def}</td></tr>)}</tbody>
      </table>
    </Panel>
  );
}

export function Machine() {
  const { overview: o, tUp, world } = useStore();
  if (!o) return <div className="page"><PollState p={{ data: null, error: tUp ? null : "telemetry offline", loading: tUp, missing: false }} what="machine telemetry" lines={6} /></div>;
  const g = o.gpu ?? {}, c = o.cpu ?? {}, r = o.ram ?? {}, q = o.servers?.qwen4 ?? {}, off = q.offload ?? {}, w = q.w60 ?? {};
  const num = (v: number | undefined, d = 0) => Number((v ?? 0).toFixed(d));
  return (
    <div className="page machine">
      <div className="kpi-grid">
        <MetricCard label="GPU use" value={num(g.busy_pct_60s ?? g.busy_pct)} suffix="%" context="rocm-smi, time any kernel runs; whole GPU, mean 60 s" />
        <MetricCard label="VRAM used" value={num(g.vram_used_gb)} suffix=" GB" context={`${fmt(g.vram_pct, 0)}% of ${fmt(g.vram_total_gb, 0)} GB`} />
        <MetricCard label="GPU power" value={num(g.power_w_60s ?? g.power_w)} suffix=" W" context="Socket graphics package power, mean 60 s" />
        <MetricCard label="Server output" value={num(w.output_tps)} suffix=" tok/s" context="vLLM, all clients, last 60 s" />
        <MetricCard label="Server prompt tokens" value={num((w.prompt_tps ?? 0) / 1000, 1)} suffix="k tok/s" context={`${fmt(w.prompt_cached_pct, 1)}% of prompt tokens cached (GPU + host), 60 s`} />
        <MetricCard label="MTP acceptance" value={num(w.spec_acceptance_pct, 1)} suffix="%" context={`accepted / drafted tokens; ${fmt(w.spec_acceptance_len, 2)} tokens per step, 60 s`} />
        <MetricCard label="Running requests" value={num(q.running)} context={`now, all clients; ${fmt(q.waiting, 0)} waiting, ${fmt(q.preemptions_total, 0)} preemptions total`} />
        <MetricCard label="KV cache in use" value={num(q.kv_usage_pct, 1)} suffix="%" context="GPU KV blocks in use, now" />
      </div>

      <ServingTable sv={o.serving} w={w} />

      <Scale />

      <GenChart awake={world.data?.n_active ?? 16} />

      <div className="two">
        <Panel title="Host memory and the KV offload tier" sub="Prefix cache blocks spill to pinned CPU RAM and come back on a hit">
          <div className="mem">
            <div><div className="row-s small"><span>RAM in use</span><span className="num">{fmt(r.used_gb, 0)} of {fmt(r.total_gb, 0)} GB</span></div><Bar pct={(r.used_gb / r.total_gb) * 100} label="RAM in use" /></div>
            <div><div className="row-s small"><span>Pinned shared memory (KV offload tier)</span><span className="num">{fmt(r.pinned_shared_gb, 0)} GB</span></div><Bar pct={(r.pinned_shared_gb / r.total_gb) * 100} tone="success" label="Pinned shared" /></div>
            <div><div className="row-s small"><span>Qwen4 container</span><span className="num">{fmt(r.containers_gb?.qwen4, 0)} GB</span></div><Bar pct={((r.containers_gb?.qwen4 ?? 0) / r.total_gb) * 100} label="Container memory" /></div>
            <div><div className="row-s small"><span>CPU load ({c.cores} cores)</span><span className="num">{fmt(c.pct, 0)}% mean, busiest core {fmt(c.max_core_pct, 0)}%</span></div><Bar pct={c.pct} label="CPU load" /></div>
          </div>
          <dl className="kv wide">
            <div><dt>Offload cache</dt><dd className="num">{fmt(off.cpu_cache_gb, 0)} GB, {fmt((off.cpu_cache_tokens ?? 0) / 1e6, 2)}M tokens</dd></div>
            <div><dt>Host prefix hit</dt><dd className="num">{fmt(q.host_prefix_hit_pct, 0)}%</dd></div>
            <div><dt>GPU to CPU</dt><dd className="num">{fmt(q.offload_to_cpu_mb_s, 0)} MB/s</dd></div>
            <div><dt>CPU to GPU</dt><dd className="num">{fmt(q.offload_from_cpu_mb_s, 0)} MB/s</dd></div>
          </dl>
        </Panel>
        <Panel title="Latency inside vLLM" sub="Server side, all clients, mean over the last 60 s">
          <dl className="kv wide">
            <div><dt>TTFT (mean)</dt><dd className="num">{fmt(w.ttft_ms, 0)} ms</dd></div>
            <div><dt>TPOT (mean)</dt><dd className="num">{fmt(w.tpot_ms, 2)} ms</dd></div>
            <div><dt>Time per decode step</dt><dd className="num">{fmt(w.itl_step_ms, 1)} ms</dd></div>
            <div><dt>End-to-end (mean)</dt><dd className="num">{fmt(w.e2e_s, 2)} s</dd></div>
            <div><dt>Requests finished</dt><dd className="num">{fmt(q.requests_done_total, 0)}</dd></div>
            <div><dt>Router overhead</dt><dd className="num">{fmt(o.router?.routing_latency_ms_mean, 0)} ms routing, {fmt(o.router?.signal_latency_ms_mean, 0)} ms signals</dd></div>
          </dl>
        </Panel>
      </div>

      <Panel title="Last 5 minutes" sub="vLLM server (all clients) and host, one sample per second, rates over about 1.5 s; each chart shows its own range">
        <div className="spark-grid">
          <SparkTile label="Server output tokens" metric="qwen4.gen_tps" unit=" tok/s" />
          <SparkTile label="Server prompt tokens" metric="qwen4.prompt_tps" unit="k tok/s" scale={0.001} color="var(--series-2)" />
          <SparkTile label="GPU use" metric="gpu.busy_pct" unit="%" color="var(--series-4)" domain={[0, 100]} />
          <SparkTile label="GPU power" metric="gpu.power_w" unit=" W" color="var(--series-3)" />
          <SparkTile label="KV cache in use" metric="qwen4.kv_pct" unit="%" digits={1} />
          <SparkTile label="Prefix cache hit" metric="qwen4.prefix_hit_pct" unit="%" color="var(--series-4)" domain={[0, 100]} />
          <SparkTile label="Running requests" metric="qwen4.running" unit="" color="var(--series-2)" />
          <SparkTile label="Waiting requests" metric="qwen4.waiting" unit="" color="var(--series-3)" />
          <SparkTile label="MTP acceptance" metric="qwen4.accept_rate_pct" unit="%" digits={1} />
          <SparkTile label="Mean accepted length" metric="qwen4.mean_accepted_len" unit=" tok" digits={2} color="var(--series-2)" />
          <SparkTile label="Pinned shared RAM" metric="ram.shared_gb" unit=" GB" color="var(--series-3)" />
          <SparkTile label="CPU load" metric="cpu.pct" unit="%" domain={[0, 100]} />
        </div>
      </Panel>
    </div>
  );
}
