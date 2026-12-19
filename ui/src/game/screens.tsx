/** Player-facing screens: title, cold open, how to play, pause, settings, win. Game UI kit only (no Arc). */
import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { setShow } from "../walk/Tour";
import { emphasise, useCopy } from "./copy";
import { setSettings, useSettings } from "./settings";
import type { QualityPref } from "./settings";
import { useGame } from "./state";
import { BoatIcon, Btn, Kbd, KeyIcon, Modal, Seg, Slider } from "./ui/kit";
import "./screens.css";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/* ---------------- settings ---------------- */
export function SettingsBody({ onBack }: { onBack: () => void }) {
  const s = useSettings();
  return (
    <>
      <div>
        <div className="g-row"><span className="t">Graphics quality<small>Auto picks the best one your computer can run smoothly.</small></span>
          <Seg<QualityPref> label="Graphics quality" value={s.quality} onChange={(quality) => setSettings({ quality })} options={[["auto", "Auto"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]]} /></div>
        <div className="g-row"><span className="t">Mouse sensitivity<small>How fast dragging turns the camera.</small></span>
          <Slider label="Mouse sensitivity" value={s.sens} min={0.5} max={2} step={0.1} onChange={(sens) => setSettings({ sens })} fmt={(v) => `${v.toFixed(1)}x`} /></div>
        <div className="g-row"><span className="t">Interface size<small>Makes the menus and text bigger or smaller.</small></span>
          <Slider label="Interface size" value={s.scale} min={0.85} max={1.3} step={0.05} onChange={(scale) => setSettings({ scale })} fmt={(v) => `${Math.round(v * 100)}%`} /></div>
      </div>
      <div className="g-actions"><Btn onClick={onBack}>Back</Btn></div>
    </>
  );
}

/* ---------------- logo + title ---------------- */
export function Logo() {
  return (
    <div className="g-logo" aria-label="Escape Sim Park">
      <svg viewBox="0 0 120 60" className="g-logo-mark" aria-hidden="true">
        <circle cx="60" cy="42" r="26" fill="#ffc938" stroke="#a46c00" strokeWidth="3" />
        <path d="M0 46c10-7 20-7 30 0s20 7 30 0 20-7 30 0 20 7 30 0v14H0z" fill="#2a9fd6" stroke="#0a4d70" strokeWidth="3" />
        <path d="M0 53c10-6 20-6 30 0s20 6 30 0 20-6 30 0 20 6 30 0" fill="none" stroke="#bfeaff" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <span className="g-logo-1 g-display">Escape</span>
      <span className="g-logo-2 g-display">Sim Park</span>
    </div>
  );
}

export function Title({ onBehind }: { onBehind: () => void }) {
  const { game, starting, act, busy, setMenu } = useGame();
  const copy = useCopy();
  const [confirm, setConfirm] = useState(false);
  const [settings, setSettingsOpen] = useState(false);
  useEffect(() => { setShow("title"); }, []);
  const canContinue = !!game && !game.ending && (game.day > 1 || game.keys_earned > 0 || game.elapsed_s > 0);
  const play = () => void act("new", { difficulty: "easy" });
  const cont = async () => {
    const r = await act("resume");
    if (r && r.status !== "playing" && r.status !== "paused" && r.ok !== false) await act("start");
  };
  return (
    <div className="g-root g-title">
      <div className="g-title-in">
        <Logo />
        <p className="g-tagline">{copy.tagline}</p>
        {starting && <p className="g-note" role="status">The game server is starting. This page tries again on its own.</p>}
        <div className="g-menu g-title-menu">
          {canContinue && <Btn variant="primary" size="lg" autoFocus onClick={cont} disabled={busy}>Continue{game.day > 1 ? `, day ${game.day}` : ""}</Btn>}
          {!canContinue && <Btn variant="primary" size="lg" autoFocus onClick={play} disabled={busy || starting}>Play</Btn>}
          {canContinue && !confirm && <Btn size="lg" onClick={() => setConfirm(true)} disabled={starting}>New game</Btn>}
          {canContinue && confirm && (
            <div className="g-confirm g-panel" role="alertdialog" aria-label="Start a new game">
              <p>Start over? Your saved progress is replaced.</p>
              <div className="g-actions"><Btn size="sm" onClick={() => setConfirm(false)}>Cancel</Btn><Btn size="sm" variant="danger" onClick={play} disabled={busy}>Start over</Btn></div>
            </div>
          )}
          <Btn size="lg" onClick={() => setSettingsOpen(true)}>Settings</Btn>
          <div className="g-title-small"><Btn variant="ghost" size="sm" onClick={() => setMenu("howto")}>How to play</Btn><Btn variant="ghost" size="sm" onClick={onBehind}>Behind the scenes</Btn></div>
        </div>
        <p className="g-smallprint"><span className="g-ai" aria-hidden="true">AI</span>{copy.smallprint}</p>
      </div>
      {settings && <Modal label="Settings" title="Settings" onClose={() => setSettingsOpen(false)}><SettingsBody onBack={() => setSettingsOpen(false)} /></Modal>}
    </div>
  );
}

/* ---------------- how to play ---------------- */
const Em = ({ text }: { text: string }) => <>{emphasise(text).map((p, i) => (typeof p === "string" ? p : <b key={i}>{p.b}</b>))}</>;

function KeyCaps({ label }: { label: string }) {
  // "Arrow keys or W A S D" -> caps for each key; plain words stay words
  const parts = label.split(/\s+or\s+/i);
  return (
    <span className="g-caps">
      {parts.map((p, i) => (
        <span key={i}>{i > 0 && <i>or</i>}
          {/arrow/i.test(p) ? <>{["←", "↑", "↓", "→"].map((a) => <Kbd key={a}>{a}</Kbd>)}</> : p.split(" ").map((w, j) => <Kbd key={j}>{w}</Kbd>)}</span>
      ))}
    </span>
  );
}

export function HowTo({ onGo, goLabel, onBack }: { onGo?: () => void; goLabel?: string; onBack?: () => void }) {
  const { busy } = useGame();
  const copy = useCopy();
  const h = copy.howto;
  return (
    <Modal wide label={h.title} className="g-howto" onClose={onBack}>
      <h2>{h.title}</h2>
      <div className="g-howto-grid">
        <ol className="g-points">
          {h.points.map((p, i) => <li key={i}><span className="g-num g-display" aria-hidden="true">{i + 1}</span><p><Em text={p} /></p></li>)}
        </ol>
        <div className="g-controls">
          <span className="g-label">Controls</span>
          <dl>{h.controls.map(([k, v]) => <div key={k}><dt><KeyCaps label={k} /></dt><dd>{v}</dd></div>)}</dl>
        </div>
      </div>
      <div className="g-warn"><AlertTriangle size={22} strokeWidth={2.5} aria-hidden="true" /><p>{h.warning}</p></div>
      {goLabel && <p className="g-first"><span className="g-label">Your first task</span>{copy.firstTask}</p>}
      <div className="g-actions">
        {onBack && <Btn onClick={onBack}>Back</Btn>}
        {onGo && <Btn variant="gold" size="lg" onClick={onGo} disabled={busy}>{goLabel ?? "Done"}</Btn>}
      </div>
    </Modal>
  );
}

/* ---------------- cold open ---------------- */
export function Intro() {
  const { act, busy } = useGame();
  const copy = useCopy();
  const beats = copy.intro;
  const [i, setI] = useState(0);
  const [card, setCard] = useState(false);
  const stage = useRef({ i, card }); stage.current = { i, card };
  const advance = () => { const s = stage.current; if (s.card) return; if (s.i >= beats.length - 1) setCard(true); else setI(s.i + 1); };
  useEffect(() => { setShow(card ? "howto" : `open${Math.min(i, 3)}`); }, [i, card]);
  useEffect(() => { if (card) return; const t = window.setTimeout(advance, 6500); return () => window.clearTimeout(t); }, [i, card]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (stage.current.card) return;
      if (e.code === "Space" || e.code === "Enter") { e.preventDefault(); advance(); }
      if (e.code === "Escape") { e.preventDefault(); setCard(true); }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = () => void act("start");
  if (card) return <div className="g-root"><HowTo onGo={begin} goLabel="Start the day" /></div>;
  return (
    <div className="g-root g-open" onClick={advance}>
      <div className="g-open-band">
        <p className="g-open-text" key={i} aria-live="polite">{beats[i]?.text}</p>
        <div className="g-open-foot">
          <span className="g-dots" aria-hidden="true">{beats.map((_, k) => <i key={k} className={k === i ? "on" : k < i ? "done" : ""} />)}</span>
          <span className="g-open-hint"><Kbd>Space</Kbd> or click to continue</span>
          <Btn variant="ghost" size="sm" disabled={busy} onClick={(e) => { e.stopPropagation(); setCard(true); }}>Skip intro</Btn>
        </div>
      </div>
    </div>
  );
}

/* ---------------- pause ---------------- */
export function PauseMenu({ onBehind }: { onBehind: () => void }) {
  const { menu, setMenu, closePause, act, game, busy } = useGame();
  const copy = useCopy();
  const [confirm, setConfirm] = useState(false);
  if (menu === "settings") return <Modal label="Settings" title="Settings" onClose={() => setMenu("pause")}><SettingsBody onBack={() => setMenu("pause")} /></Modal>;
  if (menu === "howto") return <HowTo onBack={() => setMenu("pause")} />;
  const [head, ...rest] = copy.pause.text.split(/(?<=\.)\s+/);
  return (
    <Modal title={head.replace(/\.$/, "")} label="Pause menu" onClose={closePause}>
      <p className="g-sub">{rest.join(" ") || "The clock has stopped."}</p>
      {confirm ? (
        <>
          <p className="g-note">Restart the day? It goes back to 06:00 at the Motel on day {(game?.day ?? 1) + 1}. Keys you have earned stay with you. Keys you were still working on start again.</p>
          <div className="g-actions">
            <Btn onClick={() => setConfirm(false)}>Cancel</Btn>
            <Btn variant="danger" disabled={busy} onClick={async () => { const r = await act("restart_loop"); setConfirm(false); setMenu(null); if (r?.status === "paused") await act("resume"); }}>Restart the day</Btn>
          </div>
        </>
      ) : (
        <div className="g-menu">
          <Btn size="lg" variant="primary" onClick={closePause}>Resume</Btn>
          <Btn size="lg" onClick={() => setConfirm(true)}>Restart the day</Btn>
          <Btn size="lg" onClick={() => setMenu("settings")}>Settings</Btn>
          <Btn size="lg" onClick={() => setMenu("howto")}>How to play</Btn>
          <Btn size="lg" disabled={busy} onClick={async () => { setMenu(null); await act("quit"); }}>Quit to title</Btn>
          <Btn variant="ghost" onClick={onBehind} title={copy.pause.behind}>Behind the scenes</Btn>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- win ---------------- */
export function Won() {
  const { game, act, busy } = useGame();
  const copy = useCopy();
  const e = game?.ending ?? {};
  return (
    <div className="g-root g-won">
      <div className="g-won-in">
        <div className="g-won-keys" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <KeyIcon key={i} size="2rem" />)}<BoatIcon size="2rem" /></div>
        <h1 className="g-display">{copy.ending.title}</h1>
        <p className="g-won-line">{copy.ending.text}</p>
        <dl className="g-stats">
          <div><dt>Days</dt><dd className="g-display">{e.days ?? game?.day ?? 1}</dd></div>
          <div><dt>Time</dt><dd className="g-display">{mmss(e.play_seconds ?? game?.elapsed_s ?? 0)}</dd></div>
          <div><dt>Keys</dt><dd className="g-display">5/5</dd></div>
        </dl>
        <div className="g-actions" style={{ justifyContent: "center" }}>
          <Btn variant="primary" size="lg" disabled={busy} onClick={() => void act("new", { difficulty: game?.difficulty ?? "easy" })}>Play again</Btn>
          <Btn size="lg" disabled={busy} onClick={() => void act("quit")}>Back to title</Btn>
        </div>
      </div>
    </div>
  );
}
