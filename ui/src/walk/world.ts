/* Sim Park as a street plan, in metres. x is east, z is south. One high street (z = 0) runs from the spawn point at the west end past
   the shops, the park and the city centre; two cross streets lead to the hospital, the school and the homes. */
import { CITY_DIMS } from "./cityDims";

export const mx = (x: number) => (x - 600) / 10;   // 2D art coordinates (legacy)
export const mz = (y: number) => (y - 380) / 10;

export interface Box { id: string; x: number; z: number; w: number; d: number; h: number; wall: string; roof: string; kind: string; model?: string; scale?: number; ox?: number; oz?: number; rot?: number }

/** Kenney City Kit models (CC0). A model's front (door side) faces +z before rotation. `fo` turns it if a model's door is on another side. */
function mk(id: string, kind: string, model: string, s: number, along: number, line: number, facing: "S" | "N" | "E" | "W", fo = 0): Box {
  const [x0, z0, x1, z1, y1] = CITY_DIMS[model];
  const base = facing === "S" ? 0 : facing === "N" ? Math.PI : facing === "E" ? Math.PI / 2 : -Math.PI / 2;
  const rot = base + fo;
  const w0 = (x1 - x0) * s, d0 = (z1 - z0) * s;
  const swap = facing === "E" || facing === "W";
  const w = swap ? d0 : w0, d = swap ? w0 : d0;
  const cx = ((x0 + x1) / 2) * s, cz = ((z0 + z1) / 2) * s;
  const c = Math.cos(rot), sn = Math.sin(rot);
  const ox = -(cx * c + cz * sn), oz = -(-cx * sn + cz * c);
  let x: number, z: number;
  if (facing === "S") { x = along; z = line - d / 2; }
  else if (facing === "N") { x = along; z = line + d / 2; }
  else if (facing === "E") { x = line - w / 2; z = along; }
  else { x = line + w / 2; z = along; }
  return { id, x, z, w, d, h: y1 * s, wall: "#fff", roof: "#fff", kind, model, scale: s, ox, oz, rot };
}
export const HS = 7.5;   // shop fronts stand this far from the middle of the high street (8 m road plus 3 m sidewalks)
export const BUILDINGS: Box[] = [
  mk("cafe", "cafe", "commercial/building-c", 9, -46, -HS, "S"), mk("bank", "bank", "commercial/building-f", 8, -37, -HS, "S"), mk("supermarket", "supermarket", "commercial/building-e", 9, -18, -HS, "S"),
  mk("city_hall", "city_hall", "commercial/building-n", 7, -2, -HS, "S"), mk("theatre", "theatre", "commercial/building-j", 6.5, 13.2, -HS, "S"), mk("office", "office", "commercial/building-skyscraper-b", 7, 36, -HS, "S"),
  mk("garage", "garage", "commercial/building-a", 8, -46, HS, "N"), mk("police", "police", "commercial/building-h", 8, -37, HS, "N"), mk("gym", "gym", "commercial/building-d", 8, -18, HS, "N"), mk("library", "library", "commercial/building-g", 6.5, -10, HS, "N"), mk("restaurant", "restaurant", "commercial/building-b", 8, -2, HS, "N"),
  mk("hospital", "hospital", "commercial/building-i", 8, -29.5, -27, "S"), mk("school", "school", "commercial/building-l", 7, -29.5, 27, "N"),
];
export const HOMES: Box[] = [
  mk("homes", "home0", "suburban/building-type-a", 7, -15, -37.5, "E"), mk("homes", "home1", "suburban/building-type-d", 7, -26, -21.5, "W"),
  mk("homes", "home2", "suburban/building-type-b", 7, 14, 31.5, "W"), mk("homes", "home3", "suburban/building-type-e", 7, 24, 31.5, "W"), mk("homes", "home4", "suburban/building-type-c", 7, 34, 31.5, "W"),
];

export const WEST_X = -29.5, EAST_X = 24;                 // cross streets
export const ROAD_Z = 0;
export const ROAD_SEGS: [number, number, number, number][] = [[-57, 0, 57, 0], [WEST_X, -28, WEST_X, 28], [EAST_X, 0, EAST_X, 37]];
export const PARK = { x: 12, z: 19.5, hw: 7.5, hd: 10.5 };
export const POND = { x: 12, z: 21, rx: 4.5, rz: 3.2 };
export const LAND: [number, number][] = [[-80, -60], [80, -60], [80, 60], [-80, 60]];
export const POINT: [number, number][] = [];
export const SQUARE = { x: -2, z: 0, hw: 10, hd: 9 };
export const PLAZA = SQUARE;
export const ROAD_X = SQUARE.x;
export const SPAWN = { x: -54, z: 0, yaw: Math.PI / 2 };   // start of the high street, heading east
export const CARS: { m: string; x: number; z: number; ry: number }[] = [
  { m: "cars/sedan", x: -48, z: 3, ry: Math.PI / 2 }, { m: "cars/suv", x: -40, z: -3, ry: -Math.PI / 2 }, { m: "cars/taxi", x: -22, z: 3, ry: Math.PI / 2 }, { m: "cars/hatchback-sports", x: -12, z: -3, ry: -Math.PI / 2 },
  { m: "cars/van", x: -5, z: 3, ry: Math.PI / 2 }, { m: "cars/police", x: -37, z: 3, ry: Math.PI / 2 }, { m: "cars/delivery", x: -16, z: -3, ry: -Math.PI / 2 }, { m: "cars/sedan", x: 10, z: 3, ry: Math.PI / 2 },
  { m: "cars/suv", x: 18, z: -3, ry: -Math.PI / 2 }, { m: "cars/ambulance", x: -30.5, z: -20, ry: 0 }, { m: "cars/hatchback-sports", x: 31, z: 3, ry: Math.PI / 2 }, { m: "cars/taxi", x: 27, z: 22, ry: Math.PI }, { m: "cars/sedan", x: 21, z: 30, ry: 0 },
];

function inRect(x: number, z: number, r: { x: number; z: number; hw: number; hd: number }, m = 0) { return Math.abs(x - r.x) < r.hw + m && Math.abs(z - r.z) < r.hd + m; }
export const TREES: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  let a = 4242; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const inB = (x: number, z: number, m: number) => [...BUILDINGS, ...HOMES].some((b) => Math.abs(x - b.x) < b.w / 2 + m && Math.abs(z - b.z) < b.d / 2 + m);
  const onRoad = (x: number, z: number) => Math.abs(z) < 7.2 || (Math.abs(x - WEST_X) < 7.2 && Math.abs(z) < 30) || (Math.abs(x - EAST_X) < 7.2 && z > 0 && z < 39);
  // sidewalk trees along the high street, then yard and park trees
  for (let x = -52; x <= 52; x += 12) for (const z of [-6.9, 6.9]) { if (!inB(x, z, 0.5)) out.push([x + (z > 0 ? 3 : 0), z, 0.9 + r() * 0.3]); }
  for (let i = 0; i < 1200 && out.length < 90; i++) {
    const x = -56 + r() * 114, z = -37 + r() * 74;
    if (onRoad(x, z) || inB(x, z, 2.5) || (inRect(x, z, SQUARE, 1) && false)) continue;
    if (inRect(x, z, { x: POND.x, z: POND.z, hw: POND.rx + 1, hd: POND.rz + 1 })) continue;
    out.push([x, z, 0.8 + r() * 0.5]);
  }
  return out;
})();
export const LAMPS: [number, number][] = (() => { const o: [number, number][] = []; for (let x = -52, i = 0; x <= 54; x += 13, i++) o.push([x, i % 2 ? 4.4 : -4.4]); for (let z = -22; z <= 22; z += 14) o.push([WEST_X + 4.6, z]); for (let z = 6; z <= 34; z += 14) o.push([EAST_X - 4.6, z]); return o; })();

/** where the people of each place stand: sidewalks in front of the doors (centre and half sizes) */
export const SPOTS3: Record<string, { cx: number; cz: number; hw: number; hd: number }> = {
  cafe: { cx: -46, cz: -5.6, hw: 3.2, hd: 1 }, bank: { cx: -37, cz: -5.6, hw: 3, hd: 1 }, supermarket: { cx: -18, cz: -5.6, hw: 6, hd: 1 }, city_hall: { cx: -2, cz: -5.6, hw: 6.5, hd: 1 },
  theatre: { cx: 13, cz: -5.6, hw: 5.5, hd: 1 }, office: { cx: 36, cz: -5.6, hw: 3.5, hd: 1 },
  garage: { cx: -46, cz: 5.6, hw: 3, hd: 1 }, police: { cx: -37, cz: 5.6, hw: 3, hd: 1 }, gym: { cx: -18, cz: 5.6, hw: 3, hd: 1 }, restaurant: { cx: -2, cz: 5.6, hw: 3.5, hd: 1 },
  park: { cx: 12, cz: 17.5, hw: 6, hd: 7 }, hospital: { cx: -29.5, cz: -25, hw: 4, hd: 1.6 }, school: { cx: -29.5, cz: 25, hw: 4, hd: 1.6 },
  homes: { cx: 24, cz: 19, hw: 5.5, hd: 8 }, market: { cx: -2, cz: 0, hw: 6, hd: 3 },
};
const ZONE_R: Record<string, number> = { park: 13, homes: 14, hospital: 9, school: 9, market: 10 };

export function spotOf(id: string): { x: number; z: number; cols: number } {
  const s = SPOTS3[id] ?? SPOTS3.park;
  return { x: s.cx, z: s.cz, cols: 4 };
}
/** zones: where is a point? (nearest place anchor within radius) */
export function zoneOf(x: number, z: number): string | null {
  let best: string | null = null, bd = 1e9;
  for (const [id, s] of Object.entries(SPOTS3)) {
    if (id === "market") continue;
    const d = Math.hypot(x - s.cx, z - s.cz) / (ZONE_R[id] ?? 7);
    if (d < 1 && d < bd) { bd = d; best = id; }
  }
  return best;
}
export function onLand(x: number, z: number): boolean { return x > -60 && x < 62 && z > -40 && z < 40; }

/** Escape Sim Park: the old projector booth beside the Theatre (its use point is on the pavement in front of it) and the welcome sign at the town entrance */
export const PROJECTOR = { x: 23, z: -10, w: 3.2, d: 3.2, useX: 23, useZ: -6.3, reach: 4.4 };
export const WELCOME = { x: -54.5, z: -9.4, w: 7, ry: 0.35 };
/** the loop edge: walking past it fades out and returns the player to the welcome sign. Roads continue out to here, fading into fog. */
export const EDGE = { x: 68, zN: -47, zS: 47 };
/** how far past the street ends the fog starts to thicken (0 inside the town, 1 at the edge) */
export function edgeFog(x: number, z: number): number {
  const d = Math.max(Math.abs(x) - 54, Math.abs(z) - 33, 0);
  return Math.min(1, d / 13);
}
export function pastEdge(x: number, z: number): boolean { return Math.abs(x) > EDGE.x || z < EDGE.zN || z > EDGE.zS; }
/** solid things: building footprints and the pond. Cars, benches, lamps and trees are not solid. */
const SOLIDS: { x: number; z: number; hw: number; hd: number; h: number }[] = [
  ...[...BUILDINGS, ...HOMES].map((b) => ({ x: b.x, z: b.z, hw: b.w / 2, hd: b.d / 2, h: b.h + 2 })),
  { x: POND.x, z: POND.z, hw: POND.rx * 0.9, hd: POND.rz * 0.9, h: 0 },
  { x: PROJECTOR.x, z: PROJECTOR.z, hw: PROJECTOR.w / 2, hd: PROJECTOR.d / 2, h: 4 },
  { x: WELCOME.x, z: WELCOME.z, hw: WELCOME.w / 2, hd: 0.4, h: 0 },
];
/** the roads run on past the town; only road corridors are walkable out there */
const inCorridor = (px: number, pz: number) => (Math.abs(pz) < 3.6 && Math.abs(px) < EDGE.x + 6) || (Math.abs(px - WEST_X) < 3.6 && Math.abs(pz) < EDGE.zS + 6) || (Math.abs(px - EAST_X) < 3.6 && pz > 0 && pz < EDGE.zS + 6);

/** move a player disc from (x,z) to (nx,nz). It slides along walls: when a move is blocked, each axis is tried on its own. */
export function resolve(x: number, z: number, nx: number, nz: number, r = 0.4): { x: number; z: number } {
  const ok = (px: number, pz: number) => {
    if ((px < -58 || px > 60 || pz < -38 || pz > 38) && !inCorridor(px, pz)) return false;
    for (const s of SOLIDS) if (Math.abs(px - s.x) < s.hw + r && Math.abs(pz - s.z) < s.hd + r) return false;
    return true;
  };
  if (ok(nx, nz)) return { x: nx, z: nz };
  const tx = ok(nx, z), tz = ok(x, nz);
  if (tx && !tz) return { x: nx, z };
  if (tz && !tx) return { x, z: nz };
  if (tx && tz) return Math.abs(nx - x) > Math.abs(nz - z) ? { x: nx, z } : { x, z: nz };
  return { x, z };
}

/** NPC route along the sidewalks: to the nearest street, along it, then off to the target */
export function route(a: { x: number; z: number }, b: { x: number; z: number }): { x: number; z: number }[] {
  if (Math.hypot(a.x - b.x, a.z - b.z) < 6 && Math.abs(a.z) < 8 && Math.abs(b.z) < 8) return [{ x: b.x, z: b.z }];   // a short shuffle in the same crowd: walk straight, no detour to the pavement line
  const side = (p: { z: number }, q: { z: number }) => (Math.abs(p.z) > 6 ? Math.sign(p.z) : Math.abs(q.z) > 6 ? Math.sign(q.z) : 1) * 5.6;
  const chain = (p: { x: number; z: number }, other: { z: number }): { x: number; z: number }[] => {
    const sz = side(p, other);
    if (Math.abs(p.x - WEST_X) < 6 && Math.abs(p.z) > 8) return [{ x: WEST_X + (p.x > WEST_X ? 5.6 : -5.6), z: p.z }, { x: WEST_X + 5.6, z: sz }];
    if (Math.abs(p.x - EAST_X) < 7 && p.z > 8) return [{ x: EAST_X - 5.6, z: p.z }, { x: EAST_X - 5.6, z: sz }];
    return [{ x: p.x, z: sz }];
  };
  const ca = chain(a, b), cb = chain(b, a);
  return [...ca, ...cb.slice().reverse(), { x: b.x, z: b.z }];
}

/* ---------- crowds: small natural clusters on the pavements in front of each door ---------- */
const DOORS: [number, number][] = [...BUILDINGS, ...HOMES].map((b) => {
  const f = [Math.sin(b.rot ?? 0), Math.cos(b.rot ?? 0)];
  return [b.x + f[0] * (b.w * (Math.abs(f[0]) > 0.5 ? 0.5 : 0) + b.d * (Math.abs(f[1]) > 0.5 ? 0.5 : 0) * Math.sign(f[1] || 1) + 1.2 * Math.sign(f[0] || 1)) , b.z + f[1] * (b.d / 2 + 1.2)] as [number, number];
});
function freeAt(x: number, z: number, r: number): boolean {
  if (!onLand(x, z) || x < -57 || x > 58 || z < -36 || z > 36) return false;
  for (const s of SOLIDS) if (Math.abs(x - s.x) < s.hw + r && Math.abs(z - s.z) < s.hd + r) return false;
  return true;
}
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function seedOf(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
void DOORS;

export interface Spot { x: number; z: number; fx: number; fz: number }
const layoutCache = new Map<string, Map<string, Spot>>();
/** deterministic cluster layout for the people at one place; stable while the same people are there */
export function layoutPlace(place: string, ids: string[]): Map<string, Spot> {
  const sorted = [...ids].sort();
  const key = place + "|" + sorted.join(",");
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const sp = SPOTS3[place] ?? SPOTS3.park;
  const rnd = rng(seedOf(place));
  const centers: { x: number; z: number }[] = [];
  const out = new Map<string, Spot>();
  const sizes = [2, 3, 2, 3, 2];
  let i = 0, si = Math.floor(rnd() * sizes.length), grow = 1;
  while (i < sorted.length) {
    let n = Math.min(sizes[si++ % sizes.length], sorted.length - i);
    if (sorted.length - i - n === 1) n++;
    let c: { x: number; z: number } | null = null;
    for (let tries = 0; tries < 120 && !c; tries++) {
      if (tries % 30 === 29) grow += 0.5;
      const x = sp.cx + (rnd() - 0.5) * 2 * sp.hw * grow, z = sp.cz + (rnd() - 0.5) * 2 * sp.hd * grow;
      if (freeAt(x, z, 0.8) && centers.every((q) => Math.hypot(q.x - x, q.z - z) > 2.4)) c = { x, z };
    }
    if (!c) c = { x: sp.cx + (centers.length % 4) * 2.2 - 3, z: sp.cz + Math.floor(centers.length / 4) * 2.2 };
    centers.push(c);
    const a0 = rnd() * Math.PI * 2, rad = n === 2 ? 0.7 : 0.9;
    for (let k = 0; k < n; k++) { const a = a0 + (k * Math.PI * 2) / n; out.set(sorted[i + k], { x: c.x + Math.cos(a) * rad, z: c.z + Math.sin(a) * rad, fx: c.x, fz: c.z }); }
    i += n;
  }
  if (layoutCache.size > 200) layoutCache.clear();
  layoutCache.set(key, out);
  return out;
}

/** is a camera position inside a building volume? */
export function camBlocked(x: number, y: number, z: number): boolean {
  for (const s of SOLIDS) if (s.h >= 5 && y < s.h && Math.abs(x - s.x) < s.hw + 0.6 && Math.abs(z - s.z) < s.hd + 0.6) return true;
  return y < 0.4;
}
/** how far along the ray from the player the camera can go before entering a solid (0..1 of the ray) */
export function clearAlong(tx: number, ty: number, tz: number, cx: number, cy: number, cz: number): number {
  let best = 1;
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (camBlocked(tx + (cx - tx) * t, ty + (cy - ty) * t, tz + (cz - tz) * t)) { best = Math.max(0, (i - 1.5) / steps); break; }
  }
  return best;
}
