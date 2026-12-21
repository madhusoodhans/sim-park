import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { Component } from "react";
import type { ReactNode } from "react";
import * as THREE from "three";
import { COAST, GREEN, LIGHTHOUSE, POND_C, SHORE_Z, SPECS, coastSD, hillH, inFootprint, mulberry, roadDist, terrainH, JETTY_RECT, HILL } from "./layout";
import { tex } from "./mats";
import { SPOTS3 } from "../world";
import { Palms } from "./Palms";
import { reducedMotion } from "../quality";

const BASE = `${import.meta.env.BASE_URL}assets/world/models/`;
import { windU, sway, makeCull, cullInstances } from "./windfx";
import type { Pt } from "./windfx";
export { windU, sway };
export type { Pt };
/* ---------- placement ---------- */
function walkClear(x: number, z: number, m: number): boolean { return !inFootprint(x, z, m) && roadDist(x, z) > m * 0.8 && Math.hypot((x - POND_C.x) / (POND_C.rx + 1), (z - POND_C.z) / (POND_C.rz + 1)) > 1 && !(x > JETTY_RECT.x - 6 && x < JETTY_RECT.x + 8 && z > JETTY_RECT.z0 - 2) && hillH(x, z) < 0.3 && Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) > 5; }
function scatter(seed: number, n: number, ok: (x: number, z: number) => boolean, box: [number, number, number, number], sMin = 0.8, sMax = 1.2, minGap = 0, tries = 40): Pt[] {
  const r = mulberry(seed), out: Pt[] = [];
  for (let i = 0; i < n * tries && out.length < n; i++) {
    const x = box[0] + r() * (box[2] - box[0]), z = box[1] + r() * (box[3] - box[1]);
    if (!ok(x, z)) continue;
    if (minGap && out.some((p) => Math.hypot(p.x - x, p.z - z) < minGap)) continue;
    out.push({ x, z, s: sMin + r() * (sMax - sMin), ry: r() * Math.PI * 2 });
  }
  return out;
}
/** ground where people stand or walk (paths, crowd spots, verandas and terraces, the jetty): no grass clumps there, they would read as feet sunk in the grass */
const trodden = (x: number, z: number) => roadDist(x, z) < 1.5 || Object.values(SPOTS3).some((q) => Math.abs(x - q.cx) < q.hw + 1.5 && Math.abs(z - q.cz) < q.hd + 1.5) || SPECS.some((s) => (s.veranda || s.porch || s.feat === "diner") && inFootprint(x, z, 3.2) && Math.hypot(x - s.x, z - s.z) < Math.max(s.w, s.d)) || (Math.abs(x - JETTY_RECT.x) < 3.5 && z > JETTY_RECT.z0 - 3);
const land = (m: number) => (x: number, z: number) => coastSD(x, z) < -m;
const inBeach = (a: number, b: number) => (x: number, z: number) => { const d = coastSD(x, z); return d > -b && d < -a; };
void COAST; void SHORE_Z; void SPECS;

export const PALMS: Pt[] = (() => {
  const all: Pt[] = [];
  const box: [number, number, number, number] = [-75, -55, 82, 60];
  all.push(...scatter(11, 20, (x, z) => inBeach(4, 13)(x, z) && walkClear(x, z, 2.5) && !(x > JETTY_RECT.x - 5 && x < JETTY_RECT.x + 9 && z > 40), box, 0.8, 1.3, 7));
  // by the streets and the green
  const streetside = scatter(13, 11, (x, z) => land(8)(x, z) && walkClear(x, z, 3.2) && roadDist(x, z) < 6 && (Math.abs(z) < 18 || x > 30), [-60, -20, 60, 30], 0.8, 1.15, 12);
  all.push(...streetside);
  all.push(...scatter(15, 6, (x, z) => Math.abs(x - GREEN.x) < GREEN.hw - 1 && Math.abs(z - GREEN.z) < GREEN.hd - 1 && walkClear(x, z, 1.2) && Math.hypot(x - POND_C.x, z - POND_C.z) > 6, [GREEN.x - GREEN.hw, GREEN.z - GREEN.hd, GREEN.x + GREEN.hw, GREEN.z + GREEN.hd], 0.9, 1.25, 6));
  return all;
})();

export const BROADLEAF: Pt[] = (() => {
  const base: [number, number, number, number] = [-62, -45, 70, 48];
  const out: Pt[] = [];
  out.push(...scatter(21, 26, (x, z) => land(9)(x, z) && walkClear(x, z, 3.3) && hillH(x, z) < 0.2 && roadDist(x, z) > 3.2 && !(x > -26 && x < 0 && z > 0 && z < 14) && !(x > 30 && x < 60 && z > -18 && z < -2), base, 0.8, 1.25, 8));
  out.push(...scatter(22, 10, (x, z) => hillH(x, z) > 0.7 && hillH(x, z) < 6, [HILL.x - HILL.rx, HILL.z - HILL.rz, HILL.x + HILL.rx, HILL.z + HILL.rz], 0.9, 1.4, 6));
  return out.filter((p) => Math.hypot(p.x + 53.6, p.z - 11.5) > 3);   // phase 6: the tangled green heap on the beach beside the Police Station
})();

/* ---------- instanced GLB ---------- */
interface GlbPart { geo: THREE.BufferGeometry; mat: THREE.Material }
function extract(scene: THREE.Object3D): GlbPart[] {
  const out: GlbPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
    out.push({ geo: g, mat: Array.isArray(m.material) ? m.material[0] : m.material });
  });
  return out;
}
type GlbProps = { model: string; items: Pt[]; cast?: boolean; wind?: number; hmax?: number; yOff?: number; tint?: (i: number) => string };
/** a prop model that fails to download is left out (logged) instead of taking the whole island down */
class Skip extends Component<{ children: ReactNode; what: string }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: unknown) { console.warn(`island: left out ${this.props.what}:`, e); }
  render() { return this.state.bad ? null : this.props.children; }
}
export function Glb(p: GlbProps) { return <Skip what={p.model}><GlbIn {...p} /></Skip>; }
function GlbIn({ model, items, cast = true, wind = 0, hmax = 3, yOff = 0, tint }: GlbProps) {
  const { scene } = useGLTF(`${BASE}${model}.glb`);
  const parts = useMemo(() => extract(scene).map((p) => { const m = p.mat.clone(); if (wind) sway(m, wind, hmax); (m as THREE.MeshStandardMaterial).envMapIntensity = 0.7; return { geo: p.geo, mat: m }; }), [scene, wind, hmax]);
  return <>{parts.map((p, i) => <Inst key={i} geo={p.geo} mat={p.mat} items={items} cast={cast} yOff={yOff} color={tint} />)}</>;
}
export function Inst({ geo, mat, items, cast = true, yOff = 0, color, radius = 3, maxDist = 220, near = 14 }: { geo: THREE.BufferGeometry; mat: THREE.Material; items: Pt[]; cast?: boolean; yOff?: number; color?: (i: number) => string; radius?: number; maxDist?: number; near?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const cd = useMemo(() => { const c = new THREE.Color(); return makeCull(items.map((it) => ({ ...it, y: (it.y ?? terrainH(it.x, it.z)) + yOff })), () => 0, radius, color ? (i) => c.set(color(i)).clone() : undefined); }, [items, yOff, color, radius]);
  const camera = useThree((st) => st.camera);
  useEffect(() => { const m = ref.current; if (m) { if (cd.cols && !m.instanceColor) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cd.n * 3), 3); cullInstances(m, camera, cd, maxDist, near); } }, [cd, maxDist, near, camera]);
  const fr = useRef(0);
  useFrame(() => { const m = ref.current; if (m && (fr.current++ & 7) === 0) cullInstances(m, camera, cd, maxDist, near); });
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow={cast} receiveShadow frustumCulled={false} />;
}

/* ---------- grass clumps (Poly Haven photoscan, CC0) and flower patches ---------- */
const GRASS_TINTS = ["#ffffff", "#f1f3d8", "#e6edc2", "#f8f2cf", "#d6e6b0"];
const DUNE_TINTS = ["#fff2c4", "#f3e3ac", "#fbf4d6", "#e9e6b4"];
/** a clump of real blade geometry: curved, tapered strips fanning out from a small root disc; dark at the base, pale at the tip */
function clumpGeometry(seed: number, blades: number, hMin: number, hMax: number): THREE.BufferGeometry {
  const r = mulberry(seed), pos: number[] = [], col: number[] = [], nor: number[] = [], idx: number[] = [], SEG = 4;
  const c = new THREE.Color();
  for (let b = 0; b < blades; b++) {
    const ang = r() * 6.283, rad = Math.pow(r(), 0.7) * 0.16, rx = Math.cos(ang) * rad, rz = Math.sin(ang) * rad;
    const h = hMin + (hMax - hMin) * Math.pow(r(), 1.3), az = ang + (r() - 0.5) * 1.2, lean = 0.12 + r() * 0.5, face = r() * 6.283;
    const w0 = 0.011 + r() * 0.009, dry = r() < 0.13, base = new THREE.Color(dry ? "#6a5a2a" : "#2f4f14"), tip = new THREE.Color(dry ? "#b09a58" : ["#8fae3c", "#a3bb4e", "#7ea334"][b % 3]);
    const fx = Math.cos(face) * 1, fz = Math.sin(face) * 1, sx = -Math.sin(az), sz = Math.cos(az), v0 = pos.length / 3;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, bend = lean * h * t * t, x = rx + Math.cos(az) * bend, y = h * t * (1 - 0.12 * lean * t), z = rz + Math.sin(az) * bend;
      const w = w0 * (i === SEG ? 0.05 : 1 - Math.pow(t, 1.6) * 0.92);
      c.copy(base).lerp(tip, Math.pow(t, 0.8) * (0.85 + r() * 0.15));
      for (const side of [-1, 1]) { pos.push(x + sx * w * side, y, z + sz * w * side); col.push(c.r, c.g, c.b); const n = new THREE.Vector3(fx * 0.25, 1, fz * 0.25).normalize(); nor.push(n.x, n.y, n.z); }
    }
    for (let i = 0; i < SEG; i++) { const q = v0 + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
function Grass({ k, q }: { k: number; q: "low" | "medium" | "high" }) {
  const d = useMemo(() => {
    const lawn = scatter(31, Math.round(1500 * k), (x, z) => !trodden(x, z) && land(2.5)(x, z) && coastSD(x, z) > -22 && roadDist(x, z) > 0.9 && !inFootprint(x, z, 0.5) && hillH(x, z) < 0.3 && !(Math.abs(x - JETTY_RECT.x) < 3 && z > 40) && Math.hypot((x - POND_C.x) / (POND_C.rx + 0.5), (z - POND_C.z) / (POND_C.rz + 0.5)) > 1, [-75, -55, 82, 60], 0.8, 1.5, 0.7, 6);
    // hugging the walls, fences and kerbs where grass grows long
    const edge: Pt[] = [];
    const r = mulberry(35);
    for (const s of SPECS) {
      const sw = Math.abs(Math.sin(s.ry)) > 0.5, hw = (sw ? s.d : s.w) / 2 + 0.5, hd = (sw ? s.w : s.d) / 2 + 0.5;
      for (let i = 0; i < Math.round(26 * k); i++) {
        const side = Math.floor(r() * 4), t = r() * 2 - 1;
        const x = s.x + (side < 2 ? t * hw : (side === 2 ? -hw : hw) + (r() - 0.5) * 0.5), z = s.z + (side < 2 ? (side === 0 ? -hd : hd) + (r() - 0.5) * 0.5 : t * hd);
        if (!trodden(x, z) && land(2)(x, z) && !inFootprint(x, z, 0.25) && hillH(x, z) < 0.3) edge.push({ x, z, s: 1.1 + r() * 0.8, ry: r() * 6.28 });
      }
    }
    const dune = scatter(34, Math.round(300 * k), (x, z) => inBeach(5, 14)(x, z) && roadDist(x, z) > 2 && !inFootprint(x, z, 1) && !(Math.abs(x - JETTY_RECT.x) < 4 && z > 40), [-75, -55, 82, 60], 1.4, 2.2, 2.6);
    const flowers = scatter(33, Math.round(26 * k), (x, z) => land(12)(x, z) && roadDist(x, z) > 1.4 && !inFootprint(x, z, 0.6) && hillH(x, z) < 0.3 && ((x > GREEN.x - GREEN.hw && x < GREEN.x + GREEN.hw && z > GREEN.z - GREEN.hd && z < GREEN.z + GREEN.hd) || SPECS.some((s) => Math.hypot(s.x - x, s.z - z) < 10)), [-60, -40, 68, 44], 0.5, 0.8, 2.5, 8);
    const geos = [clumpGeometry(101, 26, 0.22, 0.5), clumpGeometry(102, 22, 0.28, 0.62), clumpGeometry(103, 30, 0.18, 0.42)];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.65, envMapIntensity: 0.9 }); sway(mat, 0.06, 0.45, 2.1);
    const split = (arr: Pt[], v: number) => arr.filter((_, i) => i % 3 === v);
    const L = [...lawn, ...edge];
    return { lawnS: [0, 1, 2].map((v) => split(L, v)), duneS: [0, 1, 2].map((v) => split(dune, v)), flowers, geos, mat };
  }, [k]);
  void q;
  return (
    <>
      {d.geos.map((g, v) => <Inst key={"l" + v} geo={g} mat={d.mat} cast={false} items={d.lawnS[v]} radius={1} maxDist={70} near={4} color={(i) => GRASS_TINTS[(i * 7 + v) % GRASS_TINTS.length]} />)}
      {d.geos.map((g, v) => <Inst key={"d" + v} geo={g} mat={d.mat} cast={false} items={d.duneS[v]} radius={1.6} maxDist={90} near={4} color={(i) => DUNE_TINTS[(i * 5 + v) % DUNE_TINTS.length]} />)}
      <Glb model="flower_gazania_lo" cast={false} items={d.flowers} wind={0.02} hmax={0.2} />
    </>
  );
}

/** all the plants and rocks of the island */
export function Vegetation({ q }: { q: "low" | "medium" | "high" }) {
  useFrame(({ clock }) => { if (!reducedMotion) windU.uTime.value = clock.elapsedTime; });
  const k = q === "low" ? 0.3 : q === "high" ? 1.2 : 0.8;
  const p = useMemo(() => {
    const pal = PALMS.filter((_, i) => i % 10 < (q === "low" ? 5 : 10));
    const shrubs = scatter(41, Math.round(46 * k), (x, z) => land(3)(x, z) && walkClear(x, z, 1.4) && roadDist(x, z) > 2.2 && (SPECS.some((s) => Math.hypot(s.x - x, s.z - z) < 8) || Math.abs(x - GREEN.x) < GREEN.hw), [-62, -45, 68, 48], 0.8, 1.4, 1.6);
    const ferns = scatter(42, Math.round(40 * k), (x, z) => land(3)(x, z) && walkClear(x, z, 1.4) && roadDist(x, z) > 2 && SPECS.some((s) => Math.hypot(s.x - x, s.z - z) < 9), [-62, -45, 68, 48], 0.9, 1.5, 1.4);
    const beachShrub = scatter(43, Math.round(30 * k), (x, z) => inBeach(7, 14)(x, z) && walkClear(x, z, 1.5), [-75, -55, 82, 60], 0.8, 1.4, 3);
    const boulders = scatter(44, 34, (x, z) => Math.hypot(x - 67.4, z + 22.8) > 3.5 /* phase 6: nothing dark by the lighthouse door */ && ((hillH(x, z) > 0.6) || (coastSD(x, z) > -4 && coastSD(x, z) < 1.5 && Math.atan2(z, x) > -1 && Math.atan2(z, x) < -0.1 && x > 40) || Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 9 && Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) > 4.3), [-50, -60, 85, 0], 0.7, 1.6, 2.2);
    const pondRocks: Pt[] = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2 + 0.2; return { x: POND_C.x + Math.cos(a) * (POND_C.rx + 0.5), z: POND_C.z + Math.sin(a) * (POND_C.rz + 0.5), s: 0.3 + (i % 3) * 0.12, ry: a * 3 }; });
    const drift = scatter(51, 9, (x, z) => inBeach(1, 7)(x, z) && !(Math.abs(x - JETTY_RECT.x) < 5 && z > 40) && Math.atan2(z, x) > -0.4, [-75, -55, 82, 60], 0.9, 1.5, 7);
    const shells = scatter(52, Math.round(80 * k), (x, z) => inBeach(0.5, 6)(x, z) && !(Math.abs(x - JETTY_RECT.x) < 3 && z > 40), [-75, -55, 82, 60], 1.6, 2.6, 1.2);
    const stumps = scatter(53, 5, (x, z) => land(3)(x, z) && walkClear(x, z, 2) && roadDist(x, z) > 3 && SPECS.some((s) => Math.hypot(s.x - x, s.z - z) < 11), [-62, -45, 68, 48], 0.5, 0.8, 8);
    const sticks = scatter(54, 14, (x, z) => inBeach(2, 10)(x, z) && !(Math.abs(x - JETTY_RECT.x) < 4 && z > 40), [-75, -55, 82, 60], 0.9, 1.5, 4);
    return { drift, shells, stumps, sticks, pal, shrubs, ferns, beachShrub, boulders, pondRocks };
  }, [q, k]);
  const n = Math.round(BROADLEAF.length * (q === "low" ? 0.4 : 1));
  const bl = BROADLEAF.slice(0, n);
  return (
    <>
      <Palms items={p.pal} q={q} />
      <Glb model="island_tree_01" items={bl.filter((_, i) => i % 3 === 0)} wind={0.1} hmax={5} />
      <Glb model="island_tree_02" items={bl.filter((_, i) => i % 3 === 1)} wind={0.1} hmax={4} />
      <Glb model="shrub_02" cast={false} items={p.shrubs} wind={0.05} hmax={1.5} />
      <Glb model="fern_02" cast={false} items={p.ferns} wind={0.05} hmax={0.5} />
      <Glb model="anthurium_botany_01" cast={false} items={p.beachShrub} wind={0.04} hmax={1} />
      <Glb model="boulder_01" items={p.boulders.filter((_, i) => i % 3 === 0)} />
      <Glb model="coast_rocks_05" items={p.boulders.filter((_, i) => i % 3 === 1).map((b) => ({ ...b, s: b.s * 0.9 }))} />
      <Glb model="namaqualand_boulder_02" items={p.boulders.filter((_, i) => i % 3 === 2)} />
      <Glb model="rock_moss_set_01" items={p.pondRocks} yOff={-0.15} />
      <Glb model="tree_stump_01" items={p.stumps} />
      {q !== "low" && <Grass k={k} q={q} />}
    </>
  );
}
void JETTY_RECT;
