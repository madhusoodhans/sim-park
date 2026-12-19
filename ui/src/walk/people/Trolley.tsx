import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* A wire shopping trolley (about 600 triangles): chrome frame and basket as thin bars, red plastic handle and child seat, four rubber wheels.
   Built once and shared. Local frame: +Z is the way it rolls, the handle is at the back (z -0.42). */
const bar = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, r = 0.006) => {
  const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2), len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 5, 1, true);
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new THREE.Vector3(1, 1, 1)));
  return g;
};
let built: { chrome: THREE.BufferGeometry; red: THREE.BufferGeometry; rubber: THREE.BufferGeometry } | null = null;
function build() {
  const W = 0.27, L = 0.42, yb = 0.36, yt = 0.78, ytb = 0.46;   // half width, half length, basket bottom, basket rim, rim at the back
  const c: THREE.BufferGeometry[] = [];
  // basket: rim, base grid, wire verticals on the sides and front, bottom rails
  c.push(bar(-W, yt, -L + 0.05, W, yt, -L + 0.05), bar(-W, yt, L, W, yt, L), bar(-W, yt, -L + 0.05, -W, yt, L), bar(W, yt, -L + 0.05, W, yt, L));
  c.push(bar(-W + 0.03, yb, -L + 0.1, W - 0.03, yb, -L + 0.1), bar(-W + 0.03, yb, L - 0.05, W - 0.03, yb, L - 0.05), bar(-W + 0.03, yb, -L + 0.1, -W + 0.03, yb, L - 0.05), bar(W - 0.03, yb, -L + 0.1, W - 0.03, yb, L - 0.05));
  for (let i = 0; i <= 6; i++) { const z = -L + 0.1 + ((L * 2 - 0.15) * i) / 6; c.push(bar(-W + 0.03, yb, z, W - 0.03, yb, z, 0.004)); }
  for (let i = 0; i <= 4; i++) { const x = -W + 0.03 + ((2 * W - 0.06) * i) / 4; c.push(bar(x, yb, -L + 0.1, x, yb, L - 0.05, 0.004)); }
  for (let i = 0; i <= 5; i++) { const z = -L + 0.05 + ((L * 2 - 0.05) * i) / 5; c.push(bar(-W, yt, z, -W + 0.03, yb, Math.min(L - 0.05, Math.max(-L + 0.1, z)), 0.004), bar(W, yt, z, W - 0.03, yb, Math.min(L - 0.05, Math.max(-L + 0.1, z)), 0.004)); }
  for (let i = 0; i <= 3; i++) { const x = -W + ((2 * W) * i) / 3; c.push(bar(x, yt, L, x * 0.9, yb, L - 0.05, 0.004)); }
  c.push(bar(-W, (yt + yb) / 2, -L + 0.05, -W, (yt + yb) / 2, L, 0.004), bar(W, (yt + yb) / 2, -L + 0.05, W, (yt + yb) / 2, L, 0.004), bar(-W, (yt + yb) / 2, L, W, (yt + yb) / 2, L, 0.004));
  // chassis and uprights to the handle
  c.push(bar(-W + 0.04, 0.17, -L + 0.08, -W + 0.04, 0.17, L - 0.08, 0.008), bar(W - 0.04, 0.17, -L + 0.08, W - 0.04, 0.17, L - 0.08, 0.008), bar(-W + 0.04, 0.17, L - 0.08, W - 0.04, 0.17, L - 0.08, 0.008), bar(-W + 0.04, 0.17, -L + 0.08, W - 0.04, 0.17, -L + 0.08, 0.008));
  c.push(bar(-W + 0.04, 0.17, L - 0.08, -W + 0.03, yb, L - 0.08, 0.007), bar(W - 0.04, 0.17, L - 0.08, W - 0.03, yb, L - 0.08, 0.007), bar(-W + 0.04, 0.17, -L + 0.08, -W + 0.02, yb, -L + 0.1, 0.007), bar(W - 0.04, 0.17, -L + 0.08, W - 0.02, yb, -L + 0.1, 0.007));
  c.push(bar(-W + 0.02, ytb, -L + 0.05, -W + 0.02, 0.98, -L - 0.02, 0.009), bar(W - 0.02, ytb, -L + 0.05, W - 0.02, 0.98, -L - 0.02, 0.009));
  const chrome = mergeGeometries(c.map((g) => g.toNonIndexed()))!;
  const red: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.017, 0.017, 2 * W - 0.02, 8).rotateZ(Math.PI / 2).translate(0, 0.98, -L - 0.02)];
  const seat = new THREE.BoxGeometry(0.36, 0.015, 0.2).translate(0, 0.62, -L + 0.14); red.push(seat, new THREE.BoxGeometry(0.36, 0.14, 0.015).translate(0, 0.69, -L + 0.04));
  const rubber: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { rubber.push(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12).rotateZ(Math.PI / 2).translate(sx * (W - 0.04), 0.05, sz * (L - 0.1))); c.length = c.length; }
  return { chrome, red: mergeGeometries(red.map((g) => g.toNonIndexed()))!, rubber: mergeGeometries(rubber.map((g) => g.toNonIndexed()))! };
}
const M = {
  chrome: new THREE.MeshStandardMaterial({ color: "#c7ccd2", metalness: 0.9, roughness: 0.32 }),
  red: new THREE.MeshStandardMaterial({ color: "#b3262b", metalness: 0, roughness: 0.45 }),
  rubber: new THREE.MeshStandardMaterial({ color: "#1d1d20", metalness: 0, roughness: 0.85 }),
};
export function Trolley() {
  built ??= build();
  return (
    <group position={[0.12, 0, 0.74]}>
      <mesh geometry={built.chrome} material={M.chrome} castShadow />
      <mesh geometry={built.red} material={M.red} castShadow />
      <mesh geometry={built.rubber} material={M.rubber} castShadow />
    </group>
  );
}
