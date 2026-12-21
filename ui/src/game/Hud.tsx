/** In-game HUD: clock + time to sunset, 5 key slots, objective with a direction arrow and "Show me", minimap (opens the big map), guided first key, tips, key moment, toasts. */
import { useEffect, useRef, useState } from "react";
import { BookOpen, Pause, X } from "lucide-react";
import { PLACE_NAMES, placeName } from "../names";
import type { J } from "../api";
import { L } from "../walk/Labels";
import { reducedMotion } from "../walk/quality";
import { CH, EV, on } from "./bus";
import { anchor, boat, bounds, coast, focusOn, roads } from "./island";
import { useCopy } from "./copy";
import { useGame } from "./state";
import { Btn, KeyIcon, Modal } from "./ui/kit";
import { clueKeyN, useClues } from "./clues";
import { CLUE_SPOTS } from "../walk/island/clues";
import { hasInspect } from "../walk/island/inspect";
import { earnedCount } from "./keys";
import "./hud.css";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** the key the player should work on now: server state "current" (or in_progress), else the lowest not yet earned */
export function currentKey(game: J | null): J | null {
  const keys: J[] = game?.keys ?? [];
  return keys.find((k) => k.status === "current") ?? keys.find((k) => k.status === "in_progress") ?? keys.find((k) => k.status !== "earned") ?? null;
}
/** which place the current objective points at */
export function objectivePlace(game: J | null): string | null {
  if (!game) return null;
  if (game.objective_place) return String(game.objective_place);
  if (earnedCount(game) >= 5) return game.boat?.place ?? game.projector?.place ?? "theatre";
  const ck = currentKey(game);
  if (ck?.place) return ck.place;
  const text = fold(String(game.objective ?? ""));
  if (/\bboat\b/.test(text)) return game.boat?.place ?? "theatre";
  const names = Object.entries(PLACE_NAMES).sort((a, b) => b[1].length - a[1].length);
  for (const [id, n] of names) if (n.length > 3 && text.includes(fold(n))) return id;
  return null;
}
export const noKeyYet = (game: J | null) => !!game && !(game.keys ?? []).some((k: J) => k.status === "earned" || k.status === "in_progress");

/* ---------- top: clock + time to sunset, keys, pause ---------- */
function Dial({ frac }: { frac: number }) {
  const r = 19, c = 2 * Math.PI * r;
  return (
    <svg className="g-dial" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#3aa9e0" />
      <circle cx="24" cy="24" r={r} fill="none" stroke="rgba(0,0,0,.3)" strokeWidth="4" />
      <circle cx="24" cy="24" r={r} fill="none" stroke="#ffd451" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 24 24)" />
      <g><circle cx="24" cy="24" r="6" fill="#fff3a0" />{Array.from({ length: 8 }, (_, i) => <line key={i} x1="24" y1="12.5" x2="24" y2="15" stroke="#fff3a0" strokeWidth="2.2" strokeLinecap="round" transform={`rotate(${i * 45} 24 24)`} />)}</g>
    </svg>
  );
}

const KSTATE: Record<string, string> = {  earned: "Earned", in_progress: "You are working on it", current: "Your next key", locked: "Not yet. Finish the keys before it first." };

export function TopBar() {
  const { game, clock, openPause, openNotebook, name, warned } = useGame();
  const c = clock();
  const keys: J[] = game?.keys?.length ? game.keys : Array.from({ length: 5 }, (_, n) => ({ id: String(n), n: n + 1, name: "A key", place_name: "", status: n === 0 ? "current" : "locked" }));
  const frac = Math.min(1, Math.max(0, (c.hour - 6) / 12));
  const earned = earnedCount(game);
  const soon = warned || c.hour >= 16;
  return (
    <>
      <div className={`g-hud-l g-panel${soon ? " soon" : ""}`} role="region" aria-label="Time of day">
        <Dial frac={frac} />
        <div><span className="g-label">Day {game?.day ?? (game?.resets ?? 0) + 1} · {name}</span><b className={`g-clock g-display${soon ? " low" : ""}`} aria-label={`Time ${c.text}`}>{c.text}</b></div>
        <span className={`g-left${soon ? " hot" : ""}`} title="Time until sunset">{mmss(c.remaining)} left</span>
      </div>
      <div className="g-hud-keys g-panel" role="list" aria-label={`Keys, ${earned} of 5 earned`}>
        {keys.map((k) => (
          <span className="g-slotw" role="listitem" key={k.id}>
            <button className={`g-slot ${k.status}`} aria-label={`Key ${k.n}: ${k.name}${k.place_name ? `, ${k.place_name}` : ""}, ${String(k.status).replace("_", " ")}`}>
              <KeyIcon state={k.status === "current" ? "in_progress" : k.status} size="2.4rem" />
              <span className="g-slotn">{k.n}</span>
            </button>
            <span className="g-slottip" role="tooltip">
              <b>{k.status === "locked" ? `Key ${k.n}` : k.name}</b>
              {k.status !== "locked" && k.place_name && <span>{k.holder_name ? `${k.holder_name}, ` : ""}{k.place_name}</span>}
              <em>{KSTATE[k.status] ?? ""}</em>
            </span>
          </span>
        ))}
        <span className="g-count g-display">{earned}<small>/5</small></span>
      </div>
      <Btn className="g-hud-nb g-iconbtn" variant="ghost" onClick={openNotebook} aria-label="Your notebook (N)" title="Your notebook (N)"><BookOpen size={18} strokeWidth={2.5} aria-hidden="true" /></Btn>
      <Btn className="g-hud-pause g-iconbtn" variant="ghost" onClick={openPause} aria-label="Pause menu (Esc)" title="Pause (Esc)"><Pause size={18} strokeWidth={2.5} aria-hidden="true" /></Btn>
    </>
  );
}

/* ---------- objective ---------- */
export function Objective() {
  const { game } = useGame();
  const target = objectivePlace(game);
  const ck = currentKey(game);
  const arrow = useRef<SVGSVGElement>(null), dist = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!target) return;
    let raf = 0, last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 100) return; last = t;
      const a = target === "boat" ? boat() : anchor(target); if (!a) return;
      const dx = a.x - L.player.x, dz = a.z - L.player.z;
      const ang = Math.atan2(dx, dz) - L.player.yaw;
      if (arrow.current) arrow.current.style.transform = `rotate(${(Math.atan2(Math.sin(ang), Math.cos(ang)) * 180) / Math.PI}deg)`;
      if (dist.current) { const d = Math.hypot(dx, dz); dist.current.textContent = d < 8 ? "here" : `${Math.round(d / 5) * 5} m`; }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  const text: string | undefined = game?.objective;
  if (!text) return null;
  const show = () => {
    const p = ck?.holder ? L.npc.get(ck.holder) : null;
    const a = p ?? (target === "boat" || target === "theatre" ? boat() : target ? anchor(target) : null);
    if (a) focusOn(a.x, a.z, 2600);
  };
  return (
    <div className="g-obj g-panel" role="status">
      <span className="g-label">Objective</span>
      <p>{text}</p>
      <Btn size="sm" variant="ghost" onClick={show} title="Look at where to go">Show me</Btn>
      {target && <span className="g-dir" title={`Towards ${placeName(target)}`}><svg ref={arrow} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 19 20l-7-4-7 4Z" fill="#ffc938" stroke="#6b4600" strokeWidth="1.6" strokeLinejoin="round" /></svg><span ref={dist} /></span>}
    </div>
  );
}

/* ---------- map (minimap and the big map share this drawing) ---------- */
function MapCanvas({ size, big, label }: { size: number; big?: boolean; label?: boolean }) {
  const { game } = useGame();
  const clues = useClues();
  const ref = useRef<HTMLCanvasElement>(null);
  const { seenClues } = useGame();
  const live = useRef({ game, target: objectivePlace(game), clues, seen: seenClues });
  live.current = { game, target: objectivePlace(game), clues, seen: seenClues };
  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext("2d")!;
    const SZ = size, dpr = Math.min(2, window.devicePixelRatio || 1), k = big ? SZ / 208 : 1;
    cv.width = SZ * dpr; cv.height = SZ * dpr;
    let raf = 0, last = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 66) return; last = t;
      const b = bounds(), sc = (SZ - 26 * k) / (b.r * 2 * 1.04);
      const S = (x: number, z: number): [number, number] => [SZ / 2 + (x - b.cx) * sc, SZ / 2 + (z - b.cz) * sc];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, SZ, SZ);
      const sea = ctx.createLinearGradient(0, 0, 0, SZ); sea.addColorStop(0, "#2b9ccf"); sea.addColorStop(1, "#1a6fa3");
      ctx.fillStyle = sea; ctx.fillRect(0, 0, SZ, SZ);
      const land = coast();
      if (land.length) {
        ctx.beginPath(); land.forEach(([x, z], i) => { const [sx, sy] = S(x, z); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.closePath();
        ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 9 * k; ctx.stroke();
        ctx.strokeStyle = "#e8d49c"; ctx.lineWidth = 5 * k; ctx.stroke();
        ctx.fillStyle = "#6aa95f"; ctx.fill();
      }
      ctx.lineCap = "round"; ctx.strokeStyle = "#f6ecc8"; ctx.lineWidth = Math.max(2, 3.2 * sc * 1.2);
      for (const [x1, z1, x2, z2] of roads()) { const [a, c] = S(x1, z1), [d, e] = S(x2, z2); ctx.beginPath(); ctx.moveTo(a, c); ctx.lineTo(d, e); ctx.stroke(); }
      const { game: g, target, clues: cl } = live.current;
            const holders = new Map<string, string>(); for (const kk of (g?.keys ?? []) as J[]) holders.set(kk.place, kk.status);
      const ids = [...new Set([...holders.keys(), ...(target ? [target] : [])])];
      ctx.font = `800 ${Math.round(11 * k)}px Nunito Variable, system-ui, sans-serif`; ctx.textAlign = "center";
      for (const id of ids) {
        const a = id === "theatre" ? boat() : anchor(id); if (!a) continue;
        const [sx, sy] = S(a.x, a.z), st = holders.get(id), R = 6 * k;
        if (st === "earned") { ctx.fillStyle = "#52d68a"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, R * .92, 0, 7); ctx.fill(); ctx.stroke(); }
        else if (st) { ctx.fillStyle = st === "locked" ? "#9bb0b6" : st === "in_progress" ? "#fff0a8" : "#ffc938"; ctx.strokeStyle = "#5a3b00"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, R, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#5a3b00"; ctx.beginPath(); ctx.arc(sx, sy, R * .32, 0, 7); ctx.fill(); }
      }
      // clue pins: every clue of this player's island (real and decoy alike, whatever the current key): "!" not read yet, a tick once read
      // small pins, nudged apart where several clues sit close together so each stays visible
      const pins: { x: number; y: number; read: boolean }[] = [];
      {
        for (const c of cl) {
          const sp = CLUE_SPOTS.find((q) => q.id === c.id), an = anchor(c.place);   // the spot the object registered, else its data position
          const pos = sp ? { x: sp.x, z: sp.z } : c.at ? { x: c.at[0], z: c.at[1] } : an ? { x: an.x + (c.offset?.[0] ?? 0), z: an.z + (c.offset?.[1] ?? 0) } : null;
          if (!pos) continue;
          const [sx, sy] = S(pos.x, pos.z); pins.push({ x: sx, y: sy, read: live.current.seen.includes(c.id) });
        }
        const rr = (big ? 4.6 : 3.6) * (big ? k / 1.6 : 1), minD = rr * 2 + 1.5;
        for (let it = 0; it < 8; it++) for (let a = 0; a < pins.length; a++) for (let b = a + 1; b < pins.length; b++) {
          const P = pins[a], Q = pins[b], dx = Q.x - P.x, dy = Q.y - P.y, d = Math.hypot(dx, dy) || 0.01;
          if (d < minD) { const m = (minD - d) / 2, ux = dx / d, uy = dy / d; P.x -= ux * m; P.y -= uy * m; Q.x += ux * m; Q.y += uy * m; }
        }
        const f0 = ctx.font; ctx.font = `800 ${Math.round(rr * 1.5)}px Nunito, sans-serif`;
        for (const p of pins) {
          ctx.lineWidth = 1.5;
          if (p.read) { ctx.fillStyle = "#8fd9a8"; ctx.strokeStyle = "#0e3b22"; ctx.beginPath(); ctx.arc(p.x, p.y, rr * 0.85, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#0e3b22"; ctx.fillText("✓", p.x, p.y + rr * 0.5); }
          else { ctx.fillStyle = "#34d6c0"; ctx.strokeStyle = "#04312b"; ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#04312b"; ctx.fillText("!", p.x, p.y + rr * 0.52); }
        }
        ctx.font = f0;
      }
      { const bt = boat(), [sx, sy] = S(bt.x, bt.z); ctx.save(); ctx.translate(sx, sy); ctx.scale(k, k); ctx.fillStyle = "#fff3d4"; ctx.strokeStyle = "#08202b"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-7, -1); ctx.lineTo(7, -1); ctx.lineTo(4, 5); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(0, -9); ctx.lineTo(5, -3); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
      if (target) {
        const a = target === "theatre" ? boat() : anchor(target);
        if (a) {
          const [sx, sy] = S(a.x, a.z), p = reducedMotion ? 0.5 : (t / 1100) % 1;
          ctx.save(); ctx.translate(sx, sy); ctx.scale(k, k);
          ctx.strokeStyle = `rgba(255,201,56,${1 - p})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 8 + p * 14, 0, 7); ctx.stroke();
          ctx.strokeStyle = "#ffc938"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 9, 0, 7); ctx.stroke();
          ctx.fillStyle = "#ff7452"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(6, -19); ctx.arc(0, -22, 7, 0.4, Math.PI - 0.4, true); ctx.lineTo(0, -6); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, -22, 2.4, 0, 7); ctx.fill(); ctx.restore();
        }
      }
      if (label) {
        // each place name sits in a small pill right next to its own pin: try right, left, below, above (then a step further out with a
        // leader line), and keep the spot that covers the fewest other names, pins, the target marker, the boat and clue pins
        type R4 = [number, number, number, number];
        const fs = Math.round(Math.min(16, Math.max(12, 5 + 3.6 * k))), padX = 7, h = fs + 8, R = 6 * k, gap = 5;
        ctx.font = `800 ${fs}px Nunito Variable, Nunito, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const ov = (p: R4, q: R4) => Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));
        const box = (x: number, y: number, r: number): R4 => [x - r, y - r, x + r, y + r];
        const places = [...new Set([...holders.keys(), "theatre"])].map((id) => { const a = id === "theatre" ? boat() : anchor(id); return a ? { id, p: S(a.x, a.z) } : null; }).filter(Boolean) as { id: string; p: [number, number] }[];
        const hard: R4[] = places.map(({ p }) => box(p[0], p[1], R + 2));
        { const bt = boat(), [bx, by] = S(bt.x, bt.z); hard.push([bx - 8 * k, by - 10 * k, bx + 8 * k, by + 6 * k]); }
        if (target) { const ta = target === "theatre" ? boat() : anchor(target); if (ta) { const [tx, ty] = S(ta.x, ta.z); hard.push([tx - 10 * k, ty - 30 * k, tx + 10 * k, ty + 10 * k]); } }
        const soft: R4[] = pins.map((q) => box(q.x, q.y, 5));
        const taken: R4[] = [];
        for (const { id, p: [sx, sy] } of places) {
          const t = placeName(id), w = ctx.measureText(t).width + padX * 2, isT = id === target;
          const near = R + gap, far = R + gap + 22 * Math.min(k, 2);
          const cands: [number, number, boolean][] = [];
          for (const [d, lead] of [[near, false], [far, true]] as [number, boolean][])
            cands.push([sx + d + w / 2, sy, lead], [sx - d - w / 2, sy, lead], [sx, sy + d + h / 2, lead], [sx, sy - d - h / 2 - (isT ? 24 * k : 0), lead]);
          let best = cands[0], bc = Infinity;
          cands.forEach((c, i) => {
            let [cx, cy] = c; cx = Math.min(Math.max(cx, w / 2 + 4), SZ - w / 2 - 4); cy = Math.min(Math.max(cy, h / 2 + 4), SZ - h / 2 - 4);
            const r: R4 = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
            let cost = i * 2 + (c[2] ? 60 : 0);
            for (const q of taken) cost += ov(r, q) * 50;
            for (const q of hard) cost += ov(r, q) * 8;
            for (const q of soft) cost += ov(r, q) * 0.08;
            if (cost < bc) { bc = cost; best = [cx, cy, c[2]]; }
          });
          const [cx, cy, lead] = best, r: R4 = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
          taken.push(r);
          if (lead) { const ex = Math.min(Math.max(sx, r[0]), r[2]), ey = Math.min(Math.max(sy, r[1]), r[3]); ctx.strokeStyle = "rgba(8,32,43,.85)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke(); }
          ctx.fillStyle = isT ? "rgba(90,59,0,.92)" : "rgba(8,32,43,.86)"; ctx.strokeStyle = isT ? "#ffc938" : "rgba(255,255,255,.55)"; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.roundRect(r[0], r[1], w, h, h / 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = isT ? "#ffe9a8" : "#fff"; ctx.fillText(t, cx, cy + 1);
        }
        ctx.textBaseline = "alphabetic";
      }
      { const [sx, sy] = S(L.player.x, L.player.z), ang = Math.atan2(Math.cos(L.player.yaw), Math.sin(L.player.yaw));
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang); ctx.scale(k, k); ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#0a3b52"; ctx.lineWidth = 2.2; ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, 6.5); ctx.lineTo(-3, 0); ctx.lineTo(-6, -6.5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.strokeStyle = "rgba(0,40,60,.7)"; ctx.lineWidth = 3;
      ctx.strokeText("N", SZ - 14 * k, 17 * k); ctx.fillText("N", SZ - 14 * k, 17 * k);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size, big, label]);
  return <canvas ref={ref} style={{ width: size, height: size }} role="img" aria-label="Map of the island. The white arrow is you, the gold ring is where to go next, the teal ! is a clue not read yet and the green tick one you read." />;
}

export function Minimap() {
  const { setOverlay } = useGame();
  return (
    <button className="g-minimap" onClick={() => setOverlay("map")} aria-label="Open the big map (M)" title="Open the map (M)">
      <MapCanvas size={208} />
      <span className="g-mm-hint"><kbd className="g-kbd">M</kbd> map</span>
    </button>
  );
}

export function MapOverlay() {
  const { overlay, setOverlay } = useGame();
  const [sz, setSz] = useState(() => Math.floor(Math.min(innerWidth * 0.8, innerHeight * 0.8 - 90)));
  useEffect(() => { const h = () => setSz(Math.floor(Math.min(innerWidth * 0.8, innerHeight * 0.8 - 90))); addEventListener("resize", h); return () => removeEventListener("resize", h); }, []);
  if (overlay !== "map") return null;
  return (
    <Modal label="Map" title="Island map" className="g-bigmap" onClose={() => setOverlay(null)} wide>
      <div className="g-bigmap-in">
        <MapCanvas size={sz} big label />
        <ul className="g-legend-list">
          <li><i className="y" />Key holder</li><li><i className="g" />Key earned</li><li><i className="t">!</i>Clue (not read yet)</li><li><i className="r">✓</i>Clue (read)</li><li><i className="w" />You</li>
        </ul>
      </div>
      <div className="g-actions"><Btn onClick={() => setOverlay(null)}>Close (M)</Btn></div>
    </Modal>
  );
}

/* ---------- guided first key (manual: every text waits for the player's Next) ---------- */
/** Enter anywhere outside a text field or button runs `fn` while `on` (S is a walking key in the game, so only Enter here) */
function useEnter(on: boolean, fn: () => void) {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => {
    if (!on) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.repeat || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable || t.tagName === "BUTTON")) return;
      e.preventDefault(); ref.current();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [on]);
}

export function Guide() {
  const { game, guide, seenClues } = useGame();
  const [, tick] = useState(0);
  const ck = currentKey(game);
  const start = useRef<{ x: number; z: number; earned: number } | null>(null);
  const reach = useRef(0);
  const [done, setDone] = useState(false);
  const earned = earnedCount(game);
  const clueList = useClues();
  useEffect(() => { if (guide.on && !start.current) { start.current = { x: L.player.x, z: L.player.z, earned }; setDone(false); } if (!guide.on) start.current = null; }, [guide.on, earned]); // eslint-disable-line react-hooks/exhaustive-deps
  const stepRef = useRef(guide.step); stepRef.current = guide.step;
  useEffect(() => {
    if (!guide.on) return;
    const id = window.setInterval(() => {
      const s0 = start.current; if (!s0 || !ck) return;
      let n = stepRef.current;
      const holder = ck.holder as string, p = L.npc.get(holder);
      const moved = Math.hypot(L.player.x - s0.x, L.player.z - s0.z) > 4;
      const near = !!p && Math.hypot(L.player.x - p.x, L.player.z - p.z) < 9;
      if (n === 0 && moved) n = 1;
      if (n === 1 && near) n = 2;
      if (n === 2 && CH.npc === holder) n = 3;
      if (n === 3 && (CH.said.get(holder) ?? 0) >= 1) n = 4;
      if (n === 4 && clueList.some((c) => clueKeyN(c, game?.keys) === ck.n && seenClues.includes(c.id))) n = 5;
      reach.current = n;
      tick((x) => x + 1);
    }, 300);
    return () => window.clearInterval(id);
  }, [guide, ck, seenClues, clueList, game?.keys]);
  // key earned while the guide runs: a closing card that stays until the player closes it
  const finished = guide.on && !!start.current && earned > start.current.earned;
  useEffect(() => { if (finished) setDone(true); }, [finished]);
  const sh = Math.min(5, guide.step);
  const next = () => { if (sh < 5) guide.setStep(sh + 1); };
  useEnter(guide.on && !!ck, () => { if (done) guide.skip(); else next(); });
  if (!guide.on || !ck) return null;
  const nextK = ((game?.keys ?? []) as J[]).find((k) => k.status !== "earned");
  const holder = String(ck.holder_name ?? "the holder").split(" ")[0], place = ck.place_name ?? "";
  const steps: [string, string][] = [
    ["This is you", "Walk with W A S D or the arrow keys. Keep a key held to break into a run."],
    [`${holder} at the ${place} holds Key ${ck.n}`, "Follow the arrow and the golden light over their head."],
    [`Talk to ${holder}`, "Stand close and press Space, or click on them."],
    ["Ask a question", "Tap one of the suggested questions, or type your own and press Enter."],
    ["Find the clue", `${holder} mentioned something to look for. Look for a glowing ! near the ${place} (and around the island), stand next to it and press E.`],
    [`Tell ${holder} what you found`, "Go back, talk to them, and say what the clue told you."],
  ];
  const ready = reach.current > sh;
  const [h, b] = done ? [`Key ${earned} earned!`, nextK ? `Next is Key ${nextK.n}: ${String(nextK.holder_name ?? "").split(" ")[0]} at the ${nextK.place_name}. You can do this one on your own. At sunset everyone forgets your conversations, but your keys and notebook stay.` : "That is all five keys."] : steps[sh];
  const holderPos = ck.holder ? L.npc.get(ck.holder) : null;
  return (
    <div className="g-guide g-panel" role="region" aria-label="Guided first key">
      <span className="g-label">{done ? "Well done" : `Guide ${sh + 1} of ${steps.length}`}</span>
      <h3 className="g-display">{h}</h3>
      <p>{b}</p>
      {!done && !ready && sh < 5 && <p className="g-guide-wait">Do this, then press Next. Or press Next to read on.</p>}
      {!done && ready && <p className="g-guide-wait ok">Done. Press Next when you have read this.</p>}
      <div className="g-actions">
        {!done && sh >= 1 && <Btn size="sm" onClick={() => { const a = holderPos ?? (ck.place ? anchor(ck.place) : null); if (a) focusOn(a.x, a.z, 2600); }}>Show me</Btn>}
        {!done && sh < 5 && <Btn size="sm" variant={ready ? "gold" : "primary"} onClick={next}>Next <kbd className="g-kbd">Enter</kbd></Btn>}
        <Btn size="sm" variant="ghost" onClick={guide.skip}>{done ? "Close" : "Skip guide"}</Btn>
      </div>
    </div>
  );
}

/* ---------- sunset / day reset cards ---------- */
export function ResetCard() {
  const { resetCard, dismissReset } = useGame();
  useEnter(!!resetCard, dismissReset);
  useEffect(() => { if (resetCard) (document.activeElement as HTMLElement | null)?.blur?.(); }, [resetCard]);
  if (!resetCard) return null;
  const { keys } = resetCard;
  return (
    <div className="g-reset" role="alertdialog" aria-label="The sun sets" onClick={dismissReset}>
      <div className="g-reset-card">
        <h2 className="g-display">The sun sets…</h2>
        <p>The sun set. Everyone forgot your conversations. You still have your {keys} key{keys === 1 ? "" : "s"} and your notebook.</p>
        <p>You wake at the Motel. The day starts again.</p>
        <Btn variant="gold" onClick={dismissReset} autoFocus>Continue <kbd className="g-kbd">Enter</kbd></Btn>
      </div>
    </div>
  );
}
export function BusyBanner() {
  const { game } = useGame();
  if (!game?.load?.busy) return null;
  return <div className="g-busy" role="status">Lots of players right now. Replies may take a little longer.</div>;
}

/* ---------- one-time tips ---------- */
const SEEN = "escape.tips";
const seenTips = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(SEEN) ?? "[]")); } catch { return new Set(); } };

export function Tips() {
  const { game, clock, status } = useGame();
  const copy = useCopy();
  const [tip, setTip] = useState<{ id: string; text: string } | null>(null);
  const seen = useRef<Set<string>>(seenTips());
  const queue = useRef<string[]>([]);
  const cur = useRef<string | null>(null);
  const copyRef = useRef(copy); copyRef.current = copy;
  const next = () => {
    cur.current = null; setTip(null);
    const id = queue.current.shift();
    if (id) show(id);
  };
  const show = (id: string) => {
    const text = copyRef.current.tips[id]; if (!text || seen.current.has(id)) return;
    if (cur.current) { if (!queue.current.includes(id) && cur.current !== id) queue.current.push(id); return; }
    seen.current.add(id); try { localStorage.setItem(SEEN, JSON.stringify([...seen.current])); } catch { /* ignore */ }
    cur.current = id; setTip({ id, text });
  };
  const showRef = useRef(show); showRef.current = show;
  useEffect(() => on(EV.tip, (d) => d?.id && showRef.current(String(d.id))), []);
  // state-driven tips
  const prev = useRef<{ earned: number; prog: number } | null>(null);
  useEffect(() => {
    if (!game || (status !== "playing" && status !== "paused")) return;
    const earned = game.keys_earned ?? 0, prog = ((game.keys ?? []) as J[]).filter((k) => k.status === "in_progress").length, p = prev.current;
    prev.current = { earned, prog };
    if (!p) return;
    if (earned >= 5 && p.earned < 5) showRef.current("all_keys");
    else if (prog > p.prog) showRef.current("key_started");
  }, [game, status]);
  useEnter(!!tip, next);
  if (!tip) return null;
  return (
    <div className="g-tip g-panel" role="status">
      <span className="g-label">Tip</span><p>{tip.text}</p>
      <button className="g-x" onClick={next} aria-label="Dismiss tip"><X size={16} strokeWidth={2.5} aria-hidden="true" /></button>
      <Btn size="sm" className="g-tip-ok" onClick={next}>Got it <kbd className="g-kbd">Enter</kbd></Btn>
    </div>
  );
}

/* ---------- key earned ---------- */
export function KeyMoment() {
  const { moment, dismissMoment } = useGame();
  const copy = useCopy();
  useEnter(!!moment, dismissMoment);
  useEffect(() => { if (moment) (document.activeElement as HTMLElement | null)?.blur?.(); }, [moment?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!moment) return null;
  const first = moment.n === 1;
  return (
    <div className="g-moment" key={moment.id} onClick={dismissMoment} role="status" aria-live="assertive">
      <div className="g-moment-card">
        <div className="g-burst" aria-hidden="true" />
        <div className="g-moment-key"><KeyIcon state="earned" size="5.2rem" /></div>
        <span className="g-label">Key earned</span>
        <h2 className="g-display">{moment.name}</h2>
        <div className="g-pips" aria-label={`${moment.n} of ${moment.total} keys`}>{Array.from({ length: moment.total }, (_, i) => <KeyIcon key={i} state={i < moment.n ? "earned" : "locked"} size="1.7rem" />)}</div>
        <p>{moment.n >= 5 ? "That is all five. Go to the boat at the Harbour." : first ? copy.tips.key_earned : `${moment.total - moment.n} to go.`}</p>
        <Btn variant="gold" onClick={(e) => { e.stopPropagation(); dismissMoment(); }}>Next <kbd className="g-kbd">Enter</kbd></Btn>
      </div>
    </div>
  );
}

/* ---------- toasts ---------- */
export function Toasts() {
  const { toasts, dismissToast } = useGame();
  return (
    <div className="g-root g-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`g-toast g-panel ${t.tone}`}>
          <div>{t.title && <span className="g-label">{t.title}</span>}<p>{t.text}</p></div>
          <button className="g-x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X size={15} strokeWidth={2.5} aria-hidden="true" /></button>
        </div>
      ))}
    </div>
  );
}

/** Every bottom card (guide, busy banner, a tip) reports its height in --guide-h on <html>; the interaction prompt sits above it (CSS in notebook.css). */
function useBottomCards() {
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      let h = 0;
      document.querySelectorAll<HTMLElement>(".g-guide, .g-busy, .g-bottomcard, .g-tip").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.top > innerHeight * 0.5) h = Math.max(h, innerHeight - r.top);
      });
      const v = h ? `${Math.ceil(h)}px` : "0px";
      if (root.style.getPropertyValue("--guide-h") !== v) root.style.setProperty("--guide-h", v);
    };
    const id = window.setInterval(measure, 150); measure();
    return () => { window.clearInterval(id); root.style.removeProperty("--guide-h"); };
  }, []);
}

export function Hud() {
  const { arriving, clueCard } = useGame();
  useBottomCards();
  const inspecting = !!clueCard && hasInspect(clueCard);   // the inspect view hides the HUD
  return (
    <>
      <div className="g-root g-hud" hidden={arriving || inspecting}>
        <TopBar />
        <Objective />
        <Minimap />
        <Guide />
        <Tips />
        <KeyMoment />
      </div>
      <BusyBanner />
      <ResetCard />
    </>
  );
}
