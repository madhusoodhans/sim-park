/** Defensive reads of the island layout from walk/world.ts (workstream I). Works with the old town layout too. */
import * as WORLD from "../walk/world";

/* eslint-disable @typescript-eslint/no-explicit-any */
const w = WORLD as unknown as Record<string, any>;
export type P2 = [number, number];
const pt = (p: any): P2 => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [Number(p.x), Number(p.z ?? p.y)]);

export const coast = (): P2[] => ((w.COAST ?? w.LAND ?? []) as any[]).map(pt);
export const roads = (): [number, number, number, number][] => ((w.ROAD_SEGS ?? []) as any[]).map((r) => (Array.isArray(r) ? [r[0], r[1], r[2], r[3]] : [r.x1, r.z1, r.x2, r.z2]) as [number, number, number, number]);
export function anchor(id: string): { x: number; z: number } | null {
  const a = w.PLACE_ANCHOR?.[id];
  if (a) return { x: Number(a.x), z: Number(a.z) };
  try { const s = w.spotOf?.(id); if (s) return { x: s.x, z: s.z }; } catch { /* ignore */ }
  const sp = w.SPOTS3?.[id]; return sp ? { x: sp.cx, z: sp.cz } : null;
}
export const placeIds = (): string[] => Object.keys(w.PLACE_ANCHOR ?? w.SPOTS3 ?? {});
export const boat = (): { x: number; z: number } => { const b = w.BOAT ?? w.PROJECTOR; return b ? { x: b.x, z: b.z } : (anchor("theatre") ?? { x: 0, z: 0 }); };
export const jetty = (): { x: number; z: number } => { const j = w.JETTY ?? w.SPAWN; return j ? { x: j.x, z: j.z } : { x: 0, z: 0 }; };
export function bounds() {
  const c = coast();
  if (!c.length) return { cx: 0, cz: 0, r: 70, minx: -70, maxx: 70, minz: -60, maxz: 60 };
  const xs = c.map((p) => p[0]), zs = c.map((p) => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), minz = Math.min(...zs), maxz = Math.max(...zs);
  const cx = (minx + maxx) / 2, cz = (minz + maxz) / 2;
  return { cx, cz, r: Math.max(maxx - minx, maxz - minz) / 2, minx, maxx, minz, maxz };
}

/** put the player back at the start spot (the Motel door): W exposes window.__respawn(); else the world's SPAWN */
export function respawn() {
  const win = window as unknown as { __respawn?: () => void; __walk?: { player: { x: number; z: number; yaw?: number } } };
  if (win.__respawn) { win.__respawn(); return; }
  const tw = window as unknown as { __teleport?: (x: number, z: number, yaw?: number) => void; __SPAWN?: { x: number; z: number; yaw?: number } };
  if (tw.__teleport && tw.__SPAWN) { tw.__teleport(tw.__SPAWN.x, tw.__SPAWN.z, tw.__SPAWN.yaw); return; }
  const sp = (w.SPAWN ?? w.JETTY) as { x: number; z: number; yaw?: number } | undefined, pl = win.__walk?.player;
  if (sp && pl) { pl.x = sp.x; pl.z = sp.z; if (sp.yaw != null) pl.yaw = sp.yaw; }
}
export function focusOn(x: number, z: number, ms = 2200) { (window as unknown as { __focusOn?: (x: number, z: number, ms?: number) => void }).__focusOn?.(x, z, ms); }
