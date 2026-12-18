import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { glow } from "../textures";
import { LAMPS } from "../world";
import { PRESETS } from "../quality";
import { useQuality } from "../quality";

/** how each street lamp is turned (its arm reaches over the pavement) */
export const lampRy = (x: number, z: number) => (z > 0 && Math.abs(z) < 8 ? Math.PI : z < 0 && Math.abs(z) < 8 ? 0 : x > 0 ? Math.PI / 2 : -Math.PI / 2);
const HEAD_Y = 4.55, ARM = 1.55;
/** world position of every lamp head */
export const LAMP_HEADS: [number, number, number][] = LAMPS.map(([x, z]) => { const r = lampRy(x, z); return [x - ARM * Math.sin(r), HEAD_Y, z - ARM * Math.cos(r)]; });

/** nearest lamp heads to a point, closest first */
export function nearestHeads(x: number, z: number, n: number): [number, number, number][] {
  return LAMP_HEADS.map((h) => ({ h, d: (h[0] - x) ** 2 + (h[2] - z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, n).map((o) => o.h);
}

/** a few real point lights on the lamps nearest the camera (the rest are glow sprites only) */
export function NearLamps({ night }: { night: number }) {
  const q = useQuality();
  const n = PRESETS[q].lamps;
  const refs = useRef<(THREE.PointLight | null)[]>([]);
  const { camera } = useThree();
  const fwd = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (!n) return;
    camera.getWorldDirection(fwd);
    const heads = nearestHeads(camera.position.x + fwd.x * 7, camera.position.z + fwd.z * 7, n);
    heads.forEach((h, i) => { const l = refs.current[i]; if (l) { l.position.set(h[0], h[1] - 0.25, h[2]); l.intensity = night * 110; } });
  });
  if (!n) return null;
  return <>{Array.from({ length: n }).map((_, i) => <pointLight key={i} ref={(l) => { refs.current[i] = l; }} color="#ffc27d" intensity={0} distance={24} decay={2} />)}</>;
}

/** soft halos on every lamp head after dark: one draw call, picked up by bloom */
export function LampGlow({ night }: { night: number }) {
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(LAMP_HEADS.flat(), 3)); return g; }, []);
  const mat = useMemo(() => new THREE.PointsMaterial({ map: glow(), size: 5.5, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: "#ffd9a0", toneMapped: false }), []);
  mat.opacity = Math.min(1, night * 1.1);
  if (night < 0.05) return null;
  return <points geometry={geo} material={mat} frustumCulled={false} />;
}
