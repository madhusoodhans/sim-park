import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Coffee, Cross, Drama, Dumbbell, GraduationCap, House, Landmark, Laptop, Moon, Pause, Play, ShieldCheck, ShoppingCart, Sun, Sunrise, Sunset, TreePine, Utensils, Wrench, CircleHelp, X, Shield } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import Slider from "@/components/arc/slider/slider";
import { W, clockStr, postJSON } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Avatar } from "../avatar";
import { VW, VH, SPOTS, TownScene, YouMarker } from "../townart";
import { placeName, story, town, who } from "../names";
import type { StoryLine } from "../names";
import { DECISION_COLOR, Empty, Panel, PollState } from "../ui";
import { PersonCard } from "./Person";
import { useMystery, worthIds } from "../mystery";

const ICONS: Record<string, LucideIcon> = {
  cafe: Coffee, supermarket: ShoppingCart, city_hall: Landmark, library: BookOpen, hospital: Cross, gym: Dumbbell, garage: Wrench, restaurant: Utensils, park: TreePine,
  bank: Landmark, office: Laptop, theatre: Drama, police: ShieldCheck, school: GraduationCap, homes: House,
};
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
function wrap(s: string, w: number, lines: number): string[] {
  const words = s.replace(/\s+/g, " ").trim().split(" ");
  const out: string[] = [];
  let cur = "";
  for (const wd of words) {
    if ((cur + " " + wd).trim().length > w) { out.push(cur); cur = wd; if (out.length === lines) break; } else cur = (cur + " " + wd).trim();
  }
  if (out.length < lines && cur) out.push(cur);
  if (out.join(" ").length < s.trim().length - 2) out[out.length - 1] = clip(out[out.length - 1] + "…", w + 1);
  return out.slice(0, lines);
}

export function phaseOf(hour: number | undefined): { name: string; tint: string; alpha: number; night: boolean; Icon: LucideIcon } {
  const h = hour ?? 12;
  if (h >= 5 && h < 6.5) return { name: "Dawn", tint: "#3a4a8a", alpha: 0.2, night: true, Icon: Sunrise };
  if (h >= 6.5 && h < 9) return { name: "Morning", tint: "#f6b26b", alpha: 0.12, night: false, Icon: Sunrise };
  if (h >= 9 && h < 17) return { name: h < 12 ? "Morning" : "Afternoon", tint: "#ffffff", alpha: 0, night: false, Icon: Sun };
  if (h >= 17 && h < 20) return { name: "Evening", tint: "#e8803a", alpha: 0.16, night: false, Icon: Sunset };
  return { name: "Night", tint: "#1b2658", alpha: 0.4, night: true, Icon: Moon };
}

interface Placed { id: string; x: number; y: number; n: J; s: number }
const COLG = 31, ROWG = 38;

export function Town() {
  const { role, world, npcs, events, seenAt, now, overview, select, selected } = useStore();
  const w = world.data;
  const mst = useMystery(); const worth = worthIds(mst); const guide = mst.guide;
  const [hoverNpc, setHoverNpc] = useState<string | null>(null);
  const [hoverPlace, setHoverPlace] = useState<string | null>(null);
  const [introOpen, setIntroOpen] = useState(false);   // Under the hood: open only from "How it works" (the game has its own intro)
  const closeIntro = () => { setIntroOpen(false); try { localStorage.setItem("simpark-intro", "1"); } catch { /* ignore */ } };
  const nameOf = useMemo(() => new Map((npcs.data ?? []).map((n) => [n.id, n])), [npcs.data]);
  const ph = phaseOf(w?.hour);
  const liveAgents: Record<string, J> | null = overview?.live?.agents ?? null;
  const generating: number | null = overview?.live?.generating ?? null;

  // who stands where
  const { placed, overflow, counts } = useMemo(() => {
    const by = new Map<string, J[]>();
    for (const n of npcs.data ?? []) if (n.active && n.place) (by.get(n.place) ?? by.set(n.place, []).get(n.place)!).push(n);
    const placed = new Map<string, Placed>();
    const overflow: { place: string; x: number; y: number; more: number }[] = [];
    const counts: Record<string, number> = {};
    for (const [pid, listRaw] of by) {
      const sp = SPOTS[pid] ?? { x: 520, y: 700, cols: 5, rows: 2 };
      const list = [...listRaw].sort((a, b) => (a.tier === 0 ? -1 : b.tier === 0 ? 1 : a.id.localeCompare(b.id)));
      counts[pid] = list.length;
      const expanded = hoverPlace === pid;
      const cols = expanded ? sp.cols + 3 : sp.cols;
      const cap = expanded ? list.length : sp.cols * sp.rows;
      const shown = list.length > cap ? cap - 1 : list.length;
      list.slice(0, shown).forEach((n, i) => {
        const r = Math.floor(i / cols), c = i % cols;
        const inRow = Math.min(cols, (list.length > cap ? shown + 1 : list.length) - r * cols);
        placed.set(n.id, { id: n.id, n, s: n.tier === 0 ? 1.2 : 1, x: sp.x + (c - (inRow - 1) / 2) * COLG, y: sp.y + r * ROWG });
      });
      if (list.length > cap) {
        const i = shown, r = Math.floor(i / cols), c = i % cols;
        const inRow = Math.min(cols, shown + 1 - r * cols);
        overflow.push({ place: pid, more: list.length - shown, x: sp.x + (c - (inRow - 1) / 2) * COLG, y: sp.y + r * ROWG });
      }
    }
    return { placed, overflow, counts };
  }, [npcs.data, hoverPlace]);

  // remember recent moves so avatars bob while they walk
  const lastPlace = useRef(new Map<string, { place: string; at: number }>());
  for (const n of npcs.data ?? []) {
    const p = lastPlace.current.get(n.id);
    if (!p) lastPlace.current.set(n.id, { place: n.place, at: 0 });
    else if (p.place !== n.place) lastPlace.current.set(n.id, { place: n.place, at: Date.now() });
  }

  // live conversations and bubbles
  const { bubbles, arcs, visitors, blocks } = useMemo(() => {
    const labelBoxes = Object.values(SPOTS).map((s) => ({ x: s.lx - 62, y: s.ly - 13, w: 124, h: 26 }));
    const bubbles: { key: number; x: number; y: number; who: string; lines: string[]; bx: number; by: number; bh: number; age: number }[] = [];
    const arcs: { key: number; a: Placed; b: Placed; age: number }[] = [];
    const visitors: { key: number; x: number; y: number; name: string }[] = [];
    const blocks: { key: number; x: number; y: number }[] = [];
    const hit = (r1: { x: number; y: number; w: number; h: number }, r2: { x: number; y: number; w: number; h: number }) => r1.x < r2.x + r2.w && r1.x + r1.w > r2.x && r1.y < r2.y + r2.h && r1.y + r1.h > r2.y;
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      const seen = seenAt.get(e.id);
      if (!seen) continue;
      const age = now - seen;
      if (e.kind === "say" && age < 13000) {
        const p = placed.get(e.npc);
        if (!p) continue;
        const t = e.target && e.target !== "all" ? placed.get(e.target) : undefined;
        if (t && arcs.length < 5 && age < 9000) arcs.push({ key: e.id, a: p, b: t, age });
        if (bubbles.length < 3) {
          const lines = wrap(e.text, 30, 2), bh = 15 * lines.length + 22, bw = 196;
          const cands = [{ by: p.y - 56 - bh }, { by: p.y + 8 }];
          for (const c of cands) {
            const bx = Math.max(4, Math.min(VW - bw - 4, p.x - bw / 2));
            const by = Math.max(4, Math.min(VH - bh - 4, c.by));
            const r = { x: bx, y: by, w: bw, h: bh };
            if (boxes.some((b) => hit(b, r)) || labelBoxes.some((b) => hit(b, r))) continue;
            boxes.push(r);
            bubbles.push({ key: e.id, x: p.x, y: p.y, who: (nameOf.get(e.npc)?.name ?? e.npc).split(" ")[0], lines, bx, by, bh, age });
            break;
          }
        }
      } else if (e.kind === "visitor" && age < 28000 && /arrives/.test(e.text ?? "")) {
        const sp = SPOTS[e.place];
        if (sp) visitors.push({ key: e.id, x: sp.x + (sp.cols * COLG) / 2 + 26, y: sp.y + 4, name: String(e.text).split(" ")[0] });
      } else if (e.kind === "guard" && age < 9000 && /^BLOCKED/.test(e.text ?? "")) {
        const p = placed.get(e.npc);
        if (p) blocks.push({ key: e.id, x: p.x, y: p.y });
      }
    }
    return { bubbles, arcs, visitors, blocks };
  }, [events, seenAt, now, placed, nameOf]);

  const awake = w?.n_active ?? 0;
  const hov = hoverNpc ? placed.get(hoverNpc) : undefined;
  const hcard = hov && !hoverPlace ? (() => {
    const nm = hov.n.name as string, bw = Math.max(230, nm.length * 8 + 24);
    return { bw, bx: Math.max(4, Math.min(VW - bw - 4, hov.x - bw / 2)), by: Math.max(4, hov.y - 118), bh: 50 };
  })() : null;
  const shownBubbles = hcard ? bubbles.filter((b) => !(b.bx < hcard.bx + hcard.bw + 6 && b.bx + 196 > hcard.bx - 6 && b.by < hcard.by + hcard.bh + 6 && b.by + b.bh > hcard.by - 6)) : bubbles;

  return (
    <div className="town">
      <div className="town-main">
        <div className="banner" role="status">
          <ph.Icon size={20} strokeWidth={1.75} aria-hidden="true" />
          <div className="banner-clock"><b className="num">{w ? clockStr(w.hour) : "--:--"}</b><span className="muted small">Day {w?.day ?? "-"}, {ph.name.toLowerCase()}</span></div>
          <div className="banner-story"><span className="muted small">Today's story</span><span className="banner-t">{w?.event_banner || "A quiet day so far."}</span></div>
          <div className="banner-live num"><b>{awake} awake</b><span className="muted small">{generating != null ? `${generating} talking to the GPU right now` : "all on one AMD GPU"}</span></div>
        </div>
        <Panel pad={false} className="map-panel">
          <PollState p={world} what="the town" lines={8} />
          {w && (
            <>
              <svg className={`map ${ph.night ? "night" : ""}`} viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={`Map of ${town.name} with ${placed.size} townsfolk`} onMouseLeave={() => { setHoverNpc(null); }}>
                <TownScene />
                <rect className="tint" x="-800" y="-400" width="2800" height="1600" fill={ph.tint} opacity={ph.alpha} pointerEvents="none" />
                {/* place labels */}
                {Object.entries(SPOTS).filter(([id]) => (w.places ?? []).some((p: J) => p.id === id)).map(([id, s]) => {
                  const Icon = ICONS[id] ?? House;
                  const name = placeName(id), n = counts[id] ?? 0;
                  const text = n ? `${name} ${n}` : name;
                  const width = 34 + text.length * 6.6;
                  return (
                    <g key={id} className="plabel" transform={`translate(${s.lx - width / 2} ${s.ly - 13})`} pointerEvents="none">
                      <rect width={width} height="26" rx="13" />
                      <Icon x={8} y={5} size={16} strokeWidth={1.75} />
                      <text x={29} y={17.5}>{name}{n ? <tspan className="cnt"> {n}</tspan> : null}</text>
                    </g>
                  );
                })}
                <YouMarker />
                {/* conversation arcs */}
                {arcs.map((a) => {
                  const x1 = a.a.x, y1 = a.a.y - 30, x2 = a.b.x, y2 = a.b.y - 30;
                  const cy = Math.min(y1, y2) - 34 - Math.abs(x1 - x2) * 0.12;
                  return <path key={a.key} className="arc" d={`M${x1} ${y1} Q${(x1 + x2) / 2} ${cy} ${x2} ${y2}`} />;
                })}
                {/* visitors */}
                {visitors.map((v) => (
                  <g key={v.key} className="npc" style={{ transform: `translate(${v.x}px,${v.y}px) scale(.9)` }}>
                    <Avatar id={v.name} role="visitor" visitor />
                    <g className="vtag" transform="translate(0 12) scale(1.1)"><rect x="-20" y="0" width="40" height="13" rx="6.5" /><text x="0" y="9.5" textAnchor="middle">{v.name}</text></g>
                  </g>
                ))}
                {/* people */}
                {[...placed.values()].sort((a, b) => a.y - b.y).map(({ id, x, y, n, s }) => {
                  const live = liveAgents?.[id];
                  const moved = Date.now() - (lastPlace.current.get(id)?.at ?? 0) < 1800 || String(n.activity).startsWith("walking");
                  const dec = live?.decision as string | undefined;
                  const col = dec ? DECISION_COLOR[dec] ?? "var(--series-1)" : "var(--series-1)";
                  const thinkingNoLive = !liveAgents && n.activity === "thinking";
                  return (
                    <g key={id} className={`npc ${moved ? "walk" : ""} ${hoverNpc === id ? "hov" : ""} ${selected === id ? "sel" : ""}`} style={{ transform: `translate(${x}px,${y}px)` }}
                      onMouseEnter={() => setHoverNpc(id)} onClick={() => select(id)} tabIndex={0} role="button" aria-label={`${n.name}, ${n.role}. Click to open`}
                      onKeyDown={(e) => { if (e.key === "Enter") select(id); }} onFocus={() => setHoverNpc(id)}>
                      <g className="npc-in" transform={`scale(${s})`}>
                        {live && <ellipse className="live-ring" cx="0" cy="-17" rx="17" ry="26" style={{ stroke: col }} />}
                        <Avatar id={id} role={n.role} director={n.tier === 0} />
                      </g>
                      {guide === id && <circle className="guide-ring" cy="-18" r="30" />}
                      {live && <g className="typing" transform="translate(0 -50)"><rect x="-13" y="-7" width="26" height="13" rx="6.5" style={{ fill: col }} /><circle cx="-6" cy="0" r="2" /><circle cx="0" cy="0" r="2" /><circle cx="6" cy="0" r="2" /></g>}
                      {thinkingNoLive && <g className="typing soft" transform="translate(0 -48)"><circle cx="-5" cy="0" r="1.8" /><circle cx="0" cy="0" r="1.8" /><circle cx="5" cy="0" r="1.8" /></g>}
                      {worth.has(id) && <path d="M0 -52 L8 -44 L0 -36 L-8 -44 Z" fill="#ff5ac8" stroke="#fff" strokeWidth="1.5"><title>Worth asking about the case</title></path>}
                      {n.task && <g transform="translate(11 -8)"><circle r="7" className="taskb" /><Wrench x={-4.5} y={-4.5} size={9} strokeWidth={2} color="#fff" /></g>}
                    </g>
                  );
                })}
                {overflow.map((o) => (
                  <g key={o.place} className="more" transform={`translate(${o.x} ${o.y - 14})`} onMouseEnter={() => setHoverPlace(o.place)} tabIndex={0} onFocus={() => setHoverPlace(o.place)}>
                    <circle r="15" /><text y="4.5" textAnchor="middle">+{o.more}</text><title>{`${o.more} more at the ${placeName(o.place).toLowerCase()}. Hover to show everyone`}</title>
                  </g>
                ))}
                {hoverPlace && SPOTS[hoverPlace] && (
                  <rect className="expand-bg" x={SPOTS[hoverPlace].x - 190} y={SPOTS[hoverPlace].y - 58} width="380" height={Math.ceil((counts[hoverPlace] ?? 1) / (SPOTS[hoverPlace].cols + 3)) * ROWG + 70} rx="16" pointerEvents="all" onMouseLeave={() => setHoverPlace(null)} />
                )}
                {hoverPlace && [...placed.values()].filter((p) => p.n.place === hoverPlace).map(({ id, x, y, n }) => (
                  <g key={"x" + id} className="npc" style={{ transform: `translate(${x}px,${y}px)` }} onMouseEnter={() => setHoverNpc(id)} onClick={() => select(id)}>
                    <g transform="scale(.9)"><Avatar id={id} role={n.role} director={n.tier === 0} /></g>
                  </g>
                ))}
                {/* guard blocks */}
                {blocks.map((b) => <g key={b.key} className="block" transform={`translate(${b.x} ${b.y - 52})`} pointerEvents="none"><circle r="11" /><Shield x={-7} y={-7} size={14} strokeWidth={2} color="#fff" /></g>)}
                {/* bubbles */}
                {shownBubbles.map((b) => (
                  <g key={b.key} className="bubble" pointerEvents="none">
                    <rect x={b.bx} y={b.by} width="196" height={b.bh} rx="10" />
                    <text x={b.bx + 10} y={b.by + 15} className="b-who">{b.who}</text>
                    {b.lines.map((l, i) => <text key={i} x={b.bx + 10} y={b.by + 30 + i * 15}>{l}</text>)}
                    <path d={b.by < b.y ? `M${Math.max(b.bx + 14, Math.min(b.bx + 182, b.x)) - 6} ${b.by + b.bh} l6 8 l6 -8 Z` : `M${Math.max(b.bx + 14, Math.min(b.bx + 182, b.x)) - 6} ${b.by} l6 -8 l6 8 Z`} className="b-tail" />
                  </g>
                ))}
                {/* hover card */}
                {hov && hcard && (() => {
                  const nm = hov.n.name as string, doing = hov.n.task ? `Working on a ${hov.n.task.skill} task` : liveAgents?.[hov.id] ? "Talking to the GPU right now" : hov.n.activity === "thinking" ? "Between steps" : "Resting between turns";
                  const { bw, bx, by } = hcard;
                  return (
                    <g className="hcard" pointerEvents="none">
                      <rect x={bx} y={by} width={bw} height="50" rx="10" />
                      <text x={bx + 10} y={by + 18} className="h1">{nm}</text>
                      <text x={bx + 10} y={by + 32}>{hov.n.role}, {placeName(hov.n.place).toLowerCase()}</text>
                      <text x={bx + 10} y={by + 45} className="h3">{doing}. Click to talk</text>
                    </g>
                  );
                })()}
              </svg>
              <div className="map-hint small"><CircleHelp size={14} strokeWidth={1.75} aria-hidden="true" /> {role === "owner" ? "Click a person to see their mind and talk to them" : "Click a person to read about them and talk to them"}</div>
              <Button className="map-help" variant="secondary" size="sm" onClick={() => setIntroOpen(true)}><CircleHelp size={14} strokeWidth={1.75} aria-hidden="true" /> How it works</Button>
              {introOpen && <Intro onClose={closeIntro} awake={awake} />}
            </>
          )}
        </Panel>
        <Legend />
      </div>
      <div className="town-side">
        {role === "owner" && <ControlPanel />}
        {selected ? (
          <Panel className="side-person" pad={false}><PersonCard id={selected} docked onClose={() => select(null)} /></Panel>
        ) : (
          <StoryFeed nameOf={nameOf} />
        )}
      </div>
    </div>
  );
}

function Intro({ onClose, awake }: { onClose: () => void; awake: number }) {
  return (
    <div className="intro" role="dialog" aria-label="Welcome to the town">
      <div className="intro-card">
        <button className="intro-x" onClick={onClose} aria-label="Close"><X size={18} strokeWidth={1.75} /></button>
        <h2>Welcome to {town.name}</h2>
        <p>This small town is home to <b>{awake || 16} AI townsfolk</b>. Each one is a separate agent with its own memory, its own job and its own day. They all think on <b>one AMD GPU</b>.</p>
        <ol>
          <li><b>Watch.</b> A ring with typing dots means that person is generating a reply on the GPU right now. Speech bubbles and dashed lines show who is talking to whom.</li>
          <li><b>Click anyone.</b> See what they see and think, the tools they use, and send them a message. A guard model checks every visitor message first.</li>
          <li><b>The director.</b> The crowned figure is a story agent. It reads the town every hour and adds events or nudges people so the story keeps moving.</li>
        </ol>
        <Button onClick={onClose}>Start exploring</Button>
      </div>
    </div>
  );
}

function MiniAv({ children, w = 44 }: { children: React.ReactNode; w?: number }) {
  return <svg width={w} height="46" viewBox="-22 -50 44 54" aria-hidden="true">{children}</svg>;
}
function Legend() {
  return (
    <div className="legend-row small">
      <span><MiniAv><g className="npc-in"><ellipse className="live-ring static" cx="0" cy="-17" rx="17" ry="26" style={{ stroke: "var(--series-1)" }} /><Avatar id="lg1" role="baker" /></g></MiniAv><b>Live</b> generating on the GPU now</span>
      <span><MiniAv><Avatar id="lg2" role="fisher" /><g className="typing soft" transform="translate(0 -46)"><circle cx="-5" r="1.8" /><circle r="1.8" /><circle cx="5" r="1.8" /></g></MiniAv><b>Waiting</b> for the model</span>
      <span><MiniAv><Avatar id="lg3" role="smith" /><g transform="translate(13 -8)"><circle r="7" className="taskb" /><Wrench x={-4.5} y={-4.5} size={9} strokeWidth={2} color="#fff" /></g></MiniAv><b>Working</b> on a task</span>
      <span><MiniAv><Avatar id="lg4" role="mayor" /></MiniAv><b>Idle</b> between turns</span>
      <span><MiniAv><Avatar id="director" role="director" director /></MiniAv><b>Director</b> story agent</span>
      <span><MiniAv><Avatar id="vis" role="visitor" visitor /></MiniAv><b>Visitor</b> screened by the guard</span>
      <span className="muted">Clothes hint at the job</span>
    </div>
  );
}

const KIND_ICON: Record<string, string> = { talk: "say", move: "move", director: "dir", guard: "guard", visitor: "vis", trade: "trade", work: "work" };
export function StoryFeed({ nameOf }: { nameOf: Map<string, J> }) {
  const { events, select } = useStore();
  const lines = useMemo(() => {
    const seen = new Set<string>();
    const out: StoryLine[] = [];
    for (const e of events.slice(-260)) { const l = story(e, nameOf, seen); if (l) out.push(l); }
    return out.slice(-40).reverse();
  }, [events, nameOf]);
  return (
    <Panel title="What's happening now" sub="The town in plain words, newest first" className="feed-panel" pad={false}>
      {lines.length === 0 ? <Empty>Waiting for the town to wake up.</Empty> : (
        <ul className="feed">
          {lines.map((l) => (
            <li key={l.id} className={`feed-i sk-${KIND_ICON[l.kind]} ${l.tone ?? ""}`} onClick={() => l.npc && nameOf.has(l.npc) && select(l.npc)}>
              <b className="story-h">{l.head}</b>
              {l.quote && <p>{l.kind === "talk" || l.kind === "director" || l.kind === "visitor" ? `“${l.quote}”` : l.quote}</p>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function ControlPanel() {
  const { world, refreshWorld } = useStore();
  const w = world.data;
  const [n, setN] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ctl = async (body: J) => {
    setBusy(true); setErr(null);
    try { await postJSON(`${W}/api/control`, body); refreshWorld(); } catch (e) { setErr(`Control failed (${(e as Error).message})`); }
    setBusy(false);
  };
  useEffect(() => { if (n != null && w && n === w.n_active) setN(null); }, [w, n]);
  return (
    <Panel title="Town controls" sub="How many townsfolk are awake"
      right={<Button size="sm" variant="secondary" disabled={!w || busy} onClick={() => ctl({ paused: !w?.paused })} aria-label={w?.paused ? "Resume the town clock" : "Pause the town clock"}>
        {w?.paused ? <><Play size={14} strokeWidth={1.75} aria-hidden="true" /> Resume</> : <><Pause size={14} strokeWidth={1.75} aria-hidden="true" /> Pause</>}
      </Button>}>
      <Slider label="Awake townsfolk" min={0} max={32} step={1} marks={[{ value: 8 }, { value: 16, label: "16" }, { value: 24 }, { value: 32, label: "32" }]}
        value={n ?? w?.n_active ?? 16} onValueChange={setN} onValueCommit={(v) => { ctl({ n_active: v }); }} disabled={!w} />
      {err && <p className="small err-t" role="alert">{err}</p>}
    </Panel>
  );
}
export { who };
