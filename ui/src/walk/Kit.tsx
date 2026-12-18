import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "./world";
import { win } from "./gfx/shared";

/* Kenney City Kit (Commercial, Suburban, Roads) and Car Kit by Kenney (CC0), bundled in public/assets/city */
const BASE = import.meta.env.BASE_URL + "assets/city/";
export const cityUrl = (m: string) => BASE + m + ".glb";
const PRELOAD = ["commercial/building-c", "commercial/building-f", "commercial/building-e", "commercial/building-n", "commercial/building-j", "commercial/building-skyscraper-b", "commercial/building-a", "commercial/building-h", "commercial/building-d", "commercial/building-b", "commercial/building-i", "commercial/building-l",
  "suburban/building-type-a", "suburban/building-type-b", "suburban/building-type-c", "suburban/building-type-d", "suburban/building-type-e", "roads/light-square"];
for (const n of PRELOAD) useGLTF.preload(cityUrl(n));

/* Window panes: the Kenney palette paints glass in light blues, so a pane is a connected group of triangles whose texel is blue.
   Every pane gets its own random number (attribute aLit); at night the shader lights the panes below the shared `win.lit` level, and by day
   glass is made smooth so it picks up the sky. */
const px = new Map<string, { d: Uint8ClampedArray; w: number; h: number }>();
function pixels(t: THREE.Texture) {
  let p = px.get(t.uuid); if (p) return p;
  const im = t.image as CanvasImageSource & { width: number; height: number };
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
  const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(im, 0, 0);
  p = { d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; px.set(t.uuid, p); return p;
}
const tagged = new WeakSet<THREE.BufferGeometry>();
function tagPanes(geo: THREE.BufferGeometry, map: THREE.Texture | null) {
  if (tagged.has(geo)) return; tagged.add(geo);
  const pos = geo.attributes.position, uv = geo.attributes.uv, n = pos.count;
  const lit = new Float32Array(n).fill(2);
  if (map && uv && map.image) {
    const P = pixels(map), idx = geo.index, tris = (idx ? idx.count : n) / 3;
    const vi = (t: number, k: number) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
    const glass: number[] = [], parent = new Map<number, number>();
    const find = (a: number): number => { let r = a; while (parent.get(r) !== r) r = parent.get(r)!; while (parent.get(a) !== r) { const nx = parent.get(a)!; parent.set(a, r); a = nx; } return r; };
    const byPos = new Map<string, number>();
    for (let t = 0; t < tris; t++) {
      const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
      const u = (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3, v = (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3;
      const x = Math.min(P.w - 1, Math.max(0, Math.floor(u * P.w))), y = Math.min(P.h - 1, Math.max(0, Math.floor((map.flipY ? 1 - v : v) * P.h))), o = (y * P.w + x) * 4;
      const r = P.d[o], bl = P.d[o + 2];
      if (bl - r > 45 && bl > 200) {
        glass.push(t); parent.set(t, t);
        for (const vv of [a, b, c]) { const k = `${pos.getX(vv).toFixed(3)},${pos.getY(vv).toFixed(3)},${pos.getZ(vv).toFixed(3)}`; const o2 = byPos.get(k); if (o2 == null) byPos.set(k, t); else parent.set(find(t), find(o2)); }
      }
    }
    const val = new Map<number, number>();
    for (const t of glass) { const root = find(t); let h = val.get(root); if (h == null) { h = Math.abs(Math.sin(root * 12.9898 + 4.1) * 43758.5453) % 1; val.set(root, h); } for (let k = 0; k < 3; k++) lit[vi(t, k)] = h; }
  }
  geo.setAttribute("aLit", new THREE.BufferAttribute(lit, 1));
}
export function windowMaterial(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = win.lit;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aLit; varying float vLit;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLit = aLit;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vLit; uniform float uLit;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nfloat glass = step(0.3, diffuseColor.b - diffuseColor.r) * step(0.5, diffuseColor.b);\nroughnessFactor = mix(roughnessFactor, 0.1, glass);")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = vec3(0.0);\nfloat onP = step(vLit, uLit) * glass; vec3 wc = mix(vec3(1.0, 0.7, 0.36), vec3(0.78, 0.9, 1.0), step(0.82, fract(vLit * 7.31)));\ntotalEmissiveRadiance += wc * onP * (0.85 + 0.5 * fract(vLit * 13.7));");
  };
  mat.customProgramCacheKey = () => "window-panes";
}

/** a placed building; front faces +z before rotation */
export function KitBuilding({ b, night = 0, shadows = true }: { b: Box; night?: number; shadows?: boolean }) {
  const g = useGLTF(cityUrl(b.model!));
  const obj = useMemo(() => {
    const o = g.scene.clone(true);
    o.traverse((m) => {
      const mm = m as THREE.Mesh;
      if (mm.isMesh) {
        mm.castShadow = shadows; mm.receiveShadow = shadows;
        const mat = (mm.material as THREE.MeshStandardMaterial).clone(); mat.roughness = 0.8; mat.metalness = 0; mat.side = THREE.FrontSide;
        tagPanes(mm.geometry, mat.map);
        windowMaterial(mat);
        mm.material = mat;
      }
    });
    return o;
  }, [g, shadows]);
  win.lit.value = Math.min(0.6, night * 0.7);
  useMemo(() => { obj.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { const mat = mm.material as THREE.MeshStandardMaterial; mat.emissive.set("#ffffff"); mat.emissiveMap = mat.map; mat.emissiveIntensity = night * 0.35; } }); }, [obj, night]);
  return <primitive object={obj} position={[b.x + (b.ox ?? 0), 0, b.z + (b.oz ?? 0)]} rotation={[0, b.rot ?? 0, 0]} scale={b.scale} />;
}

/** a single loose model (car, sign) placed at a point */
export function KitProp({ m, x, z, ry = 0, s = 1, y = 0 }: { m: string; x: number; z: number; ry?: number; s?: number; y?: number }) {
  const g = useGLTF(cityUrl(m));
  const obj = useMemo(() => { const o = g.scene.clone(true); o.traverse((n) => { const mm = n as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } }); return o; }, [g]);
  return <primitive object={obj} position={[x, y, z]} rotation={[0, ry, 0]} scale={s} />;
}

/** one merged geometry and its material for a prop or tree, ready for instancing */
export function useKitMesh(name: string): { geo: THREE.BufferGeometry; mat: THREE.Material } {
  const g = useGLTF(cityUrl(name));
  return useMemo(() => {
    g.scene.updateMatrixWorld(true);
    const geos: THREE.BufferGeometry[] = []; let mat: THREE.Material | null = null;
    g.scene.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { const c = mm.geometry.clone().applyMatrix4(mm.matrixWorld); const ni = c.index ? c.toNonIndexed() : c; for (const k of Object.keys(ni.attributes)) if (!["position", "normal", "uv"].includes(k)) ni.deleteAttribute(k); geos.push(ni); mat = mat ?? (mm.material as THREE.Material); } });
    const geo = geos.length > 1 ? mergeGeometries(geos, false)! : geos[0];
    const m2 = (mat as unknown as THREE.MeshStandardMaterial).clone(); m2.roughness = 0.8; m2.metalness = 0;
    return { geo, mat: m2 };
  }, [g]);
}
