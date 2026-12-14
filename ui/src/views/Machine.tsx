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

export function Machine() {
  const { overview: o, tUp, world } = useStore();
  if (!o) return <div className="page"><PollState p={{ data: null, error: tUp ? null : "telemetry offline", loading: tUp, missing: false }} what="machine telemetry" lines={6} /></div>;
  const g = o.gpu ?? {}, c = o.cpu ?? {}, r = o.ram ?? {}, q = o.servers?.qwen4 ?? {}, off = q.offload ?? {};
  const num = (v: number | undefined, d = 0) => Number((v ?? 0).toFixed(d));
  return (
    <div className="page machine">
      <div className="kpi-grid">
        <MetricCard label="GPU busy" value={num(g.busy_pct)} suffix="%" context="One AMD MI300X, 192 GB" />
        <MetricCard label="VRAM used" value={num(g.vram_used_gb)} suffix=" GB" context={`${fmt(g.vram_pct, 0)}% of ${fmt(g.vram_total_gb, 0)} GB`} />
        <MetricCard label="GPU power" value={num(g.power_w)} suffix=" W" context="Board power draw" />
        <MetricCard label="Output tokens" value={num(q.gen_tps)} suffix=" tok/s" context="All NPCs combined, generated" />
        <MetricCard label="Prompt tokens" value={num((q.prompt_tps ?? 0) / 1000, 1)} suffix="k tok/s" context={`${fmt(q.prefix_hit_pct, 0)}% served from prefix cache`} />
        <MetricCard label="MTP acceptance" value={num(q.accept_rate_pct, 1)} suffix="%" context={`${fmt(q.mean_accepted_len, 2)} tokens accepted per step`} />
        <MetricCard label="Running requests" value={num(q.running)} context={`${fmt(q.waiting, 0)} waiting, ${fmt(q.preemptions_total, 0)} preemptions`} />
        <MetricCard label="KV cache in use" value={num(q.kv_usage_pct, 1)} suffix="%" context="GPU KV blocks for live requests" />
      </div>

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
        <Panel title="Latency inside vLLM" sub="Server side, rolling">
          <dl className="kv wide">
            <div><dt>First token (mean)</dt><dd className="num">{fmt(q.ttft_ms, 0)} ms</dd></div>
            <div><dt>Inter-token latency</dt><dd className="num">{fmt(q.itl_ms, 1)} ms</dd></div>
            <div><dt>Requests finished</dt><dd className="num">{fmt(q.requests_done_total, 0)}</dd></div>
            <div><dt>Router overhead</dt><dd className="num">{fmt(o.router?.routing_latency_ms_mean, 0)} ms routing, {fmt(o.router?.signal_latency_ms_mean, 0)} ms signals</dd></div>
          </dl>
        </Panel>
      </div>

      <Panel title="Last 5 minutes" sub="Each chart shows its own range, one sample per second">
        <div className="spark-grid">
          <SparkTile label="Output tokens" metric="qwen4.gen_tps" unit=" tok/s" />
          <SparkTile label="Prompt tokens" metric="qwen4.prompt_tps" unit="k tok/s" scale={0.001} color="var(--series-2)" />
          <SparkTile label="GPU busy" metric="gpu.busy_pct" unit="%" color="var(--series-4)" domain={[0, 100]} />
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
