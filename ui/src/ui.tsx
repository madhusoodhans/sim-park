import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { T, usePoll } from "./api";
import type { J, Poll } from "./api";

export function Panel({ title, sub, right, children, className = "", pad = true }: { title?: string; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`panel ${className}`}>
      {(title || right) && (
        <header className="panel-h">
          <div><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div>
          {right && <div className="panel-r">{right}</div>}
        </header>
      )}
      <div className={pad ? "panel-b" : "panel-b nopad"}>{children}</div>
    </section>
  );
}

/** Loading / error / missing-endpoint note for a Poll. Returns null when data is present. */
export function PollState({ p, what, lines = 3 }: { p: Poll<J>; what: string; lines?: number }) {
  if (p.data) return null;
  if (p.loading) return <div className="skel"><Skeleton lines={lines} label={`Loading ${what}`} /></div>;
  if (p.missing) return <div className="note">{what} is not available yet. The backend endpoint is still being added; this view fills in on its own once it responds.</div>;
  return <div className="note err">Could not load {what} ({p.error}). Retrying.</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="note">{children}</div>;
}

export function Bar({ pct, tone = "accent", label }: { pct: number | null | undefined; tone?: "accent" | "success" | "warning" | "danger"; label?: string }) {
  const v = Math.max(0, Math.min(100, pct ?? 0));
  return (
    <div className="bar" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <i className={`tone-${tone}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Stat({ label, value, unit, sub }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <b className="num">{value}{unit && <small>{unit}</small>}</b>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}

/** time series from /t/api/timeseries */
export function useSeries(metric: string, window = "5m", ms = 5000): { t: number; v: number }[] {
  const p = usePoll<[number, number][]>(`${T}/api/timeseries?metric=${encodeURIComponent(metric)}&window=${window}`, ms);
  const pts = Array.isArray(p.data) ? p.data : (p.data as J)?.points ?? [];
  return (pts as [number, number][]).map(([t, v]) => ({ t, v }));
}

export function Spark({ data, color = "var(--series-1)", domain }: { data: { t: number; v: number }[]; color?: string; domain?: [number | "auto", number | "auto"] }) {
  if (data.length < 2) return <div className="spark-empty muted small">collecting</div>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
        <YAxis hide domain={domain ?? ["auto", "auto"]} />
        <Area type="monotone" dataKey="v" stroke={color} fill={color} fillOpacity={0.12} strokeWidth={1.5} dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Sparkline tile: label, current value, 5 min history */
export function SparkTile({ label, metric, unit, color, digits = 0, scale = 1, domain }: { label: string; metric: string; unit: string; color?: string; digits?: number; scale?: number; domain?: [number | "auto", number | "auto"] }) {
  const s = useSeries(metric);
  const last = s.length ? s[s.length - 1].v * scale : null;
  const vals = s.map((x) => x.v * scale);
  const lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 0;
  return (
    <div className="spark-tile">
      <div className="spark-top">
        <span className="muted small">{label}</span>
        <b className="num">{last == null ? "-" : last.toLocaleString("en-US", { maximumFractionDigits: digits })}<small>{unit}</small></b>
      </div>
      <div className="spark-chart"><Spark data={s.map((x) => ({ t: x.t, v: x.v * scale }))} color={color} domain={domain} /></div>
      <div className="spark-foot muted small"><span>5 min ago</span><span>{vals.length ? `${lo.toLocaleString("en-US", { maximumFractionDigits: digits })} to ${hi.toLocaleString("en-US", { maximumFractionDigits: digits })}` : ""}</span><span>now</span></div>
    </div>
  );
}

export function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState<string>(() => {
    const q = new URLSearchParams(location.search).get("theme");
    if (q === "dark" || q === "light") return q;
    try { return localStorage.getItem("simpark-theme") || "light"; } catch { return "light"; }
  });
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("simpark-theme", theme); } catch { /* ignore */ }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))];
}

export const DECISION_LABEL: Record<string, string> = { director: "Director", think: "Think", story: "Story", chatter: "Chatter", judge: "Judge", guard: "Guard" };
/** the few colours used for decisions everywhere */
export const DECISION_COLOR: Record<string, string> = {
  director: "var(--series-2)", think: "var(--series-3)", story: "var(--series-4)", chatter: "var(--series-1)",
};
