/** Player settings (graphics quality, mouse sensitivity, UI scale), kept in localStorage. */
import { useSyncExternalStore } from "react";
import { setQuality } from "../walk/quality";

export type QualityPref = "auto" | "low" | "medium" | "high";
export interface Settings { quality: QualityPref; sens: number; scale: number }
const KEY = "escape.settings";
const DEFAULTS: Settings = { quality: "auto", sens: 1, scale: 1 };
let cur: Settings = { ...DEFAULTS };
const subs = new Set<() => void>();
try { cur = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* storage blocked */ }
// graphics quality is owned by walk/quality.ts (it also reads ?q= and its own localStorage key); mirror what it holds
try {
  const q = (window as unknown as { __getQuality?: () => { manual: string | null } }).__getQuality?.();
  if (q) cur.quality = (q.manual as QualityPref) ?? "auto";
  else { const s = localStorage.getItem("escape.quality"); if (s === "low" || s === "medium" || s === "high") cur.quality = s; }
} catch { /* ignore */ }

function applyScale() { document.documentElement.style.fontSize = `${16 * cur.scale}px`; }
function applySens() { try { localStorage.setItem("escape.sens", String(cur.sens)); (window as unknown as { __sens: number }).__sens = cur.sens; } catch { /* ignore */ } }
applyScale(); applySens();

export function setSettings(p: Partial<Settings>) {
  cur = { ...cur, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignore */ }
  if (p.quality) setQuality(p.quality);
  if (p.scale != null) applyScale();
  if (p.sens != null) applySens();
  subs.forEach((f) => f());
}
export const getSettings = () => cur;
export function useSettings(): Settings {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);
}
