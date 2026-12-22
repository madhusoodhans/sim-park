import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/arc/badge/badge";
import { fmt } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Panel, PollState } from "../ui";

const axis = { fill: "var(--text-secondary)", fontSize: 12 };
const tip = { background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" };

/** share of game-shaped requests that met both targets, by load (results/bench) */
function TargetsChart({ t }: { t: J }) {
  const data = t.rows.map((r: number[]) => ({ n: r[0], met: r[1] }));
  return (
    <Panel title="Where the targets stop holding" sub="Share of game-shaped requests with TTFT ≤ 3 s and TPOT ≤ 20 ms, by number of simultaneous requests">
      <div className="chart-h">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 24, left: 4, bottom: 22 }}>
            <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
            <XAxis dataKey="n" type="number" scale="log" domain={["dataMin", "dataMax"]} ticks={data.map((d: J) => d.n)} tick={axis} label={{ value: "Simultaneous requests (log)", position: "insideBottom", offset: -12, ...axis }} />
            <YAxis tick={axis} width={56} domain={[0, 100]} unit="%" />
            <Tooltip contentStyle={tip} labelFormatter={(v) => `${v} simultaneous requests`} formatter={(v: number) => [`${v}%`, "Met both targets"]} />
            <ReferenceLine x={16} stroke="var(--foreground)" strokeDasharray="2 3" label={{ value: "16: highest tested level that holds", position: "insideBottomRight", ...axis }} />
            <Line dataKey="met" type="linear" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 3.5, fill: "var(--series-1)", strokeWidth: 0 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

export function Capacity() {
  const { capacity } = useStore();
  const c = capacity.data, b = c?.benchmark;
  const sweeps: J[] = c?.sweeps ?? [];
  const game = b?.tables?.find((t: J) => t.id === "game");

  return (
    <div className="page">
      <PollState p={capacity} what="the capacity results" lines={6} />
      {c && !b && <div className="note">No benchmark file in results/bench.</div>}
      {b && (
        <>
          <p className="lede">What the model server could do in a benchmark on {b.date}. This is not live data: the current load is in the Machine tab.</p>
          <div className="kpi-grid">
            {b.summary.map((s: J) => (
              <div className="panel" key={s.label}><div className="panel-b"><div className="stat" style={{ display: "flex", flexDirection: "column", gap: 6 }}><span className="muted small">{s.label}</span><b className="num" style={{ whiteSpace: "normal" }}>{s.value}<small> {s.unit}</small></b><span className="muted small">{s.note}</span></div></div></div>
            ))}
          </div>
          <p className="small">{b.not_capacity}</p>
          {game && <TargetsChart t={game} />}
          {b.tables.map((t: J) => (
            <Panel key={t.id} title={t.title} sub={t.sub} pad={false}>
              <div className="tbl-wrap"><table className="tbl">
                <thead><tr>{t.columns.map((h: string) => <th className="r" key={h}>{h}</th>)}</tr></thead>
                <tbody>{t.rows.map((r: number[]) => <tr key={r.join()}>{r.map((v, i) => <td className="r num" key={t.columns[i]}>{fmt(v, Number.isInteger(v) ? 0 : 1)}</td>)}</tr>)}</tbody>
              </table></div>
            </Panel>
          ))}
          <Panel title="Conditions" sub={`Measured ${b.date}`}>
            <table className="tbl small"><tbody>
              {[["Hardware", b.hardware], ["Model", b.model], ["Server", b.server], ["Method", b.method], ["Targets", `TTFT ≤ ${b.targets.ttft_s} s and TPOT ≤ ${b.targets.tpot_s * 1000} ms (50 tok/s per request)`]].map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
              <tr><td>Limits</td><td><ul>{b.limits.map((l: string) => <li key={l}>{l}</li>)}</ul></td></tr>
            </tbody></table>
          </Panel>
        </>
      )}
      {sweeps.length > 0 && (
        <details>
          <summary className="small muted">Earlier full-game sweeps (superseded, kept for the record)</summary>
          <p className="small muted">{c.sweeps_note}</p>
          {sweeps.map((s) => (
            <Panel key={s.id} title={s.label} sub={`Sweep ${s.id}`} pad={false} right={s.superseded ? <Badge size="sm" tone="neutral">Superseded</Badge> : undefined}>
              <div className="tbl-wrap"><table className="tbl">
                <thead><tr><th className="r">Villagers awake</th><th className="r">Requests/min</th><th className="r">Speed, median</th><th className="r">Speed, slowest 5% of villagers</th><th className="r">TTFT p50</th><th className="r">TTFT p95</th><th className="r">Cache hit</th><th className="r">GPU use</th><th className="r">Power</th></tr></thead>
                <tbody>
                  {s.levels.map((l: J) => (
                    <tr key={l.n_active}>
                      <td className="r num">{l.n_active}{l.baseline ? " (baseline)" : ""}</td>
                      <td className="r num">{fmt(l.req_per_min, 0)}</td>
                      <td className="r num">{fmt(l.all_decode_med, 1)} tok/s</td>
                      <td className="r num">{fmt(l.all_decode_p05_npc, 1)} tok/s</td>
                      <td className="r num">{fmt(l.ttft_p50, 2)} s</td>
                      <td className="r num">{fmt(l.ttft_p95, 2)} s</td>
                      <td className="r num">{fmt(l.cached_pct, 0)}%</td>
                      <td className="r num">{fmt(l.gpu_busy_mean, 0)}%</td>
                      <td className="r num">{fmt(l.power_w_mean, 0)} W</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </Panel>
          ))}
        </details>
      )}
    </div>
  );
}
