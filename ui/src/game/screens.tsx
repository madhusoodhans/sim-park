import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, Compass, KeyRound, Lock, Pause, Play, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { Switch } from "@/components/arc/switch/switch";
import { placeName } from "../names";
import type { J } from "../api";
import { useGame } from "./state";
import "./game.css";

/** Modal shell: backdrop, role=dialog, focus trap, focus restore. */
export function Modal({ title, children, wide, label, onClose }: { title?: string; children: ReactNode; wide?: boolean; label?: string; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const items = () => Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null);
    (items()[0] ?? el).focus();
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const l = items(); if (!l.length) { e.preventDefault(); return; }
      const f = l[0], z = l[l.length - 1];
      if (e.shiftKey && (document.activeElement === f || document.activeElement === el)) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); f.focus(); }
    };
    el.addEventListener("keydown", h);
    return () => { el.removeEventListener("keydown", h); prev?.focus?.(); };
  }, []);
  return (
    <div className="gm-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`gm-card${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={label ?? title} tabIndex={-1} ref={ref}>
        {title && <h2 className="gm-h">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export function SettingsBody({ theme, toggle, onBack }: { theme: string; toggle: () => void; onBack: () => void }) {
  return (
    <>
      <div className="gm-row">
        <label htmlFor="gm-dark">Dark theme<span className="muted small">Easier on the eyes at night.</span></label>
        <Switch id="gm-dark" checked={theme === "dark"} onCheckedChange={toggle} label="Dark theme" />
      </div>
      <div className="gm-actions"><Button variant="secondary" onClick={onBack}>Back</Button></div>
    </>
  );
}

export function ControlsBody({ onBack }: { onBack: () => void }) {
  const { content } = useGame();
  return (
    <>
      <dl className="gm-keys">
        {(content.controls as [string, string][]).map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}
      </dl>
      <div className="gm-actions"><Button variant="secondary" onClick={onBack}>Back</Button></div>
    </>
  );
}

/* ---------------- title ---------------- */
export function Title({ theme, toggle }: { theme: string; toggle: () => void }) {
  const { game, starting, content, act, openHood, busy } = useGame();
  const [view, setView] = useState<"main" | "new" | "settings" | "controls">("main");
  const [diff, setDiff] = useState("easy");
  const canContinue = !!game && !game.ending && (game.day > 1 || game.keys_earned > 0 || game.elapsed_s > 0);
  const diffs: J[] = content.difficulties ?? [];
  const cont = async () => {
    const r = await act("resume");
    if (r && r.status !== "playing" && r.status !== "paused" && r.ok !== false) await act("start");
  };
  return (
    <div className="gm-screen title">
      <Modal wide label="Escape Sim Park">
        {view === "main" && (
          <>
            <h1 className="gm-title">{content.title}</h1>
            <p className="gm-tag">{content.tagline}</p>
            {starting
              ? <p className="gm-note" role="status"><i className="gm-dot" />Game server starting. This page retries on its own.</p>
              : null}
            <div className="gm-menu">
              {canContinue && <Button size="lg" onClick={cont} disabled={busy}>Continue{game.day > 1 ? `, day ${game.day}` : ""}</Button>}
              <Button size="lg" variant={canContinue ? "secondary" : "primary"} onClick={() => setView("new")} disabled={starting}>New game</Button>
              <Button size="lg" variant="secondary" onClick={() => setView("settings")}>Settings</Button>
              <Button size="lg" variant="secondary" onClick={() => setView("controls")}>Controls</Button>
              <Button variant="ghost" onClick={() => openHood()}>Under the hood</Button>
            </div>
          </>
        )}
        {view === "new" && (
          <>
            <h2 className="gm-h">Choose a difficulty</h2>
            <div className="gm-diffs" role="radiogroup" aria-label="Difficulty">
              {diffs.map((d) => {
                const on = d.available && diff === d.id;
                return (
                  <button key={d.id} role="radio" aria-checked={on} disabled={!d.available} className={`gm-diff${on ? " on" : ""}`} onClick={() => setDiff(d.id)}>
                    <b>{d.name ?? String(d.id).replace(/^./, (c: string) => c.toUpperCase())}</b>
                    <span className="muted small">{d.available ? "One loop is eight real minutes. No limit on days." : "Later"}</span>
                  </button>
                );
              })}
            </div>
            {canContinue && <p className="gm-note">Starting a new game replaces your saved progress.</p>}
            <div className="gm-actions">
              <Button variant="secondary" onClick={() => setView("main")}>Back</Button>
              <Button onClick={async () => { await act("new", { difficulty: diff }); }} disabled={busy}>Start</Button>
            </div>
          </>
        )}
        {view === "settings" && <><h2 className="gm-h">Settings</h2><SettingsBody theme={theme} toggle={toggle} onBack={() => setView("main")} /></>}
        {view === "controls" && <><h2 className="gm-h">Controls</h2><ControlsBody onBack={() => setView("main")} /></>}
      </Modal>
    </div>
  );
}

/* ---------------- intro ---------------- */
export function Intro() {
  const { content, act, busy } = useGame();
  const beats: J[] = content.intro?.length ? content.intro : [{ text: "The car dies beside the welcome sign.", place: "" }];
  const [i, setI] = useState(0);
  const last = i >= beats.length - 1;
  const b = beats[i];
  const begin = () => void act("start");
  return (
    <div className="gm-screen intro">
      <Modal wide label={`Story, part ${i + 1} of ${beats.length}`}>
        <div className="gm-beat" key={i}>
          <span className="muted small">{i + 1} of {beats.length}{b.place ? `, ${placeName(b.place)}` : ""}</span>
          <p className="gm-story">{b.text}</p>
        </div>
        <div className="gm-dots" aria-hidden="true">{beats.map((_, k) => <i key={k} className={k === i ? "on" : k < i ? "done" : ""} />)}</div>
        <div className="gm-actions">
          <Button variant="ghost" onClick={begin} disabled={busy}>Skip</Button>
          {last ? <Button onClick={begin} disabled={busy}>Begin day 1</Button> : <Button onClick={() => setI(i + 1)}>Next</Button>}
        </div>
      </Modal>
    </div>
  );
}

/* ---------------- top bar ---------------- */
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function TopBar() {
  const { game, clock, openPause, status } = useGame();
  const c = clock();
  const keys: J[] = game?.keys?.length ? game.keys : Array.from({ length: 5 }, (_, n) => ({ id: String(n), n: n + 1, name: "Locked", place_name: "", status: "locked" }));
  const low = status === "playing" && c.remaining > 0 && c.remaining < 60;
  return (
    <div className="gm-top" role="region" aria-label="Game status">
      <div className="gm-bar">
        <span className="gm-day">{`Day ${game?.day ?? 1}`}</span>
        <span className={`gm-clock num${low ? " low" : ""}`} aria-label={`Loop clock ${c.text}`}>
          {c.text}
          {low && <small>{mmss(c.remaining)} left</small>}
        </span>
        <span className="gm-ring" role="list" aria-label={`Keys, ${game?.keys_earned ?? 0} of 5 earned`}>
          {keys.map((k) => {
            const Icon = k.status === "earned" ? Check : k.status === "in_progress" ? KeyRound : Lock;
            return (
              <span className="gm-slot-w" role="listitem" key={k.id}>
                <button className={`gm-slot ${k.status}`} aria-label={`Key ${k.n}: ${k.name}${k.place_name ? `, ${k.place_name}` : ""}, ${String(k.status).replace("_", " ")}`}>
                  <Icon size={14} strokeWidth={2} aria-hidden="true" />
                </button>
                <span className="gm-tip" role="tooltip">
                  <b>{k.name}</b>
                  {k.place_name && <span>{k.place_name}{k.holder_name ? `, ${k.holder_name}` : ""}</span>}
                  <span className="muted">{k.status === "earned" ? "Earned" : k.status === "in_progress" ? "In progress" : "Locked"}{k.hint && k.status !== "earned" ? `. ${k.hint}` : ""}</span>
                </span>
              </span>
            );
          })}
          <span className="gm-count num">{game?.keys_earned ?? 0}/5</span>
        </span>
        <Button variant="ghost" size="sm" onClick={openPause} aria-label="Pause menu (Esc)"><Pause size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
      </div>
      {game?.objective && <p className="gm-obj"><Compass size={14} strokeWidth={1.75} aria-hidden="true" />{game.objective}</p>}
    </div>
  );
}

/* ---------------- pause ---------------- */
export function PauseMenu({ theme, toggle }: { theme: string; toggle: () => void }) {
  const { menu, setMenu, closePause, act, openHood, game, busy } = useGame();
  const [confirm, setConfirm] = useState(false);
  if (menu === "settings") return <Modal label="Settings"><h2 className="gm-h">Settings</h2><SettingsBody theme={theme} toggle={toggle} onBack={() => setMenu("pause")} /></Modal>;
  if (menu === "controls") return <Modal label="Controls"><h2 className="gm-h">Controls</h2><ControlsBody onBack={() => setMenu("pause")} /></Modal>;
  return (
    <Modal title="Paused" label="Pause menu" onClose={closePause}>
      <p className="muted gm-sub">The clock is stopped. The town keeps going.</p>
      {confirm ? (
        <>
          <p className="gm-note">Restart the loop? It goes back to 06:00 on day {(game?.day ?? 1) + 1}. Keys you earned stay; keys in progress reset.</p>
          <div className="gm-actions">
            <Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="danger" disabled={busy} onClick={async () => { const r = await act("restart_loop"); setConfirm(false); setMenu(null); if (r?.status === "paused") await act("resume"); }}>Restart loop</Button>
          </div>
        </>
      ) : (
        <div className="gm-menu">
          <Button size="lg" onClick={closePause}><Play size={16} strokeWidth={1.75} aria-hidden="true" />Resume</Button>
          <Button size="lg" variant="secondary" onClick={() => setConfirm(true)}>Restart loop</Button>
          <Button size="lg" variant="secondary" onClick={() => setMenu("settings")}>Settings</Button>
          <Button size="lg" variant="secondary" onClick={() => setMenu("controls")}>Controls</Button>
          <Button size="lg" variant="secondary" onClick={() => openHood()}>Under the hood</Button>
          <Button variant="ghost" disabled={busy} onClick={async () => { setMenu(null); await act("quit"); }}>Quit to title</Button>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- won ---------------- */
export function Won() {
  const { game, act, busy } = useGame();
  const e = game?.ending ?? {};
  return (
    <div className="gm-screen won">
      <Modal wide label="You escaped">
        <h1 className="gm-title won">{e.title ?? "You escaped"}</h1>
        <p className="gm-story">{e.text ?? "The reel runs, the road opens, and the town lets go."}</p>
        <dl className="gm-stats">
          <div><dt>Days</dt><dd className="num">{e.days ?? game?.day ?? 1}</dd></div>
          <div><dt>Play time</dt><dd className="num">{mmss(e.play_seconds ?? game?.elapsed_s ?? 0)}</dd></div>
          <div><dt>Keys</dt><dd className="num">5/5</dd></div>
        </dl>
        <div className="gm-actions">
          <Button variant="secondary" disabled={busy} onClick={() => void act("quit")}>Back to title</Button>
          <Button disabled={busy} onClick={() => void act("new", { difficulty: game?.difficulty ?? "easy" })}>Play again</Button>
        </div>
      </Modal>
    </div>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useGame();
  return (
    <div className="gm-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`gm-toast ${t.tone}`}>
          <span>{t.text}</span>
          <button aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X size={14} strokeWidth={1.75} aria-hidden="true" /></button>
        </div>
      ))}
    </div>
  );
}
