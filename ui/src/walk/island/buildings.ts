import * as THREE from "three";
import { Bld } from "./geo";
import { SPECS, LIGHTHOUSE } from "./layout";
import type { Spec } from "./layout";
import { paintUV, signUV } from "./mats";
import { DECKS } from "./decks";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

type Face = "f" | "b" | "l" | "r";
/** a wall-aligned frame: u to the right seen from outside, v up, t outward from the wall surface */
class Ctx {
  ops: { f: Face; u0: number; u1: number; v0: number; v1: number }[] = [];
  constructor(public b: Bld, public s: Spec, public r: () => number) {}
  /** a box turned about the wall normal (brackets, braces): centre (uc,vc,tc), size (su,sv,st), rotation in the wall plane */
  fobox(f: Face, key: string, uc: number, vc: number, tc: number, su: number, sv: number, st: number, rot: number, color = "#ffffff") {
    const o = this.P(f, uc, vc, tc), ux = this.P(f, uc + 1, vc, tc).sub(o), vy = this.P(f, uc, vc + 1, tc).sub(o), tz = this.P(f, uc, vc, tc + 1).sub(o);
    const g = new THREE.BoxGeometry(su, sv, st); g.rotateZ(rot); g.applyMatrix4(new THREE.Matrix4().makeBasis(ux, vy, tz)); g.translate(o.x, o.y, o.z);
    this.b.add(key, g, color);
  }
  /** a shop-front opening with a set-back glazing and frame */
  shop(f: Face, u0: number, v0: number, u1: number, v1: number, bay = 1.3) {
    const tr = this.s.trim;
    this.ops.push({ f, u0, u1, v0, v1 });
    this.fbox(f, "glass", u0, v0, -0.16, u1, v1, -0.13);
    const n = Math.max(1, Math.round((u1 - u0) / bay));
    for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0) * i) / n, hw = i === 0 || i === n ? 0.08 : 0.035; this.fbox(f, "paint", Math.max(u0, u - hw), v0, -0.18, Math.min(u1, u + hw), v1, -0.08, tr); }
    this.fbox(f, "paint", u0, v0, -0.18, u1, v0 + 0.08, -0.08, tr); this.fbox(f, "paint", u0, v1 - 0.08, -0.18, u1, v1, -0.08, tr);
    this.fbox(f, "paint", u0, v0 + (v1 - v0) * 0.72, -0.17, u1, v0 + (v1 - v0) * 0.72 + 0.04, -0.09, tr);
    this.fbox(f, "paint", u0 - 0.09, v1, -0.0, u1 + 0.09, v1 + 0.14, 0.07, tr);
    this.fbox(f, "paint", u0 - 0.09, v0 - 0.1, -0.0, u1 + 0.09, v0, 0.14, tr);
    this.fbox(f, "paint", u0 - 0.09, v0, 0.0, u0, v1, 0.035, tr); this.fbox(f, "paint", u1, v0, 0.0, u1 + 0.09, v1, 0.035, tr);
  }
  half(f: Face) { return f === "f" || f === "b" ? this.s.w / 2 : this.s.d / 2; }
  P(f: Face, u: number, v: number, t: number): THREE.Vector3 {
    const { w, d } = this.s;
    switch (f) { case "f": return V(u, v, d / 2 + t); case "b": return V(-u, v, -d / 2 - t); case "r": return V(w / 2 + t, v, -u); default: return V(-w / 2 - t, v, u); }
  }
  /** register a raised walkable slab (face coordinates) so people stand on top of it */
  deck(f: Face, u0: number, u1: number, t0: number, t1: number, y: number) {
    const a = this.P(f, u0, 0, t0), c = this.P(f, u1, 0, t1), ry = this.s.ry, co = Math.cos(ry), si = Math.sin(ry);
    const w = (p: THREE.Vector3) => ({ x: this.s.x + co * p.x + si * p.z, z: this.s.z - si * p.x + co * p.z }), pa = w(a), pc = w(c);
    DECKS.push({ x0: Math.min(pa.x, pc.x), x1: Math.max(pa.x, pc.x), z0: Math.min(pa.z, pc.z), z1: Math.max(pa.z, pc.z), y });
  }
  fbox(f: Face, key: string, u0: number, v0: number, t0: number, u1: number, v1: number, t1: number, color = "#ffffff") {
    const a = this.P(f, u0, v0, t0), c = this.P(f, u1, v1, t1);
    this.b.box(key, Math.min(a.x, c.x), Math.min(a.y, c.y), Math.min(a.z, c.z), Math.max(a.x, c.x), Math.max(a.y, c.y), Math.max(a.z, c.z), color);
  }
  fquad(f: Face, key: string, u0: number, v0: number, u1: number, v1: number, t: number, uv: [number, number, number, number], color = "#ffffff") {
    this.b.quad(key, [this.P(f, u0, v0, t), this.P(f, u1, v0, t), this.P(f, u1, v1, t), this.P(f, u0, v1, t)], color, [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
  }
}

function shade(col: string, k: number): string { const c = new THREE.Color(col); c.multiplyScalar(k); return "#" + c.getHexString(); }
function window_(c: Ctx, f: Face, u: number, v: number, ww = 1.0, hh = 1.35, lit = c.r() < 0.4) {
  const { s } = c, tr = s.trim, r = c.r, u0 = u - ww / 2, u1 = u + ww / 2;
  c.ops.push({ f, u0, u1, v0: v, v1: v + hh });
  // glazing set back in the reveal, with a dim curtain or blind behind it
  c.fbox(f, lit ? "glassLit" : "glass", u0, v, -0.15, u1, v + hh, -0.12);
  const cr = r();
  if (!lit && cr < 0.6) {
    const col = ["#e9dfc9", "#d4c3a0", "#c4d0d3", "#b9a58a"][Math.floor(r() * 4)];
    if (cr < 0.3) c.fbox(f, "paint", u0, v + hh * (0.35 + r() * 0.3), -0.2, u1, v + hh, -0.17, col);          // blind pulled part way
    else c.fbox(f, "paint", u0, v, -0.2, u0 + ww * (0.28 + r() * 0.15), v + hh, -0.17, col);                    // curtain drawn to one side
  }
  // sash: stiles, rails, mullion and a meeting rail
  const sb = 0.065;
  c.fbox(f, "paint", u0, v, -0.18, u0 + sb, v + hh, -0.08, tr); c.fbox(f, "paint", u1 - sb, v, -0.18, u1, v + hh, -0.08, tr);
  c.fbox(f, "paint", u0, v, -0.18, u1, v + sb, -0.08, tr); c.fbox(f, "paint", u0, v + hh - sb, -0.18, u1, v + hh, -0.08, tr);
  c.fbox(f, "paint", u - 0.02, v, -0.17, u + 0.02, v + hh, -0.09, tr);
  c.fbox(f, "paint", u0, v + hh * 0.52, -0.17, u1, v + hh * 0.52 + 0.05, -0.09, tr);
  // architrave, lintel and projecting sill with its drip
  c.fbox(f, "paint", u0 - 0.075, v - 0.02, 0, u0, v + hh + 0.02, 0.035, tr); c.fbox(f, "paint", u1, v - 0.02, 0, u1 + 0.075, v + hh + 0.02, 0.035, tr);
  c.fbox(f, "paint", u0 - 0.13, v + hh, 0, u1 + 0.13, v + hh + 0.12, 0.075, tr);
  c.fbox(f, "paint", u0 - 0.11, v + hh + 0.12, 0, u1 + 0.11, v + hh + 0.15, 0.1, shade(tr, 0.92));
  c.fbox(f, "paint", u0 - 0.12, v - 0.06, 0, u1 + 0.12, v, 0.15, tr);
  c.fbox(f, "paint", u0 - 0.1, v - 0.1, 0, u1 + 0.1, v - 0.06, 0.09, shade(tr, 0.85));
  if (s.shutters) {
    const sw = ww / 2 - 0.02, ns = Math.max(4, Math.round(hh / 0.2));
    for (const side of [-1, 1]) {
      const a0 = side < 0 ? u0 - 0.075 - sw : u1 + 0.075, a1 = a0 + sw;
      c.fbox(f, "paint", a0, v - 0.04, 0, a1, v + hh + 0.04, 0.055, s.shutters);
      for (let i = 1; i < ns; i++) { const y = v - 0.04 + ((hh + 0.08) * i) / ns; c.fbox(f, "paint", a0 + 0.05, y, 0.055, a1 - 0.05, y + 0.03, 0.075, shade(s.shutters, 0.8)); }
    }
  }
}
function door(c: Ctx, f: Face, u: number, colr: string, ww = 1.0, hh = 2.15) {
  const tr = c.s.trim, u0 = u - ww / 2, u1 = u + ww / 2, dk = shade(colr, 0.8);
  c.ops.push({ f, u0, u1, v0: 0, v1: hh });
  // leaf set back in the reveal: stiles/rails, two raised lower panels, glazed top
  c.fbox(f, "paint", u0, 0.02, -0.2, u1, hh, -0.14, colr);
  for (const [a, b] of [[u0 + 0.12, u - 0.04], [u + 0.04, u1 - 0.12]]) {
    c.fbox(f, "paint", a, 0.2, -0.14, b, 0.95, -0.11, dk); c.fbox(f, "paint", a, 1.05, -0.14, b, 1.35, -0.11, dk);
    c.fbox(f, "glass", a, 1.5, -0.145, b, hh - 0.14, -0.125); c.fbox(f, "paint", a - 0.02, 1.48, -0.14, b + 0.02, 1.52, -0.11, colr); c.fbox(f, "paint", a - 0.02, hh - 0.16, -0.14, b + 0.02, hh - 0.12, -0.11, colr);
  }
  c.fbox(f, "iron", u1 - 0.2, 0.95, -0.14, u1 - 0.12, 1.05, -0.05, "#b49a58");
  c.fbox(f, "paint", u0 - 0.1, 0, 0, u0, hh + 0.1, 0.05, tr); c.fbox(f, "paint", u1, 0, 0, u1 + 0.1, hh + 0.1, 0.05, tr);
  c.fbox(f, "paint", u0 - 0.14, hh, 0, u1 + 0.14, hh + 0.14, 0.1, tr);
  c.fbox(f, "concrete", u0 - 0.3, 0, 0, u1 + 0.3, 0.14, 0.7, "#cfc8b8");
}
function signBoard(c: Ctx, f: Face, u: number, v: number, w: number, text: string, fg: string, bg: string, h = 0.5, to = 0) {
  { const k = new THREE.Color(fg); if (k.r * 0.3 + k.g * 0.6 + k.b * 0.1 > 0.5) bg = "#26384a"; }
  const uv = signUV(text, fg, bg);
  c.fbox(f, "paint", u - w / 2 - 0.05, v - 0.05, 0.02 + to, u + w / 2 + 0.05, v + h + 0.05, 0.1 + to, "#3a2c20");
  c.fquad(f, "signs", u - w / 2, v, u + w / 2, v + h, 0.105 + to, uv);
}
function awning(c: Ctx, f: Face, u0: number, u1: number, y: number, depth: number, c1: string, c2: string) {
  const n = Math.max(2, Math.round((u1 - u0) / 0.45)), du = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * du, b = a + du, col = i % 2 ? c2 : c1;
    c.b.quad("awning", [c.P(f, a, y + 0.55, 0.05), c.P(f, b, y + 0.55, 0.05), c.P(f, b, y, depth), c.P(f, a, y, depth)], col, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  c.fbox(f, "paint", u0, y - 0.18, depth - 0.03, u1, y, depth + 0.02, c1);
  for (const u of [u0 + 0.06, u1 - 0.06]) { c.fbox(f, "paint", u - 0.025, 0.14, depth - 0.07, u + 0.025, y, depth - 0.02, "#f4efe4"); c.fbox(f, "iron", u - 0.015, y, 0.05, u + 0.015, y + 0.04, depth - 0.02, "#555"); }
}
function veranda(c: Ctx, f: Face, u0: number, u1: number, y: number, depth: number, col: string, rail = true) {
  const n = Math.max(2, Math.round((u1 - u0) / 2.4)), dk = shade(col, 0.9);
  c.fbox(f, "darkWood", u0, 0, 0, u1, 0.2, depth, "#bfa585"); c.deck(f, u0, u1, 0, depth, 0.2);
  for (let i = 0; i <= n; i++) {
    const u = u0 + 0.12 + ((u1 - u0 - 0.24) * i) / n;
    c.fbox(f, "paint", u - 0.07, 0.2, depth - 0.2, u + 0.07, y, depth - 0.06, col);                   // post
    c.fbox(f, "paint", u - 0.1, 0.2, depth - 0.23, u + 0.1, 0.45, depth - 0.03, dk);                 // plinth block
    c.fbox(f, "paint", u - 0.1, y - 0.12, depth - 0.23, u + 0.1, y, depth - 0.03, dk);               // capital
    for (const sg of [-1, 1]) c.fobox(f, "paint", u + sg * 0.19, y - 0.2, depth - 0.13, 0.045, 0.36, 0.045, -sg * 0.785, col);   // diagonal brackets
  }
  c.fbox(f, "paint", u0, y, 0.0, u1, y + 0.16, depth, col);
  if (rail) { c.fbox(f, "paint", u0 + 0.05, 0.95, depth - 0.1, u1 - 0.05, 1.02, depth - 0.07, col); c.fbox(f, "paint", u0 + 0.05, 0.28, depth - 0.1, u1 - 0.05, 0.34, depth - 0.07, col); for (let u = u0 + 0.3; u < u1 - 0.2; u += 0.22) c.fbox(f, "paint", u, 0.2, depth - 0.09, u + 0.04, 0.95, depth - 0.06, col); }
  // sloped corrugated canopy with a front fascia
  c.b.quad("tin", [c.P(f, u0 - 0.15, y + 0.5, 0.0), c.P(f, u1 + 0.15, y + 0.5, 0.0), c.P(f, u1 + 0.15, y + 0.2, depth + 0.25), c.P(f, u0 - 0.15, y + 0.2, depth + 0.25)], "#a8aeae", [[0, 0], [8, 0], [8, 2], [0, 2]]);
  c.fbox(f, "paint", u0 - 0.15, y + 0.14, depth + 0.2, u1 + 0.15, y + 0.3, depth + 0.26, col);
}
function chimney(c: Ctx, x: number, z: number, top: number) {
  c.b.box("brick", x - 0.36, top - 3, z - 0.36, x + 0.36, top, z + 0.36, "#d29a80");
  c.b.box("concrete", x - 0.46, top, z - 0.46, x + 0.46, top + 0.1, z + 0.46, "#b9b2a4"); c.b.box("concrete", x - 0.4, top + 0.1, z - 0.4, x + 0.4, top + 0.2, z + 0.4, "#aaa396");
  for (const dx of [-0.16, 0.16]) c.b.cyl("paint", x + dx, top + 0.2, z, 0.1, 0.12, 0.34, "#b8643f", 8);
}
/** rafter tails, fascia and gutter along one eave edge; kind "z": the edge runs along x at z = pos, outward sign sg */
function eaveEdge(b: Bld, kind: "z" | "x", pos: number, sg: number, from: number, to: number, y0: number, a: number, o: number, trim: string, tiles: boolean) {
  if (!tiles) return;
  const tailL = o / Math.cos(a) + 0.03, step = 0.7, n = Math.max(1, Math.floor((to - from) / step));
  for (let i = 0; i <= n; i++) {
    const p = from + ((to - from) * i) / n;
    if (kind === "z") b.slab("paint", p, y0 - 0.1, pos, 0.075, tailL, 0.08, a, shade(trim, 0.82), sg > 0 ? Math.PI : 0);
    else b.slab("paint", pos, y0 - 0.1, p, 0.075, tailL, 0.08, a, shade(trim, 0.82), sg > 0 ? -Math.PI / 2 : Math.PI / 2);
  }
  const g = "#8d9396";
  if (kind === "z") {
    b.box("paint", from, y0 - 0.12, Math.min(pos, pos + sg * 0.04), to, y0 + 0.14, Math.max(pos, pos + sg * 0.04), trim);
    b.box("paint", from + 0.1, y0 - 0.02, Math.min(pos + sg * 0.04, pos + sg * 0.14), to - 0.1, y0 + 0.1, Math.max(pos + sg * 0.04, pos + sg * 0.14), g);
  } else {
    b.box("paint", Math.min(pos, pos + sg * 0.04), y0 - 0.12, from, Math.max(pos, pos + sg * 0.04), y0 + 0.14, to, trim);
    b.box("paint", Math.min(pos + sg * 0.04, pos + sg * 0.14), y0 - 0.02, from + 0.1, Math.max(pos + sg * 0.04, pos + sg * 0.14), y0 + 0.1, to - 0.1, g);
  }
}

/* ----- roofs ----- */
function roof(c: Ctx, E: number): number {
  const { s, b } = c, { w, d } = s, o = 0.55, col = s.roofCol, key = s.roofMat;
  const a = key === "thatch" ? 0.95 : key === "tin" ? 0.42 : 0.55;
  const T = key === "thatch" ? 0.35 : 0.1;
  let top = E;
  if (s.roof === "gable" || s.roof === "gableX") {
    const alongX = s.roof === "gable";
    const span = alongX ? d : w, len = alongX ? w : d, half = span / 2 + o, L = half / Math.cos(a), y0 = E + 0.04 - o * Math.tan(a);
    const rise = (span / 2) * Math.tan(a);
    top = E + rise + 0.2;
    const wide = len + 2 * o;
    if (alongX) { b.slab(key, 0, y0, d / 2 + o, wide, L, T, a, col, Math.PI); b.slab(key, 0, y0, -d / 2 - o, wide, L, T, a, col, 0); }
    else { b.slab(key, w / 2 + o, y0, 0, wide, L, T, a, col, -Math.PI / 2); b.slab(key, -w / 2 - o, y0, 0, wide, L, T, a, col, Math.PI / 2); }
    // gable triangles in wall material
    const wk = s.wallMat, tipY = E + rise;
    if (alongX) for (const sx of [-1, 1]) b.tri(wk, V(sx * w / 2, E, -d / 2), V(sx * w / 2, E, d / 2), V(sx * w / 2, tipY, 0), s.wall);
    else for (const sz of [-1, 1]) b.tri(wk, V(-w / 2, E, sz * d / 2), V(w / 2, E, sz * d / 2), V(0, tipY, sz * d / 2), s.wall);
    // ridge cap + barge boards
    if (alongX) { b.box("paint", -w / 2 - o, tipY + 0.02, -0.12, w / 2 + o, tipY + 0.16, 0.12, key === "thatch" ? "#b8a06a" : shade(col, 0.78)); }
    else b.box("paint", -0.12, tipY + 0.02, -d / 2 - o, 0.12, tipY + 0.16, d / 2 + o, key === "thatch" ? "#b8a06a" : shade(col, 0.78));
    if (alongX) for (const sx of [-1, 1]) { b.box("paint", sx * (w / 2 + o) - 0.04, E - 0.3 - o * Math.tan(a) * 0, -d / 2 - o, sx * (w / 2 + o) + 0.04, E - 0.05, d / 2 + o, s.trim); }
    { const ey = y0, tl = key !== "thatch";
      if (alongX) for (const sg of [-1, 1]) eaveEdge(b, "z", sg * (d / 2 + o), sg, -(w / 2 + o), w / 2 + o, ey, a, o, s.trim, tl);
      else for (const sg of [-1, 1]) eaveEdge(b, "x", sg * (w / 2 + o), sg, -(d / 2 + o), d / 2 + o, ey, a, o, s.trim, tl); }
  } else if (s.roof === "hip") {
    const hx = w / 2 + o, hz = d / 2 + o, y0 = E + 0.04 - o * Math.tan(a), rise = Math.min(hx, hz) * Math.tan(a);
    const rl = Math.max(0, w - d) / 2, ry = y0 + rise;
    const tile = key === "roofTile" ? 1.2 : key === "tin" ? 1.5 : 1.5;
    const sl = Math.min(hx, hz) / Math.cos(a);
    const uvq = (len: number): [number, number][] => [[0, 0], [len / tile, 0], [(len - 2 * 0) / tile * 0.6, sl / tile], [len * 0.1 / tile, sl / tile]];
    const P = (x: number, y: number, z: number) => V(x, y, z);
    // four planes (front, back, right, left)
    const rr = w >= d ? [-rl, rl, 0, 0] : [0, 0, -(d - w) / 2, (d - w) / 2];
    b.quad(key, [P(hx, y0, hz), P(-hx, y0, hz), P(rr[0], ry, rr[3]), P(rr[1], ry, rr[3])], col, uvq(2 * hx));
    b.quad(key, [P(-hx, y0, -hz), P(hx, y0, -hz), P(rr[1], ry, rr[2]), P(rr[0], ry, rr[2])], col, uvq(2 * hx));
    b.quad(key, [P(hx, y0, -hz), P(hx, y0, hz), P(rr[1], ry, rr[3]), P(rr[1], ry, rr[2])], col, uvq(2 * hz));
    b.quad(key, [P(-hx, y0, hz), P(-hx, y0, -hz), P(rr[0], ry, rr[2]), P(rr[0], ry, rr[3])], col, uvq(2 * hz));
    top = ry + 0.1;
    for (const sg of [-1, 1]) { eaveEdge(b, "z", sg * hz, sg, -hx, hx, y0, a, o, s.trim, key !== "thatch"); eaveEdge(b, "x", sg * hx, sg, -hz, hz, y0, a, o, s.trim, key !== "thatch"); }
    b.box("paint", -hx + 0.1, E - 0.12, -hz + 0.1, hx - 0.1, E - 0.02, hz - 0.1, s.trim);
  } else if (s.roof === "shed") {
    const rise = d * 0.22, L = Math.hypot(d + 2 * o, rise), ang = Math.atan2(rise, d + 2 * o);
    b.slab(key, 0, E + 0.04 - 0.1, d / 2 + o, w + 2 * o, L, T, ang, col, Math.PI);
    for (const sx of [-1, 1]) b.tri(s.wallMat, V(sx * w / 2, E, d / 2), V(sx * w / 2, E + rise, -d / 2), V(sx * w / 2, E, -d / 2), s.wall);
    b.box(s.wallMat, -w / 2, E, -d / 2, w / 2, E + rise, -d / 2 + 0.2, s.wall);
    eaveEdge(b, "z", d / 2 + o, 1, -(w / 2 + o), w / 2 + o, E + 0.04 - 0.1, ang, o, s.trim, key !== "thatch");
    top = E + rise + 0.2;
  } else {
    b.box("concrete", -w / 2 - 0.3, E, -d / 2 - 0.3, w / 2 + 0.3, E + 0.22, d / 2 + 0.3, s.roofCol);
    b.box("paint", -w / 2 - 0.3, E - 0.25, -d / 2 - 0.3, w / 2 + 0.3, E, d / 2 + 0.3, s.trim);
    top = E + 0.3;
  }
  return top;
}

/* ----- walls with real openings: panels around each window/door so the reveals are real depth ----- */
function buildWalls(c: Ctx, E: number, y0: number, color: string) {
  const { s, b } = c, { w, d } = s, T = 0.3, key = s.wallMat;
  const faces: [Face, number][] = [["f", w / 2], ["b", w / 2], ["l", d / 2 - T], ["r", d / 2 - T]];
  for (const [f, half] of faces) {
    const ops = c.ops.filter((o) => o.f === f).sort((p, q) => p.u0 - q.u0);
    const vs = [...new Set([y0, E, ...ops.flatMap((o) => [o.v0, o.v1]).filter((v) => v > y0 + 0.01 && v < E - 0.01)])].sort((p, q) => p - q);
    for (let i = 0; i < vs.length - 1; i++) {
      const va = vs[i], vb = vs[i + 1], mid = (va + vb) / 2;
      let cur = -half;
      for (const o of ops) {
        if (!(o.v0 <= mid && o.v1 >= mid)) continue;
        if (o.u0 > cur + 1e-3) c.fbox(f, key, cur, va, -T, o.u0, vb, 0, color);
        cur = Math.max(cur, o.u1);
      }
      if (half > cur + 1e-3) c.fbox(f, key, cur, va, -T, half, vb, 0, color);
    }
  }
  b.box("interior", -w / 2 + T - 0.01, y0, -d / 2 + T - 0.01, w / 2 - T + 0.01, E - 0.03, d / 2 - T + 0.01, "#2d2924");   // top kept under the wall caps (no coplanar faces at E)
}
function trims(c: Ctx, E: number, stilts: boolean) {
  const { s, b } = c, { w, d } = s, tr = s.trim;
  if (!stilts) {
    // rendered plinth skirt with a cap ledge, broken at the doors
    for (const [f, half] of [["f", w / 2], ["b", w / 2], ["l", d / 2], ["r", d / 2]] as [Face, number][]) {
      const gaps = c.ops.filter((o) => o.f === f && o.v0 < 0.5).sort((p, q) => p.u0 - q.u0);
      let cur = -half;
      const seg = (a: number, z: number) => { if (z - a > 0.05) { c.fbox(f, "concrete", a, -0.2, 0, z, 0.5, 0.05, "#c7c0b0"); c.fbox(f, "concrete", a - 0.02, 0.5, 0, z + 0.02, 0.57, 0.09, "#d0c9ba"); } };
      for (const g of gaps) { seg(cur, g.u0); cur = Math.max(cur, g.u1); }
      seg(cur, half);
    }
  }
  const y1 = stilts ? 1.25 : 0.57;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? w / 2 - 0.13 : -w / 2 - 0.04, x1 = sx > 0 ? w / 2 + 0.04 : -w / 2 + 0.13, z0 = sz > 0 ? d / 2 - 0.13 : -d / 2 - 0.04, z1 = sz > 0 ? d / 2 + 0.04 : -d / 2 + 0.13;
    b.box("paint", x0, y1, z0, x1, E - 0.18, z1, tr);
  }
  b.box("paint", -w / 2 - 0.05, E - 0.18, -d / 2 - 0.05, w / 2 + 0.05, E - 0.012, d / 2 + 0.05, tr);   // top plate: 1 cm under the wall caps and the flat roof slab, never coplanar with them
  if (s.floors > 1) b.box("paint", -w / 2 - 0.04, 3.05, -d / 2 - 0.04, w / 2 + 0.04, 3.28, d / 2 + 0.04, tr);
}

function house(b: Bld, s: Spec) {
  const r = rng(hash(s.key));
  b.setT(s.x, 0, s.z, s.ry);
  const c = new Ctx(b, s, r);
  const { w, d } = s, stilts = s.feat === "stilts", base = stilts ? 1.25 : 0;
  const E = base + (s.floors === 1 ? 3.1 : 5.9);
  const doorCol = ["#3f6b5f", "#8a3a30", "#2f4f7a", "#c9a14a", "#4a3a30"][hash(s.key) % 5];
  const wall = s.feat === "modern" ? "#d9c7a0" : s.wall;
  if (stilts) {
    for (const x of [-w / 2 + 0.3, 0, w / 2 - 0.3]) for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) b.cyl("darkWood", x, -2.2, z, 0.14, 0.14, 2.2 + base, "#8a7a68", 8);
    b.box("darkWood", -w / 2 - 0.15, base - 0.2, -d / 2 - 0.15, w / 2 + 0.15, base, d / 2 + 0.15 + (s.porch ?? 0), "#a8957a");
  }
  const top = roof(c, E);
  void top;
  // windows
  const floorsV = s.floors === 1 ? [base + 0.95] : [0.95, 3.95];
  const perFace = (f: Face, span: number, step: number, skip?: (u: number, fl: number) => boolean) => {
    const n = Math.max(1, Math.floor((span - 1.2) / step));
    for (let i = 0; i < n; i++) { const u = -span / 2 + (span * (i + 0.5)) / n; floorsV.forEach((v, fl) => { if (!skip || !skip(u, fl)) window_(c, f, u, v); }); }
  };
  const du = s.doorU ?? 0;
  const noWin = ["modern", "boatshed"].includes(s.feat ?? "");
  if (!noWin) perFace("f", w, 2.4, (u, fl) => fl === 0 && Math.abs(u - du) < 1.3);
  perFace("b", w, 3.2); perFace("l", d, 3.2); perFace("r", d, 3.2);
  // front door and steps
  if (stilts) {
    door(c, "f", du, doorCol); c.fbox("f", "darkWood", du - 0.9, base - 0.1, 0, du + 0.9, base, 1.6, "#9a8466");
    for (let i = 0; i < 6; i++) c.fbox("f", "darkWood", du - 0.5, i * 0.2, 1.4 + (6 - i) * 0.22, du + 0.5, i * 0.2 + 0.07, 1.4 + (6 - i) * 0.22 + 0.2, "#8c7558");
  } else door(c, "f", du, s.feat === "harbour" || s.feat === "boatshed" ? "#6b3a2a" : doorCol);
  // porch
  if (s.porch && !s.veranda) {
    const pw = Math.min(w - 1, 3.4);
    veranda(c, "f", du - pw / 2, du + pw / 2, 2.55 + base, s.porch, s.trim);
  }
  if (s.veranda) veranda(c, "f", -w / 2 + 0.2, w / 2 - 0.2, 2.6, 2.0, s.trim, s.feat !== "motel");
  if (s.awning) { const g = 1.0 + (du ? 0 : 0); awning(c, "f", -w / 2 + 0.4, du - g, 1.95, 1.3, s.awning, "#ffffff"); awning(c, "f", du + g, w / 2 - 0.4, 1.95, 1.3, s.awning, "#ffffff"); }
  if (s.chimney) chimney(c, w * 0.28, 0, E + (s.roof === "hip" ? 2 : 2.5) + (s.floors > 1 ? 0 : 0.2));
  if (s.sign && !s.veranda && s.feat !== "modern") signBoard(c, "f", du, E - 0.68 + (s.floors > 1 ? 0 : 0), s.awning ? 1.9 : Math.min(w - 1.2, 4.0), s.sign, s.signCol ?? "#2a2018", "#f2e6c8", 0.46);
  feature(c, E, doorCol);
  const y0w = stilts ? base : -0.25;
  buildWalls(c, E, y0w, wall);
  trims(c, E, stilts);
  // window boxes under some windows: a timber trough with leafy plants and a few blossoms
  if (!stilts && s.floors === 1 && r() < 0.85) for (const u of [-w / 2 + 1.4, w / 2 - 1.4]) if (Math.abs(u - du) > 1.8) plantBox(c, u, 0.52, 1.0);
}

function plantBox(c: Ctx, u: number, v: number, len: number) {
  const r = c.r;
  c.fbox("f", "paint", u - len / 2, v, 0.1, u + len / 2, v + 0.26, 0.34, "#8a6d4c");
  c.fbox("f", "paint", u - len / 2 - 0.02, v + 0.2, 0.08, u + len / 2 + 0.02, v + 0.26, 0.36, "#7a5f40");
  const blossom = ["#d94a5a", "#f0b53a", "#e9e4d8", "#c46ad0", "#f08ab0"][Math.floor(r() * 5)];
  for (let i = 0; i < 7; i++) {
    const uu = u - len / 2 + 0.1 + (len - 0.2) * (i / 6) + (r() - 0.5) * 0.06, p = c.P("f", uu, v + 0.3 + r() * 0.06, 0.22 + (r() - 0.5) * 0.08);
    const g = new THREE.IcosahedronGeometry(0.13 + r() * 0.05, 0); g.scale(1, 0.8, 1); g.translate(p.x, p.y, p.z);
    c.b.add("hedge", g, ["#5f9a3a", "#6aa83f", "#4f8a30"][i % 3], false);
    if (r() < 0.8) { const f = new THREE.IcosahedronGeometry(0.055, 0); const q = c.P("f", uu + (r() - 0.5) * 0.1, v + 0.42 + r() * 0.08, 0.26 + r() * 0.04); f.translate(q.x, q.y, q.z); c.b.add("paint", f, blossom, false); }
  }
}

function feature(c: Ctx, E: number, doorCol: string) {
  const { s, b } = c, { w, d } = s;
  const r = c.r;
  switch (s.feat) {
    case "clock": {
      // tower on the roof at the front, with a clock face on three sides
      const tb = E + 0.8, th = 3.4, tw = 1.7, tz = d / 2 - tw / 2 - 0.2;
      b.box(s.wallMat, -tw / 2, E - 0.5, tz - tw / 2, tw / 2, tb + th, tz + tw / 2, s.wall);
      b.box("paint", -tw / 2 - 0.12, tb + th - 0.1, tz - tw / 2 - 0.12, tw / 2 + 0.12, tb + th + 0.15, tz + tw / 2 + 0.12, s.trim);
      const ph = 1.8; b.tri("roofTile", V(-tw / 2 - 0.2, tb + th + 0.15, tz + tw / 2 + 0.2), V(tw / 2 + 0.2, tb + th + 0.15, tz + tw / 2 + 0.2), V(0, tb + th + ph, tz), s.roofCol, false);
      b.tri("roofTile", V(tw / 2 + 0.2, tb + th + 0.15, tz - tw / 2 - 0.2), V(-tw / 2 - 0.2, tb + th + 0.15, tz - tw / 2 - 0.2), V(0, tb + th + ph, tz), s.roofCol, false);
      b.tri("roofTile", V(tw / 2 + 0.2, tb + th + 0.15, tz + tw / 2 + 0.2), V(tw / 2 + 0.2, tb + th + 0.15, tz - tw / 2 - 0.2), V(0, tb + th + ph, tz), s.roofCol, false);
      b.tri("roofTile", V(-tw / 2 - 0.2, tb + th + 0.15, tz - tw / 2 - 0.2), V(-tw / 2 - 0.2, tb + th + 0.15, tz + tw / 2 + 0.2), V(0, tb + th + ph, tz), s.roofCol, false);
      const uv = paintUV("clock", (g, x, y, ww, hh) => { g.fillStyle = "#fbf8ee"; g.fillRect(x, y, ww, hh); const cx = x + hh / 2, cy = y + hh / 2; g.strokeStyle = "#2a2a2a"; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, hh / 2 - 8, 0, 7); g.stroke(); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; g.beginPath(); g.moveTo(cx + Math.sin(a) * (hh / 2 - 14), cy - Math.cos(a) * (hh / 2 - 14)); g.lineTo(cx + Math.sin(a) * (hh / 2 - 26), cy - Math.cos(a) * (hh / 2 - 26)); g.stroke(); } g.lineWidth = 7; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 22, cy - 28); g.stroke(); g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx - 6, cy - 44); g.stroke(); });
      const fu: [number, number, number, number] = [uv[0], uv[1], uv[0] + (uv[2] - uv[0]) * 0.25, uv[3]];
      const q = (p: THREE.Vector3[]) => b.quad("signs", p, "#ffffff", [[fu[0], fu[1]], [fu[2], fu[1]], [fu[2], fu[3]], [fu[0], fu[3]]]);
      const cy = tb + th * 0.62, cr = 0.62;
      q([V(-cr, cy - cr, tz + tw / 2 + 0.02), V(cr, cy - cr, tz + tw / 2 + 0.02), V(cr, cy + cr, tz + tw / 2 + 0.02), V(-cr, cy + cr, tz + tw / 2 + 0.02)]);
      q([V(tw / 2 + 0.02, cy - cr, tz + cr), V(tw / 2 + 0.02, cy - cr, tz - cr), V(tw / 2 + 0.02, cy + cr, tz - cr), V(tw / 2 + 0.02, cy + cr, tz + cr)]);
      q([V(-tw / 2 - 0.02, cy - cr, tz - cr), V(-tw / 2 - 0.02, cy - cr, tz + cr), V(-tw / 2 - 0.02, cy + cr, tz + cr), V(-tw / 2 - 0.02, cy + cr, tz - cr)]);
      for (const sx of [-1, 1]) b.box("glass", sx * 0.35 - 0.2, tb + 0.2, tz + tw / 2 - 0.02, sx * 0.35 + 0.2, tb + 1.2, tz + tw / 2 + 0.03);
      // portico steps and pillars
      c.fbox("f", "concrete", -2.2, 0, 0, 2.2, 0.3, 1.8, "#e8e0d0");
      for (const u of [-1.7, 1.7]) b.cyl("paint", u, 0.3, d / 2 + 1.5, 0.2, 0.2, E - 0.8, "#fbf6ea", 10);
      c.fbox("f", "paint", -2.1, E - 0.5, 0, 2.1, E - 0.5 + 0.22, 1.75, "#fbf6ea");
      break;
    }
    case "bank": {
      for (const u of [-2.4, 2.4]) { b.cyl("paint", u, 0.3, d / 2 + 1.7, 0.24, 0.24, 3.0, "#fbf6ea", 12); }
      c.fbox("f", "concrete", -3.0, 0, 0, 3.0, 0.3, 2.2, "#ddd5c4");
      c.fbox("f", "paint", -3.0, 3.3, 0, 3.0, 3.6, 2.1, "#fbf6ea");
      b.tri("paint", V(-3.1, 3.6, d / 2 + 2.15), V(3.1, 3.6, d / 2 + 2.15), V(0, 4.4, d / 2 + 2.15), "#fbf6ea", false);
      c.fbox("f", "paint", -3.0, 3.6, 0, 3.0, 3.62, 2.1, "#fbf6ea");
      break;
    }
    case "store": {
      // false front above the veranda and crates stacked by the wall
      c.fbox("f", "plaster", -w / 2, E - 0.1, 0, w / 2, E + 1.3, 0.2, s.wall);
      c.fbox("f", "paint", -w / 2 - 0.05, E + 1.3, -0.05, w / 2 + 0.05, E + 1.42, 0.25, s.trim);
      signBoard(c, "f", 0, E + 0.15, 5.4, "GENERAL STORE", "#7a2e24", "#f2e6c8", 0.9, 0.2);
      c.shop("f", -w / 2 + 1, 0.9, -1.3, 2.3); c.shop("f", 1.3, 0.9, w / 2 - 1, 2.3);
      break;
    }
    case "cafe": {
      c.shop("f", -w / 2 + 0.8, 0.9, -1.3, 2.3); c.shop("f", 1.3, 0.9, w / 2 - 0.8, 2.3);
      for (const [u, k] of [[-2.6, 0], [2.6, 1]] as [number, number][]) {
        const p = c.P("f", u, 0, 2.4); b.cyl("iron", p.x, 0, p.z, 0.4, 0.4, 0.04, "#444", 12); b.cyl("iron", p.x, 0, p.z, 0.04, 0.04, 0.72, "#444", 6); b.cyl("paint", p.x, 0.72, p.z, 0.4, 0.4, 0.04, ["#f2e6c8", "#9fc9d8"][k], 14);
        for (const a of [0.3, 2.3, 4.2]) { b.cyl("paint", p.x + Math.cos(a) * 0.65, 0, p.z + Math.sin(a) * 0.65, 0.18, 0.18, 0.45, "#c9694a", 8); }
      }
      break;
    }
    case "diner": {
      c.shop("f", -w / 2 + 0.8, 0.8, -1.1, 2.2); c.shop("f", 1.1, 0.8, w / 2 - 0.8, 2.2);
      c.fbox("f", "darkWood", -w / 2, 0, 0, w / 2, 0.16, 2.4, "#9b7b58"); c.deck("f", -w / 2, w / 2, 0, 2.4, 0.16);   // terrace
      for (const u of [-3.2, 0, 3.2]) { const p = c.P("f", u, 0, 1.8); b.cyl("iron", p.x, 0, p.z, 0.32, 0.32, 0.03, "#444", 10); b.cyl("iron", p.x, 0.16, p.z, 0.03, 0.03, 0.55, "#444", 6); b.cyl("paint", p.x, 0.72, p.z, 0.36, 0.36, 0.04, "#fff1d6", 12); }
      break;
    }
    case "library": {
      const tz = d / 2 - 0.1;
      // dormer
      b.box("limewash", -1, E + 0.2, tz - 1.4, 1, E + 2.3, tz - 0.3, s.wall);
      b.box("glass", -0.5, E + 0.6, tz - 0.28, 0.5, E + 1.8, tz - 0.25);
      b.tri("roofTile", V(-1.2, E + 2.3, tz - 0.1), V(1.2, E + 2.3, tz - 0.1), V(0, E + 3.1, tz - 0.8), s.roofCol, false);
      break;
    }
    case "police": {
      c.fbox("f", "glassLit", 2.4, 2.35, 0.1, 2.9, 2.95, 0.4); c.fbox("f", "paint", 2.35, 2.3, 0.08, 2.95, 2.4, 0.42, "#2c4a78");
      b.cyl("iron", -w / 2 + 0.5, 0, d / 2 + 1.5, 0.04, 0.04, 5.5, "#cccccc", 6);
      b.box("paint", -w / 2 + 0.55, 4.0, d / 2 + 1.5, -w / 2 + 1.9, 5.3, d / 2 + 1.52, "#2c4a78");
      break;
    }
    case "hospital": {
      c.fbox("f", "paint", -2.6, 0, 0, 2.6, 0.3, 2.4, "#e6e6e0");
      for (const u of [-2.2, 2.2]) b.cyl("paint", u, 0.3, d / 2 + 2.2, 0.12, 0.12, 2.6, "#ffffff", 8);
      c.fbox("f", "paint", -2.7, 2.9, 0, 2.7, 3.1, 2.5, "#ffffff");
      c.fbox("f", "paint", -3, 0, 2.2, -2.6, 0.14, 6.5, "#d6d6d0");
      const uv = paintUV("redcross", (g, x, y, ww, hh) => { g.fillStyle = "#fff"; g.fillRect(x, y, ww, hh); g.fillStyle = "#c9302c"; g.fillRect(x + hh * 0.35, y + 14, hh * 0.3, hh - 28); g.fillRect(x + 14 + hh * 0.0 + hh * 0.0, y + hh * 0.35, hh - 28, hh * 0.3); });
      const cu: [number, number, number, number] = [uv[0], uv[1], uv[0] + (uv[2] - uv[0]) * 0.25, uv[3]];
      c.fquad("f", "signs", -0.6, E + 0.1, 0.6, E + 1.3, 0.12, cu);
      b.box("paint", -0.65, E - 0.05, d / 2 - 0.02, 0.65, E + 1.35, d / 2 + 0.1, "#ffffff");
      break;
    }
    case "school": {
      b.box("paint", -0.7, E + 1.6, -0.7, 0.7, E + 3.2, 0.7, s.trim);
      b.tri("roofTile", V(-0.9, E + 3.2, 0.9), V(0.9, E + 3.2, 0.9), V(0, E + 4.1, 0), s.roofCol, false); b.tri("roofTile", V(0.9, E + 3.2, -0.9), V(-0.9, E + 3.2, -0.9), V(0, E + 4.1, 0), s.roofCol, false);
      b.tri("roofTile", V(0.9, E + 3.2, 0.9), V(0.9, E + 3.2, -0.9), V(0, E + 4.1, 0), s.roofCol, false); b.tri("roofTile", V(-0.9, E + 3.2, -0.9), V(-0.9, E + 3.2, 0.9), V(0, E + 4.1, 0), s.roofCol, false);
      b.cyl("iron", w / 2 - 1, 0, d / 2 + 4, 0.04, 0.04, 6.5, "#ccc", 6); b.box("paint", w / 2 - 0.95, 5.2, d / 2 + 4, w / 2 + 0.3, 6.3, d / 2 + 4.02, "#2c6aa8");
      for (const sx of [-1, 1]) { b.cyl("iron", w / 2 + 3 + sx * 0.8, 0, d / 2 + 3, 0.04, 0.04, 2.4, "#444", 6); }
      b.box("iron", w / 2 + 2.15, 2.35, d / 2 + 2.95, w / 2 + 3.85, 2.42, d / 2 + 3.05, "#444");
      break;
    }
    case "harbour": {
      // boathouse: hoist beam over a loading door, lifebuoy and lantern
      c.fbox("f", "paint", -w / 2 + 1, 0.15, 0, -w / 2 + 3.1, 3.1, 0.06, "#b0644c");
      c.fbox("f", "paint", 1.9, E - 0.95, 0.1, 2.1, E - 0.8, 2.0, "#4a3a2a");   // hoist arm: a slim beam, not a slab
      c.fbox("f", "paint", 1.92, E - 1.45, 0.1, 2.08, E - 0.95, 0.24, "#4a3a2a");   // bracket against the wall
      c.fbox("f", "paint", 1.92, E - 1.0, 1.7, 2.08, E - 0.8, 2.0, "#4a3a2a");   // sheave housing at the tip
      c.fbox("f", "iron", 2.0, E - 1.5, 1.6, 2.04, E - 0.9, 1.64, "#333");
      b.cyl("paint", c.P("f", 3.4, 0, 0.5).x, 1.4, c.P("f", 3.4, 0, 0.5).z, 0.3, 0.3, 0.08, "#d8452e", 14);
      break;
    }
    case "boatshed": {
      c.fbox("f", "paint", -3.4, 0.15, 0, 3.4, 3.2, 0.06, "#a47c56");
      for (let u = -3.2; u < 3.3; u += 0.8) c.fbox("f", "paint", u, 0.15, 0.05, u + 0.04, 3.2, 0.1, "#7c5c3e");
      c.fbox("f", "paint", -3.5, 3.2, 0, 3.5, 3.4, 0.2, "#efe4cf");
      // lean-to
      b.box("paint", w / 2, 0, -d / 2, w / 2 + 3, 2.6, d / 2 - 2, "#cdb48e");
      b.slab("tin", w / 2 + 3.4, 2.57, -1, d - 1.6, 3.4, 0.1, 0.03, "#a88a78", -Math.PI / 2);   // centred on the lean-to box (z -d/2 .. d/2-2), resting on its top
      break;
    }
    case "motel": {
      // numbered doors along the veranda, a pylon sign
      for (let i = 0; i < 6; i++) { const u = -w / 2 + 1.7 + i * ((w - 3.4) / 5); c.fbox("f", "paint", u - 0.45, 0, 0, u + 0.45, 2.1, 0.07, ["#2b6a74", "#d8764a"][i % 2]); c.fbox("f", "paint", u - 0.12, 2.15, 0.07, u + 0.12, 2.4, 0.1, "#f6ecd8"); }
      const p = c.P("f", w / 2 - 0.5, 0, 4.2);
      b.cyl("iron", p.x, 0, p.z, 0.08, 0.08, 4.4, "#333", 6);
      const uv = signUV("MOTEL", "#fdf3d4", "#2b6a74"); const a = V(p.x, 3.2, p.z - 1.1), bb = V(p.x, 3.2, p.z + 1.1);
      b.quad("signs", [bb, a, V(a.x, 4.3, a.z), V(bb.x, 4.3, bb.z)], "#fff", [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
      break;
    }
    case "modern": {
      c.fbox("f", "glass", -w / 2 + 0.6, 0.5, 0, w / 2 - 0.6, 3.1, 0.06);
      for (let u = -w / 2 + 0.6; u <= w / 2 - 0.55; u += 1.6) c.fbox("f", "paint", u - 0.04, 0.5, 0, u + 0.04, 3.1, 0.12, "#2c3a44");
      c.fbox("f", "glassLit", -w / 2 + 0.6, 3.5, 0, w / 2 - 0.6, 5.3, 0.06);
      for (let u = -w / 2 + 0.6; u <= w / 2 - 0.55; u += 1.6) c.fbox("f", "paint", u - 0.04, 3.5, 0, u + 0.04, 5.3, 0.12, "#2c3a44");
      for (let u = -w / 2; u <= w / 2; u += 0.35) c.fbox("f", "darkWood", u, 3.1, 0.1, u + 0.12, 5.7, 0.35, "#a98a64");
      c.fbox("f", "paint", -2, 0, 0, 2, 0.1, 2.2, "#c9c2b4");
      c.fbox("f", "paint", -0.62, 0.1, 0.06, 0.62, 2.2, 0.14, "#3a4a58");   // the entrance door (a clue sticky note goes here)
      c.fbox("f", "glass", -0.46, 1.2, 0.14, 0.46, 2.05, 0.16); c.fbox("f", "iron", 0.4, 0.95, 0.14, 0.5, 1.15, 0.22, "#b49a58");
      signBoard(c, "f", 0, E - 0.45, 3.4, "TECH OFFICE", "#f2e6c8", "#1c2a34", 0.5, 0.35);
      break;
    }
  }
  void r; void doorCol;
}

/** lighthouse: tapered, striped tower, gallery and lamp room */
function lighthouse(b: Bld) {
  const { x, z, r, h } = LIGHTHOUSE;
  b.setT(x, 0, z, 0);
  b.box("stone", -r - 1.4, -0.6, -r - 1.4, r + 1.4, 0.7, r + 1.4, "#b9ada0");
  const segs = 6, sh = (h - 4) / segs;
  for (let i = 0; i < segs; i++) {
    const r0 = r - (i * 1.2) / segs, r1 = r - ((i + 1) * 1.2) / segs;
    const g = new THREE.CylinderGeometry(r1, r0, sh, 20, 1); g.translate(0, 0.7 + i * sh + sh / 2, 0);
    b.add("limewash", g, i % 2 ? "#c9453a" : "#f6f1e6", true);
  }
  const yb = 0.7 + segs * sh;
  b.cyl("paint", 0, yb, 0, r - 0.4, r - 0.4 + 0.9, 0.3, "#3a3a3a", 20);
  b.cyl("paint", 0, yb + 0.3, 0, 1.9, 1.9, 0.12, "#2c2c2c", 20);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; b.box("iron", Math.cos(a) * 1.85 - 0.02, yb + 0.4, Math.sin(a) * 1.85 - 0.02, Math.cos(a) * 1.85 + 0.02, yb + 1.3, Math.sin(a) * 1.85 + 0.02, "#2c2c2c"); }
  b.cyl("glassLit", 0, yb + 0.4, 0, 1.3, 1.3, 2.0, "#ffe6a0", 16);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; b.box("iron", Math.cos(a) * 1.3 - 0.05, yb + 0.4, Math.sin(a) * 1.3 - 0.05, Math.cos(a) * 1.3 + 0.05, yb + 2.4, Math.sin(a) * 1.3 + 0.05, "#2c2c2c"); }
  const cone = new THREE.ConeGeometry(1.7, 1.3, 16); cone.translate(0, yb + 3.05, 0); b.add("paint", cone, "#c9453a", false);
  b.cyl("iron", 0, yb + 3.6, 0, 0.05, 0.05, 0.8, "#222", 6);
  const door_ = new THREE.BoxGeometry(1.0, 2.1, 0.4); door_.translate(0, 1.75, r - 0.1); b.add("paint", door_, "#4a3020", false);
  // keeper's cottage
}

export function addBuildings(b: Bld) {
  (window as unknown as Record<string, unknown>).__specs = SPECS; DECKS.length = 0;
  for (const s of SPECS) house(b, s);
  lighthouse(b);
}
export const LIGHT_Y = 0.7 + LIGHTHOUSE.h - 4 + 0.7 + 1.4;
export { house, rng, hash, Ctx };
