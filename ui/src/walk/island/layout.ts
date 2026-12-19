/* The island as data (metres, x east, z south). Pure functions, no three.js. world.ts builds the collision and routing API from this. */
export type V2 = [number, number];

/* ---------- coastline ---------- */
const bump = (t: number, c: number, w: number) => Math.exp(-(((Math.atan2(Math.sin(t - c), Math.cos(t - c))) / w) ** 2));
function coastAt(t: number): V2 {
  const rz = Math.sin(t) > 0 ? 56 : 50;
  let k = 1 + 0.05 * Math.sin(3 * t + 1) + 0.04 * Math.sin(5 * t + 2.3) + 0.02 * Math.sin(8 * t);
  k += 0.16 * bump(t, -0.5, 0.2);                 // the rocky point (lighthouse) in the north-east
  k -= 0.07 * bump(t, 1.95, 0.16);                // a small cove on the south-west shore
  k += 0.05 * bump(t, 1.35, 0.2);
  return [Math.cos(t) * 74 * k, Math.sin(t) * rz * k];
}
export const COAST: V2[] = Array.from({ length: 144 }, (_, i) => coastAt((i / 144) * Math.PI * 2));

export function segDist(px: number, pz: number, a: V2, b: V2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2)) : 0;
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}
export function polyDist(px: number, pz: number, poly: V2[], closed = false): number {
  let d = 1e9;
  const n = poly.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) d = Math.min(d, segDist(px, pz, poly[i], poly[(i + 1) % n]));
  return d;
}
export function inPoly(px: number, pz: number, poly: V2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** signed distance to the coast: negative inland, positive in the sea */
export function coastSD(x: number, z: number): number { const d = polyDist(x, z, COAST, true); return inPoly(x, z, COAST) ? -d : d; }

/* ---------- roads (centre lines) ---------- */
export interface Road { id: string; pts: V2[]; w: number; kind: "street" | "lane" | "path" }
export const ROADS: Road[] = [
  { id: "main", w: 3.9, kind: "street", pts: [[-64, 5], [-50, 3.6], [-36, 1.6], [-20, 0], [-4, -0.6], [12, 0.4], [28, 0.2], [44, -1.6], [56, -5], [60, -8]] },
  { id: "harbour", w: 3.3, kind: "lane", pts: [[-5, -0.6], [-5.5, 12], [-6.5, 26], [-8, 38], [-8, 50]] },
  { id: "hill", w: 3.2, kind: "lane", pts: [[34, 0.2], [34, -12], [34, -22]] },
  { id: "terrace", w: 3.2, kind: "lane", pts: [[34, -22], [14, -22], [-8, -22], [-30, -22], [-36, -22]] },
  { id: "west", w: 3.0, kind: "lane", pts: [[-38.5, 2.4], [-38.5, 14], [-40, 26], [-44, 34]] },
  { id: "east", w: 3.0, kind: "lane", pts: [[42, -1.4], [42, 12], [44, 24], [48, 34]] },
  { id: "point", w: 2.6, kind: "path", pts: [[58, -6.5], [62, -16], [65, -24]] },
  { id: "green", w: 2.2, kind: "path", pts: [[-5.3, 14], [8, 17], [20, 19], [31, 17], [42, 13]] },
  { id: "plaza", w: 5, kind: "path", pts: [[-19, 7], [-8, 8]] },
];
export function streetZ(x: number): number {
  const p = ROADS[0].pts;
  if (x <= p[0][0]) return p[0][1];
  for (let i = 0; i < p.length - 1; i++) if (x <= p[i + 1][0]) { const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0]); return p[i][1] + (p[i + 1][1] - p[i][1]) * t; }
  return p[p.length - 1][1];
}
export const roadDist = (x: number, z: number): number => { let d = 1e9; for (const r of ROADS) d = Math.min(d, polyDist(x, z, r.pts) - r.w / 2); return d; };

/* ---------- harbour ---------- */
const jx = -8;
function coastCrossZ(x: number): number { let z = 20; while (z < 90 && inPoly(x, z, COAST)) z += 0.25; return z; }
export const SHORE_Z = coastCrossZ(jx);
export const JETTY_RECT = { x: jx, z0: SHORE_Z - 5, z1: SHORE_Z + 30, w: 3.2 };
export const JETTY_ARM = { x0: jx - 9, x1: jx, z: SHORE_Z + 11, w: 2.4 };
export const JETTY_POS = { x: jx, z: SHORE_Z - 3.5 };

/* ---------- buildings ---------- */
export type WallMat = "limewash" | "plaster" | "siding" | "stone" | "brick";
export interface Spec {
  id: string; key: string; x: number; z: number; ry: number; w: number; d: number; floors: number; h: number;
  wallMat: WallMat; wall: string; trim: string; roof: "gable" | "hip" | "shed" | "flat" | "gableX"; roofMat: "roofTile" | "tin" | "thatch"; roofCol: string;
  sign?: string; signCol?: string; awning?: string; porch?: number; veranda?: boolean; shutters?: string; chimney?: boolean;
  feat?: "clock" | "modern" | "stilts" | "boatshed" | "hospital" | "school" | "motel" | "bank" | "store" | "cafe" | "diner" | "library" | "police" | "harbour";
  doorU?: number; door?: string;
}
const FACE = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 } as const;
/** a building whose door-side face stands at `front` (a point), looking in direction `f` */
function B(id: string, key: string, f: keyof typeof FACE, fx: number, fz: number, along: number, w: number, d: number, floors: number, o: Partial<Spec>): Spec {
  const ry = FACE[f], sx = Math.sin(ry), sz = Math.cos(ry);          // outward (door-side) direction
  const rx = Math.cos(ry), rz = -Math.sin(ry);                       // local +x in world
  const x = fx - sx * d / 2 + rx * along, z = fz - sz * d / 2 + rz * along;
  return { id, key, x, z, ry, w, d, floors, h: floors === 1 ? 3.1 : 5.9, wallMat: "limewash", wall: "#f2eadb", trim: "#ffffff", roof: "gable", roofMat: "roofTile", roofCol: "#ffffff", ...o };
}
const NZ = (x: number) => streetZ(x) - 4.3;   // front line of the north side
const SZ = (x: number) => streetZ(x) + 4.3;   // front line of the south side
export const SPECS: Spec[] = [
  /* north side of the main street (doors face south) */
  B("cafe", "cafe", "S", -46, NZ(-46), 0, 8, 7, 1, { wall: "#9fc9d8", trim: "#fdfbf4", roof: "hip", roofCol: "#e8b9a0", sign: "CAFE", signCol: "#2c5d73", awning: "#2f8aa0", feat: "cafe", shutters: "#f7f2e8" }),
  B("bank", "bank", "S", -34, NZ(-34), 0, 9, 8, 2, { wallMat: "plaster", wall: "#e0b66d", trim: "#fbf6e8", roof: "hip", roofCol: "#c9694a", sign: "BANK", signCol: "#3a2f22", feat: "bank", shutters: "#2f5a4a" }),
  B("supermarket", "store", "S", -19, NZ(-19), 0, 12, 9, 1, { wallMat: "plaster", wall: "#a9d4be", trim: "#fff9ea", roof: "gable", roofMat: "tin", roofCol: "#b9594a", sign: "GENERAL STORE", signCol: "#7a2e24", veranda: true, feat: "store" }),
  B("city_hall", "hall", "S", 5, NZ(5), 0, 11, 9, 2, { wall: "#f6f1e6", trim: "#ffffff", roof: "hip", roofCol: "#bc5d43", sign: "TOWN HALL", signCol: "#1f3a5a", feat: "clock", shutters: "#2a5a7a" }),
  B("library", "library", "S", 24, NZ(24), 0, 9, 8, 1, { wallMat: "plaster", wall: "#e8957c", trim: "#fff6e6", roof: "gable", roofCol: "#a85a40", sign: "LIBRARY", signCol: "#5a2a22", porch: 2, feat: "library", shutters: "#3f6b63", chimney: true }),
  B("office", "office", "S", 46, NZ(46), 0, 10, 8, 2, { wallMat: "limewash", wall: "#d8c49a", trim: "#2c3a44", roof: "flat", roofMat: "tin", roofCol: "#3b4650", sign: "TECH OFFICE", signCol: "#1c2a34", feat: "modern" }),
  /* south side (doors face north) */
  B("police", "police", "N", -46, SZ(-46), 0, 8, 7, 1, { wall: "#d3dbe4", trim: "#2c4a78", roof: "hip", roofCol: "#7a9bb8", sign: "POLICE STATION", signCol: "#1f3a6a", feat: "police", roofMat: "tin" }),
  B("restaurant", "diner", "N", -30, SZ(-30), 0, 10, 8, 1, { wallMat: "plaster", wall: "#f3c3a8", trim: "#fff7e8", roof: "shed", roofMat: "tin", roofCol: "#8a9aa0", sign: "DINER", signCol: "#fdf3d4", awning: "#c24a3a", feat: "diner" }),
  /* harbour */
  B("theatre", "harbour", "E", -14.8, 38, 0, 10, 7, 1, { wallMat: "plaster", wall: "#8fc3c9", trim: "#f4eee2", roof: "gable", roofMat: "tin", roofCol: "#6a7076", sign: "HARBOUR", signCol: "#f4eee2", feat: "harbour", doorU: -2 }),
  B("garage", "boatyard", "W", -2.8, 40, 0, 11, 9, 1, { wallMat: "plaster", wall: "#d9c196", trim: "#efe4cf", roof: "gable", roofMat: "tin", roofCol: "#7a4a3c", sign: "BOATYARD", signCol: "#f6ecd8", feat: "boatshed" }),
  B("gym", "motel", "E", -11.8, 22, 0, 17, 6.4, 1, { wall: "#f2c9a4", trim: "#ffffff", roof: "shed", roofMat: "tin", roofCol: "#4b8a8a", sign: "MOTEL", signCol: "#2b6a74", veranda: true, feat: "motel" }),
  /* up the hill */
  B("hospital", "hospital", "S", -22, -26.5, 0, 14, 8, 1, { wall: "#f4f6f4", trim: "#d9e6e3", roof: "hip", roofCol: "#6a9a9a", sign: "HOSPITAL", signCol: "#b83a3a", feat: "hospital", roofMat: "roofTile", shutters: "#7fb2b0" }),
  B("school", "school", "S", 10, -26.5, 0, 15, 8, 1, { wallMat: "plaster", wall: "#e9c98c", trim: "#fff8ea", roof: "gable", roofCol: "#b4543c", sign: "SCHOOL", signCol: "#4a3022", feat: "school", shutters: "#47705a" }),
  /* cottages (homes) */
  B("homes", "h1", "E", -45.5, 20, 0, 7, 6, 1, { wall: "#f7efe0", trim: "#ffffff", roof: "gable", roofCol: "#c4714f", shutters: "#4d8da5", porch: 1.6, chimney: true }),
  B("homes", "h2", "W", -33, 22, 0, 7, 6, 1, { wallMat: "plaster", wall: "#8fb7c9", trim: "#fff", roof: "gable", roofMat: "tin", roofCol: "#a24a3a", porch: 1.6 }),
  B("homes", "h3", "E", -46, 31, 0, 6, 5.5, 1, { wall: "#e8c27d", trim: "#fff", roof: "hip", roofCol: "#b35a3c", shutters: "#2f6a5a" }),
  B("homes", "h4", "E", 39.5, 7, 0, 7, 6, 1, { wall: "#f1b9a0", trim: "#fff", roof: "gable", roofCol: "#9c4a38", shutters: "#3f7a6a", porch: 1.5, chimney: true }),
  B("homes", "h5", "W", 46.5, 14, 0, 7, 6, 1, { wallMat: "plaster", wall: "#c8dcc6", trim: "#fff", roof: "gable", roofMat: "tin", roofCol: "#7a8a90", porch: 1.5 }),
  B("homes", "h6", "E", 40, 25, 0, 6.5, 6, 2, { wall: "#f6f0e2", trim: "#fff", roof: "gable", roofCol: "#bd6a48", shutters: "#2a6a8a", chimney: true }),
  B("homes", "h7", "W", 52, 30, 0, 6, 5.5, 1, { wallMat: "plaster", wall: "#e2b25c", trim: "#fff", roof: "hip", roofMat: "tin", roofCol: "#6a4a3a", porch: 1.4 }),
  B("homes", "h8", "N", 38, -10 + 40, 0, 6, 6, 1, { wall: "#cfe2e8", trim: "#fff", roof: "gable", roofCol: "#b9603f" }),
  /* stilt huts by the beach */
  B("homes", "s1", "W", 63, 20, 0, 5, 4.5, 1, { wallMat: "plaster", wall: "#78b5b2", trim: "#fff4dc", roof: "gable", roofMat: "thatch", roofCol: "#d8c28a", feat: "stilts", porch: 1.6 }),
  B("homes", "s2", "N", 50, 41, 0, 5, 4.5, 1, { wallMat: "plaster", wall: "#e8a56a", trim: "#fff4dc", roof: "gable", roofMat: "thatch", roofCol: "#d8c28a", feat: "stilts", porch: 1.6 }),
  B("homes", "s3", "E", -50, 38, 0, 5, 4.5, 1, { wallMat: "plaster", wall: "#d98a86", trim: "#fff4dc", roof: "hip", roofMat: "thatch", roofCol: "#d8c28a", feat: "stilts", porch: 1.6 }),
];
export const SPEC_BY_KEY: Record<string, Spec> = Object.fromEntries(SPECS.map((s) => [s.key, s]));

/** the lighthouse on the rocky point */
export const LIGHTHOUSE = { x: 67, z: -28, r: 3.1, h: 20 };
/** the village green with its pond */
export const GREEN = { x: 20, z: 19, hw: 11, hd: 9 };
export const POND_C = { x: 20, z: 19.5, rx: 4.6, rz: 3.3 };
/** the low rocky hill in the north (not walkable) */
export const HILL = { x: -6, z: -46, rx: 40, rz: 9.5, h: 7.5 };
export function hillH(x: number, z: number): number {
  const u = Math.hypot((x - HILL.x) / HILL.rx, (z - HILL.z) / HILL.rz);
  if (u >= 1) return 0;
  const s = 1 - u * u;
  return HILL.h * s * s * (1 + 0.18 * Math.sin(x * 0.31 + 1) * Math.cos(z * 0.43)) + 0.4 * Math.sin(x * 0.9) * Math.sin(z * 1.1) * s;
}
export const MARKET = { x: -14, z: 8.5, hw: 8, hd: 3.6 };
export const BOAT_POS = { x: jx + 3.3, z: SHORE_Z + 26.5, ry: 0 };

export const SEA_LEVEL = -0.8;
const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** ground height: flat (0) on all walkable land, the rocky hill in the north, a short beach slope and then the sea bed */
export function terrainH(x: number, z: number): number {
  const sd = coastSD(x, z);
  let h = 0;
  if (sd > 0) h = -0.95 * sstep(0, 5, sd) - 0.07 * Math.max(0, sd - 5);
  const pu = Math.hypot((x - POND_C.x) / POND_C.rx, (z - POND_C.z) / POND_C.rz);
  if (pu < 1.3) h -= 0.75 * (1 - sstep(0.75, 1.3, pu));
  return Math.max(-7, h) + (sd < -4 ? hillH(x, z) : sd < 0 ? hillH(x, z) * (-sd / 4) : 0);
}

export function inFootprint(x: number, z: number, m = 0): boolean {
  for (const s of SPECS) { const sw = Math.abs(Math.sin(s.ry)) > 0.5; if (Math.abs(x - s.x) < (sw ? s.d : s.w) / 2 + m && Math.abs(z - s.z) < (sw ? s.w : s.d) / 2 + m) return true; }
  return false;
}
export function mulberry(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
