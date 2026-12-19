import * as THREE from "three";
import { Bld } from "./geo";
import { GREEN, JETTY_ARM, JETTY_RECT, MARKET, POND_C, SHORE_Z, SPECS, mulberry, streetZ, terrainH } from "./layout";
import { LAMPS } from "../world";
import { signUV } from "./mats";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function fence(b: Bld, x0: number, z0: number, x1: number, z1: number, col = "#f4efe4", h = 0.95) {
  const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);   // local z axis runs along the fence
  const px = (x0 + x1) / 2, pz = (z0 + z1) / 2;
  const sx = Math.sin(ang), sz = Math.cos(ang);
  void px; void pz;
  const saveT = new THREE.Matrix4().makeRotationY(ang).setPosition(x0, 0, z0);
  void saveT;
  const n = Math.max(1, Math.round(len / 2));
  const base = (b as unknown as { m: THREE.Matrix4 }).m.clone();   // current transform (identity for world-space calls)
  void base;
  // world-space build: temporarily use the segment frame
  b.setT(x0, 0, z0, ang);
  for (let i = 0; i <= n; i++) b.box("paint", -0.06, 0, (len * i) / n - 0.06, 0.06, h + 0.08, (len * i) / n + 0.06, col);
  b.box("paint", -0.03, 0.25, 0, 0.03, 0.33, len, col); b.box("paint", -0.03, h - 0.25, 0, 0.03, h - 0.17, len, col);
  for (let z = 0.15; z < len - 0.1; z += 0.16) b.box("paint", -0.035, 0.05, z, 0.035, h - (Math.floor(z / 0.16) % 2) * 0.05, z + 0.07, col);
  void sx; void sz;
}
function wall(b: Bld, x0: number, z0: number, x1: number, z1: number, h = 0.75, t = 0.5) {
  const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
  b.setT(x0, 0, z0, ang);
  b.box("stone", -t / 2, -0.2, 0, t / 2, h, len, "#c4b8a6");
  b.box("concrete", -t / 2 - 0.05, h, 0, t / 2 + 0.05, h + 0.1, len, "#d8d0c0");
}
function hedge(b: Bld, x0: number, z0: number, x1: number, z1: number, h = 0.85, t = 0.8) {
  const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
  b.setT(x0, 0, z0, ang);
  b.box("hedge", -t / 2, 0, 0, t / 2, h, len, "#5a8a3a");
  b.box("hedge", -t / 2 + 0.1, h, 0.1, t / 2 - 0.1, h + 0.12, len - 0.1, "#6a9a42");
}
function lampPost(b: Bld, x: number, z: number, ry: number) {
  b.setT(x, 0, z, ry);
  b.cyl("iron", 0, 0, 0, 0.1, 0.07, 3.4, "#2a2e30", 8); b.cyl("iron", 0, 0, 0, 0.16, 0.16, 0.3, "#2a2e30", 8);
  b.box("iron", -0.17, 3.4, -0.17, 0.17, 3.46, 0.17, "#2a2e30");
  b.box("glassLit", -0.12, 3.46, -0.12, 0.12, 3.78, 0.12, "#fff2cc");
  b.box("iron", -0.2, 3.78, -0.2, 0.2, 3.84, 0.2, "#2a2e30");
  const cone = new THREE.ConeGeometry(0.26, 0.2, 4); cone.rotateY(Math.PI / 4); cone.translate(0, 3.94, 0); b.add("iron", cone, "#2a2e30", false);
}
function stall(b: Bld, x: number, z: number, hue: string, goods: string[]) {
  b.setT(x, 0, z, Math.PI);   // open side faces north (towards the street)
  for (const sx of [-1.25, 1.25]) for (const sz of [-0.8, 0.8]) b.box("darkWood", sx - 0.05, 0, sz - 0.05, sx + 0.05, 2.3, sz + 0.05, "#8a6a44");
  b.box("siding", -1.2, 0, -0.75, 1.2, 0.95, 0.75, "#b99a6a"); b.box("darkWood", -1.3, 0.95, -0.85, 1.3, 1.02, 0.85, "#9a7a52");
  const n = 6;
  for (let i = 0; i < n; i++) { const a = -1.4 + (2.8 * i) / n, c = a + 2.8 / n, col = i % 2 ? "#ffffff" : hue;
    b.quad("awning", [V(a, 2.6, -0.1), V(c, 2.6, -0.1), V(c, 2.25, 1.15), V(a, 2.25, 1.15)], col, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    b.quad("awning", [V(a, 2.6, -0.1), V(a, 2.25, -1.15), V(c, 2.25, -1.15), V(c, 2.6, -0.1)], col, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  goods.forEach((g, i) => { const gx = -0.9 + i * 0.6; b.box("paint", gx - 0.22, 1.02, -0.3, gx + 0.22, 1.2, 0.3, "#8a6a44"); b.box("hedge", gx - 0.2, 1.2, -0.28, gx + 0.2, 1.32, 0.28, g); });
  b.box("paint", -0.9, 2.1, 0.05, 0.9, 2.35, 0.1, "#f2e6c8");
}
/** a slatted pallet 0.6 (x) by 1.0 (z): three runners, a gap, then five top boards; sits on y0 */
function pallet(b: Bld, y0 = 0) {
  for (const x of [-0.26, 0, 0.26]) b.box("darkWood", x - 0.04, y0, -0.5, x + 0.04, y0 + 0.09, 0.5, "#c0a276");
  for (let i = 0; i < 5; i++) { const z = -0.46 + i * 0.23; b.box("darkWood", -0.3, y0 + 0.09, z, 0.3, y0 + 0.12, z + 0.16, "#d2b588"); }
  return y0 + 0.12;
}
/** one slatted crate (0.5 x 0.42 x 0.5) standing flat at (cx, y0, cz) in the current frame */
function crate(b: Bld, cx: number, y0: number, cz: number, col: string) {
  const h = 0.4, a = 0.25;
  b.box("darkWood", cx - a, y0, cz - a, cx + a, y0 + h, cz + a, col);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box("darkWood", cx + sx * a - 0.025 + sx * 0.012, y0, cz + sz * a - 0.025 + sz * 0.012, cx + sx * a + 0.025 + sx * 0.012, y0 + h, cz + sz * a + 0.025 + sz * 0.012, "#8e7250");
  b.box("darkWood", cx - a - 0.012, y0 + 0.17, cz - a - 0.012, cx + a + 0.012, y0 + 0.23, cz + a + 0.012, "#a88a62");
  return y0 + h;
}
/** a pallet with crates stacked flat on it: two on the first layer, one bridging them above (n >= 2). Footprint 0.6 x 1.0, nothing overhangs. */
function crateStack(b: Bld, x: number, z: number, ry: number, n = 3, y = 0) {
  b.setT(x, y, z, ry);
  let top = pallet(b);
  const cols = ["#d9bd8e", "#e6c99a", "#c9aa7c"];
  crate(b, 0, top, -0.25, cols[0]); top = crate(b, 0, top, 0.25, cols[1]);
  if (n >= 2) crate(b, 0, top, 0, cols[2]);
}
function barrel(b: Bld, x: number, z: number, y = 0) {
  b.setT(x, y, z, 0);
  b.cyl("darkWood", 0, 0, 0, 0.23, 0.23, 0.8, "#8a6a44", 12);
  for (const hy of [0.12, 0.64]) b.cyl("iron", 0, hy, 0, 0.245, 0.245, 0.04, "#2a2e30", 12);
  b.cyl("darkWood", 0, 0.8, 0, 0.21, 0.21, 0.02, "#6e5638", 12);
}
function lobsterPot(b: Bld, x: number, z: number, ry: number) {
  b.setT(x, 0, z, ry);
  b.box("darkWood", -0.4, 0, -0.3, 0.4, 0.06, 0.3, "#7a5e3c");
  const g = new THREE.CylinderGeometry(0.29, 0.29, 0.8, 10, 1, false, 0, Math.PI); g.rotateZ(Math.PI / 2); g.translate(0, 0.06, 0); b.add("rope", g, "#4a5a50", false);
  for (const sx of [-1, 1]) { const cap = new THREE.CircleGeometry(0.29, 10, 0, Math.PI); cap.rotateY(sx * Math.PI / 2); cap.translate(sx * 0.4, 0.06, 0); b.add("rope", cap, "#3a4a40", false); }
  for (const hx of [-0.3, 0, 0.3]) { const t = new THREE.TorusGeometry(0.3, 0.018, 5, 10, Math.PI); t.rotateY(Math.PI / 2); t.translate(hx, 0.06, 0); b.add("darkWood", t, "#7a5e3c", false); }
}
function ropeCoil(b: Bld, x: number, y: number, z: number, col = "#b59a6a") {
  b.setT(x, y, z, 0);
  const g = new THREE.TorusGeometry(0.26, 0.05, 6, 14); g.rotateX(Math.PI / 2); g.translate(0, 0.055, 0); b.add("rope", g, col, false);
  const g2 = new THREE.TorusGeometry(0.2, 0.05, 6, 12); g2.rotateX(Math.PI / 2); g2.translate(0, 0.125, 0); b.add("rope", g2, col, false);
}
function parasol(b: Bld, x: number, z: number, c1: string) {
  const y = terrainH(x, z);
  b.setT(x, y, z, 0);
  b.cyl("iron", 0, 0, 0, 0.025, 0.025, 2.3, "#6a5a48", 6);
  const g = new THREE.ConeGeometry(1.25, 0.5, 8, 1, true); g.translate(0, 2.4, 0); b.add("awning", g, c1, false);
  // lounger: four short legs, a frame, a cushion and a tilted backrest
  for (const sx of [-0.36, 0.36]) for (const sz of [1.0, 2.2]) b.box("darkWood", sx - 0.025, 0, sz - 0.025, sx + 0.025, 0.2, sz + 0.025, "#8a6a44");
  b.box("paint", -0.4, 0.2, 0.9, 0.4, 0.24, 2.1, "#8a6a44");
  b.box("paint", -0.37, 0.24, 0.93, 0.37, 0.3, 2.07, "#f4efe4");
  b.slab("paint", 0, 0.24, 2.07, 0.74, 0.5, 0.06, 1.0, "#f4efe4");
}

/** a bicycle leaning on a wall: length along local x, wall on the -z side */
function bike(b: Bld, x: number, z: number, ry: number, col: string) {
  b.setT(x, 0, z, ry);
  const lean = -0.2, put = (key: string, g: THREE.BufferGeometry, c: string) => { g.rotateX(lean); g.translate(0, 0.0, 0.1); b.add(key, g, c, false); };
  const bar = (x0: number, y0: number, x1: number, y1: number, th: number, c: string, key = "paint") => { const L = Math.hypot(x1 - x0, y1 - y0), g = new THREE.BoxGeometry(L, th, th); g.rotateZ(Math.atan2(y1 - y0, x1 - x0)); g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0); put(key, g, c); };
  for (const wx of [-0.55, 0.55]) { const g = new THREE.TorusGeometry(0.33, 0.022, 5, 18); g.translate(wx, 0.35, 0); put("iron", g, "#2a2a2a"); const h = new THREE.CylinderGeometry(0.03, 0.03, 0.05, 6); h.rotateX(Math.PI / 2); h.translate(wx, 0.35, 0); put("iron", h, "#888"); }
  bar(-0.55, 0.35, -0.12, 0.62, 0.035, col); bar(-0.12, 0.62, 0.45, 0.66, 0.035, col); bar(-0.55, 0.35, -0.1, 0.35, 0.03, col); bar(-0.1, 0.35, -0.12, 0.62, 0.035, col); bar(-0.1, 0.35, 0.45, 0.66, 0.035, col); bar(0.45, 0.66, 0.55, 0.35, 0.035, col);
  bar(-0.14, 0.62, -0.16, 0.72, 0.03, "#222", "iron"); const sd = new THREE.BoxGeometry(0.22, 0.05, 0.1); sd.translate(-0.17, 0.74, 0); put("paint", sd, "#2a2420");
  bar(0.45, 0.66, 0.5, 0.78, 0.03, "#222", "iron"); const hb = new THREE.BoxGeometry(0.04, 0.04, 0.5); hb.translate(0.5, 0.79, 0); put("iron", hb, "#222");
  const bk = new THREE.BoxGeometry(0.32, 0.16, 0.26); bk.translate(0.72, 0.55, 0); put("paint", bk, "#6a5a3a");
}

export function buildProps(b: Bld) {
  const rnd = mulberry(77);
  // jetty
  jetty(b);
  // lamps
  for (const [x, z] of LAMPS) lampPost(b, x, z, 0);
  // fences and flower beds in front of the cottages
  for (const s of SPECS) if (s.id === "homes" && s.feat !== "stilts") {
    const f = s.d / 2 + 2.4, hw = s.w / 2 + 1.4, col = "#f6f1e6";
    const L = (x: number, z: number): [number, number] => [s.x + x * Math.cos(s.ry) + z * Math.sin(s.ry), s.z - x * Math.sin(s.ry) + z * Math.cos(s.ry)];
    const seg = (x0: number, z0: number, x1: number, z1: number) => { const a = L(x0, z0), c = L(x1, z1); fence(b, a[0], a[1], c[0], c[1], col); };
    seg(-hw, f, -0.8, f); seg(0.8, f, hw, f); seg(-hw, f, -hw, 0.6); seg(hw, f, hw, 0.6);
  }
  // stone terrace walls
  wall(b, -34, -19.6, 8, -19.6); wall(b, 12, -19.6, 32, -19.6);
  wall(b, 36.5, -3.5, 36.5, -17); wall(b, 36.5, -17, 36.5, -20);
  // hedges along the bank and library fronts and by the green
  hedge(b, GREEN.x - GREEN.hw - 1, GREEN.z - GREEN.hd - 0.5, GREEN.x - 4, GREEN.z - GREEN.hd - 0.5); hedge(b, GREEN.x + 4, GREEN.z - GREEN.hd - 0.5, GREEN.x + GREEN.hw + 1, GREEN.z - GREEN.hd - 0.5);
  hedge(b, GREEN.x - GREEN.hw - 1, GREEN.z + GREEN.hd + 0.5, GREEN.x + GREEN.hw + 1, GREEN.z + GREEN.hd + 0.5, 0.7, 0.7);
  // market stalls
  stall(b, -19, MARKET.z + 1.4, "#d8573f", ["#e2552e", "#7ab648", "#f2c230"]);
  stall(b, -14, MARKET.z + 1.4, "#2f7d8a", ["#e8c27a", "#c9453a", "#7ab648"]);
  stall(b, -9, MARKET.z + 1.4, "#e0a02a", ["#8a4aa0", "#f2c230", "#e2552e"]);
  // harbour dressing
  const jz = SHORE_Z;
  // jetty cargo: fully on the deck in the side lanes (deck x -9.6..-6.4, kerb 0.1 thick, walkway x -8.8..-7.2 stays clear; bollards at z 52.75 + 6k)
  crateStack(b, -6.85, jz + 1.85, 0, 3); crateStack(b, -9.15, jz + 13.9, 0, 2); barrel(b, -6.85, jz + 7.65); barrel(b, -6.85, jz + 8.25);
  // on the sand beside the jetty root (land, y = 0)
  crateStack(b, -4.9, jz - 3.0, 0.3, 3);
  lobsterPot(b, -12.9, jz - 2.6, 0.4); lobsterPot(b, -12.8, jz - 1.7, -0.2); lobsterPot(b, -12.7, jz - 2.15, 0.1);
  lobsterPot(b, 3, 45, 0.2); lobsterPot(b, 3.8, 46, 0.7); lobsterPot(b, -17.3, 43.5, 0.1);
  ropeCoil(b, -9.0, 0.0, jz + 8); ropeCoil(b, -9, 0, jz + 20); ropeCoil(b, -6.9, 0, jz + 27);
  crateStack(b, 6.5, 46, 0.4, 2); crateStack(b, 7.2, 47.5, 0.1, 3); crateStack(b, -16.6, 41.5, 0.2, 2);
  // bicycles leaning against shop walls
  for (const [k, u, col] of [["cafe", -3.2, "#b8473a"], ["library", 3.0, "#2f6a7a"], ["h1", 2.3, "#c9a43a"], ["bank", -4.0, "#4a7a4a"]] as [string, number, string][]) {
    const s = SPECS.find((q) => q.key === k); if (!s) continue;
    const D = s.d / 2 + 0.32, cx = Math.cos(s.ry), sx = Math.sin(s.ry);
    bike(b, s.x + sx * D + cx * u, s.z + cx * D - sx * u, s.ry, col);
  }
  // boat hull on stands in the boatyard is built by the Island component
  // beach: a few parasols, driftwood
  parasol(b, 54, 40, "#e8573f"); parasol(b, 57.5, 36.5, "#2f8aa8"); parasol(b, -58, 28, "#f2c230");
  for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI * 2, x = [50, -55, 60, -30, 20][i % 5] + Math.cos(a) * 6; void x; }
  void streetZ; void POND_C; void JETTY_ARM;
}

function jetty(b: Bld) {
  const { x, z0, z1, w } = JETTY_RECT;
  b.setT(0, 0, 0, 0);
  const deck = (x0: number, zA: number, x1: number, zB: number) => {
    // planks run across the walkway, laid as one box per ~0.18 m would be heavy: a few boards with real gaps
    b.box("darkWood", x0, -0.16, zA, x1, 0.0, zB, "#9b7e5c");
    b.box("darkWood", x0 - 0.05, -0.34, zA, x1 + 0.05, -0.16, zB, "#6c5640");
    for (let z = zA; z < zB; z += 1.2) b.box("darkWood", x0 - 0.02, -0.001, z, x1 + 0.02, 0.012, z + 0.03, "#5c4a38");
  };
  deck(x - w / 2, z0, x + w / 2, z1);
  deck(JETTY_ARM.x0, JETTY_ARM.z - JETTY_ARM.w / 2, x - w / 2, JETTY_ARM.z + JETTY_ARM.w / 2);
  const pile = (px: number, pz: number) => { b.cyl("darkWood", px, -3.6, pz, 0.16, 0.14, 4.05, "#5a4838", 8); b.cyl("darkWood", px, 0.45, pz, 0.17, 0.17, 0.08, "#4a3a2c", 8); };
  for (let z = z0 + 1; z <= z1; z += 3) { pile(x - w / 2 - 0.2, z); pile(x + w / 2 + 0.2, z); }
  for (let px = JETTY_ARM.x0; px <= x - w / 2 - 1; px += 3) { pile(px, JETTY_ARM.z - JETTY_ARM.w / 2 - 0.2); pile(px, JETTY_ARM.z + JETTY_ARM.w / 2 + 0.2); }
  // bollards and cleats every 6 m, kerb rail along the deck edge
  for (let z = z0 + 4; z < z1; z += 6) for (const sx of [-1, 1]) { b.cyl("iron", x + sx * (w / 2 - 0.25), 0, z, 0.1, 0.08, 0.38, "#2a2e30", 8); b.cyl("iron", x + sx * (w / 2 - 0.25), 0.38, z, 0.13, 0.13, 0.06, "#2a2e30", 8); }
  for (const sx of [-1, 1]) b.box("darkWood", x + sx * (w / 2 - 0.05) - 0.05, 0, z0, x + sx * (w / 2 - 0.05) + 0.05, 0.14, z1, "#6c5640");
  // end post lamp and ladder
  b.box("iron", x - 0.02, -1.2, z1 - 0.01, x + 0.02, 0.0, z1 + 0.03, "#333");
  // fender tyres hung on the east side
  for (let z = z0 + 1 + 1.5 + 3 * 5; z < z1; z += 3) { const g = new THREE.TorusGeometry(0.2, 0.08, 6, 10); g.rotateY(Math.PI / 2); g.translate(x + w / 2 + 0.1, -0.45, z); b.add("rope", g, "#222", false); }
  // a signboard on a post beside the root of the jetty, facing the village
  const uv = signUV("HARBOUR", "#f4eee2", "#2d5f73");
  b.setT(x - 3.4, 0, z0 + 0.5, Math.PI);
  b.cyl("darkWood", -0.7, 0, -0.11, 0.06, 0.06, 1.7, "#5a4838", 8); b.cyl("darkWood", 0.7, 0, -0.11, 0.06, 0.06, 1.7, "#5a4838", 8);
  b.box("paint", -0.95, 1.1, -0.04, 0.95, 1.65, 0.04, "#3a2c20");
  b.quad("signs", [V(-0.88, 1.15, 0.05), V(0.88, 1.15, 0.05), V(0.88, 1.6, 0.05), V(-0.88, 1.6, 0.05)], "#ffffff", [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
}
