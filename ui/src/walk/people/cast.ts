import { useSyncExternalStore } from "react";
import { hash } from "../../avatar";

/* Casting: who wears which Rocketbox avatar (public/assets/characters/cast.json, written by scripts/art/cast.py). */
export type Kind = "npc" | "player" | "director";
export interface Cloth { hue?: number; sat?: number; mul?: string; col?: string }
export interface Spec { avatar: string; g: "m" | "f"; h: number; cloth?: Cloth; hair?: string; acc: string[]; hue: boolean }
interface CastFile { people: Record<string, { avatar: string; h?: number; cloth?: Cloth; hair?: string; acc?: string[] }>; pool: { f: string[]; m: string[] } }

export const BASE = import.meta.env.BASE_URL + "assets/characters/";
let CAST: CastFile | null = null;
const subs = new Set<() => void>();
fetch(BASE + "cast.json").then((r) => r.json()).then((j: CastFile) => { CAST = j; subs.forEach((f) => f()); }).catch(() => { CAST = { people: {}, pool: { f: [], m: [] } }; subs.forEach((f) => f()); });
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const HAIRS = ["#2a1a12", "#3b2416", "#5a3a22", "#8a5a2b", "#c9a45a", "#1b1b1f", "#7a3a22", "#b9b9bd"];

const memo = new Map<string, Spec>();
/** the spec for a person, or null while cast.json is still loading */
export function specFor(id: string, role: string, kind: Kind): Spec | null {
  if (!CAST) return null;
  const key = kind + ":" + id;
  const hit = memo.get(key); if (hit) return hit;
  const p = kind === "player" ? (CAST.people[id] ?? CAST.people["traveller-you"]) : kind === "director" ? CAST.people.director : CAST.people[id];
  const h = hash(id), r = role.toLowerCase();
  let s: Spec;
  if (id === "old-pete" && !p) {   // the fisherman who brings the player to the island (arrival cutscene)
    s = { avatar: "Male_Adult_09", g: "m", h: 1.7, cloth: { col: "#c9972a" }, hair: "#d6d6da", acc: ["cap:#2f3f5a"], hue: true };
  } else if (p) {
    const g = p.avatar.includes("Female") ? "f" : "m";
    s = { avatar: p.avatar, g, h: p.h ?? (g === "m" ? 1.77 + (h % 7) / 100 : 1.64 + (h % 7) / 100), cloth: p.cloth, hair: p.hair, acc: p.acc ?? [], hue: !!p.cloth };
  } else {   // visitors and anyone not cast: a day-tripper from the pool, tinted by the id
    const g: "m" | "f" = h & 1 ? "f" : "m", pool = CAST.pool[g].length ? CAST.pool[g] : CAST.pool.m.concat(CAST.pool.f);
    const av = pool[(h >>> 3) % Math.max(1, pool.length)] ?? "Male_Adult_01";
    const acc: string[] = []; if (/driver|courier|delivery/.test(r)) acc.push("cap:#c0652b"); if (/student|hiker/.test(r)) acc.push("backpack:#3d6fa8");
    s = { avatar: av, g: av.includes("Female") ? "f" : "m", h: (av.includes("Female") ? 1.62 : 1.74) + ((h >>> 9) % 9) / 100, cloth: { hue: ((h >>> 5) % 12) * 30, sat: 1 }, hair: (h >>> 12) % 3 === 0 ? HAIRS[(h >>> 14) % HAIRS.length] : undefined, acc, hue: true };
    if (av.includes("Child")) s.h = 1.45;
  }
  memo.set(key, s);
  return s;
}
/** React hook: re-renders once when cast.json arrives */
export function useSpec(id: string, role: string, kind: Kind): Spec | null {
  useSyncExternalStore(sub, () => CAST);
  return specFor(id, role, kind);
}

/** ids that have an entry in cast.json (debug lineups) */
export function castIds(): string[] { return CAST ? Object.keys(CAST.people).filter((i) => i !== "traveller-you" && i !== "director") : []; }
