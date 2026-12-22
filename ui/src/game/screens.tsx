/** Player-facing screens: title, cold open, how to play, pause, settings, win. Game UI kit only (no Arc). */
import { useEffect, useRef, useState } from "react";
import type React from "react";
import { NavLegend, useMenuNav } from "./nav";
import { setSound, useSound } from "./audio";
import { LbTable, LeaderboardModal, useLeaderboard } from "./Leaderboard";
import { AlertTriangle } from "lucide-react";
import { setShow } from "../walk/Tour";
import { emphasise, useCopy } from "./copy";
import { setSettings, useSettings } from "./settings";
import type { QualityPref } from "./settings";
import { useGame } from "./state";
import { useStore } from "../store";
import { BoatIcon, Btn, Kbd, KeyIcon, Modal, Seg, Slider } from "./ui/kit";
import "./screens.css";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/* ---------------- settings ---------------- */
export function SoundRow() {
  const snd = useSound();
  return (
    <>
    <div className="g-row"><span className="t">Sound<small>Waves, birds, footsteps and clicks.</small></span>
      <span className="g-soundrow">
        <Seg<"on" | "off"> label="Sound" value={snd.muted ? "off" : "on"} onChange={(v) => setSound({ muted: v === "off" })} options={[["on", "On"], ["off", "Off"]]} />
        <Slider label="Volume" value={snd.vol} min={0} max={1} step={0.05} onChange={(vol) => setSound({ vol, muted: vol === 0 ? true : false })} fmt={(v) => `${Math.round(v * 100)}%`} />
      </span></div>
    <div className="g-row"><span className="t">Music<small>Soft island music on the menus. None while you play.</small></span>
      <Seg<"on" | "off"> label="Music" value={snd.music ? "on" : "off"} onChange={(v) => setSound({ music: v === "on" })} options={[["on", "On"], ["off", "Off"]]} /></div>
    </>
  );
}
/** Settings: your character (Male / Female). POST /w/api/game/settings {gender} (see notes/phase6-requests.md); shows the current game.gender. */
function CharacterRow() {
  const { game, act, toast } = useGame();
  const g: string = game?.gender === "female" ? "female" : "male";
  if (!game) return null;
  return (
    <div className="g-row"><span className="t">Character<small>Who you look like on the island. It changes right away.</small></span>
      <Seg<"male" | "female"> label="Character" value={g as "male" | "female"} onChange={async (gender) => { const r = await act("settings", { gender }); if (!r || r.ok === false) toast("Could not change your character yet. Try again in a moment.", "bad"); }} options={[["male", "Male"], ["female", "Female"]]} /></div>
  );
}
export function SettingsBody({ onBack, extra }: { onBack: () => void; extra?: React.ReactNode }) {
  const s = useSettings();
  return (
    <>
      <div>
        <SoundRow />
        <CharacterRow />
        <div className="g-row"><span className="t">Graphics quality<small>Auto picks the best one your computer can run smoothly.</small></span>
          <Seg<QualityPref> label="Graphics quality" value={s.quality} onChange={(quality) => setSettings({ quality })} options={[["auto", "Auto"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]]} /></div>
        <div className="g-row"><span className="t">Mouse sensitivity<small>How fast dragging turns the camera.</small></span>
          <Slider label="Mouse sensitivity" value={s.sens} min={0.5} max={2} step={0.1} onChange={(sens) => setSettings({ sens })} fmt={(v) => `${v.toFixed(1)}x`} /></div>
        <div className="g-row"><span className="t">Interface size<small>Makes the menus and text bigger or smaller.</small></span>
          <Slider label="Interface size" value={s.scale} min={0.85} max={1.3} step={0.05} onChange={(scale) => setSettings({ scale })} fmt={(v) => `${Math.round(v * 100)}%`} /></div>
        {extra}
      </div>
      <div className="g-actions"><Btn onClick={onBack}>Back</Btn></div>
    </>
  );
}

/* ---------------- logo + title ---------------- */
export function Logo() {
  return (
    <div className="g-logo" aria-label="Questopia">
      <svg viewBox="0 0 120 60" className="g-logo-mark" aria-hidden="true">
        <circle cx="60" cy="42" r="26" fill="#ffc938" stroke="#a46c00" strokeWidth="3" />
        <path d="M0 46c10-7 20-7 30 0s20 7 30 0 20-7 30 0 20 7 30 0v14H0z" fill="#2a9fd6" stroke="#0a4d70" strokeWidth="3" />
        <path d="M0 53c10-6 20-6 30 0s20 6 30 0 20-6 30 0 20 6 30 0" fill="none" stroke="#bfeaff" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <span className="g-logo-2 g-display">Questopia</span>
    </div>
  );
}

export function Title({ onBehind }: { onBehind: () => void }) {
  const { game, starting, act, busy, setMenu, name } = useGame();
  const root = useRef<HTMLDivElement>(null);
  useMenuNav(root, undefined, !(typeof document !== "undefined" && document.querySelector(".g-back")));
  const copy = useCopy();
  const [confirm, setConfirm] = useState(false);
  const [settings, setSettingsOpen] = useState(false);
  const [lbOpen, setLbOpen] = useState(false);
  useEffect(() => { setShow("title"); }, []);
  const canContinue = !!game && !game.ending && (game.resets > 0 || game.keys_earned > 0 || game.elapsed_s > 0);
  const play = () => void act("new", { difficulty: "easy" });
  const cont = async () => {
    const r = await act("resume");
    if (r && r.status !== "playing" && r.status !== "paused" && r.ok !== false) await act("start");
  };
  return (
    <div className="g-root g-title" ref={root}>
      <div className="g-title-in">
        <Logo />
        <p className="g-tagline">{copy.tagline}</p>
        {name !== "You" && <p className="g-welcome">Welcome, <b>{name}</b>.</p>}
        {starting && <p className="g-note" role="status">The game server is starting. This page tries again on its own.</p>}
        <div className="g-menu g-title-menu">
          {canContinue && <Btn variant="primary" size="lg" autoFocus onClick={cont} disabled={busy}>Continue</Btn>}
          {!canContinue && <Btn variant="primary" size="lg" autoFocus onClick={play} disabled={busy || starting}>Play</Btn>}
          {canContinue && !confirm && <Btn size="lg" onClick={() => setConfirm(true)} disabled={starting}>New game</Btn>}
          {canContinue && confirm && (
            <div className="g-confirm g-panel" role="alertdialog" aria-label="Start a new game">
              <p>Start over? Your saved progress is replaced.</p>
              <div className="g-actions"><Btn size="sm" onClick={() => setConfirm(false)}>Cancel</Btn><Btn size="sm" variant="danger" onClick={play} disabled={busy}>Start over</Btn></div>
            </div>
          )}
          <Btn size="lg" onClick={() => setLbOpen(true)}>Leaderboard</Btn>
          <Btn size="lg" onClick={() => setSettingsOpen(true)}>Settings</Btn>
          <div className="g-title-small"><Btn variant="ghost" size="sm" onClick={() => setMenu("howto")}>How to play</Btn><Btn variant="ghost" size="sm" onClick={onBehind}>Behind the scenes</Btn></div>
        </div>
        <NavLegend />
        <p className="g-smallprint"><span className="g-ai" aria-hidden="true">AI</span>{copy.smallprint}</p>
      </div>
      {lbOpen && <LeaderboardModal onBack={() => setLbOpen(false)} />}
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

const EXTRA_CONTROLS: [string, string][] = [["M", "big map (or click the little map)"], ["N", "your notebook (clues you found)"], ["↑ ↓ ← →", "in menus: move between buttons"], ["S", "in menus: select (Enter works too)"], ["A", "in menus: go back (Esc works too)"]];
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
          <dl>{[...h.controls, ...EXTRA_CONTROLS.filter(([k]) => !h.controls.some(([x]) => x === k))].map(([k, v]) => <div key={k}><dt><KeyCaps label={k} /></dt><dd>{v}</dd></div>)}</dl>
        </div>
      </div>
      <div className="g-warn"><AlertTriangle size={22} strokeWidth={2.5} aria-hidden="true" /><p>{h.warning}</p></div>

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
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (stage.current.card) return;
      if (e.code === "Space" || e.code === "Enter" || e.code === "KeyS") { e.preventDefault(); advance(); }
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
          <Btn variant="gold" size="sm" onClick={(e) => { e.stopPropagation(); advance(); }}>{i >= beats.length - 1 ? "Continue" : "Next"}</Btn>
          <span className="g-open-hint"><Kbd>Space</Kbd>, <Kbd>S</Kbd> or <Kbd>Enter</Kbd>: next</span>
          <Btn className="g-open-skip" variant="ghost" size="sm" disabled={busy} onClick={(e) => { e.stopPropagation(); setCard(true); }}>Skip intro</Btn>
        </div>
      </div>
    </div>
  );
}

/* ---------------- pause ---------------- */
/** Villagers awake: the town's active NPC count. It changes the town for everyone on this server, so only the host sees it */
function VillagersRow() {
  const owner = useStore().role === "owner";
  const [n, setN] = useState<number | null>(null);
  const [max, setMax] = useState(8);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    fetch("/w/api/world", { credentials: "same-origin" }).then((r) => r.json()).then((w) => { if (live) { setN(w.n_active ?? null); if (w.max_active) setMax(w.max_active); } }).catch(() => {});
    return () => { live = false; };
  }, [owner]);
  if (!owner || n == null) return null;
  return (
    <div className="g-row"><span className="t">Villagers out and about<small>How many people walk around and chat. Fewer means faster replies.</small></span>
      <Slider label="Villagers out and about" value={n} min={1} max={max} step={1} onChange={(v) => { setN(v); void fetch("/w/api/control", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n_active: v }) }); }} fmt={(v) => String(v)} /></div>
  );
}

function ControlsView({ onBack }: { onBack: () => void }) {
  const copy = useCopy();
  const list = [...copy.howto.controls, ...EXTRA_CONTROLS.filter(([k]) => !copy.howto.controls.some(([x]) => x === k))];
  return (
    <Modal label="Controls" title="Controls" onClose={onBack}>
      <div className="g-controls"><dl>{list.map(([k, v]) => <div key={k}><dt><KeyCaps label={k} /></dt><dd>{v}</dd></div>)}</dl></div>
      <div className="g-actions"><Btn onClick={onBack} autoFocus>Back</Btn></div>
    </Modal>
  );
}

export function PauseMenu({ onBehind }: { onBehind: () => void }) {
  const { menu, setMenu, closePause, act, busy, setOverlay, guide } = useGame();
  const copy = useCopy();
  const [sub, setSub] = useState<null | "instructions" | "controls" | "exit" | "confirm" | "notes" | "board">(null);
  if (menu === "settings") return <Modal label="Settings" title="Settings" onClose={() => setMenu("pause")}><SettingsBody onBack={() => setMenu("pause")} extra={<VillagersRow />} /></Modal>;
  if (menu === "howto") return <HowTo onBack={() => setMenu("pause")} />;
  if (sub === "board") return <LeaderboardModal onBack={() => setSub("instructions")} />;
  if (sub === "controls") return <ControlsView onBack={() => setSub(null)} />;
  const [head, ...rest] = copy.pause.text.split(/(?<=\.)\s+/);
  const startOver = async () => {
    const d = (await act("new", { difficulty: "easy" })) as { status?: string } | null;
    setSub(null); setMenu(null);
    if (d) { try { localStorage.setItem("escape.tutorial", "done"); } catch { /* ignore */ } void act("tutorial", { done: true }); }
  };
  if (sub === "instructions") return (
    <Modal title="Instructions" label="Instructions" onClose={() => setSub(null)}>
      <div className="g-menu g-pauselist">
        <Btn size="lg" autoFocus onClick={() => setMenu("howto")}>How to play</Btn>
        <Btn size="lg" onClick={() => { guide.start(); closePause(); }}>Show me how (guided first key)</Btn>
        <Btn size="lg" onClick={() => { setMenu(null); setOverlay("notebook"); }}>Your notebook (N)</Btn>
        <Btn size="lg" onClick={() => setSub("board")}>Leaderboard</Btn>
        <Btn size="lg" variant="ghost" onClick={() => setSub(null)}>Back</Btn>
      </div>
    </Modal>
  );
  if (sub === "exit" || sub === "confirm") return (
    <Modal title="Exit" label="Exit" onClose={() => setSub(null)}>
      {sub === "confirm" ? (
        <>
          <p className="g-note">Start over from the very beginning? You will see the opening again, and every key you have earned is lost.</p>
          <div className="g-menu g-pauselist">
            <Btn size="lg" autoFocus onClick={() => setSub("exit")}>Cancel</Btn>
            <Btn size="lg" variant="danger" disabled={busy} onClick={startOver}>Yes, start over</Btn>
          </div>
        </>
      ) : (
        <div className="g-menu g-pauselist">
          <Btn size="lg" autoFocus disabled={busy} onClick={async () => { setMenu(null); await act("quit"); }}>Quit to title (progress is saved)</Btn>
          <Btn size="lg" variant="danger" onClick={() => setSub("confirm")}>Start over from the beginning</Btn>
          <Btn size="lg" variant="ghost" onClick={() => setSub(null)}>Back</Btn>
        </div>
      )}
    </Modal>
  );
  return (
    <Modal title={head.replace(/\.$/, "")} label="Pause menu" onClose={closePause}>
      <p className="g-sub">{rest.join(" ") || "The clock has stopped."}</p>
      <div className="g-menu g-pauselist">
        <Btn size="lg" variant="primary" autoFocus onClick={closePause}>Resume</Btn>
        <Btn size="lg" onClick={() => setSub("instructions")}>Instructions</Btn>
        <Btn size="lg" onClick={() => { setMenu(null); setOverlay("map"); }}>Map</Btn>
        <Btn size="lg" onClick={() => setSub("controls")}>Controls</Btn>
        <Btn size="lg" onClick={() => setMenu("settings")}>Settings</Btn>
        <Btn size="lg" onClick={onBehind} title={copy.pause.behind}>Behind the scenes</Btn>
        <Btn size="lg" onClick={() => setSub("exit")}>Exit</Btn>
      </div>
    </Modal>
  );
}

/* ---------------- win ---------------- */
export function Won() {
  const { game, act, busy } = useGame();
  const copy = useCopy();
  const e = game?.ending ?? {};
  const root = useRef<HTMLDivElement>(null);
  useMenuNav(root);
  const lb = useLeaderboard(10, game?.status);
  const score: string | undefined = e.score_text ?? game?.score_text ?? lb.me?.score_text;
  return (
    <div className="g-root g-won" ref={root}>
      <div className="g-won-in">
        <div className="g-won-keys" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <KeyIcon key={i} size="2rem" />)}<BoatIcon size="2rem" /></div>
        <h1 className="g-display">Game over</h1>
        <h2 className="g-display g-won-sub">{copy.ending.title}</h2>
        <p className="g-won-line">{copy.ending.text}</p>
        <dl className="g-stats">
          <div><dt>Total time</dt><dd className="g-display">{mmss(e.play_seconds ?? game?.total_play_s ?? game?.elapsed_s ?? 0)}</dd></div>
          <div><dt>Keys</dt><dd className="g-display">5/5</dd></div>
        </dl>
        <p className="g-won-line" role="status"><b>Your time: {score ?? "…"}</b>{lb.me?.rank != null && <> · rank #{lb.me.rank}</>}</p>
        <div className="g-won-lb"><h3 className="g-display">Leaderboard</h3><LbTable lb={lb} name={game?.name} max={10} /></div>
        <div className="g-actions" style={{ justifyContent: "center" }}>
          <Btn variant="primary" size="lg" disabled={busy} onClick={() => void act("new", { difficulty: game?.difficulty ?? "easy" })}>Play again</Btn>
          <Btn size="lg" disabled={busy} onClick={() => void act("quit")}>Back to title</Btn>
        </div>
      </div>
    </div>
  );
}
