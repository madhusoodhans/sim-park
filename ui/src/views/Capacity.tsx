import { useMemo } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/arc/badge/badge";
import { fmt } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Panel, PollState } from "../ui";

const COLORS = ["var(--series-3)", "var(--series-1)", "var(--series-4)", "var(--series-2)"];
const axis = { fill: "var(--text-secondary)", fontSize: 12 };
const tip = { background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" };

function Chart({ title, sub, ylabel, series, rule, ruleLabel, chosen, log, lo, sweeps }: {
  title: string; sub: string; ylabel: string; series: { key: string; sweep: number; name: string; dash?: boolean; field: string }[];
  rule?: number; ruleLabel?: string; chosen: number; log?: boolean; lo?: number; sweeps: J[];
}) {
  const data = useMemo(() => {
    const ns = [...new Set(sweeps.flatMap((s) => s.levels.map((l: J) => l.n_active)))].sort((a: number, b: number) => a - b);
    return ns.map((n) => {
      const row: J = { n };
      for (const s of series) {
        const lv = sweeps[s.sweep]?.levels.find((l: J) => l.n_active === n);
        row[s.key] = lv && lv[s.field] != null ? lv[s.field] : null;
      }
      return row;
    });
  }, [sweeps, series]);
  return (
    <Panel title={title} sub={sub}>
      <div className="chart-h tall">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 24, left: 4, bottom: 22 }}>
            <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
            <XAxis dataKey="n" type="number" domain={[0, 64]} ticks={[1, 8, 16, 24, 32, 48, 64]} tick={axis} label={{ value: "Active NPCs", position: "insideBottom", offset: -12, fill: "var(--text-secondary)", fontSize: 12 }} />
            <YAxis tick={axis} width={60} scale={log ? "log" : "auto"} domain={log ? [lo ?? 10, "auto"] : [0, "auto"]} allowDataOverflow label={{ value: ylabel, angle: -90, position: "insideLeft", fill: "var(--text-secondary)", fontSize: 12, dx: -2 }} />
            <Tooltip contentStyle={tip} labelFormatter={(v) => `${v} active NPCs`} formatter={(v: number) => fmt(v, 1)} />
            <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 12, color: "var(--text-secondary)" }} />
            {rule != null && <ReferenceLine y={rule} stroke="var(--danger)" strokeDasharray="6 4" label={{ value: ruleLabel, position: "insideTopRight", fill: "var(--danger)", fontSize: 12 }} />}
            <ReferenceLine x={chosen} stroke="var(--foreground)" strokeDasharray="2 3" label={{ value: `Chosen N = ${chosen}`, position: "insideTopLeft", fill: "var(--foreground)", fontSize: 12 }} />
            {series.map((s) => (
              <Line key={s.key} name={s.name} dataKey={s.key} type="linear" stroke={COLORS[s.sweep % 4]} strokeWidth={2} strokeDasharray={s.dash ? "5 4" : undefined} dot={{ r: 3.5, fill: COLORS[s.sweep % 4], strokeWidth: 0 }} connectNulls isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

export function Capacity() {
  const { capacity } = useStore();
  const c = capacity.data;
  const sweeps: J[] = c?.sweeps ?? [];
  const chosen = c?.chosen_n ?? 32;
  const rules = c?.rules ?? { decode_med_min: 50, ttft_p95_max: 3 };

  const decodeSeries = sweeps.flatMap((s, i) => [
    { key: `m${i}`, sweep: i, name: `${s.label}, median`, field: "all_decode_med" },
    { key: `p${i}`, sweep: i, name: `${s.label}, slowest 5% of NPCs`, field: "all_decode_p05_npc", dash: true },
  ]);
  const ttftSeries = sweeps.map((s, i) => ({ key: `t${i}`, sweep: i, name: s.label, field: "ttft_p95" }));
  const d3Series = sweeps.map((s, i) => ({ key: `j${i}`, sweep: i, name: s.label, field: "judge_ms_p50" }));

  return (
    <div className="page">
      <PollState p={capacity} what="the capacity sweeps" lines={6} />
      {c && (
        <>
          <p className="lede">Each sweep ramps the number of awake NPCs and records what every NPC experiences. The speed rules are a median decode of at least {rules.decode_med_min} tok/s and a p95 first-token time of at most {rules.ttft_p95_max} s; the Result column is each sweep's own verdict. N = {chosen} is the operating point.</p>
          <p className="small muted">These sweeps were recorded on the original Sim Park setup with the earlier meter definition: decode = output tokens / (E2E − time to first byte), and TTFT to the first byte. Sweeps run from v0.9.2 on use TPOT = (E2E − TTFT) / (output tokens − 1) with TTFT to the first generated token, as on the Machine tab. The two are close for long replies but not identical, so compare sweeps only with sweeps.</p>
          <div className="two">
            <Chart title="Decode speed per request" sub="Output tokens per second as each NPC sees it, log scale. Higher is better" ylabel="Decode (tok/s, log)" log lo={30} series={decodeSeries} rule={rules.decode_med_min} ruleLabel={`${rules.decode_med_min} tok/s minimum`} chosen={chosen} sweeps={sweeps} />
            <Chart title="Time to first token, p95" sub="Lower is better. Slow D3 decisions on the CPU delay every turn" ylabel="TTFT p95 (s)" series={ttftSeries} rule={rules.ttft_p95_max} ruleLabel={`${rules.ttft_p95_max} s maximum`} chosen={chosen} sweeps={sweeps} />
          </div>
          <Chart title="Why: D3 judge latency" sub="Median judge call time on a log scale. On the GPU it stays near 20 ms at any N; on the CPU it climbs to seconds" ylabel="Judge p50 (ms, log)" series={d3Series} chosen={chosen} log sweeps={sweeps} />
          {sweeps.map((s) => (
            <Panel key={s.id} title={s.label} sub={`Sweep ${s.id}`} pad={false}>
              <div className="tbl-wrap"><table className="tbl">
                <thead><tr><th className="r">Active NPCs</th><th className="r">Requests/min</th><th className="r">Decode median</th><th className="r">Decode p05</th><th className="r">TTFT p50</th><th className="r">TTFT p95</th><th className="r">Cache hit</th><th className="r">GPU busy</th><th className="r">Power</th><th className="r">Judge p50</th><th className="r">Guard p50</th><th>Result</th></tr></thead>
                <tbody>
                  {s.levels.map((l: J) => (
                    <tr key={l.n_active} className={l.n_active === chosen ? "hl" : ""}>
                      <td className="r num">{l.n_active}{l.baseline ? " (baseline)" : ""}</td>
                      <td className="r num">{fmt(l.req_per_min, 0)}</td>
                      <td className="r num">{fmt(l.all_decode_med, 0)} tok/s</td>
                      <td className="r num">{fmt(l.all_decode_p05_npc, 0)} tok/s</td>
                      <td className="r num">{fmt(l.ttft_p50, 2)} s</td>
                      <td className="r num">{fmt(l.ttft_p95, 2)} s</td>
                      <td className="r num">{fmt(l.cached_pct, 0)}%</td>
                      <td className="r num">{fmt(l.gpu_busy_mean, 0)}%</td>
                      <td className="r num">{fmt(l.power_w_mean, 0)} W</td>
                      <td className="r num">{fmt(l.judge_ms_p50, 0)} ms</td>
                      <td className="r num">{fmt(l.guard_ms_p50, 0)} ms</td>
                      <td><Badge size="sm" tone={l.passed ? "success" : "danger"}>{l.passed ? "Pass" : "Fail"}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </Panel>
          ))}
        </>
      )}
    </div>
  );
}
