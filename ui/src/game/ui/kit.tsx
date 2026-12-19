/** Escape Sim Park game UI kit: buttons, panels, key icons, prompts, modal, segmented control, slider, tabs. No Arc. */
import { useEffect, useRef } from "react";
import { NavLegend, useMenuNav } from "../nav";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import "@fontsource/lilita-one";
import "@fontsource-variable/nunito";
import "./kit.css";

export function Btn({ variant = "soft", size, block, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "soft" | "primary" | "gold" | "danger" | "ghost"; size?: "sm" | "lg"; block?: boolean }) {
  const v = variant === "soft" ? "" : variant;
  return <button type="button" {...p} className={`g-btn ${v} ${size ?? ""} ${block ? "block" : ""} ${className}`.replace(/\s+/g, " ").trim()} />;
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="g-kbd">{children}</kbd>;

/** A key with a round bow, drawn in SVG. state: earned (gold), in_progress (pale gold), locked (slate). */
export function KeyIcon({ state = "earned", size }: { state?: string; size?: string }) {
  return (
    <svg className={`g-key ${state}`} style={size ? { width: size, height: `calc(${size} * .52)` } : undefined} viewBox="0 8 31 16" aria-hidden="true">
      <g strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path className="kb" d="M14 14.2h14.6v3.6h-2.6v4.2h-3.2v-4.2H14z" />
        <circle className="kb" cx="9" cy="16" r="6.6" />
        <circle className="kh" cx="7.6" cy="16" r="2.3" stroke="none" />
      </g>
    </svg>
  );
}

export function BoatIcon({ size = "1.4rem" }: { size?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      <path d="M4 21h24l-3.6 6H8z" fill="currentColor" fillOpacity=".25" /><path d="M16 4v16" /><path d="M16 5c5 3 8 8 9 14H16z" fill="currentColor" fillOpacity=".2" /><path d="M14 9c-3 2-5 6-6 10h6" />
    </svg>
  );
}

export function Prompt({ keys, children }: { keys: string[]; children: ReactNode }) {
  return <div className="g-prompt" role="status">{keys.map((k) => <Kbd key={k}>{k}</Kbd>)}<span>{children}</span></div>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="g-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Slider({ value, min, max, step, onChange, label, fmt }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; fmt?: (v: number) => string }) {
  const p = ((value - min) / (max - min)) * 100;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: ".8rem" }}>
      <input className="g-slider" type="range" min={min} max={max} step={step} value={value} aria-label={label} style={{ "--p": `${p}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      <b style={{ minWidth: "3rem", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmt ? fmt(value) : value}</b>
    </span>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange, label }: { value: T; tabs: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  const onKey = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex(([v]) => v === value);
    if (e.key === "ArrowRight") { e.preventDefault(); onChange(tabs[(i + 1) % tabs.length][0]); }
    if (e.key === "ArrowLeft") { e.preventDefault(); onChange(tabs[(i + tabs.length - 1) % tabs.length][0]); }
  };
  return (
    <div className="g-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} tabIndex={value === v ? 0 : -1} className="g-tab" onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

/** Modal shell: backdrop, role=dialog, focus trap, focus restore, keyboard menu nav (arrows, S select, A / Esc back) and the legend. */
export function Modal({ title, children, wide, label, onClose, className = "", legend = true }: { title?: string; children: ReactNode; wide?: boolean; label?: string; onClose?: () => void; className?: string; legend?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, onClose);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const items = () => Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null);
    (el.querySelector<HTMLElement>("[autofocus], .g-btn.primary, .g-btn.gold") ?? items()[0] ?? el).focus();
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
    <div className="g-back g-root" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`g-panel solid g-modal${wide ? " wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={label ?? title} tabIndex={-1} ref={ref}>
        {title && <h2>{title}</h2>}
        {children}
        {legend && <NavLegend />}
      </div>
    </div>
  );
}
