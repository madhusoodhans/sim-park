/** In-game HUD: day + sun/moon dial, 5 key slots, objective with a direction arrow, minimap, one-time tips, key moment, toasts. */
import { useEffect, useRef, useState } from "react";
import { Pause, X } from "lucide-react";
import { PLACE_NAMES, placeName } from "../names";
import type { J } from "../api";
import { L } from "../walk/Labels";
import { reducedMotion } from "../walk/quality";
import { EV, on } from "./bus";
import { anchor, boat, bounds, coast, roads } from "./island";
import { useCopy } from "./copy";
import { useGame } from "./state";
import { Btn, KeyIcon } from "./ui/kit";
import "./hud.css";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** which place the current objective points at */
export function objectivePlace(game: J | null, firstTask: boolean): string | null {
  if (!game) return null;
  const keys: J[] = game.keys ?? [];
  if (game.objective_place) return String(game.objective_place);
  if ((game.keys_earned ?? 0) >= 5) return game.boat?.place ?? game.projector?.place ?? "theatre";
  if (firstTask) return "cafe";
  const text = fold(String(game.objective ?? ""));
  for (const k of keys) if (k.status !== "earned" && ((k.holder_name && text.includes(fold(k.holder_name))) || (k.place_name && text.includes(fold(k.place_name))))) return k.place;
  if (/\bboat\b/.test(text)) return game.boat?.place ?? "theatre";
  const names = Object.entries(PLACE_NAMES).sort((a, b) => b[1].length - a[1].length);
  for (const [id, n] of names) if (n.length > 3 && text.includes(fold(n))) return id;
  return null;
}
export const noKeyYet = (game: J | null) => !!game && !(game.keys ?? []).some((k: J) => k.status === "earned" || k.status === "in_progress");

/* ---------- top: day + dial, keys, pause ---------- */
function Dial({ hour, frac }: { hour: number; frac: number }) {
  const night = hour >= 19.5 || hour < 5.5;
  const r = 19, c = 2 * Math.PI * r;
  return (
    <svg className="g-dial" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill={night ? "#10243f" : "#3aa9e0"} />
      <circle cx="24" cy="24" r={r} fill="none" stroke="rgba(0,0,0,.3)" strokeWidth="4" />
      <circle cx="24" cy="24" r={r} fill="none" stroke={night ? "#9db6ff" : "#ffd451"} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 24 24)" />
      {night
        ? <path d="M28.5 14.5a10 10 0 1 0 5 15.5 8 8 0 0 1-5-15.5Z" fill="#fff3d4" />
        : <g><circle cx="24" cy="24" r="6" fill="#fff3a0" />{Array.from({ length: 8 }, (_, i) => <line key={i} x1="24" y1="12.5" x2="24" y2="15" stroke="#fff3a0" strokeWidth="2.2" strokeLinecap="round" transform={`rotate(${i * 45} 24 24)`} />)}</g>}
    </svg>
  );
}

export function TopBar() {
  const { game, clock, openPause, status } = useGame();
  const c = clock();
  const keys: J[] = game?.keys?.length ? game.keys : Array.from({ length: 5 }, (_, n) => ({ id: String(n), n: n + 1, name: "A key", place_name: "", status: "locked" }));
  const low = status === "playing" && c.remaining > 0 && c.remaining < 60;
  const frac = Math.min(1, Math.max(0, (c.hour - 6) / 18));
  const earned = game?.keys_earned ?? 0;
  return (
    <>
      <div className="g-hud-l g-panel" role="region" aria-label="Day and time">
        <Dial hour={c.hour} frac={frac} />
        <div><span className="g-label">Day {game?.day ?? 1}</span><b className={`g-clock g-display${low ? " low" : ""}`} aria-label={`Time ${c.text}`}>{c.text}</b></div>
        {low && <span className="g-left">{mmss(c.remaining)} left</span>}
      </div>
      <div className="g-hud-keys g-panel" role="list" aria-label={`Keys, ${earned} of 5 earned`}>
        {keys.map((k) => (
          <span className="g-slotw" role="listitem" key={k.id}>
            <button className={`g-slot ${k.status}`} aria-label={`Key ${k.n}: ${k.name}${k.place_name ? `, ${k.place_name}` : ""}, ${String(k.status).replace("_", " ")}`}>
              <KeyIcon state={k.status} size="2.4rem" />
            </button>
            <span className="g-slottip" role="tooltip">
              <b>{k.status === "locked" && !k.name ? `Key ${k.n}` : k.name}</b>
              {k.place_name && <span>{k.holder_name ? `${k.holder_name}, ` : ""}{k.place_name}</span>}
              <em>{k.status === "earned" ? "Earned" : k.status === "in_progress" ? "You are working on it" : "Not started"}</em>
            </span>
          </span>
        ))}
        <span className="g-count g-display">{earned}<small>/5</small></span>
      </div>
      <Btn className="g-hud-pause g-iconbtn" variant="ghost" onClick={openPause} aria-label="Pause menu (Esc)" title="Pause (Esc)"><Pause size={18} strokeWidth={2.5} aria-hidden="true" /></Btn>
    </>
  );
}

/* ---------- objective ---------- */
export function Objective() {
  const { game } = useGame();
  const copy = useCopy();
  const first = noKeyYet(game) && (game?.day ?? 1) <= 1;
  const text = first ? copy.firstTask : game?.objective;
  const target = objectivePlace(game, first);
  const arrow = useRef<SVGSVGElement>(null), dist = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!target) return;
    let raf = 0, last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 100) return; last = t;
      const a = target === "boat" ? boat() : anchor(target); if (!a) return;
      const dx = a.x - L.player.x, dz = a.z - L.player.z;
      // the traveller faces (sin yaw, cos yaw); the arrow points up when the target is straight ahead
      const ang = Math.atan2(dx, dz) - L.player.yaw;
      if (arrow.current) arrow.current.style.transform = `rotate(${(Math.atan2(Math.sin(ang), Math.cos(ang)) * 180) / Math.PI}deg)`;
      if (dist.current) { const d = Math.hypot(dx, dz); dist.current.textContent = d < 8 ? "here" : `${Math.round(d / 5) * 5} m`; }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  if (!text) return null;
  return (
    <div className="g-obj g-panel" role="status">
      <span className="g-label">Objective</span>
      <p>{text}</p>
      {target && <span className="g-dir" title={`Towards ${placeName(target)}`}><svg ref={arrow} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 19 20l-7-4-7 4Z" fill="#ffc938" stroke="#6b4600" strokeWidth="1.6" strokeLinejoin="round" /></svg><span ref={dist} /></span>}
    </div>
  );
}

/* ---------- minimap ---------- */
export function Minimap() {
  const { game } = useGame();
  const first = noKeyYet(game) && (game?.day ?? 1) <= 1;
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ game, target: objectivePlace(game, first) });
  live.current = { game, target: objectivePlace(game, first) };
  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext("2d")!;
    const SZ = 208, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = SZ * dpr; cv.height = SZ * dpr;
    let raf = 0, last = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 66) return; last = t;
      const b = bounds(), sc = (SZ - 26) / (b.r * 2 * 1.04);
      const S = (x: number, z: number): [number, number] => [SZ / 2 + (x - b.cx) * sc, SZ / 2 + (z - b.cz) * sc];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, SZ, SZ);
      const sea = ctx.createLinearGradient(0, 0, 0, SZ); sea.addColorStop(0, "#2b9ccf"); sea.addColorStop(1, "#1a6fa3");
      ctx.fillStyle = sea; ctx.fillRect(0, 0, SZ, SZ);
      const land = coast();
      if (land.length) {
        ctx.beginPath(); land.forEach(([x, z], i) => { const [sx, sy] = S(x, z); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.closePath();
        ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 9; ctx.stroke();
        ctx.strokeStyle = "#e8d49c"; ctx.lineWidth = 5; ctx.stroke();
        ctx.fillStyle = "#6aa95f"; ctx.fill();
      }
      ctx.lineCap = "round"; ctx.strokeStyle = "#f6ecc8"; ctx.lineWidth = Math.max(2, 3.2 * sc * 1.2);
      for (const [x1, z1, x2, z2] of roads()) { const [a, c] = S(x1, z1), [d, e] = S(x2, z2); ctx.beginPath(); ctx.moveTo(a, c); ctx.lineTo(d, e); ctx.stroke(); }
      const { game: g, target } = live.current;
      const holders = new Map<string, string>(); for (const k of (g?.keys ?? []) as J[]) holders.set(k.place, k.status);
      const ids = [...new Set([...holders.keys(), ...(target ? [target] : [])])];
      // places with a key
      for (const id of ids) {
        const a = id === "theatre" ? boat() : anchor(id); if (!a) continue;
        const [sx, sy] = S(a.x, a.z), st = holders.get(id);
        if (st === "earned") { ctx.fillStyle = "#52d68a"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 5.5, 0, 7); ctx.fill(); ctx.stroke(); }
        else if (st) { ctx.fillStyle = st === "in_progress" ? "#fff0a8" : "#ffc938"; ctx.strokeStyle = "#5a3b00"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 6, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#5a3b00"; ctx.beginPath(); ctx.arc(sx, sy, 1.9, 0, 7); ctx.fill(); }
      }
      // the boat
      { const bt = boat(), [sx, sy] = S(bt.x, bt.z); ctx.fillStyle = "#fff3d4"; ctx.strokeStyle = "#08202b"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx - 7, sy - 1); ctx.lineTo(sx + 7, sy - 1); ctx.lineTo(sx + 4, sy + 5); ctx.lineTo(sx - 4, sy + 5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(sx, sy - 1); ctx.lineTo(sx, sy - 9); ctx.lineTo(sx + 5, sy - 3); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      // the current objective: a pulsing ring and a pin
      if (target) {
        const a = target === "theatre" ? boat() : anchor(target);
        if (a) {
          const [sx, sy] = S(a.x, a.z), p = reducedMotion ? 0.5 : (t / 1100) % 1;
          ctx.strokeStyle = `rgba(255,201,56,${1 - p})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sx, sy, 8 + p * 14, 0, 7); ctx.stroke();
          ctx.strokeStyle = "#ffc938"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.stroke();
          ctx.fillStyle = "#ff7452"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx, sy - 6); ctx.lineTo(sx + 6, sy - 19); ctx.arc(sx, sy - 22, 7, 0.4, Math.PI - 0.4, true); ctx.lineTo(sx, sy - 6); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(sx, sy - 22, 2.4, 0, 7); ctx.fill();
        }
      }
      // you: arrow pointing the way you face
      { const [sx, sy] = S(L.player.x, L.player.z), ang = Math.atan2(Math.cos(L.player.yaw), Math.sin(L.player.yaw));
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang); ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#0a3b52"; ctx.lineWidth = 2.2; ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, 6.5); ctx.lineTo(-3, 0); ctx.lineTo(-6, -6.5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
      ctx.font = "800 11px Nunito Variable, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.strokeStyle = "rgba(0,40,60,.7)"; ctx.lineWidth = 3;
      ctx.strokeText("N", SZ - 14, 17); ctx.fillText("N", SZ - 14, 17);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="g-minimap" role="img" aria-label="Map of the island. The white arrow is you, the gold ring is where to go next." />;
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
    window.setTimeout(() => { if (cur.current === id) next(); }, 9000);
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
  useEffect(() => { if (status === "playing" && clock().hour >= 21) showRef.current("night"); });
  if (!tip) return null;
  return (
    <div className="g-tip g-panel" role="status">
      <span className="g-label">Tip</span><p>{tip.text}</p>
      <button className="g-x" onClick={next} aria-label="Dismiss tip"><X size={16} strokeWidth={2.5} aria-hidden="true" /></button>
    </div>
  );
}

/* ---------- key earned ---------- */
export function KeyMoment() {
  const { moment, dismissMoment } = useGame();
  const copy = useCopy();
  useEffect(() => { if (!moment) return; const t = window.setTimeout(dismissMoment, 4200); return () => window.clearTimeout(t); }, [moment, dismissMoment]);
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

export function Hud() {
  return (
    <div className="g-root g-hud">
      <TopBar />
      <Objective />
      <Minimap />
      <Tips />
      <KeyMoment />
    </div>
  );
}
