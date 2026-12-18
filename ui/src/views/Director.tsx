import { useMemo } from "react";
import { Badge } from "@/components/arc/badge/badge";
import { W, ago, fmt, usePoll } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Empty, Panel, PollState } from "../ui";

const OPS: { op: string; label: string; color: string }[] = [
  { op: "inject_event", label: "Event added", color: "var(--series-3)" },
  { op: "nudge", label: "Nudge", color: "var(--series-1)" },
  { op: "close_thread", label: "Thread closed", color: "var(--series-4)" },
  { op: "review", label: "Hourly review", color: "var(--text-muted)" },
  { op: "fallback", label: "Fallback", color: "var(--series-2)" },
];
const opOf = (e: J): string => { try { return JSON.parse(e.data_json ?? "{}").op ?? "review"; } catch { return "review"; } };
const opMeta = (op: string) => OPS.find((o) => o.op === op) ?? { op, label: op, color: "var(--text-muted)" };

function Strip({ evs }: { evs: J[] }) {
  if (evs.length < 2) return <Empty>Not enough director activity yet.</Empty>;
  const W0 = 1000, L = 120, R = 16, rowH = 30, H = OPS.length * rowH + 34;
  const t0 = Math.min(...evs.map((e) => e.ts)), t1 = Math.max(...evs.map((e) => e.ts));
  const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W0 - L - R);
  const ticks = Array.from({ length: 6 }, (_, i) => t0 + ((t1 - t0) * i) / 5);
  return (
    <svg className="strip" viewBox={`0 0 ${W0} ${H}`} role="img" aria-label="Director actions over time, one row per kind of action">
      {OPS.map((o, i) => (
        <g key={o.op}>
          <line x1={L} x2={W0 - R} y1={i * rowH + 15} y2={i * rowH + 15} className="strip-grid" />
          <text x={L - 10} y={i * rowH + 19} textAnchor="end" className="strip-l">{o.label}</text>
          {evs.filter((e) => opOf(e) === o.op).map((e) => <circle key={e.id} cx={x(e.ts)} cy={i * rowH + 15} r={o.op === "review" ? 3 : 5} fill={o.color}><title>{`${o.label}: ${String(e.text).slice(0, 120)}`}</title></circle>)}
        </g>
      ))}
      {ticks.map((t, i) => <text key={i} x={x(t)} y={H - 8} textAnchor="middle" className="strip-l">{new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</text>)}
      <text x={L + (W0 - L - R) / 2} y={H + 10} textAnchor="middle" className="strip-l" opacity="0">time</text>
    </svg>
  );
}

export function Director() {
  const { threads, npcs, world, now, select } = useStore();
  const hist = usePoll<J[]>(`${W}/api/events?kind=director&desc=1&limit=250`, 6000);
  const names = useMemo(() => new Map((npcs.data ?? []).map((n) => [n.id, n.name])), [npcs.data]);
  const evs = useMemo(() => [...(hist.data ?? [])].reverse(), [hist.data]);
  const feed = useMemo(() => [...evs].reverse().filter((e) => opOf(e) !== "fallback").slice(0, 40), [evs]);
  const th: J[] = threads.data ?? [];
  const open = th.filter((t) => t.status === "open");
  const closed = th.filter((t) => t.status !== "open");
  const parse = (s: string): string[] => { try { return JSON.parse(s); } catch { return []; } };
  const counts = useMemo(() => Object.fromEntries(OPS.map((o) => [o.op, evs.filter((e) => opOf(e) === o.op).length])), [evs]);

  return (
    <div className="page">
      <Panel title="The director" sub="A Qwen4 agent with thinking on. Each game hour it reviews the town, asks the judge model whether the story is stalling, then adds events, nudges NPCs or closes threads">
        <div className="banner flat"><Badge tone="info" size="sm">Current event</Badge><span className="banner-t">{world.data?.event_banner || "None right now."}</span></div>
        <div className="big-stats four">
          {OPS.slice(0, 4).map((o) => <div key={o.op}><span className="muted small">{o.label}</span><b className="num" style={{ color: o.op === "review" ? undefined : undefined }}>{counts[o.op] ?? 0}</b></div>)}
        </div>
        <PollState p={hist} what="director history" lines={3} />
        <Strip evs={evs} />
      </Panel>
      <div className="two wide-l">
        <Panel title="Interventions and events" sub="Newest first" pad={false}>
          {feed.length === 0 ? <Empty>No director activity yet.</Empty> : (
            <ul className="feed tall">
              {feed.map((e) => {
                const m = opMeta(opOf(e));
                return (
                  <li key={e.id} className="feed-i">
                    <div className="feed-h"><span className="chip" style={{ ["--c" as string]: m.color }}>{m.label}</span>
                      {e.target && <button className="link" onClick={() => names.has(e.target) && select(e.target)}>{names.get(e.target) ?? e.target}</button>}
                      <span className="muted small">Day {e.day}, {String(Math.floor(e.hour)).padStart(2, "0")}:00 ({ago(e.ts, now)})</span></div>
                    <p>{String(e.text).slice(0, 420)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title="Story threads" sub={`${open.length} open, ${closed.length} closed`} pad={false}>
          <PollState p={threads} what="story threads" lines={5} />
          {threads.data && th.length === 0 && <Empty>No threads yet.</Empty>}
          <ul className="feed tall">
            {[...open, ...closed].slice(0, 60).map((t) => (
              <li key={t.id} className="feed-i">
                <div className="feed-h"><b>{t.title.replace(/^talk:/, "Conversation: ").replace(/-/g, " and ")}</b><Badge size="sm" tone={t.status === "open" ? "success" : "neutral"}>{t.status}</Badge></div>
                <p className="muted small">{parse(t.npcs).map((i) => names.get(i) ?? i).join(", ")} , last activity {ago(t.last_ts, now)}</p>
                {t.summary && <p className="small">{t.summary}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
