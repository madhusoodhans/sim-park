import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Inst } from "../Inst";
import type { Item } from "../Inst";
import { BUILDINGS, EAST_X, HOMES, LAMPS, PARK, POND, PROJECTOR, WELCOME, WEST_X } from "../world";
import { PRESETS, reducedMotion, useQuality } from "../quality";
import { wind } from "./shared";

/* Street furniture, trees and kerbs. Everything is a merged, vertex-coloured geometry drawn with instancing: one draw call per kind. Original shapes, no downloads. */

type Part = [THREE.BufferGeometry, string, number, number, number, number?, number?, number?];
function merge(parts: Part[]): THREE.BufferGeometry {
  const gs = parts.map(([g, c, x, y, z, rx = 0, ry = 0, rz = 0]) => {
    const h = g.clone(); h.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const n = h.index ? h.toNonIndexed() : h; n.deleteAttribute("uv");
    const col = new THREE.Color(c), arr = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) col.toArray(arr, i);
    n.setAttribute("color", new THREE.BufferAttribute(arr, 3)); return n;
  });
  return mergeGeometries(gs, false)!;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s);
const sph = (r: number, s = 10) => new THREE.SphereGeometry(r, s, s - 3);
const tor = (r: number, t: number) => new THREE.TorusGeometry(r, t, 5, 14);

const GEO: Record<string, () => THREE.BufferGeometry> = {
  bin: () => merge([[cyl(0.27, 0.23, 0.85), "#3f6e52", 0, 0.43, 0], [cyl(0.3, 0.3, 0.08), "#2a3b32", 0, 0.9, 0], [box(0.12, 0.05, 0.05), "#cfd6dd", 0, 0.7, 0.27]]),
  hydrant: () => merge([[cyl(0.13, 0.15, 0.62), "#c9372c", 0, 0.31, 0], [sph(0.15), "#c9372c", 0, 0.66, 0], [cyl(0.05, 0.05, 0.4), "#d9d3c4", 0, 0.45, 0, 0, 0, Math.PI / 2], [cyl(0.15, 0.15, 0.05), "#8b2018", 0, 0.12, 0]]),
  planter: () => merge([[box(1.0, 0.5, 0.9), "#9a958b", 0, 0.25, 0], [box(0.9, 0.06, 0.8), "#4a3a2c", 0, 0.52, 0], [sph(0.42), "#4c8f48", -0.18, 0.85, 0], [sph(0.34), "#5da04c", 0.25, 0.8, 0.1], [sph(0.1, 6), "#f2c14a", 0.0, 1.2, 0.2], [sph(0.1, 6), "#e8738a", -0.4, 1.15, 0.1], [sph(0.1, 6), "#ffffff", 0.4, 1.1, -0.1]]),
  shelter: () => merge([
    [box(3.2, 0.1, 1.5), "#3a4048", 0, 2.45, 0], [box(3.0, 2.2, 0.06), "#7fa7b8", 0, 1.3, -0.68], [box(0.06, 2.3, 0.06), "#2f353c", -1.55, 1.15, 0.65], [box(0.06, 2.3, 0.06), "#2f353c", 1.55, 1.15, 0.65],
    [box(0.06, 2.3, 0.06), "#2f353c", -1.55, 1.15, -0.68], [box(0.06, 2.3, 0.06), "#2f353c", 1.55, 1.15, -0.68], [box(0.06, 1.8, 1.3), "#7fa7b8", 1.52, 1.35, 0], [box(2.2, 0.08, 0.45), "#8b6b4a", 0, 0.52, -0.4], [box(0.08, 0.5, 0.4), "#2f353c", -0.9, 0.25, -0.4], [box(0.08, 0.5, 0.4), "#2f353c", 0.9, 0.25, -0.4],
    [cyl(0.04, 0.04, 3.3), "#59616b", 2.0, 1.65, 0.7], [box(0.55, 0.55, 0.05), "#1f6b4a", 2.0, 3.1, 0.7], [box(0.4, 0.4, 0.06), "#fff7d8", 2.0, 3.1, 0.71], [box(0.9, 1.4, 0.05), "#f2c14a", 0.9, 1.4, -0.64]]),
  bike: () => merge([[tor(0.33, 0.028), "#22262c", 0.48, 0.36, 0, 0, 0, 0], [tor(0.33, 0.028), "#22262c", -0.48, 0.36, 0, 0, 0, 0], [box(0.9, 0.035, 0.035), "#c9372c", 0.0, 0.52, 0, 0, 0, 0.45], [box(0.55, 0.035, 0.035), "#c9372c", -0.2, 0.62, 0, 0, 0, 0], [box(0.035, 0.45, 0.035), "#c9372c", 0.4, 0.58, 0, 0, 0, -0.3], [box(0.035, 0.5, 0.035), "#c9372c", -0.42, 0.5, 0, 0, 0, 0.2], [box(0.22, 0.05, 0.1), "#22262c", -0.46, 0.78, 0], [box(0.04, 0.04, 0.5), "#22262c", 0.58, 0.8, 0], [box(0.4, 0.05, 0.04), "#8b8f98", 0.0, 0.36, 0.06]]),
  rack: () => merge([[box(2.4, 0.05, 0.05), "#59616b", 0, 0.6, 0], [box(0.05, 0.6, 0.05), "#59616b", -1.1, 0.3, 0], [box(0.05, 0.6, 0.05), "#59616b", 1.1, 0.3, 0], [box(0.05, 0.6, 0.05), "#59616b", 0, 0.3, 0]]),
  grate: () => merge([[box(0.75, 0.02, 0.26), "#2c2f34", 0, 0.065, 0], [box(0.6, 0.025, 0.04), "#14161a", 0, 0.07, 0.06], [box(0.6, 0.025, 0.04), "#14161a", 0, 0.07, -0.06]]),
  treeRound: () => {
    const ic = (r: number) => new THREE.IcosahedronGeometry(r, 1);
    return merge([[cyl(0.1, 0.19, 2.4, 7), "#6b4a32", 0, 1.2, 0], [cyl(0.05, 0.08, 1.2, 6), "#6b4a32", 0.35, 2.4, 0.1, 0, 0, -0.7], [ic(1.45), "#4f9444", 0, 3.5, 0], [ic(1.1), "#63a94d", 0.9, 3.0, 0.4], [ic(1.15), "#3f833c", -0.85, 3.15, -0.45], [ic(1.0), "#6db555", 0.1, 4.45, -0.1], [ic(0.8), "#58a047", -0.2, 2.8, 0.95]]);
  },
  treePine: () => merge([[cyl(0.08, 0.17, 1.6, 7), "#5e4129", 0, 0.8, 0], [cyl(0.0, 1.55, 2.0, 9), "#2f6a45", 0, 2.3, 0], [cyl(0.0, 1.25, 1.8, 9), "#357450", 0, 3.4, 0], [cyl(0.0, 0.9, 1.6, 9), "#3d7f58", 0, 4.4, 0], [cyl(0.0, 0.5, 1.2, 8), "#47895f", 0, 5.2, 0]]),
  manhole: () => merge([[cyl(0.48, 0.48, 0.02, 20), "#3a3d42", 0, 0.075, 0], [cyl(0.36, 0.36, 0.025, 16), "#2a2c30", 0, 0.08, 0]]),
};
const unit = new THREE.BoxGeometry(1, 1, 1);
const V3 = (x: number, y: number, z: number) => [x, y, z] as [number, number, number];

/** deterministic scatter */
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const nearCross = (x: number, m: number) => Math.abs(x - WEST_X) < m || Math.abs(x - EAST_X) < m;
const crossings = [WEST_X - 5.2, WEST_X + 5.2, EAST_X + 5.2];
const inBox = (x: number, z: number, b: { x: number; z: number; w: number; d: number }, m: number) => Math.abs(x - b.x) < b.w / 2 + m && Math.abs(z - b.z) < b.d / 2 + m;
/** is a spot clear of roads, pavements, buildings, the pond, the park and the landmarks (for trees out on the grass) */
function onGrass(x: number, z: number, m = 3): boolean {
  if (Math.abs(z) < 7.6 + m && Math.abs(x) < 80) return false;
  if (Math.abs(x - WEST_X) < 7.6 + m) return false;
  if (Math.abs(x - EAST_X) < 7.6 + m && z > -2) return false;
  if ([...BUILDINGS, ...HOMES].some((b) => inBox(x, z, b, m + 1))) return false;
  if (inBox(x, z, { x: PROJECTOR.x, z: PROJECTOR.z, w: PROJECTOR.w, d: PROJECTOR.d }, 3) || inBox(x, z, { x: WELCOME.x, z: WELCOME.z, w: 9, d: 5 }, 2)) return false;
  if (Math.abs(x - PARK.x) < PARK.hw + 1 && Math.abs(z - PARK.z) < PARK.hd + 1) return false;
  return true;
}

function useFurniture() {
  return useMemo(() => {
    const out: Record<string, Item[]> = { bin: [], hydrant: [], planter: [], shelter: [], bike: [], rack: [], grate: [], manhole: [], kerb: [], treeL: [], treeS: [] };
    // kerbs along every road edge, broken at the cross streets
    const kz = (z: number, ranges: [number, number][]) => ranges.forEach(([a, b]) => out.kerb.push({ p: V3((a + b) / 2, 0.08, z), s: V3(b - a, 0.16, 0.2) }));
    const kx = (x: number, ranges: [number, number][]) => ranges.forEach(([a, b]) => out.kerb.push({ p: V3(x, 0.08, (a + b) / 2), s: V3(0.2, 0.16, b - a) }));
    kz(-4.05, [[-62, WEST_X - 4], [WEST_X + 4, 62]]); kz(4.05, [[-62, WEST_X - 4], [WEST_X + 4, EAST_X - 4], [EAST_X + 4, 62]]);
    kx(WEST_X - 4.05, [[-52, -4], [4, 52]]); kx(WEST_X + 4.05, [[-52, -4], [4, 52]]); kx(EAST_X - 4.05, [[4, 52]]); kx(EAST_X + 4.05, [[4, 52]]);
    // drain grates by the lamps, manholes in the road
    LAMPS.forEach(([x, z]) => { if (Math.abs(z) < 8) out.grate.push({ p: V3(x + 2.2, 0, Math.sign(z) * 3.82) }); });
    [[-44, 1.6], [-8, -1.4], [18, 1.8], [40, -1.5], [WEST_X + 1, 16], [EAST_X - 1, 24]].forEach(([x, z]) => out.manhole.push({ p: V3(x, 0, z) }));
    // bins, hydrants and planters along the high street (north and south pavements)
    for (let x = -50; x <= 52; x += 19) { if (nearCross(x, 6) || crossings.some((c) => Math.abs(c - x) < 2)) continue; out.bin.push({ p: V3(x + 1.5, 0, 6.55), ry: Math.PI }); out.bin.push({ p: V3(x + 11, 0, -6.55) }); }
    [-47, -21, 6, 33, 46].forEach((x, i) => out.hydrant.push({ p: V3(x, 0, i % 2 ? 4.5 : -4.5) }));
    for (let x = -55; x <= 54; x += 9) { if (nearCross(x, 6) || crossings.some((c) => Math.abs(c - x) < 3)) continue; if (x > 6 && x < 20) continue; out.planter.push({ p: V3(x + (x % 2 ? 3 : 0), 0, x % 3 ? 6.6 : -6.6), ry: x % 3 ? Math.PI : 0 }); }
    // bus stops: high street east, the cross street by the hospital, the park
    out.shelter.push({ p: V3(40, 0, 6.2), ry: Math.PI }, { p: V3(WEST_X + 4.1, 0, 14), ry: -Math.PI / 2 }, { p: V3(-24, 0, -6.2), ry: 0 });
    // bicycle racks with parked bicycles near the shops, the library and the school
    [[-44, -6.5, 0], [-34.5, 6.6, Math.PI], [-12, -6.6, 0], [31, 6.6, Math.PI], [WEST_X + 6.4, -22, -Math.PI / 2], [WEST_X - 6.3, 20, Math.PI / 2]].forEach(([x, z, r], i) => {
      out.rack.push({ p: V3(x, 0, z), ry: r });
      [-0.7, 0, 0.7].forEach((dx, k) => { if ((i + k) % 4 === 3) return; const c = Math.cos(r), sn = Math.sin(r); out.bike.push({ p: V3(x + dx * c + 0.0, 0, z - dx * sn + 0.0), ry: r + Math.PI / 2 }); });
    });
    // trees: along both pavements between the lamps, in the park, round the edges of town
    const r = rng(77);
    for (let i = 0; i <= 8; i++) {
      const lx = -52 + i * 13, tx = lx + 6.5; if (nearCross(tx, 6.5) || crossings.some((c) => Math.abs(c - tx) < 3)) continue;
      const big = r() < 0.5;
      (big ? out.treeL : out.treeS).push({ p: V3(tx, 0, i % 2 ? -4.75 : 4.75), s: V3(1, 1, 1).map((v) => v * (0.9 + r() * 0.35)) as [number, number, number], ry: r() * 6 });
    }
    for (let z = -20; z <= 24; z += 11) { if (Math.abs(z) < 8) continue; out.treeS.push({ p: V3(WEST_X + (z % 2 ? 4.75 : -4.75), 0, z), s: V3(1.05, 1.05, 1.05), ry: r() * 6 }); }
    const pk = [[5.5, 10.2], [18.5, 10.6], [5.3, 16], [18.7, 16.4], [5.4, 24.5], [18.6, 25], [7.8, 28.5], [16.5, 28.8], [9, 13], [15.5, 13.5], [8, 24], [16.5, 23]];
    pk.forEach(([x, z], i) => { const big = i % 3 !== 1; (big ? out.treeL : out.treeS).push({ p: V3(x, 0, z), s: V3(1, 1, 1).map((v) => v * (1.25 + r() * 0.4)) as [number, number, number], ry: r() * 6 }); });
    let tries = 0;
    while (out.treeL.length + out.treeS.length < 110 && tries++ < 4000) {
      const x = (r() * 2 - 1) * 78, z = (r() * 2 - 1) * 57;
      if (!onGrass(x, z, 2.5)) continue;
      if (Math.abs(x) > 62 && Math.abs(z) < 12) continue;
      const big = r() < 0.55, k = 0.95 + r() * 0.75;
      (big ? out.treeL : out.treeS).push({ p: V3(x, 0, z), s: V3(k, k * (0.9 + r() * 0.3), k), ry: r() * 6 });
    }
    return out;
  }, []);
}

/** trees sway: the crown bends with height, each by its own phase (vertex shader, no CPU work) */
function windTree(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind.t;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uWind;").replace("#include <begin_vertex>",
      `#include <begin_vertex>
      float hh = max(position.y, 0.0);
      #ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.61;
      #else
      float ph = 0.0;
      #endif
      float sw = hh * hh * 0.011;
      transformed.x += sin(uWind * 1.35 + ph) * sw + sin(uWind * 3.1 + ph * 2.0) * sw * 0.18;
      transformed.z += cos(uWind * 1.1 + ph * 1.3) * sw * 0.6;`);
  };
  mat.customProgramCacheKey = () => "tree-wind";
}

export function Furniture({ anim = true }: { anim?: boolean }) {
  const q = useQuality(), P = PRESETS[q];
  const it = useFurniture();
  const geos = useMemo(() => Object.fromEntries((["bin", "hydrant", "planter", "shelter", "bike", "rack", "grate", "manhole"] as const).map((k) => [k, GEO[k]()])), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 }), []);
  const kerbMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c5c0b5", roughness: 0.9 }), []);
  const big = useMemo(() => ({ geo: GEO.treeRound(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }) }), []);
  const small = useMemo(() => ({ geo: GEO.treePine(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }) }), []);
  useMemo(() => { windTree(big.mat); windTree(small.mat); }, [big, small]);
  useFrame(({ clock }) => { wind.t.value = anim && !reducedMotion ? clock.elapsedTime : 0; });
  return (
    <group>
      <Inst geo={unit} items={it.kerb} mat={kerbMat} />
      {q !== "low" && (["bin", "hydrant", "planter", "shelter", "bike", "rack", "grate", "manhole"] as const).map((k) => <Inst key={k} geo={geos[k]} items={it[k]} mat={mat} cast={k === "shelter" || k === "planter" || k === "bin" || k === "bike"} />)}
      {P.trees && <><Inst geo={big.geo} mat={big.mat} items={it.treeL} cast /><Inst geo={small.geo} mat={small.mat} items={it.treeS} cast /></>}
    </group>
  );
}
