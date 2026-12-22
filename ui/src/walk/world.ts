/* Questopia island, in metres: x is east, z is south. Collision, routing and crowd spots for the walk. The look lives in ./island/**. */
import { COAST, GREEN, HILL, JETTY_ARM, JETTY_POS, JETTY_RECT, LIGHTHOUSE, MARKET, POND_C, ROADS, SPECS, BOAT_POS, SHORE_Z, streetZ, coastSD, hillH, inPoly, polyDist, terrainH, SEA_LEVEL } from "./island/layout";
import type { Spec, V2 } from "./island/layout";

export { COAST, ROADS, terrainH, SEA_LEVEL };
export const groundY = terrainH;
import { DECKS } from "./island/decks";
/** the height of the surface a person stands on at (x, z): terrain, the jetty, or a veranda / terrace slab (people sit on top of it, never sink into it) */
export function standY(x: number, z: number): number {
  let y = terrainH(x, z);
  const J = JETTY_RECT, A = JETTY_ARM;
  if ((Math.abs(x - J.x) < J.w / 2 + 0.05 && z > J.z0 && z < J.z1) || (x > A.x0 && x < J.x && Math.abs(z - A.z) < A.w / 2 + 0.05)) y = Math.max(y, 0);
  for (const d of DECKS) if (x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1 && d.y > y) y = d.y;
  return y;
}
(window as unknown as { __standY: unknown; __decks: unknown }).__standY = standY; (window as unknown as { __decks: unknown }).__decks = DECKS;   // dev hooks

/* ---------- legacy shapes (the 2D town art and the radar still read these) ---------- */
export interface Box { id: string; x: number; z: number; w: number; d: number; h: number; wall: string; roof: string; kind: string; rot?: number }
const sw = (s: Spec) => Math.abs(Math.sin(s.ry)) > 0.5;
const toBox = (s: Spec): Box => ({ id: s.id, x: s.x, z: s.z, w: sw(s) ? s.d : s.w, d: sw(s) ? s.w : s.d, h: s.h + 2, wall: s.wall, roof: s.roofCol, kind: s.key, rot: s.ry });
export const BUILDINGS: Box[] = SPECS.filter((s) => s.id !== "homes").map(toBox);
export const HOMES: Box[] = SPECS.filter((s) => s.id === "homes").map(toBox);
export const WEST_X = -38.5, EAST_X = 42;
export const ROAD_SEGS: [number, number, number, number][] = ROADS.flatMap((r) => r.pts.slice(0, -1).map((p, i) => [p[0], p[1], r.pts[i + 1][0], r.pts[i + 1][1]] as [number, number, number, number]));
export const PARK = { x: GREEN.x, z: GREEN.z, hw: GREEN.hw, hd: GREEN.hd };
export const POND = { x: POND_C.x, z: POND_C.z, rx: POND_C.rx, rz: POND_C.rz };
export const LAND: [number, number][] = COAST;
export const CARS: { m: string; x: number; z: number; ry: number }[] = [];
export const TREES: [number, number, number][] = [];
export const SQUARE = { x: MARKET.x, z: MARKET.z, hw: MARKET.hw, hd: MARKET.hd };
export const mx = (x: number) => (x - 600) / 10;
export const mz = (y: number) => (y - 380) / 10;

/* ---------- key points ---------- */
export const JETTY = { x: JETTY_POS.x, z: JETTY_POS.z };
export const SPAWN = { x: JETTY.x, z: JETTY.z, yaw: Math.PI };   // on the land end of the jetty, looking up the lane to the village
/** the escape boat, moored on the east side of the jetty near its end; the player stands on the deck beside it */
export const BOAT = { x: BOAT_POS.x, z: BOAT_POS.z, ry: BOAT_POS.ry, useX: JETTY_RECT.x + 0.2, useZ: BOAT_POS.z, reach: 4.6 };
(window as unknown as { __BOAT: unknown }).__BOAT = BOAT;   // dev hook for scripts/win_flow.py
export const PROJECTOR = BOAT;
export const EDGE = { x: 120, zN: -100, zS: 120 };

const doorOf = (s: Spec, off = 1.4): { x: number; z: number } => {
  const u = s.doorU ?? 0, fx = Math.sin(s.ry), fz = Math.cos(s.ry), rx = Math.cos(s.ry), rz = -Math.sin(s.ry);
  return { x: s.x + fx * (s.d / 2 + off) + rx * u, z: s.z + fz * (s.d / 2 + off) + rz * u };
};
export const DOORS: Record<string, { x: number; z: number }> = {};
for (const s of SPECS) if (s.id !== "homes") DOORS[s.id] = doorOf(s, 1.6);
export const PLACE_ANCHOR: Record<string, { x: number; z: number }> = {
  ...DOORS,
  theatre: { x: JETTY_RECT.x, z: SHORE_Z + 2 },
  park: { x: GREEN.x, z: GREEN.z + 7 },
  market: { x: MARKET.x, z: MARKET.z },
  homes: { x: 43.4, z: 17 },
};

/** where the people of each place stand: in front of the doors, on the street side */
const front = (id: string, hw: number, hd = 1.3, back = 2.2): { cx: number; cz: number; hw: number; hd: number } => {
  const s = SPECS.find((q) => q.id === id)!, d = doorOf(s, back), horiz = sw(s);
  return { cx: d.x, cz: d.z, hw: horiz ? hd : hw, hd: horiz ? hw : hd };
};
export const SPOTS3: Record<string, { cx: number; cz: number; hw: number; hd: number }> = {
  cafe: front("cafe", 3), bank: front("bank", 3), supermarket: front("supermarket", 4.5), city_hall: front("city_hall", 4.5), office: front("office", 3.5), library: front("library", 3),
  police: front("police", 3), restaurant: front("restaurant", 4), garage: front("garage", 3.5, 1.3, 2.4), gym: front("gym", 6, 1.2, 2.6), hospital: front("hospital", 5), school: front("school", 5),
  theatre: { cx: JETTY_RECT.x, cz: SHORE_Z + 4.5, hw: 1.2, hd: 3.2 },
  park: { cx: GREEN.x, cz: GREEN.z + 6, hw: 7, hd: 1.5 },
  homes: { cx: 43.2, cz: 17, hw: 1.2, hd: 6 },
  market: { cx: MARKET.x, cz: MARKET.z - 2.2, hw: 5.5, hd: 1.2 },
};
const ZONE_R: Record<string, number> = { park: 13, homes: 14, hospital: 9, school: 9, market: 10, theatre: 9 };
export function spotOf(id: string): { x: number; z: number; cols: number } {
  const s = SPOTS3[id] ?? SPOTS3.park;
  return { x: s.cx, z: s.cz, cols: 4 };
}
export function zoneOf(x: number, z: number): string | null {
  let best: string | null = null, bd = 1e9;
  for (const [id, s] of Object.entries(SPOTS3)) {
    if (id === "market") continue;
    const d = Math.hypot(x - s.cx, z - s.cz) / (ZONE_R[id] ?? 7);
    if (d < 1 && d < bd) { bd = d; best = id; }
  }
  return best;
}

/* ---------- solids ---------- */
interface Solid { x: number; z: number; hw: number; hd: number; h: number }
const SOLIDS: Solid[] = [
  ...SPECS.map((s) => ({ x: s.x, z: s.z, hw: (sw(s) ? s.d : s.w) / 2, hd: (sw(s) ? s.w : s.d) / 2, h: s.h + 2 })),
  { x: POND_C.x, z: POND_C.z, hw: POND_C.rx * 0.95, hd: POND_C.rz * 0.95, h: 0 },
  { x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, hw: LIGHTHOUSE.r, hd: LIGHTHOUSE.r, h: LIGHTHOUSE.h },
  { x: 14.5, z: 41, hw: 3, hd: 1.2, h: 3 },    // the hull on stands in the boatyard
  ...[-19, -14, -9].map((x) => ({ x, z: MARKET.z + 1.4, hw: 1.3, hd: 0.8, h: 2.5 })),   // market stalls
];
const BMIN = { x: -110, z: -80 }, BW = 440, BH = 360, CELL = 0.5;
const inJetty = (x: number, z: number, m = 0) =>
  (Math.abs(x - JETTY_RECT.x) < JETTY_RECT.w / 2 - m && z > JETTY_RECT.z0 && z < JETTY_RECT.z1 - m) || (x > JETTY_ARM.x0 + m && x < JETTY_ARM.x1 && Math.abs(z - JETTY_ARM.z) < JETTY_ARM.w / 2 - m);
const grid = new Uint8Array(BW * BH);
for (let j = 0; j < BH; j++) for (let i = 0; i < BW; i++) {
  const x = BMIN.x + (i + 0.5) * CELL, z = BMIN.z + (j + 0.5) * CELL;
  let ok = false;
  if (x > -90 && x < 90 && z > -70 && z < 80 && inPoly(x, z, COAST) && polyDist(x, z, COAST, true) > 0.5) ok = hillH(x, z) < 0.35 && Math.hypot((x - LIGHTHOUSE.x), (z - LIGHTHOUSE.z)) > LIGHTHOUSE.r;
  else if (inJetty(x, z, 0)) ok = true;
  grid[j * BW + i] = ok ? 1 : 0;
}
const gridOk = (x: number, z: number) => { const i = Math.floor((x - BMIN.x) / CELL), j = Math.floor((z - BMIN.z) / CELL); return i >= 0 && j >= 0 && i < BW && j < BH && grid[j * BW + i] === 1; };
void HILL; void coastSD;
export function onLand(x: number, z: number): boolean { return gridOk(x, z); }
/** in the sea (not on the island nor the jetty) */
export function pastEdge(x: number, z: number): boolean { return !(inPoly(x, z, COAST) || inJetty(x, z)); }
export function edgeFog(_x: number, _z: number): number { return 0; }

/** move a player disc from (x,z) to (nx,nz), sliding along walls and the shoreline */
export function resolve(x: number, z: number, nx: number, nz: number, r = 0.4): { x: number; z: number } {
  const ok = (px: number, pz: number) => {
    if (!gridOk(px, pz)) return false;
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
const freeAt = (x: number, z: number, r: number): boolean => {
  if (!gridOk(x, z)) return false;
  for (const s of SOLIDS) if (Math.abs(x - s.x) < s.hw + r && Math.abs(z - s.z) < s.hd + r) return false;
  return true;
};
function clearLine(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const n = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 0.8);
  for (let i = 1; i < n; i++) { const t = i / n; if (!freeAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.25)) return false; }
  return true;
}

/* ---------- NPC routes: a small road graph ---------- */
interface Node { x: number; z: number; adj: [number, number][] }
const NODES: Node[] = [];
const JET_PTS: V2[] = [[JETTY_RECT.x, 50], [JETTY_RECT.x, SHORE_Z + 2], [JETTY_RECT.x, SHORE_Z + 24]];
const addPath = (pts: V2[]): number[] => {
  const ids: number[] = [];
  for (const p of pts) { NODES.push({ x: p[0], z: p[1], adj: [] }); ids.push(NODES.length - 1); }
  for (let i = 0; i + 1 < ids.length; i++) link(ids[i], ids[i + 1]);
  return ids;
};
function link(a: number, b: number) { const d = Math.hypot(NODES[a].x - NODES[b].x, NODES[a].z - NODES[b].z); NODES[a].adj.push([b, d]); NODES[b].adj.push([a, d]); }
const roadIds = ROADS.map((r) => addPath(r.pts));
const jetIds = addPath(JET_PTS);
// join every road end (and the jetty end) to the nearest other road segment
const ends: number[] = [...roadIds.map((ids) => [ids[0], ids[ids.length - 1]]).flat(), jetIds[0]];
for (const e of ends) {
  let best: [number, number] | null = null, bd = 6;
  NODES.forEach((n, i) => { if (i === e || n.adj.some((q) => q[0] === e)) return; const d = Math.hypot(n.x - NODES[e].x, n.z - NODES[e].z); if (d < bd) { bd = d; best = [i, d]; } });
  if (best) link(e, (best as [number, number])[0]);
}
// junction fix: a lane that starts on the middle of a street joins its two nearest vertices
for (const ids of roadIds.slice(1)) for (const e of [ids[0], ids[ids.length - 1]]) {
  const near = NODES.map((n, i) => ({ i, d: Math.hypot(n.x - NODES[e].x, n.z - NODES[e].z) })).filter((o) => o.i !== e && !ids.includes(o.i)).sort((a, b) => a.d - b.d).slice(0, 2);
  for (const o of near) if (o.d < 18 && !NODES[e].adj.some((q) => q[0] === o.i)) link(e, o.i);
}
function nearestNode(p: { x: number; z: number }): number {
  let best = 0, bd = 1e9;
  NODES.forEach((n, i) => { const d = Math.hypot(n.x - p.x, n.z - p.z) + (clearLine(p, n) ? 0 : 14); if (d < bd) { bd = d; best = i; } });
  return best;
}
export function route(a: { x: number; z: number }, b: { x: number; z: number }): { x: number; z: number }[] {
  if (Math.hypot(a.x - b.x, a.z - b.z) < 7 && clearLine(a, b)) return [{ x: b.x, z: b.z }];
  const s = nearestNode(a), t = nearestNode(b);
  const dist = new Map<number, number>([[s, 0]]), prev = new Map<number, number>(), open = new Set<number>([s]), done = new Set<number>();
  while (open.size) {
    let u = -1, ud = 1e9;
    for (const o of open) { const d = dist.get(o)!; if (d < ud) { ud = d; u = o; } }
    open.delete(u); done.add(u);
    if (u === t) break;
    for (const [v, w] of NODES[u].adj) { if (done.has(v)) continue; const nd = ud + w; if (nd < (dist.get(v) ?? 1e9)) { dist.set(v, nd); prev.set(v, u); open.add(v); } }
  }
  const path: number[] = [];
  for (let c: number | undefined = t; c !== undefined; c = prev.get(c)) { path.push(c); if (c === s) break; }
  path.reverse();
  const out = path.map((i) => ({ x: NODES[i].x, z: NODES[i].z }));
  // trim the first/last node if the straight line is shorter
  if (out.length > 1 && clearLine(a, out[1])) out.shift();
  if (out.length > 1 && clearLine(out[out.length - 2], b)) out.pop();
  out.push({ x: b.x, z: b.z });
  return out;
}

/* ---------- lamps (post lanterns) ---------- */
function along(pts: V2[], d: number): { x: number; z: number; nx: number; nz: number } {
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz);
    if (acc + l >= d) { const t = (d - acc) / l; return { x: pts[i][0] + dx * t, z: pts[i][1] + dz * t, nx: -dz / l, nz: dx / l }; }
    acc += l;
  }
  const p = pts[pts.length - 1]; return { x: p[0], z: p[1], nx: 0, nz: 1 };
}
const plen = (pts: V2[]) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
export const LAMPS: [number, number][] = (() => {
  const o: [number, number][] = [];
  const line = (id: string, step: number, from: number, side: number) => {
    const r = ROADS.find((q) => q.id === id)!, L = plen(r.pts);
    for (let d = from, i = 0; d < L - 4; d += step, i++) { const p = along(r.pts, d), sd = side || (i % 2 ? 1 : -1), off = sd * (r.w / 2 + 0.7); o.push([p.x + p.nx * off, p.z + p.nz * off]); }
  };
  line("main", 15, 8, 0); line("harbour", 13, 10, 1); line("terrace", 20, 6, 1); line("hill", 12, 5, 1); line("east", 14, 8, 1); line("west", 14, 8, -1);
  for (let z = SHORE_Z + 4; z <= SHORE_Z + 28; z += 8) o.push([JETTY_RECT.x - 1.35, z]);
  return o;
})();

/* ---------- crowds: small natural clusters in front of each door ---------- */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function seedOf(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export interface Spot { x: number; z: number; fx: number; fz: number }
const layoutCache = new Map<string, Map<string, Spot>>();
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
    for (let tries = 0; tries < 160 && !c; tries++) {
      if (tries % 30 === 29) grow += 0.5;
      const x = sp.cx + (rnd() - 0.5) * 2 * sp.hw * grow, z = sp.cz + (rnd() - 0.5) * 2 * sp.hd * grow;
      if (freeAt(x, z, 1.1) && centers.every((q) => Math.hypot(q.x - x, q.z - z) > 2.4)) c = { x, z };
    }
    if (!c) { c = { x: sp.cx, z: sp.cz }; for (let k = 0; k < 40 && !freeAt(c.x, c.z, 0.8); k++) { c = { x: sp.cx + (rnd() - 0.5) * 10, z: sp.cz + (rnd() - 0.5) * 10 }; } }
    centers.push(c);
    const a0 = rnd() * Math.PI * 2, rad = n === 2 ? 0.7 : 0.9;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k * Math.PI * 2) / n;
      let px = c.x + Math.cos(a) * rad, pz = c.z + Math.sin(a) * rad;
      if (!freeAt(px, pz, 0.3)) { px = c.x; pz = c.z; }
      out.set(sorted[i + k], { x: px, z: pz, fx: c.x, fz: c.z });
    }
    i += n;
  }
  if (layoutCache.size > 200) layoutCache.clear();
  layoutCache.set(key, out);
  return out;
}

/** is a camera position inside a building or the hill? */
export function camBlocked(x: number, y: number, z: number): boolean {
  for (const s of SOLIDS) if (s.h >= 3 && y < s.h && Math.abs(x - s.x) < s.hw + 0.6 && Math.abs(z - s.z) < s.hd + 0.6) return true;
  if (y < hillH(x, z) + 0.5) return true;
  return y < 0.4 && !pastEdge(x, z);
}
export function clearAlong(tx: number, ty: number, tz: number, cx: number, cy: number, cz: number): number {
  let best = 1;
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (camBlocked(tx + (cx - tx) * t, ty + (cy - ty) * t, tz + (cz - tz) * t)) { best = Math.max(0, (i - 1.5) / steps); break; }
  }
  return best;
}
