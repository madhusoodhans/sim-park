import { useMemo } from "react";
import type { ReactElement } from "react";
import { Badge } from "@/components/arc/badge/badge";
import { fmt } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { DECISION_COLOR, DECISION_LABEL, Empty, Panel, PollState } from "../ui";

const ORDER = ["director", "think", "scheme", "weigh", "menace", "fear", "bargain", "emergency", "trade", "plan", "chatter", "story"];
const RESULT: Record<string, string> = { ok: "Complete", upstream_error: "Failed", stream_error: "Broken off", timeout: "Timed out", client_gone: "Caller left" };
const modelName = (m: string) => (m === "qwen4-35b-a3b" ? "Qwen4-35B-A3B" : m);

function Sankey({ flows, thinking }: { flows: J[]; thinking: Record<string, boolean> }) {
  const total = flows.reduce((a, f) => a + f.count, 0);
  if (!total) return <Empty>No routed requests in the last 5 minutes.</Empty>;
  const W = 1140, H = 330, NW = 16, pad = 10;
  const decs = ORDER.filter((d) => flows.some((f) => f.decision === d)).concat(flows.map((f) => f.decision).filter((d) => !ORDER.includes(d)));
  const dcount = (d: string) => flows.filter((f) => f.decision === d).reduce((a, f) => a + f.count, 0);
  const sinks: { key: string; model: string; think: boolean; count: number }[] = [];
  for (const f of flows) {
    const th = !!thinking[f.decision];
    const key = `${f.model}|${th}`;
    const s = sinks.find((x) => x.key === key) ?? (sinks.push({ key, model: f.model, think: th, count: 0 }), sinks[sinks.length - 1]);
    s.count += f.count;
  }
  sinks.sort((a, b) => Number(b.think) - Number(a.think));
  const MINH = 34;
  const scale = (H - pad * (Math.max(decs.length, sinks.length) - 1)) / total * 0.85;
  const layout = (items: { count: number }[]) => {
    let y = 0;
    return items.map((it) => { const h = Math.max(MINH, it.count * scale); const r = { y, h }; y += h + pad; return r; });
  };
  const dL = layout(decs.map((d) => ({ count: dcount(d) })));
  const sL = layout(sinks);
  const bottom = (l: { y: number; h: number }[]) => l.length ? l[l.length - 1].y + l[l.length - 1].h : 0;
  const Hd = bottom(dL), Hs = bottom(sL);
  const x0 = 130, x1 = 460, x2 = W - NW - 300;
  const links: ReactElement[] = [];
  const srcOff: Record<string, number> = {}, snkOff: Record<string, number> = {};
  const curve = (xs: number, ys: number, xt: number, yt: number, w: number, color: string, key: string, op: number, tip?: string) => {
    const mx = (xs + xt) / 2;
    return <path key={key} d={`M${xs} ${ys} C${mx} ${ys} ${mx} ${yt} ${xt} ${yt}`} stroke={color} strokeWidth={w} fill="none" opacity={op}>{tip && <title>{tip}</title>}</path>;
  };
  let sOff = 0;
  const srcStart = (Hd - total * scale) / 2;
  decs.forEach((d, i) => {
    const w = Math.max(2, dcount(d) * scale);
    links.push(curve(x0 + NW, srcStart + sOff + w / 2, x1, dL[i].y + dL[i].h / 2, w, DECISION_COLOR[d] ?? "var(--text-muted)", `a${d}`, 0.3));
    sOff += w;
  });
  decs.forEach((d, i) => {
    const outTotal = dcount(d) * scale;
    srcOff[d] = (dL[i].h - outTotal) / 2;
    for (const f of flows.filter((f) => f.decision === d)) {
      const si = sinks.findIndex((s) => s.key === `${f.model}|${!!thinking[d]}`);
      const w = Math.max(2, f.count * scale);
      const k = sinks[si].key;
      if (snkOff[k] == null) snkOff[k] = (sL[si].h - sinks[si].count * scale) / 2;
      const sy = dL[i].y + srcOff[d] + w / 2, ty = sL[si].y + snkOff[k] + w / 2;
      srcOff[d] += w; snkOff[k] += w;
      links.push(curve(x1 + NW, sy, x2, ty, w, DECISION_COLOR[d] ?? "var(--text-muted)", `${d}${f.model}`, 0.4, `${DECISION_LABEL[d] ?? d} to ${modelName(f.model)}: ${f.count} requests`));
    }
  });
  return (
    <svg className="sankey" viewBox={`0 0 ${W} ${Math.max(Hd, Hs)}`} role="img" aria-label="Flow of requests from router decision to model">
      <rect x={x0} y={0} width={NW} height={Hd} rx="3" className="sk-node" />
      <text x={x0 - 10} y={Hd / 2 - 4} className="sk-lbl" textAnchor="end">NPC turns</text>
      <text x={x0 - 10} y={Hd / 2 + 12} className="sk-sub" textAnchor="end">{fmt(total)} in 5 min</text>
      {links}
      {decs.map((d, i) => (
        <g key={d}>
          <rect x={x1} y={dL[i].y} width={NW} height={dL[i].h} rx="3" fill={DECISION_COLOR[d] ?? "var(--text-muted)"} />
          <text x={x1 + NW + 8} y={dL[i].y + dL[i].h / 2 - 2} className="sk-lbl" dominantBaseline="middle">{DECISION_LABEL[d] ?? d}</text>
          <text x={x1 + NW + 8} y={dL[i].y + dL[i].h / 2 + 13} className="sk-sub" dominantBaseline="middle">{fmt(dcount(d))} ({fmt((dcount(d) / total) * 100, 0)}%)</text>
        </g>
      ))}
      {sinks.map((s, i) => (
        <g key={s.key}>
          <rect x={x2} y={sL[i].y} width={NW} height={sL[i].h} rx="3" className="sk-node" />
          <text x={x2 + NW + 8} y={sL[i].y + sL[i].h / 2 - 2} className="sk-lbl" dominantBaseline="middle">{modelName(s.model)}</text>
          <text x={x2 + NW + 8} y={sL[i].y + sL[i].h / 2 + 13} className="sk-sub" dominantBaseline="middle">thinking {s.think ? "on" : "off"}, {fmt(s.count)} requests</text>
        </g>
      ))}
    </svg>
  );
}

export function Routing() {
  const { routing, routerConfig, reqs, overview, now } = useStore();
  const rc = routerConfig.data;
  const npc = rc?.recipes?.find((r: J) => r.name === "town-npc") ?? rc?.recipes?.[0];
  const thinking = useMemo(() => Object.fromEntries((npc?.decisions ?? []).map((d: J) => [d.name, !!d.thinking])), [npc]);
  const log = useMemo<J[]>(() => (reqs.length ? [...reqs].reverse().slice(0, 40) : routing.data?.recent ?? []), [reqs, routing.data])   // players have no request stream;
  const rates = overview?.router?.decisions_per_s ?? {};

  return (
    <div className="page">
      <Panel title="From NPC turn to model" sub="The town never names a model. The router reads the turn and picks the route (last 5 minutes)">
        <PollState p={routing} what="routing flows" lines={6} />
        {routing.data && <Sankey flows={routing.data.flows ?? []} thinking={thinking} />}
        {overview?.router?.error && <p className="small err-t">Router rates are missing: {overview.router.error}</p>}
        <div className="rates small muted">
          {ORDER.map((d) => <span key={d}><i style={{ background: DECISION_COLOR[d] }} />{DECISION_LABEL[d]} {fmt(overview?.router?.decisions_per_s ? rates[`router.dec.${d}_per_s`] ?? 0 : null, 2)}/s</span>)}
        </div>
      </Panel>

      <div className="two wide-l">
        <Panel title="Live router choices" sub="Newest first, straight from the request stream" pad={false}>
          {log.length === 0 ? <Empty>Waiting for requests.</Empty> : (
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>Age</th><th>Agent</th><th>Decision</th><th>Model</th><th>Thinking</th><th className="r">Prompt</th><th className="r">Cached</th><th className="r">First token</th><th className="r">Speed (1/TPOT)</th><th>Result</th></tr></thead>
              <tbody>
                {log.map((r) => (
                  <tr key={r.id} className={(r.outcome ?? "ok") !== "ok" && r.outcome !== "client_gone" ? "bad" : ""}>
                    <td className="num">{Math.max(0, Math.round(now / 1000 - r.ts))} s</td>
                    <td>{r.agent}</td>
                    <td><span className="chip" style={{ ["--c" as string]: DECISION_COLOR[r.decision] ?? "var(--text-muted)" }}>{DECISION_LABEL[r.decision] ?? r.decision ?? "none"}</span></td>
                    <td>{r.model ? modelName(r.model) : "-"}</td>
                    <td>{(r.reasoning_tokens ?? 0) > 0 || thinking[r.decision] ? <Badge size="sm" tone="info">on, {r.reasoning_tokens ?? 0} tok</Badge> : <span className="muted">off</span>}</td>
                    <td className="r num">{fmt(r.prompt_tokens)}</td>
                    <td className="r num">{r.prompt_tokens ? `${fmt((r.cached_tokens / r.prompt_tokens) * 100, 0)}%` : "-"}</td>
                    <td className="r num">{r.ttft_s != null ? `${fmt(r.ttft_s, 2)} s` : "-"}</td>
                    <td className="r num">{r.decode_tps != null ? `${fmt(r.decode_tps, 0)} tok/s` : "-"}</td>
                    <td className="small">{RESULT[r.outcome] ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Panel>
        <Panel title="How the router decides" sub={npc ? `Recipe ${npc.name}, entrypoint ${npc.entrypoint}` : undefined}>
          <PollState p={routerConfig} what="the router recipe" lines={5} />
          {npc && (
            <div className="recipe">
              <h3 className="h3">Signals (small D3 decision model, GPU)</h3>
              <ul className="sigs small">
                {npc.signals.map((s: J) => (
                  <li key={s.name}><b>{s.name}</b> <span className="muted">{s.type}{s.threshold != null ? `, fires at p >= ${s.threshold}` : ""}</span>
                    {s.question && <p className="muted">{s.question}</p>}
                    {s.options && <p className="opts">{s.options.map((o: string) => <span className="chip plain" key={o}>{o}</span>)}</p>}</li>
                ))}
              </ul>
              <h3 className="h3">Decisions, highest priority first</h3>
              <ul className="sigs small">
                {[...npc.decisions].sort((a: J, b: J) => b.priority - a.priority).map((d: J) => (
                  <li key={d.name}><span className="chip" style={{ ["--c" as string]: DECISION_COLOR[d.name] ?? "var(--text-muted)" }}>{d.name}</span> <span className="muted">when {d.when}</span><p>{modelName(d.model)}, thinking {d.thinking ? "on" : "off"}</p></li>
                ))}
              </ul>
              {rc.models?.length > 0 && <>
                <h3 className="h3">Models</h3>
                <ul className="sigs small">{rc.models.map((m: J) => <li key={m.name}><Badge size="sm" tone={m.where === "GPU" ? "info" : "neutral"}>{m.where}</Badge> <b>{m.name}</b><p className="muted">{m.what}</p></li>)}</ul>
              </>}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
