import { CartesianGrid, ReferenceLine, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MetricCard } from "@/components/arc/metric-card/metric-card";
import { fmt } from "../api";
import { useStore } from "../store";
import { Bar, Panel, PollState, SparkTile, useSeries } from "../ui";
import { Scale } from "./Scale";

function GenChart({ awake }: { awake: number }) {
  const data = useSeries("live.generating");
  const tip = { background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" };
  const ax = { fill: "var(--text-secondary)", fontSize: 12 };
  return (
    <Panel title="Who is on the GPU" sub={`Requests of this game that are generating at each moment (villagers, director and player chats), against the ${awake} villagers awake. The rest are between steps: reading a tool result, walking, or pausing.`}>
      <div className="chart-h">
        {data.length < 3 ? <div className="note">Collecting samples.</div> : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
              <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={(v) => new Date(v * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} tick={ax} minTickGap={70} label={{ value: "Time", position: "insideBottom", offset: -10, fill: "var(--text-secondary)", fontSize: 12 }} />
              <YAxis tick={ax} width={46} domain={[0, Math.max(awake, 8)]} label={{ value: "Requests", angle: -90, position: "insideLeft", fill: "var(--text-secondary)", fontSize: 12 }} />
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
/** every serving metric for this game over one window, with its definition (vLLM bench serve; docs/METRICS.md) */
function ServingTable({ sv, w }: { sv: any; w: any }) {
  if (!sv) return null;
  const W = `${fmt(sv.window_s, 0)} s`, d = (v: any, n = 1) => (v == null ? "-" : fmt(v, n));
  // a percentile without enough samples is not sent: say how many it needs instead of showing a number
  const dist = (x: any, n = 1, u = "") => (x ? `${d(x.p50, n)} / ${d(x.p90, n)} / ${d(x.p99, n)}${u} (n ${x.n})` : "-");
  const oc = sv.outcomes ?? {};
  const rows: [string, string, string][] = [
    ["Requests finished", `${sv.requests}: ${sv.completed} complete, ${sv.errors} failed, ${sv.client_gone} left`, `Failed: ${oc.upstream_error ?? 0} refused or HTTP error, ${oc.stream_error ?? 0} broken off, ${oc.timeout ?? 0} timed out. "Left" means the caller hung up before the reply was complete, which is not a failure.`],
    ["Request rate", `${d(sv.request_tps, 2)} req/s`, "Complete requests / window."],
    ["Output throughput, while generating", sv.busy_output_tps != null ? `${d(sv.busy_output_tps, 0)} tok/s over ${d(sv.busy_s, 1)} s busy (${d(sv.busy_pct, 0)}%)` : "-", "Σ output tokens / seconds in which at least one request was generating (union of first-token to last-token spans). Quiet time is left out."],
    ["Load vs capacity", sv.capacity ? `${d(sv.output_tps, 1)} / ${d(sv.capacity.output_tps, 0)} tok/s = ${d(sv.load_pct, 1)}%` : "-", "Output tokens per second over the whole window / the benchmark's best game-shaped output with every request meeting both targets (results/bench)."],
    ["Output tokens", `${d(sv.output_tps, 1)} tok/s`, "Σ output tokens of complete requests / window. Idle time counts, so this is demand, not speed."],
    ["Input tokens", `${d(sv.input_tps, 0)} tok/s`, "Σ prompt tokens / window. Cached tokens are included."],
    ["Prefix cache hit", `${d(sv.prompt_cached_pct, 1)}%`, "Σ cached prompt tokens / Σ prompt tokens (usage.prompt_tokens_details.cached_tokens)."],
    ["New prompt tokens to compute", `${d(sv.prefill_computed_tps, 0)} tok/s`, "Σ (prompt − cached) tokens / window: the prefill work this game asked for. Not a prefill speed."],
    ["Model TTFT p50 / p90 / p99", dist(sv.ttft_s, 3, " s"), "Request sent → first chunk with a generated token, at the metering proxy. Includes router, queue and prefill; not the safety check or the agent."],
    ["TPOT p50 / p90 / p99", dist(sv.tpot_ms, 2, " ms"), "(last token time − first token time) / (output tokens − 1), per streamed request."],
    ["Speed per request", sv.speed_per_request_tps ? `${d(sv.speed_per_request_tps.p50, 0)} tok/s median, ${d(sv.speed_per_request_tps.p10, 0)} at p10` : "-", "1 / TPOT. p10: 90% of requests are at least this fast (1 / TPOT p90)."],
    ["Speed, token-weighted", `${d(sv.speed_per_user_tps, 0)} tok/s`, "Σ (output tokens − 1) / Σ (last token time − first token time)."],
    ["E2E latency p50 / p90 / p99", dist(sv.e2e_s, 2, " s"), "Request sent → last token. For replies that are not streamed: → whole reply."],
    ["Mean concurrency", `${d(sv.concurrency_in_flight, 2)} in flight, ${d(sv.concurrency_generating, 2)} generating`, "Σ time in the proxy / window (all outcomes) and Σ generation time / window (Little's law)."],
    ["Consistency check", `${d(sv.concurrency_generating, 2)} × ${d(sv.speed_per_user_tps, 0)} = ${d((sv.concurrency_generating ?? 0) * (sv.speed_per_user_tps ?? 0), 0)} tok/s`, "Mean generating × token-weighted speed ≈ output tokens per second, minus first tokens and replies that are not streamed."],
    ["Goodput", `${d(sv.goodput_pct, 1)}% of ${sv.goodput_n ?? 0} (${d(sv.goodput_rps, 2)} req/s)`, `Streamed requests with TTFT ≤ ${sv.slo?.ttft_s} s and TPOT ≤ ${(sv.slo?.tpot_s ?? 0) * 1000} ms. Failures count as misses. A caller who left counts only if the first token was already late.`],
    ["Tokens per streamed chunk", d(sv.tokens_per_chunk, 2), `Output tokens / chunks with tokens. Close to the MTP acceptance length (${d(w?.spec_acceptance_len, 2)}).`],
  ];
  return (
    <Panel title="Live load of this game" sub={`This game's LLM requests that finished in the last ${W}, measured at the metering proxy. This is demand, not capacity. A percentile is shown only with enough requests: p90 from 10, p99 from 100.`}>
      {sv.legacy_rows > 0 && <p className="small muted">{sv.legacy_rows} of these requests were recorded before failures were counted.</p>}
      <table className="tbl small">
        <thead><tr><th>Metric</th><th className="r">Value</th><th>Definition</th></tr></thead>
        <tbody>{rows.map(([k, v, def]) => <tr key={k}><td>{k}</td><td className="r num">{v}</td><td className="muted">{def}</td></tr>)}</tbody>
      </table>
    </Panel>
  );
}

/** what a player waits from sending a line to the first word on screen (engine table player_turns) */
function PlayerWait({ p }: { p: any }) {
  const f = p?.first_word_s, g = p?.guard_ms, o = p?.outcomes ?? {};
  const LABEL: Record<string, string> = { ok: "answered", blocked: "stopped by the safety check", guard_error: "safety check failed", upstream_error: "no answer from the model", client_gone: "player left", rejected: "not accepted" };
  return (
    <Panel title="What a player waits" sub="From sending a line to the first visible word, last hour. Includes the safety check, waiting for the villager, the agent, the router and the model">
      {!p?.available ? <div className="note">Not recorded yet. The engine writes one row per player line.</div> : (
        <dl className="kv wide">
          <div><dt>First word, median</dt><dd className="num">{f ? `${fmt(f.p50, 2)} s` : "-"}</dd></div>
          <div><dt>First word, p95</dt><dd className="num">{f?.p95 != null ? `${fmt(f.p95, 2)} s` : `needs 20, n ${f?.n ?? 0}`}</dd></div>
          <div><dt>Safety check, median</dt><dd className="num">{g ? `${fmt(g.p50, 0)} ms` : "-"}</dd></div>
          <div><dt>Safety check, p95</dt><dd className="num">{g?.p95 != null ? `${fmt(g.p95, 0)} ms` : `needs 20, n ${g?.n ?? 0}`}</dd></div>
          <div><dt>Lines sent</dt><dd className="num">{fmt(p.lines, 0)}</dd></div>
          {Object.entries<number>(o).map(([k, v]) => <div key={k}><dt>Lines {LABEL[k] ?? k}</dt><dd className="num">{v}</dd></div>)}
        </dl>
      )}
    </Panel>
  );
}

/** this game's own router, from counter differences over the last minute */
function RouterPanel({ r }: { r: any }) {
  return (
    <Panel title="Router (this game's own)" sub={r?.window_s ? `vLLM-SR, last ${fmt(r.window_s, 0)} s, ${fmt(r.requests, 0)} requests` : "vLLM-SR, last 60 s"}>
      {!r || r.error ? <div className="note err">No router numbers: {r?.error ?? "waiting for the first sample"}</div> : (
        <dl className="kv wide">
          <div><dt>Routing time (mean)</dt><dd className="num">{fmt(r.routing_latency_ms_mean, 1)} ms</dd></div>
          <div><dt>95% of requests</dt><dd className="num">{r.routing_latency_ms_p95_below != null ? `under ${fmt(r.routing_latency_ms_p95_below, 0)} ms` : "needs 20"}</dd></div>
          <div><dt>One decision-model signal (mean)</dt><dd className="num">{fmt(r.signal_latency_ms_mean, 1)} ms</dd></div>
          <div><dt>Requests routed</dt><dd className="num">{fmt(r.requests_per_s, 2)} /s</dd></div>
        </dl>
      )}
    </Panel>
  );
}

/** a card that says so when there is no reading, instead of showing 0 */
function Card({ label, value, d = 0, suffix, context }: { label: string; value: number | null | undefined; d?: number; suffix?: string; context: string }) {
  if (value != null) return <MetricCard label={label} value={Number(value.toFixed(d))} suffix={suffix} context={context} />;
  return <div className="panel"><div className="panel-b"><span className="muted small">{label}</span><p className="note">No reading</p></div></div>;
}

export function Machine() {
  const { overview: o, tUp, world } = useStore();
  if (!o) return <div className="page"><PollState p={{ data: null, error: tUp ? null : "telemetry offline", loading: tUp, missing: false }} what="machine telemetry" lines={6} /></div>;
  const g = o.gpu ?? {}, c = o.cpu ?? {}, r = o.ram ?? {}, q = o.servers?.qwen4 ?? {}, off = q.offload ?? {}, w = q.w60 ?? {};
  return (
    <div className="page machine">
      <div className="kpi-grid">
        <Card label="GPU use" value={g.busy_pct_60s ?? g.busy_pct} suffix="%" context="rocm-smi, time any kernel runs; whole GPU, mean 60 s" />
        <Card label="VRAM used" value={g.vram_used_gb} suffix=" GB" context={`${fmt(g.vram_pct, 0)}% of ${fmt(g.vram_total_gb, 0)} GB`} />
        <Card label="GPU power" value={g.power_w_60s ?? g.power_w} suffix=" W" context="Socket graphics package power, mean 60 s" />
        <Card label="Server output now" value={w.output_tps} suffix=" tok/s" context="live load, all clients of the shared vLLM, 60 s" />
        <Card label="Server prompt tokens now" value={w.prompt_tps == null ? null : w.prompt_tps / 1000} d={1} suffix="k tok/s" context={`${fmt(w.prompt_cached_pct, 1)}% of prompt tokens cached (GPU + host), 60 s`} />
        <Card label="MTP acceptance" value={w.spec_acceptance_pct} d={1} suffix="%" context={`accepted / drafted tokens; ${fmt(w.spec_acceptance_len, 2)} tokens per step, 60 s`} />
        <Card label="Running requests" value={q.running} context={`now, all clients; ${fmt(q.waiting, 0)} waiting, ${fmt(q.preemptions_total, 0)} preemptions since start`} />
        <Card label="KV cache in use" value={q.kv_usage_pct} d={1} suffix="%" context="GPU KV blocks in use, now" />
      </div>

      <div className="two">
        <PlayerWait p={o.player_wait} />
        <RouterPanel r={o.router} />
      </div>

      <ServingTable sv={o.serving} w={w} />

      <Scale />

      <GenChart awake={world.data?.n_active ?? 0} />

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
            <div><dt>Host prefix hit</dt><dd className="num">{fmt(w.host_prefix_hit_pct, 1)}% of what the GPU cache missed, 60 s</dd></div>
            <div><dt>GPU to CPU</dt><dd className="num">{fmt(q.offload_to_cpu_mb_s, 0)} MB/s</dd></div>
            <div><dt>CPU to GPU</dt><dd className="num">{fmt(q.offload_from_cpu_mb_s, 0)} MB/s</dd></div>
          </dl>
        </Panel>
        <Panel title="Latency inside vLLM" sub={`The whole shared server: this game and every other client. Means over the last ${fmt(w.window_s ?? 60, 0)} s, ${fmt(w.requests_n, 0)} requests${w.restarted ? ". The server restarted in this window" : ""}`}>
          <dl className="kv wide">
            <div><dt>Queue</dt><dd className="num">{fmt(w.queue_ms, 1)} ms</dd></div>
            <div><dt>Prefill</dt><dd className="num">{fmt(w.prefill_ms, 0)} ms</dd></div>
            <div><dt>Decode</dt><dd className="num">{fmt(w.decode_ms, 0)} ms</dd></div>
            <div><dt>End to end</dt><dd className="num">{fmt(w.e2e_s, 2)} s</dd></div>
            <div><dt>TTFT</dt><dd className="num">{fmt(w.ttft_ms, 0)} ms</dd></div>
            <div><dt>TPOT</dt><dd className="num">{fmt(w.tpot_ms, 2)} ms</dd></div>
            <div><dt>Between decode steps (inter-token)</dt><dd className="num">{fmt(w.itl_step_ms, 1)} ms</dd></div>
            <div><dt>New prompt tokens / prefill time</dt><dd className="num">{fmt(w.prefill_tps_engine, 0)} tok/s</dd></div>
            <div><dt>Requests since server start</dt><dd className="num">{fmt(q.requests_done_total, 0)}</dd></div>
          </dl>
          <p className="small muted">One decode step can give several tokens. Tokens / prefill time is what one request sees; short prompts carry a fixed cost, so it is far below the prefill capacity in the Capacity tab.</p>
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
