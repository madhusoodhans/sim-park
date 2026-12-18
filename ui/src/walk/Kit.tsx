import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "./world";

/* Kenney City Kit (Commercial, Suburban, Roads) and Car Kit by Kenney (CC0), bundled in public/assets/city */
const BASE = import.meta.env.BASE_URL + "assets/city/";
export const cityUrl = (m: string) => BASE + m + ".glb";
const PRELOAD = ["commercial/building-c", "commercial/building-f", "commercial/building-e", "commercial/building-n", "commercial/building-j", "commercial/building-skyscraper-b", "commercial/building-a", "commercial/building-h", "commercial/building-d", "commercial/building-b", "commercial/building-i", "commercial/building-l",
  "suburban/building-type-a", "suburban/building-type-b", "suburban/building-type-c", "suburban/building-type-d", "suburban/building-type-e", "roads/light-square"];
for (const n of PRELOAD) useGLTF.preload(cityUrl(n));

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
        mm.material = mat;
      }
    });
    return o;
  }, [g, shadows]);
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
