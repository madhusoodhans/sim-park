import { useSyncExternalStore } from "react";
export const reducedMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export type Quality = "high" | "medium" | "low";

/* Quality presets. Chosen by AutoQuality from the frame rate, unless the player picked one:
   window.__setQuality("low" | "medium" | "high")  fixes it (saved in localStorage "escape.quality" and in the URL ?q=)
   window.__setQuality("auto")                      goes back to automatic
   URL ?q=low|medium|high fixes it for that load. window.__getQuality() returns { quality, manual }. */
const KEY = "escape.quality";
const ok = (v: unknown): v is Quality => v === "low" || v === "medium" || v === "high";
let manual: Quality | null = null;
try { const u = new URLSearchParams(location.search).get("q"); const s = localStorage.getItem(KEY); manual = ok(u) ? u : ok(s) ? s : null; } catch { /* storage blocked */ }
let current: Quality = manual ?? "medium";
const subs = new Set<(q: Quality) => void>();

export const initialQuality = (): Quality => current;
/** true when the player (or the URL) fixed the preset: auto-tuning must leave it alone */
export const isManualQuality = (): boolean => manual != null;
/** auto-tuning result; ignored when a preset is fixed */
export function autoQuality(q: Quality) { if (manual || q === current) return; current = q; subs.forEach((f) => f(q)); }
export function setQuality(q: Quality | "auto") {
  if (q === "auto") {
    manual = null; try { localStorage.removeItem(KEY); const u = new URL(location.href); u.searchParams.delete("q"); history.replaceState(null, "", u); } catch { /* ignore */ }
    return;
  }
  if (!ok(q)) return;
  manual = q;
  try { localStorage.setItem(KEY, q); const u = new URL(location.href); u.searchParams.set("q", q); history.replaceState(null, "", u); } catch { /* ignore */ }
  if (q !== current) { current = q; subs.forEach((f) => f(q)); }
}
export function subscribeQuality(f: (q: Quality) => void) { subs.add(f); return () => { subs.delete(f); }; }
export function installQualityApi() {
  const w = window as unknown as Record<string, unknown>;
  w.__setQuality = setQuality;
  w.__getQuality = () => ({ quality: current, manual });
}

/** per-preset knobs read by Lighting, Post, Props and the particle systems */
export interface Preset { shadowMap: number; shadowRange: number; lamps: number; ssao: boolean; smaa: boolean; bloom: boolean; grade: boolean; particles: number; envSize: number; trees: boolean }
export const PRESETS: Record<Quality, Preset> = {
  low: { shadowMap: 0, shadowRange: 0, lamps: 0, ssao: false, smaa: false, bloom: false, grade: false, particles: 0, envSize: 0, trees: false },
  medium: { shadowMap: 2048, shadowRange: 30, lamps: 2, ssao: false, smaa: true, bloom: true, grade: true, particles: 120, envSize: 64, trees: true },
  high: { shadowMap: 4096, shadowRange: 36, lamps: 4, ssao: true, smaa: true, bloom: true, grade: true, particles: 300, envSize: 128, trees: true },
};

/** React hook: the current preset (re-renders on change) */
export function useQuality(): Quality { return useSyncExternalStore(subscribeQuality, initialQuality); }
