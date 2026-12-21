import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { fmt } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Bar, DECISION_COLOR, Empty, PollState } from "../ui";
import { Avatar } from "../avatar";
import { placeName } from "../names";

export function RouteMix({ mix }: { mix: Record<string, number> | undefined }) {
  const tot = Object.values(mix ?? {}).reduce((a, b) => a + b, 0);
  if (!tot) return <div className="mix empty" aria-label="No requests in the last minute" />;
  const order = ["director", "think", "scheme", "weigh", "menace", "fear", "bargain", "emergency", "trade", "plan", "chatter", "story"];
  return (
    <div className="mix" role="img" aria-label={order.filter((k) => mix![k]).map((k) => `${k} ${mix![k]}`).join(", ")}>
      {order.filter((k) => mix![k]).map((k) => <i key={k} title={`${k}: ${mix![k]}`} style={{ flex: mix![k], background: DECISION_COLOR[k] }} />)}
    </div>
  );
}

type SortKey = "name" | "ctx" | "ttft" | "tps" | "req";

export function Npcs() {
  const { npcs, agents, select, selected } = useStore();
  const [sort, setSort] = useState<SortKey>("name");
  const [q, setQ] = useState("");
  const [place, setPlace] = useState("all");

  const am = useMemo(() => new Map<string, J>((agents.data?.agents ?? []).map((a: J) => [a.agent, a])), [agents.data]);
  const list = useMemo(() => {
    const rows = (npcs.data ?? []).filter((n) => n.active);
    const f = rows.filter((n) => (!q || (n.name + n.role + placeName(n.place)).toLowerCase().includes(q.toLowerCase())) && (place === "all" || (place === "dir" ? n.tier === 0 : true)));
    const val = (n: J): number | string => {
      const a = am.get(n.id) ?? {};
      return sort === "ctx" ? -(a.ctx_fill_pct ?? -1) : sort === "ttft" ? -(a.ttft_p50_s ?? -1) : sort === "tps" ? (a.decode_tps_p50 ?? 1e9) : sort === "req" ? -(a.requests ?? -1) : n.name;
    };
    return [...f].sort((x, y) => { const a = val(x), b = val(y); return typeof a === "string" ? a.localeCompare(b as string) : (a as number) - (b as number); });
  }, [npcs.data, am, sort, q, place]);

  return (
    <div className="page">
      <div className="toolbar">
        <label className="search"><Search size={16} strokeWidth={1.75} aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, role or place" aria-label="Search NPCs" /></label>
        <SegmentedControl label="Sort cards" value={sort} onValueChange={(v) => setSort(v as SortKey)}
          options={[{ value: "name", label: "Name" }, { value: "ctx", label: "Context fill" }, { value: "ttft", label: "Slowest first token" }, { value: "tps", label: "Lowest tok/s" }, { value: "req", label: "Requests" }]} />
        <SegmentedControl label="Filter" value={place} onValueChange={setPlace} options={[{ value: "all", label: "Everyone" }, { value: "dir", label: "Director" }]} />
        <span className="muted small num">{list.length} agents, last 60 s</span>
      </div>
      <PollState p={npcs} what="the NPC list" lines={6} />
      {npcs.data && list.length === 0 && <Empty>No NPCs match. Raise the active count in the town controls.</Empty>}
      <div className="cards">
        {list.map((n) => {
          const a = am.get(n.id);
          const ctx = a?.ctx_fill_pct;
          return (
            <button key={n.id} className={`card npc-card ${selected === n.id ? "sel" : ""}`} onClick={() => select(n.id)}>
              <div className="card-h">
                <svg className="card-av" width="38" height="44" viewBox="-20 -50 40 54" aria-hidden="true"><Avatar id={n.id} role={n.role} director={n.tier === 0} /></svg>
                <div className="card-id"><b>{n.name}</b><span className="muted small">{n.role}</span></div>
                <span className={`dot ${n.activity === "thinking" ? "on" : ""}`} title={n.activity === "thinking" ? "Waiting on a model reply" : "Idle"} />
              </div>
              <div className="muted small clip1">{placeName(n.place)}, mood {n.mood}</div>
              <div className="ctx">
                <div className="row-s small"><span className="muted">Context</span><span className="num">{ctx != null ? `${fmt(ctx, 1)}%` : "-"}{a ? <span className="muted"> of 131k ({fmt(a.ctx_last / 1000, 0)}k)</span> : null}</span></div>
                <Bar pct={ctx} tone={ctx != null && ctx > 80 ? "warning" : "accent"} label="Context fill" />
              </div>
              <dl className="kv">
                <div><dt>Requests</dt><dd className="num">{a ? a.requests : "-"}</dd></div>
                <div><dt>First token</dt><dd className="num">{a?.ttft_p50_s != null ? `${fmt(a.ttft_p50_s, 2)} s` : "-"}</dd></div>
                <div><dt>Speed (1/TPOT p50)</dt><dd className="num">{a?.decode_tps_p50 != null ? `${fmt(a.decode_tps_p50, 0)} tok/s` : "-"}</dd></div>
                <div><dt>Cache hit</dt><dd className="num">{a?.cached_pct != null ? `${fmt(a.cached_pct, 0)}%` : "-"}</dd></div>
              </dl>
              <div className="row-s small"><span className="muted">Route mix</span><span className="num muted">tasks {n.tasks_passed ?? 0} passed, {n.tasks_failed ?? 0} failed</span></div>
              <RouteMix mix={a?.route_decisions} />
            </button>
          );
        })}
      </div>
      <div className="legend small muted">
        {Object.entries(DECISION_COLOR).map(([k, c]) => <span key={k}><i style={{ background: c }} />{k}</span>)}
      </div>
    </div>
  );
}
