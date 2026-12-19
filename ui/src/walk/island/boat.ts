import * as THREE from "three";
import { Bld } from "./geo";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
interface BoatOpt { len: number; beam: number; top: string; band: string; low?: string; cabin?: boolean; cabinCol?: string; roofCol?: string; deck?: string }

/** an old wooden boat, bow towards +z, waterline at y = 0. Hull lofted from stations; optional little wheelhouse. */
export function boatMeshes(o: BoatOpt): THREE.Mesh[] {
  const b = new Bld(); b.setT(0, 0, 0, 0);
  const L = o.len, B = o.beam, N = 16, K = 9, D = 0.45 * B * 0.9;
  const half = (t: number) => (t < 0.55 ? (B / 2) * (0.8 + 0.2 * Math.sin((t / 0.55) * Math.PI / 2)) : (B / 2) * Math.pow(Math.cos(((t - 0.55) / 0.45) * Math.PI / 2), 0.75));
  const sheer = (t: number) => 0.75 * B / 2.5 * 1.25 + 0.5 * t * t * t * (B / 2.5);
  const keel = (t: number) => -D * (1 - 0.55 * Math.pow(t, 3) - 0.1 * (1 - t) * (1 - t));
  const colorAt = (y: number) => (y < 0.06 ? o.low ?? "#7a2c2a" : y < 0.4 * (B / 2.5) + 0.1 ? o.band : o.top);
  const pts: THREE.Vector3[][] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, z = -L / 2 + t * L, hb = half(t), yk = keel(t), yg = sheer(t);
    const ring: THREE.Vector3[] = [];
    for (let k = 0; k <= K; k++) { const u = k / K; ring.push(V(hb * Math.pow(Math.sin(u * Math.PI / 2), 0.7) * (0.35 + 0.65 * Math.sqrt(u)), yk + (yg - yk) * u, z)); }
    pts.push(ring);
  }
  const pos: number[] = [], col: number[] = [], c = new THREE.Color();
  const push = (p: THREE.Vector3) => { pos.push(p.x, p.y, p.z); c.set(colorAt(p.y)); col.push(c.r, c.g, c.b); };
  for (const side of [1, -1]) for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
    const a = pts[i][k], bb = pts[i + 1][k], cc = pts[i + 1][k + 1], dd = pts[i][k + 1];
    const m = (p: THREE.Vector3) => V(p.x * side, p.y, p.z);
    const A = m(a), Bq = m(bb), C = m(cc), Dq = m(dd);
    const tri = side > 0 ? [A, Dq, Bq, Bq, Dq, C] : [A, Bq, Dq, Bq, C, Dq];
    tri.forEach(push);
  }
  // transom
  const r0 = pts[0];
  for (let k = 0; k < K; k++) [V(r0[k].x, r0[k].y, -L / 2), V(-r0[k].x, r0[k].y, -L / 2), V(r0[k + 1].x, r0[k + 1].y, -L / 2), V(-r0[k].x, r0[k].y, -L / 2), V(-r0[k + 1].x, r0[k + 1].y, -L / 2), V(r0[k + 1].x, r0[k + 1].y, -L / 2)].forEach(push);
  const hull = new THREE.BufferGeometry();
  hull.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); hull.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  hull.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  hull.computeVertexNormals();
  b.add("boat", hull, "#ffffff", false);
  // deck: planks across the top, a little below the gunwale
  const dy = (t: number) => sheer(t) - 0.2;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, z0 = -L / 2 + t0 * L, z1 = -L / 2 + t1 * L, w0 = pts[i][K].x * 0.93, w1 = pts[i + 1][K].x * 0.93;
    b.quad("darkWood", [V(-w1, dy(t1), z1), V(w1, dy(t1), z1), V(w0, dy(t0), z0), V(-w0, dy(t0), z0)], o.deck ?? "#c8a070", [[-w1 / 2, z1 / 2], [w1 / 2, z1 / 2], [w0 / 2, z0 / 2], [-w0 / 2, z0 / 2]]);
  }
  // gunwale rail (wooden strip along the sheer)
  for (const side of [1, -1]) for (let i = 0; i < N; i++) { const a = pts[i][K], c2 = pts[i + 1][K]; b.box("paint", Math.min(a.x, c2.x) * side - 0.04, Math.min(a.y, c2.y), a.z, Math.max(a.x, c2.x) * side + 0.04, Math.max(a.y, c2.y) + 0.07, c2.z, "#7a5a3a"); }
  if (o.cabin) {
    const cw = B * 0.62, cz0 = -L * 0.12, cz1 = L * 0.1, y0 = sheer(0.4) - 0.2, ch = 1.45;
    b.box("paint", -cw / 2, y0, cz0, cw / 2, y0 + ch, cz1, o.cabinCol ?? "#f1ead7");
    b.box("paint", -cw / 2 - 0.15, y0 + ch, cz0 - 0.2, cw / 2 + 0.15, y0 + ch + 0.1, cz1 + 0.2, o.roofCol ?? "#2c4a6b");
    b.box("glass", -cw / 2 + 0.12, y0 + 0.65, cz1 - 0.02, cw / 2 - 0.12, y0 + ch - 0.18, cz1 + 0.03); b.box("glass", -cw / 2 + 0.12, y0 + 0.65, cz0 - 0.03, cw / 2 - 0.12, y0 + ch - 0.18, cz0 + 0.02);
    for (const s of [-1, 1]) { b.box("glass", s * cw / 2 - 0.03 + (s > 0 ? 0.03 : 0), y0 + 0.65, cz0 + 0.15, s * cw / 2 + 0.03 + (s > 0 ? 0.03 : 0), y0 + ch - 0.18, cz1 - 0.15); }
    b.box("paint", -0.35, y0, cz0 - 0.02, 0.35, y0 + 1.25, cz0 + 0.04, "#6b4a2a");   // rear door
    b.cyl("iron", 0, y0 + ch + 0.1, cz0 + 0.1, 0.03, 0.03, 1.7, "#2c2c2c", 6);       // mast
    b.cyl("glassLit", 0, y0 + ch + 1.6, cz0 + 0.1, 0.1, 0.1, 0.2, "#ffdd99", 8);
    b.cyl("iron", cw / 2 - 0.2, y0 + ch, cz0 + 0.2, 0.07, 0.06, 0.8, "#222", 8);     // funnel
    // steering wheel through the front window and a bench in the cockpit aft of the cabin
    b.box("darkWood", -cw / 2, dy(0.1), -L / 2 + 0.5, cw / 2, dy(0.1) + 0.42, -L / 2 + 1.1, "#8a6a44");
  }
  b.box("paint", -0.06, sheer(1) - 0.2, L / 2 - 0.5, 0.06, sheer(1) + 0.45, L / 2 - 0.35, "#7a5a3a");   // bow post
  for (const s of [-1, 1]) for (const t of [0.3, 0.55]) b.cyl("paint", half(t) * s * 0.98, 0.02, -L / 2 + t * L, 0.14, 0.14, 0.4, "#f4f0e6", 8);   // fenders
  b.cyl("paint", 0, dy(0.8), L * 0.3, 0.2, 0.2, 0.06, "#c43c30", 12);   // lifebuoy
  const meshes = b.build();
  meshes.forEach((m) => { m.castShadow = true; });
  return meshes;
}
export function boatGroup(o: BoatOpt): THREE.Group { const g = new THREE.Group(); boatMeshes(o).forEach((m) => g.add(m)); return g; }
