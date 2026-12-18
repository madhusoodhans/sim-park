import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";

export interface Item { p: [number, number, number]; s?: [number, number, number]; ry?: number; c?: string }
export function Inst({ geo, items, color = "#ffffff", mat, flat = true, cast = false }: { geo: THREE.BufferGeometry; items: Item[]; color?: string; mat?: THREE.Material; flat?: boolean; cast?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current; if (!m) return;
    const d = new THREE.Object3D(), col = new THREE.Color();
    items.forEach((it, i) => {
      d.position.set(...it.p); d.scale.set(...(it.s ?? [1, 1, 1])); d.rotation.set(0, it.ry ?? 0, 0); d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      if (it.c) { col.set(it.c); m.setColorAt(i, col); }
    });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} castShadow={cast} receiveShadow>{!mat && <meshStandardMaterial color={color} flatShading={flat} />}</instancedMesh>;
}
