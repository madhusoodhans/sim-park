import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ShieldAlert } from "lucide-react";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { Badge } from "@/components/arc/badge/badge";
import { fmt, median, pctile } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Empty, Panel } from "../ui";

const isGuard = (d: J) => d.model === "town/guard";

function Prob({ label, p, threshold, hot, chosen }: { label: string; p: number; threshold?: number; hot?: boolean; chosen?: boolean }) {
  return (
    <div className={`prob ${hot ? "hot" : ""} ${chosen ? "chosen" : ""}`}>
      <span className="prob-l small">{label}</span>
      <div className="prob-bar" role="img" aria-label={`${label} ${fmt(p * 100, 0)} percent`}>
        <i style={{ width: `${Math.max(0, Math.min(1, p)) * 100}%` }} />
        {threshold != null && <u style={{ left: `${threshold * 100}%` }} title={`threshold ${threshold}`} />}
      </div>
      <span className="prob-v small num">{fmt(p, 2)}</span>
    </div>
  );
}

function DecCard({ d, thr, now }: { d: J; thr: Record<string, number>; now: number }) {
  const guard = isGuard(d);
  const entries = Object.entries<J>(d.answers ?? {});
  const blocked = guard && entries.some(([k, a]) => a.type === "noul" && a.noul >= (thr[k] ?? 0.5));
  return (
    <li className={`dec ${blocked ? "blocked" : ""}`}>
      <div className="dec-h">
        <Badge size="sm" tone={guard ? "warning" : "info"}>{guard ? "Guard, CPU" : "Judge, GPU"}</Badge>
        <span className="muted small">{d.caller}</span>
        {blocked && <Badge size="sm" tone="danger" icon={<ShieldAlert size={12} strokeWidth={1.75} />}>Over the limit</Badge>}
        <span className="grow" />
        <span className="num small">{fmt(d.ms, 0)} ms</span>
        <span className="muted small num">{Math.max(0, Math.round(now / 1000 - d.ts))} s ago</span>
      </div>
      <div className="dec-q">
        {entries.map(([k, a]) => a.type === "choice"
          ? Object.entries<number>(a.probabilities ?? {}).map(([opt, p]) => <Prob key={k + opt} label={`${k}: ${opt}`} p={p} chosen={opt === a.choice} />)
          : <Prob key={k} label={`${k}: p(yes)`} p={a.noul} threshold={guard ? thr[k] ?? 0.5 : thr[k]} hot={blocked && a.noul >= (thr[k] ?? 0.5)} />)}
      </div>
      <p className="muted small dec-o">Outcome: {d.outcome}</p>
    </li>
  );
}

export function D3() {
  const { decs, overview, routerConfig, now } = useStore();
  const [filter, setFilter] = useState("all");

  const thr = useMemo(() => {
    const t: Record<string, number> = {};
    for (const r of routerConfig.data?.recipes ?? []) for (const s of r.signals ?? []) if (s.threshold != null) t[s.name] = s.threshold;
    return { ...t, ...(routerConfig.data?.guard_thresholds ?? {}) };   // the engine applies the guard's own limits
  }, [routerConfig.data]);

  const stats = useMemo(() => {
    const cut = now / 1000 - 120;
    const mk = (g: boolean) => {
      const ms = decs.filter((d) => isGuard(d) === g && d.ts >= cut && d.ms != null).map((d) => d.ms as number);
      return { n: ms.length, calls: ms.length / 120, p50: median(ms), p95: pctile(ms, 95) };
    };
    return { gpu: overview?.d3?.gpu ?? (() => { const s = mk(false); return { calls_per_s: s.calls, ms_p50: s.p50, ms_p95: s.p95 }; })(), cpu: overview?.d3?.cpu_guard ?? (() => { const s = mk(true); return { calls_per_s: s.calls, ms_p50: s.p50, ms_p95: s.p95 }; })() };
  }, [decs, overview, now]);

  const shown = useMemo(() => [...decs].reverse().filter((d) => filter === "all" || (filter === "guard" ? isGuard(d) : filter === "blocked" ? isGuard(d) && Object.entries<J>(d.answers ?? {}).some(([k, a]) => a.noul >= (thr[k] ?? 0.5)) : !isGuard(d))).slice(0, 60), [decs, filter, thr]);

  const chart = useMemo(() => {
    const a = decs.slice(-160);
    return a.map((d) => ({ t: d.ts, judge: isGuard(d) ? null : d.ms, guard: isGuard(d) ? d.ms : null }));
  }, [decs]);

  return (
    <div className="page">
      <div className="two">
        <Panel title="D3 decision model on the GPU" sub="vela3.1-pico-150m: the director's and engine's judge questions, last 60 s. Routing signals go to the same model but are timed by the router (Machine tab)">
          <div className="big-stats">
            <div><span className="muted small">Median latency</span><b className="num">{fmt(stats.gpu.ms_p50, 0)}<small> ms</small></b></div>
            <div><span className="muted small">95th percentile</span><b className="num">{fmt(stats.gpu.ms_p95, 0)}<small> ms (n {stats.gpu.n ?? 0})</small></b></div>
            <div><span className="muted small">Calls</span><b className="num">{fmt(stats.gpu.calls_per_s, 2)}<small> /s</small></b></div>
          </div>
        </Panel>
        <Panel title="Vela guard on the CPU" sub="Screens visitor messages (attack, abuse, off-world) before an NPC sees them, last 60 s">
          <div className="big-stats">
            <div><span className="muted small">Median latency</span><b className="num">{fmt(stats.cpu.ms_p50, 0)}<small> ms</small></b></div>
            <div><span className="muted small">95th percentile</span><b className="num">{fmt(stats.cpu.ms_p95, 0)}<small> ms (n {stats.cpu.n ?? 0})</small></b></div>
            <div><span className="muted small">Calls</span><b className="num">{fmt(stats.cpu.calls_per_s, 2)}<small> /s</small></b></div>
          </div>
        </Panel>
      </div>

      <Panel title="Decision latency" sub="Each dot is one call, most recent calls on the right">
        <div className="chart-h">
          {chart.length < 3 ? <Empty>Waiting for D3 calls.</Empty> : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
                <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="t" tickFormatter={(v) => new Date(v * 1000).toLocaleTimeString("en-GB", { hour12: false })} tick={{ fill: "var(--text-secondary)", fontSize: 12 }} minTickGap={60} label={{ value: "Time of call", position: "insideBottom", offset: -10, fill: "var(--text-secondary)", fontSize: 12 }} />
                <YAxis tick={{ fill: "var(--text-secondary)", fontSize: 12 }} width={56} label={{ value: "Latency (ms)", angle: -90, position: "insideLeft", fill: "var(--text-secondary)", fontSize: 12 }} />
                <Tooltip contentStyle={{ background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" }} labelFormatter={(v) => new Date(Number(v) * 1000).toLocaleTimeString("en-GB")} formatter={(v: number, n: string) => [`${fmt(v, 0)} ms`, n === "judge" ? "Judge (GPU)" : "Guard (CPU)"]} />
                <Line type="linear" dataKey="judge" stroke="var(--series-1)" strokeWidth={0} dot={{ r: 2.5, fill: "var(--series-1)", strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
                <Line type="linear" dataKey="guard" stroke="var(--series-3)" strokeWidth={0} dot={{ r: 3, fill: "var(--series-3)", strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="legend small muted"><span><i style={{ background: "var(--series-1)" }} />Judge on GPU</span><span><i style={{ background: "var(--series-3)" }} />Guard on CPU</span></div>
      </Panel>

      <Panel title="Live decisions" right={<SegmentedControl label="Filter decisions" value={filter} onValueChange={setFilter} options={[{ value: "all", label: "All" }, { value: "judge", label: "Judge" }, { value: "guard", label: "Guard" }, { value: "blocked", label: "Over the limit" }]} />}
        sub="Each bar is the model's probability. A marker shows the limit. The text that was judged is not stored.">
        {shown.length === 0 ? <Empty>No decisions match yet.</Empty> : <ul className="decs">{shown.map((d) => <DecCard key={d.id} d={d} thr={thr} now={now} />)}</ul>}
      </Panel>
    </div>
  );
}
