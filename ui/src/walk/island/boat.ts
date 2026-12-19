import * as THREE from "three";
import { Bld } from "./geo";
import { LETTER_UV } from "./mats";
import { BOAT_POS, JETTY_RECT, SHORE_Z } from "./layout";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
interface BoatOpt { len: number; beam: number; top: string; band: string; low?: string; cabin?: boolean; cabinCol?: string; roofCol?: string; deck?: string }

/** the mooring lines of the escape boat: hidden as soon as the finale sets userData.free on the parent (the boat sails off) */
class Mooring extends THREE.Group {
  updateMatrixWorld(force?: boolean) { this.visible = !(this.parent && this.parent.userData.free); super.updateMatrixWorld(force); }
}

/** indexed grid -> geometry with smooth normals; winding is flipped when the first good quad faces against `outward(centre)` */
function gridGeo(pts: THREE.Vector3[][], uv: (r: number, c: number, p: THREE.Vector3) => [number, number], outward: (c: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const R = pts.length, C = pts[0].length, pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const p = pts[r][c]; pos.push(p.x, p.y, p.z); uvs.push(...uv(r, c, p)); }
  let best = 0, flip = false; const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), ctr = new THREE.Vector3();
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    const a = pts[r][c], bq = pts[r][c + 1], d = pts[r + 1][c];
    n.crossVectors(e1.subVectors(bq, a), e2.subVectors(d, a)); const m = n.length();
    if (m > best) { best = m; ctr.copy(a).add(pts[r + 1][c + 1]).multiplyScalar(0.5); flip = n.dot(outward(ctr)) < 0; }
  }
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    const a = r * C + c, bq = a + 1, d = a + C, e = d + 1;
    if (flip) idx.push(a, e, bq, a, d, e); else idx.push(a, bq, e, a, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** an old wooden motor launch, bow towards +z. Hull lofted from stations; the escape boat (cabin, >= 7 m) gets the full fit-out. */
export function boatMeshes(o: BoatOpt): THREE.Mesh[] {
  const b = new Bld(); b.setT(0, 0, 0, 0);
  const hero = !!o.cabin && o.len >= 7;
  const L = o.len, B = o.beam, ks = B / 2.5, k = 0.55 + 0.45 * ks;
  const WL = o.low ? 0 : -0.2, draft = 0.55 * Math.sqrt(ks);      // waterline (local y); beached boats keep it at 0
  const N = hero ? 40 : 26, LW = 0.5;
  const ts: number[] = []; for (let i = 0; i <= N; i++) ts.push((1 - Math.cos((Math.PI * i) / N)) / 2);
  // ---- hull shape ----
  const hw = (t: number) => { const w = t < 0.42 ? 0.9 + 0.1 * Math.sin((t / 0.42) * Math.PI / 2) : Math.pow(Math.max(0, 1 - Math.pow((t - 0.42) / 0.58, 2.1)), 0.62); return (B / 2) * w; };
  const ys = (t: number) => k * (0.95 - 0.06 * Math.sin(Math.PI * Math.min(1, t * 0.9)) + 0.38 * Math.pow(t, 2.6));       // sheer line (abs y)
  const ykRel = (t: number) => -draft * (t < 0.7 ? 1 - 0.25 * Math.pow(1 - t / 0.7, 2) : 1 - 0.66 * Math.pow((t - 0.7) / 0.3, 1.8));
  const flare = (t: number) => 0.02 + 0.17 * Math.pow(t, 2.2);
  const zOf = (t: number, f: number) => -L / 2 + t * L + 0.5 * k * Math.pow(f, 1.4) * Math.pow(t, 5) - 0.1 * f * Math.pow(1 - t, 6);
  const fr = (f: number) => LW + (1 - LW) * f;                      // fraction of freeboard -> profile parameter
  const P = (t: number, lam: number, off = 0, dy = 0, sx = 1): THREE.Vector3 => {
    let x: number, y: number, f = 0;
    if (lam <= LW) { const th = (lam / LW) * Math.PI / 2; y = WL + ykRel(t) * Math.cos(th); x = hw(t) * Math.pow(Math.sin(th), 0.85); }
    else { f = (lam - LW) / (1 - LW); y = WL + f * (ys(t) - WL); x = hw(t) * (1 + flare(t) * Math.pow(f, 1.3)); }
    x = Math.max(0, x + off * Math.min(1, hw(t) / 0.25));
    return V(sx * x, y + dy, zOf(t, f));
  };
  const arc = (t: number, lam: number) => { let a = 0, p0 = P(t, 0); const S = 24; for (let i = 1; i <= S; i++) { const p1 = P(t, (lam * i) / S); a += Math.hypot(p1.x - p0.x, p1.y - p0.y); p0 = p1; } return a; };
  const axisOut = (c: THREE.Vector3) => V(c.x, c.y - (WL + 0.4), 0);
  const axisIn = (c: THREE.Vector3) => V(-c.x, -(c.y - (WL + 0.4)), 0);

  interface Ring { lam: number; off?: number; dy?: number; sx?: number }
  const bandGeo = (rings: Ring[], mirrorSides: boolean, uvf: (t: number, lam: number, p: THREE.Vector3) => [number, number], out = axisOut): THREE.BufferGeometry[] => {
    const make = (sxs: number) => {
      const pts = rings.map((rg) => ts.map((t) => P(t, rg.lam, rg.off ?? 0, rg.dy ?? 0, (rg.sx ?? 1) * sxs)));
      return gridGeo(pts, (r, c, p) => uvf(ts[c], rings[r].lam, p), out);
    };
    return mirrorSides ? [make(1), make(-1)] : [make(1)];
  };
  const hullUV = (t: number, lam: number, p: THREE.Vector3): [number, number] => [p.z / 2.0, arc(t, lam) / 0.88];
  const addAll = (key: string, gs: THREE.BufferGeometry[], col: string) => gs.forEach((g) => b.add(key, g, col, false));

  // ---- planked hull in bands: anti-fouling, waterline stripe, topsides (two colours), rubbing strake, sheer strake ----
  const AF: Ring[] = []; for (let i = 6; i >= 0; i--) AF.push({ lam: (i / 6) * LW, sx: -1 }); for (let i = 1; i <= 6; i++) AF.push({ lam: (i / 6) * LW });
  addAll("hull", bandGeo(AF, false, (t, lam, p) => [p.z / 2.0, arc(t, Math.abs(lam)) / 0.88]), o.low ?? "#7a2c2a");
  const flat = (f0: number, f1: number, off = 0): Ring[] => [{ lam: fr(f0), off }, { lam: fr(f1), off }];
  addAll("hull", bandGeo(flat(0, 0.07), true, hullUV), "#f1ecdf");
  addAll("hull", bandGeo(flat(0.07, 0.52), true, hullUV), o.band);
  addAll("hull", bandGeo(flat(0.52, 0.72), true, hullUV), o.top);
  addAll("hull", bandGeo(flat(0.86, 1), true, hullUV), o.top);
  const teak = "#9a5f2e";
  const strakeUV = (t: number, lam: number, p: THREE.Vector3): [number, number] => [arc(t, lam) / 0.5, p.z / 2.4];
  addAll("deck", bandGeo(flat(0.72, 0.86, 0.03), true, strakeUV), teak);
  addAll("deck", bandGeo([{ lam: fr(0.72), off: 0 }, { lam: fr(0.72), off: 0.03 }], true, strakeUV, (c) => V(0, -1, 0)), teak);
  addAll("deck", bandGeo([{ lam: fr(0.86), off: 0.03 }, { lam: fr(0.86), off: 0 }], true, strakeUV, (c) => V(0, 1, 0)), teak);

  // ---- transom: strips between the starboard profile and its mirror ----
  {
    const lams = [0, 1, 2, 3, 4, 5, 6].map((i) => (i / 6) * LW).concat([fr(0.07), fr(0.52), fr(0.72), fr(0.86), 1]);
    const cols = [0, 1, 2, 3, 4, 5].map(() => o.low ?? "#7a2c2a").concat(["#f1ecdf", o.band, o.top, o.top, o.top]);
    for (let i = 0; i < lams.length - 1; i++) {
      const a = P(0, lams[i]), c = P(0, lams[i + 1]);
      const pts = [[V(-a.x, a.y, a.z), V(a.x, a.y, a.z)], [V(-c.x, c.y, c.z), V(c.x, c.y, c.z)]];
      const g = gridGeo(pts, (r, cc, p) => [p.x / 2.0, (p.y - WL) / 0.88 + 0.3], () => V(0, 0, -1));
      b.add("hull", g, cols[i], false);
    }
  }
  const deckY = (t: number) => ys(t) - 0.28 * k;
  const fd = (t: number) => (deckY(t) - WL) / (ys(t) - WL);
  const IN = 0.075;
  // ---- inner bulwark skin, inner transom, cap rail ----
  {
    const inner = (sx: number) => {
      const pts = [0, 1].map((rr) => ts.map((t) => { const f = rr === 0 ? fd(t) : 1; const p = P(t, fr(f)); p.x = sx * Math.max(0, Math.abs(p.x) - IN * Math.min(1, hw(t) / 0.25) - (t > 0.97 ? 1 : 0) * 0.0); return p; }));
      return gridGeo(pts, (r, c, p) => [p.z / 2.0, p.y / 0.88], (c) => V(-c.x, 0, 0));
    };
    for (const sx of [1, -1]) b.add("hull", inner(sx), "#ece4cd", false);
    const tp = ts[0], zr = zOf(tp, 1) + IN;
    const xt = (f: number) => P(0, fr(f)).x - IN;
    const g = gridGeo([[V(-xt(fd(0)), deckY(0), zr), V(xt(fd(0)), deckY(0), zr)], [V(-xt(1), ys(0), zr), V(xt(1), ys(0), zr)]], (r, c, p) => [p.x / 2.0, p.y / 0.88], () => V(0, 0, 1));
    b.add("hull", g, "#ece4cd", false);
    const rail = (sx: number) => gridGeo([{ off: 0.025, dy: 0 }, { off: 0.025, dy: 0.04 }, { off: -IN - 0.02, dy: 0.04 }, { off: -IN - 0.02, dy: 0 }].map((q) => ts.map((t) => P(t, 1, q.off, q.dy, sx))),
      (r, c, p) => [r * 0.09, p.z / 2.4], (c) => V(0, 1, 0));
    for (const sx of [1, -1]) b.add("deck", rail(sx), "#9a6434", false);
    b.box("deck", -P(0, 1).x - 0.02, ys(0), zOf(0, 1) - 0.02, P(0, 1).x + 0.02, ys(0) + 0.04, zr + 0.02, "#9a6434");
  }
  // ---- deck ----
  {
    const NX = 10, pts: THREE.Vector3[][] = [];
    for (let i = 0; i <= NX; i++) {
      const s = (i / NX) * 2 - 1;
      pts.push(ts.map((t) => { const w = Math.max(0, P(t, fr(fd(t))).x - IN * Math.min(1, hw(t) / 0.25)), z = zOf(t, fd(t)); return V(s * w, deckY(t) + 0.025 * (1 - s * s), t === 0 ? z + IN : z); }));
    }
    b.add("deck", gridGeo(pts, (r, c, p) => [p.x / 1.2, p.z / 2.4], () => V(0, 1, 0)), o.deck ?? "#a8703c", false);
  }
  const tAt = (z: number) => Math.max(0, Math.min(1, (z + L / 2) / L));
  const dY = (z: number) => deckY(tAt(z));
  const outerX = (z: number, f: number) => P(tAt(z), fr(f)).x;
  const railX = (z: number) => outerX(z, 1) - 0.04;

  // ---- fittings every boat has: bow stem cap, fenders, lifebuoy ----
  const stemTop = P(1, 1);
  b.box("deck", -0.035, ys(1) - 0.05, stemTop.z - 0.12, 0.035, ys(1) + 0.18, stemTop.z + 0.015, "#8a5a2e");
  for (const s of [-1, 1]) for (const z of hero ? [-2.0, -0.9, 0.6] : [-L * 0.2, L * 0.05]) {
    const x = s * (outerX(z, 0.55) + 0.1), y = ys(tAt(z)) - 0.42 * k;
    const g = new THREE.CapsuleGeometry(0.095 * (hero ? 1 : 0.8), 0.3, 3, 8); g.translate(x, y, z); b.add("enamel", g, "#f1efe6", false);
    b.cyl("rope", x - s * 0.06, y + 0.2, z, 0.012, 0.012, 0.2 + 0.0, "#c8b48a", 4);
  }
  const cleat = (x: number, y: number, z: number, yaw: number, sc = 1) => {
    const sd = Math.sin(yaw), cd = Math.cos(yaw);
    const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => { const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g.rotateY(yaw); g.translate(x, y, z); b.add("iron", g, "#aeb3b4", false); };
    void sd; void cd;
    add(-0.11 * sc, 0, -0.025 * sc, 0.11 * sc, 0.03 * sc, 0.025 * sc);
    add(-0.09 * sc, 0.03 * sc, -0.02 * sc, -0.045 * sc, 0.07 * sc, 0.02 * sc); add(0.045 * sc, 0.03 * sc, -0.02 * sc, 0.09 * sc, 0.07 * sc, 0.02 * sc);
    add(-0.075 * sc, 0.065 * sc, -0.018 * sc, 0.075 * sc, 0.085 * sc, 0.018 * sc);
  };
  if (hero) for (const s of [-1, 1]) for (const z of [2.45, -0.4, -3.2]) cleat(s * railX(z), ys(tAt(z)) + 0.04, z, Math.PI / 2 + (s > 0 ? 0 : 0) + (z > 2 ? s * 0.5 : 0), 1.15);
  const buoy = (x: number, y: number, z: number, r: number) => {
    const g = new THREE.TorusGeometry(r, r * 0.27, 8, 20); g.translate(x, y, z); b.add("enamel", g, "#c43c30", false);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, w = new THREE.BoxGeometry(r * 0.5, r * 0.34, r * 0.6); w.rotateZ(a); w.translate(Math.cos(a) * r, Math.sin(a) * r, 0); w.translate(x, y, z); b.add("enamel", w, "#f4f0e6", false); }
  };

  const cw = B * 0.68, zf = 0.38, zr = zf - 1.85;       // wheelhouse footprint (hero)
  const y0 = dY((zf + zr) / 2);
  if (o.cabin) {
    const wallH = 1.68, th = 0.07, y1 = y0 + wallH, cream = o.cabinCol ?? "#efe7d3", wd = "#8a5a2e";
    // wall with openings (axis: wall plane normal), frames teak, glass inset
    const panel = (axis: "x" | "z", fix: number, a0: number, a1: number, yb: number, yt: number, holes: [number, number][], hb: number, ht: number, glass: boolean, thick = th) => {
      const box = (p0: number, p1: number, q0: number, q1: number, col: string, t = thick, key = "enamel") => axis === "x" ? b.box(key, fix - t / 2, q0, p0, fix + t / 2, q1, p1, col) : b.box(key, p0, q0, fix - t / 2, p1, q1, fix + t / 2, col);
      box(a0, a1, yb, hb, cream); box(a0, a1, ht, yt, cream);
      let cur = a0; for (const [h0, h1] of holes) { box(cur, h0, hb, ht, cream); cur = h1; } box(cur, a1, hb, ht, cream);
      for (const [h0, h1] of holes) {
        const fw = 0.045, tt = thick + 0.03;
        box(h0 - fw, h1 + fw, ht - 0.0, ht + fw, wd, tt, "deck"); box(h0 - fw, h1 + fw, hb - fw, hb, wd, tt, "deck"); box(h0 - fw, h0, hb, ht, wd, tt, "deck"); box(h1, h1 + fw, hb, ht, wd, tt, "deck");
        if (glass) box(h0, h1, hb, ht, "#ffffff", 0.012, "glass");
      }
    };
    const sx0 = zr, sx1 = zf;
    panel("z", zf, -cw / 2, cw / 2, y0, y1, [[-cw / 2 + 0.14, -0.06], [0.06, cw / 2 - 0.14]], y0 + 0.86, y1 - 0.2, true);      // front, two big panes and a post
    panel("z", zr, -cw / 2, cw / 2, y0, y1, [[-0.34, 0.34]], y0, y0 + 1.56, false);                                            // rear: open doorway
    for (const s of [-1, 1]) panel("x", s * cw / 2, sx0, sx1, y0, y1, [[zr + 0.2, zr + 0.8], [zr + 0.98, zf - 0.2]], y0 + 0.86, y1 - 0.24, true);
    // roof: camber (two flat slabs) and a teak edge
    const rx = cw / 2 + 0.2, rz0 = zr - 0.28, rz1 = zf + 0.34;
    b.box("enamel", -rx, y1, rz0, rx, y1 + 0.07, rz1, o.roofCol ?? "#2c4a6b"); b.box("enamel", -rx + 0.12, y1 + 0.07, rz0 + 0.1, rx - 0.12, y1 + 0.1, rz1 - 0.1, o.roofCol ?? "#2c4a6b");
    b.box("deck", -rx - 0.02, y1 - 0.02, rz0 - 0.02, -rx + 0.03, y1 + 0.09, rz1 + 0.02, wd); b.box("deck", rx - 0.03, y1 - 0.02, rz0 - 0.02, rx + 0.02, y1 + 0.09, rz1 + 0.02, wd);
    b.box("deck", -rx, y1 - 0.02, rz1 - 0.03, rx, y1 + 0.09, rz1 + 0.02, wd); b.box("deck", -rx, y1 - 0.02, rz0 - 0.02, rx, y1 + 0.09, rz0 + 0.03, wd);
    b.box("enamel", -cw / 2 - 0.03, y0, zr - 0.04, -cw / 2 + 0.02, y1, zr + 0.01, wd); b.box("enamel", cw / 2 - 0.02, y0, zr - 0.04, cw / 2 + 0.03, y1, zr + 0.01, wd);   // corner posts
    if (hero) {
      // helm: dash, binnacle, wheel on a post, throttle
      b.box("deck", -cw / 2 + th / 2, y0, zf - 0.34, cw / 2 - th / 2, y0 + 0.9, zf - th / 2, "#a8703a"); b.box("deck", -cw / 2 + th / 2, y0 + 0.9, zf - 0.4, cw / 2 - th / 2, y0 + 0.96, zf - th / 2, "#8a5a2e");
      const wx = -0.32, wy = y0 + 1.22, wz = zf - 0.7, tilt = -0.5;
      b.cyl("deck", wx, y0, zf - 0.55, 0.07, 0.05, 0.86, "#7a4c26", 10);
      const ring = new THREE.TorusGeometry(0.21, 0.022, 6, 24); ring.rotateX(tilt); ring.translate(wx, wy, wz); b.add("deck", ring, "#8a5a2e", false);
      for (let i = 0; i < 8; i++) { const sp = new THREE.CylinderGeometry(0.011, 0.011, 0.44, 5); sp.rotateZ((i * Math.PI) / 8); sp.rotateX(tilt); sp.translate(wx, wy, wz); b.add("deck", sp, "#8a5a2e", false); }
      const hub = new THREE.CylinderGeometry(0.045, 0.045, 0.06, 10); hub.rotateX(Math.PI / 2 + tilt); hub.translate(wx, wy, wz); b.add("iron", hub, "#b08a3c", false);
      b.box("iron", 0.12, y0 + 0.96, zf - 0.36, 0.34, y0 + 1.02, zf - 0.12, "#1e2123");                  // throttle box
      for (const [dx, col] of [[0.17, "#c8362c"], [0.29, "#2f7a48"]] as [number, string][]) { const lv = new THREE.CylinderGeometry(0.009, 0.009, 0.2, 5); lv.rotateX(-0.6); lv.translate(dx, y0 + 1.1, zf - 0.22 - 0.06); b.add("iron", lv, "#b0b4b6", false); const kb = new THREE.SphereGeometry(0.028, 8, 6); kb.translate(dx, y0 + 1.19, zf - 0.22 - 0.12); b.add("enamel", kb, col, false); }
      b.cyl("iron", -0.02, y0 + 0.96, zf - 0.22, 0.07, 0.06, 0.06, "#b08a3c", 10); const dome = new THREE.SphereGeometry(0.055, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); dome.translate(-0.02, y0 + 1.02, zf - 0.22); b.add("glass", dome, "#ffffff", false);
      for (const gx of [0.5, 0.62, 0.74]) { const gg = new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12); gg.rotateX(Math.PI / 2); gg.translate(gx, y0 + 0.66, zf - 0.34); b.add("iron", gg, "#202426", false); const gl = new THREE.CylinderGeometry(0.03, 0.03, 0.01, 12); gl.rotateX(Math.PI / 2); gl.translate(gx, y0 + 0.66, zf - 0.352); b.add("glassLit", gl, "#9fb6b0", false); }
      b.box("deck", cw / 2 - 0.38, y0, zr + 0.2, cw / 2 - th / 2, y0 + 0.4, zr + 0.9, "#a8703a"); b.box("canvas", cw / 2 - 0.37, y0 + 0.4, zr + 0.2, cw / 2 - th / 2, y0 + 0.46, zr + 0.9, "#2c4a6b");   // side locker seat
      buoy(0.62, y0 + 1.05, zr - 0.05, 0.2);
      // roof gear: mast with masthead light, nav lights, a short aerial, exhaust stack
      b.cyl("deck", 0, y1 + 0.1, (zr + zf) / 2 - 0.1, 0.03, 0.022, 1.45, "#6a4524", 8);
      b.cyl("iron", 0, y1 + 1.5, (zr + zf) / 2 - 0.1, 0.05, 0.05, 0.03, "#b08a3c", 8);
      b.cyl("glassLit", 0, y1 + 1.53, (zr + zf) / 2 - 0.1, 0.055, 0.055, 0.11, "#ffe9b0", 10); b.cyl("iron", 0, y1 + 1.64, (zr + zf) / 2 - 0.1, 0.0, 0.06, 0.04, "#b08a3c", 10);
      b.cyl("iron", 0, y1 + 1.0, (zr + zf) / 2 - 0.1, 0.004, 0.004, 1.0, "#222", 3);
      b.box("enamel", cw / 2 + 0.02, y1 - 0.5, zf - 0.04, cw / 2 + 0.09, y1 - 0.4, zf + 0.02, "#c8362c"); b.box("enamel", -cw / 2 - 0.09, y1 - 0.5, zf - 0.04, -cw / 2 - 0.02, y1 - 0.4, zf + 0.02, "#2f8a4a");
      b.cyl("iron", -cw / 2 + 0.25, y1 + 0.09, zr + 0.35, 0.06, 0.055, 0.55, "#26292b", 10); b.cyl("iron", -cw / 2 + 0.25, y1 + 0.62, zr + 0.35, 0.075, 0.075, 0.03, "#26292b", 10);
    }
  } else {
    // open boat: two thwarts, a rubbing seat rail and a pair of rowlocks
    for (const z of [-L * 0.12, L * 0.16]) { const w = Math.max(0.2, P(tAt(z), fr(fd(tAt(z)))).x - IN - 0.02); b.box("deck", -w, dY(z) + 0.18, z - 0.14, w, dY(z) + 0.23, z + 0.14, "#b07a44"); }
    for (const s of [-1, 1]) b.cyl("iron", s * railX(0), ys(0.5) + 0.04, -0.1, 0.012, 0.012, 0.14, "#999", 5);
  }

  // ---- the fit-out of the escape boat: foredeck, stern bench, ropes, name ----
  const mooring: THREE.Mesh[] = [];
  if (hero) {
    // aft bench where the player sits (the finale puts the player at z = -2.7)
    const w = 0.93, yb = dY(-2.8) + 0.38;
    b.box("deck", -w, yb, -3.12, w, yb + 0.05, -2.5, "#b07a44");
    for (const s of [-1, 1]) b.box("deck", s * (w - 0.12) - 0.04, dY(-2.8), -3.1, s * (w - 0.12) + 0.04, yb, -2.52, "#8a5a2e");
    b.box("deck", -w, yb + 0.1, -3.16, w, yb + 0.44, -3.11, "#a8703a");
    b.box("canvas", -w + 0.04, yb + 0.05, -3.08, w - 0.04, yb + 0.1, -2.54, "#2c4a6b"); b.box("canvas", -w + 0.04, yb + 0.12, -3.1, w - 0.04, yb + 0.4, -3.06, "#2c4a6b");
    // aft hatch, foredeck hatch, samson post, anchor, rope coil, flag staff, tiller-less rudder head
    b.box("deck", -0.46, dY(-1.95), -2.38, 0.46, dY(-1.95) + 0.07, -2.0, "#9a6434"); b.box("iron", -0.05, dY(-1.95) + 0.07, -2.2, 0.05, dY(-1.95) + 0.085, -2.18, "#b08a3c");
    const fz = 2.3; b.box("deck", -0.38, dY(fz), fz - 0.3, 0.38, dY(fz) + 0.09, fz + 0.3, "#9a6434"); b.box("iron", -0.36, dY(fz) + 0.09, fz - 0.28, 0.36, dY(fz) + 0.1, fz - 0.26, "#b08a3c");
    b.cyl("deck", 0, dY(3.05), 3.05, 0.075, 0.065, 0.36, "#8a5a2e", 10);
    for (let i = 0; i < 3; i++) { const g = new THREE.TorusGeometry(0.2 - i * 0.015, 0.038, 6, 16); g.rotateX(Math.PI / 2); g.translate(0.5, dY(1.5) + 0.04 + i * 0.07, 1.55); b.add("rope", g, "#cdb78a", false); }
    b.cyl("deck", 0.7, ys(0) + 0.04, zOf(0, 1) + 0.12, 0.022, 0.016, 0.95, "#7a4c26", 6);
    // the name, both sides of the bow and across the transom
    const lt = (sx: number, t0: number, t1: number, f0: number, f1: number, uv: [number, number, number, number], flipDir: boolean) => {
      const M = 6, pts = [[] as THREE.Vector3[], [] as THREE.Vector3[]];
      for (let i = 0; i <= M; i++) { const t = t0 + ((t1 - t0) * i) / M; for (let rr = 0; rr < 2; rr++) { const p = P(t, fr(rr ? f1 : f0), 0.012, 0, sx); pts[rr].push(p); } }
      const rowsU = (c: number) => (flipDir ? 1 - c / M : c / M);
      b.add("letters", gridGeo(pts, (r, c) => [uv[0] + (uv[2] - uv[0]) * rowsU(c), r ? uv[3] : uv[1]], (c) => V(sx, 0, 0)), "#ffffff", false);
    };
    const tn0 = 0.64, tn1 = 0.9;       // bow name: reads from the bow back along each side
    lt(1, tn0, tn1, 0.44, 0.6, LETTER_UV.bow, true); lt(-1, tn0, tn1, 0.44, 0.6, LETTER_UV.bow, false);
    {
      const ya = 0.42, yb = 0.89, za = zOf(0, (ya - WL) / (ys(0) - WL)) - 0.012, zb = zOf(0, (yb - WL) / (ys(0) - WL)) - 0.012, hx = 0.6;
      const g = gridGeo([[V(hx, ya, za), V(-hx, ya, za)], [V(hx, yb, zb), V(-hx, yb, zb)]], (r, c) => [c ? LETTER_UV.transom[2] : LETTER_UV.transom[0], r ? LETTER_UV.transom[3] : LETTER_UV.transom[1]], () => V(0, 0, -1));
      b.add("letters", g, "#ffffff", false);
    }
    // mooring lines to the jetty's bollards (they belong to the scene, not to the voyage)
    const bx = JETTY_RECT.x + 1.35 - BOAT_POS.x, bz = (j: number) => SHORE_Z - 1 + 6 * j - BOAT_POS.z;
    const mb = new Bld(); mb.setT(0, 0, 0, 0);
    const line = (a: THREE.Vector3, c: THREE.Vector3, sag: number) => {
      const m = a.clone().lerp(c, 0.5); m.y -= sag;
      const cu = new THREE.CatmullRomCurve3([a, a.clone().lerp(m, 0.55).setY(a.y - sag * 0.55), m, m.clone().lerp(c, 0.45).setY(c.y - sag * 0.55), c]);
      mb.add("rope", new THREE.TubeGeometry(cu, 14, 0.024, 5, false), "#cdb78a", false);
    };
    const top = 0.97;
    line(V(-railX(2.45), ys(tAt(2.45)) + 0.1, 2.45), V(bx, top, bz(5)), 0.1);
    line(V(-railX(-3.2), ys(tAt(-3.2)) + 0.1, -3.2), V(bx, top, bz(4)), 0.08);
    line(V(-railX(-0.4), ys(tAt(-0.4)) + 0.1, -0.4), V(bx, top + 0.02, bz(4) + 0.04), 0.3);
    for (const j of [4, 5]) { const w = new THREE.TorusGeometry(0.115, 0.024, 5, 12); w.rotateX(Math.PI / 2); w.translate(bx, top - 0.04, bz(j)); mb.add("rope", w, "#cdb78a", false); }
    mooring.push(...mb.build());
  }
  const meshes = b.build();
  meshes.forEach((m) => { m.castShadow = true; });
  mooring.forEach((m) => { m.castShadow = true; m.userData.mooring = true; });
  return [...meshes, ...mooring];
}
export function boatGroup(o: BoatOpt): THREE.Group {
  const g = new THREE.Group(), moor = new Mooring();
  for (const m of boatMeshes(o)) (m.userData.mooring ? moor : g).add(m);
  if (moor.children.length) g.add(moor);
  return g;
}

/** the height of the deck (local y of the boat group) at local z, for standing people: same formulas as boatMeshes() */
export function boatDeckY(o: { len: number; beam: number }, z: number): number {
  const ks = o.beam / 2.5, k = 0.55 + 0.45 * ks, t = Math.max(0, Math.min(1, (z + o.len / 2) / o.len));
  return k * (0.95 - 0.06 * Math.sin(Math.PI * Math.min(1, t * 0.9)) + 0.38 * Math.pow(t, 2.6)) - 0.28 * k + 0.025;
}
