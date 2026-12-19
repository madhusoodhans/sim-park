import { town } from "../names";
import { useState } from "react";
import { BookOpen, Check, MapPin, Search, X } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { Btn } from "../game/ui/kit";

/* UI building blocks for "Solve a mystery". They take plain props and are NOT wired to the backend yet:
   the field names below are placeholders for the card, not a guess at the /w/api/mystery shapes. */
import { caseTitle } from "../mystery";
/* the optional side-case cards use the game kit (no Arc) */
function Button({ variant, loading, size, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; loading?: boolean; size?: "sm" }) {
  return <Btn {...p} size={size} variant={variant === "primary" ? "primary" : "soft"} disabled={p.disabled || loading} />;
}
function Input({ label, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label style={{ display: "grid", gap: 4, fontWeight: 800 }}>{label}<input {...p} style={{ height: 40, borderRadius: 12, border: "2px solid var(--g-line2)", background: "rgba(0,0,0,.3)", color: "var(--g-cream)", padding: "0 12px", font: "inherit" }} /></label>;
}
function Badge({ children }: { children: ReactNode; size?: string; tone?: string }) { return <span className="g-chip" style={{ cursor: "default" }}>{children}</span>; }
import type { Clue, MView, Reveal, SolveResult, Visit } from "../mystery";

export interface SolveAnswer { who: string; where: string; why: string }
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function MysteryButton({ onClick, active }: { onClick: () => void; active: boolean }) {
  return <Button size="sm" variant={active ? "primary" : "secondary"} onClick={onClick}><Search size={14} strokeWidth={1.75} aria-hidden="true" /> Solve a mystery</Button>;
}

const STEPS = ["Visit the people marked on the map.", "Ask them about the case.", "When you know who, where and why, press Solve."];
function Steps() { return <ol className="case-steps">{STEPS.map((t, i) => <li key={t}><span className="num">{i + 1}</span><span className="small">{t}</span></li>)}</ol>; }

export function CasePicker({ ids, cases, busy, onStart, onClose }: { ids: string[]; cases?: { id: string; title: string }[]; busy: boolean; onStart: (id?: string) => void; onClose: () => void }) {
  return (
    <aside className="w3-case" aria-label="Choose a mystery">
      <header><div className="grow"><Badge size="sm" tone="info">Mystery</Badge><h2>Solve a mystery</h2></div><button className="intro-x static" onClick={onClose} aria-label="Close"><X size={18} strokeWidth={1.75} /></button></header>
      <p className="small">Something has gone wrong in {town.name}. Pick a case, then ask the people who live here. Each person only knows their own part.</p>
      <Steps />
      <Button size="sm" loading={busy} onClick={() => onStart()}>Random case</Button>
      <div className="case-list">{ids.map((id) => <button key={id} onClick={() => onStart(id)} disabled={busy}>{caseTitle(id, cases)}</button>)}</div>
    </aside>
  );
}

export function CaseCard({ c, visited, guide, onGuide, onSolve, onGiveUp, onClose, busy }: { c: MView; visited: Set<string>; guide: string | null; onGuide: (id: string) => void; onSolve: () => void; onGiveUp: () => void; onClose: () => void; busy: boolean }) {
  const found = new Set((c.clues_found ?? []).map((k) => k.npc));
  const total = c.n_clues ?? c.visit?.length ?? 0, n = c.n_found ?? found.size;
  return (
    <aside className="w3-case" aria-label="Case file">
      <header><div className="grow"><Badge size="sm" tone="info">Case file</Badge><h2>{c.title}</h2></div><button className="intro-x static" onClick={onClose} aria-label="Close case file"><X size={18} strokeWidth={1.75} /></button></header>
      <Steps />
      <p className="small muted">{c.intro}</p>
      <div className="case-prog" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={n} aria-label={`${n} of ${total} clues`}>
        <div className="small"><b>{n} of {total} clues</b></div><div className="bar"><i style={{ width: `${total ? (100 * n) / total : 0}%` }} /></div>
      </div>
      <section aria-label="People worth visiting">
        <h3 className="h3"><MapPin size={14} strokeWidth={1.75} aria-hidden="true" /> Worth visiting</h3>
        <ul className="case-visit">
          {(c.visit ?? []).map((v) => {
            const done = found.has(v.npc);
            return (
              <li key={v.npc}>
                <button className={guide === v.npc ? "on" : ""} onClick={() => onGuide(v.npc)} aria-pressed={guide === v.npc} title="Show this person on the map">
                  <span className={`tick ${done ? "done" : visited.has(v.npc) ? "seen" : ""}`} aria-hidden="true">{done && <Check size={12} strokeWidth={2.5} />}</span>
                  <span className="who"><b className="small">{v.name}</b><span className="muted small">{(v as Visit & { job?: string }).job ? `${(v as Visit & { job?: string }).job}, ` : ""}{v.place_name}</span></span>
                  <span className="muted small">{done ? "Clue found" : guide === v.npc ? "Showing" : "Show"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <Notebook clues={c.clues_found ?? []} total={c.n_clues} />
      <div className="visitor-row"><Button size="sm" onClick={onSolve}>Solve</Button><Button size="sm" variant="secondary" loading={busy} onClick={onGiveUp}>Give up</Button></div>
    </aside>
  );
}

export function Notebook({ clues, total }: { clues: Clue[]; total?: number }) {
  return (
    <section className="w3-notebook" aria-label="Notebook">
      <h3 className="h3"><BookOpen size={14} strokeWidth={1.75} aria-hidden="true" /> Notebook, {clues.length}{total ? ` of ${total}` : ""} clues</h3>
      {clues.length === 0 ? <p className="small muted">No clues yet. Ask around.</p> : (
        <ol>{clues.map((k) => <li key={k.id}><p className="small">{k.note}</p><span className="muted small">{k.name}, {k.place_name}</span></li>)}</ol>
      )}
    </section>
  );
}

export function SolveForm({ onSubmit, onCancel, busy, result }: { onSubmit: (a: SolveAnswer) => void; onCancel: () => void; busy?: boolean; result?: SolveResult | null }) {
  const [a, setA] = useState<SolveAnswer>({ who: "", where: "", why: "" });
  const mark = (ok: boolean | null | undefined) => (ok == null ? "" : ok ? " (right)" : " (not quite)");
  return (
    <form className="w3-solve" onSubmit={(e) => { e.preventDefault(); onSubmit(a); }}>
      <h3 className="h3">Name your answer</h3>
      <Input label={`Who did it?${mark(result?.who_ok)}`} value={a.who} onChange={(e) => setA({ ...a, who: e.target.value })} />
      <Input label={`Where is it now?${mark(result?.where_ok)}`} value={a.where} onChange={(e) => setA({ ...a, where: e.target.value })} />
      <Input label={`Why?${mark(result?.why_ok)}`} value={a.why} onChange={(e) => setA({ ...a, why: e.target.value })} />
      {result && result.result !== "correct" && <p className="small" role="status"><b>{result.result === "partly" ? "Partly right." : "Not right yet."}</b> {result.hint}</p>}
      <div className="visitor-row"><Button type="submit" loading={busy} disabled={!a.who.trim()}>Submit answer</Button><Button type="button" variant="secondary" onClick={onCancel}>Back</Button></div>
    </form>
  );
}

export function SuccessScreen({ solved, title, reveal, elapsed, attempts, onClose }: { solved: boolean; title: string; reveal?: Reveal; elapsed: number; attempts: number; onClose: () => void }) {
  return (
    <div className="w3-pause" role="dialog" aria-label={solved ? "Case solved" : "Case closed"}>
      <div>
        <span className="w3-check">{solved ? <Check size={28} strokeWidth={2} aria-hidden="true" /> : <X size={28} strokeWidth={2} aria-hidden="true" />}</span>
        <h2>{solved ? "Case solved" : "Case closed"}</h2>
        <p><b>{title}</b></p>
        {reveal && <dl className="reveal"><div><dt className="muted small">Who</dt><dd>{reveal.culprit}</dd></div><div><dt className="muted small">Where</dt><dd>{reveal.where}</dd></div><div><dt className="muted small">Why</dt><dd>{reveal.why}</dd></div></dl>}
        <p className="muted small num">Time {mmss(elapsed)} · {attempts} {attempts === 1 ? "attempt" : "attempts"}</p>
        <Button onClick={onClose}>Back to the town</Button>
      </div>
    </div>
  );
}
