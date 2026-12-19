import * as THREE from "three";

export const windU = { uTime: { value: 0 } };

/** vertex sway shared by plants: amplitude grows with height above the root */
export function sway(m: THREE.Material, amp: number, hmax: number, freq = 1.4) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windU.uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace("#include <begin_vertex>", `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
  vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
  #else
  vec3 ip = vec3(0.0);
  #endif
  float k = clamp(position.y / ${hmax.toFixed(2)}, 0.0, 1.5); k *= k;
  float ph = uTime * ${freq.toFixed(2)} + ip.x * 0.37 + ip.z * 0.23;
  transformed.x += sin(ph) * ${amp.toFixed(3)} * k + sin(ph * 2.3 + position.x) * ${(amp * 0.3).toFixed(3)} * k;
  transformed.z += cos(ph * 0.8) * ${(amp * 0.7).toFixed(3)} * k; }`);
  };
  m.needsUpdate = true;
}


export interface Pt { x: number; z: number; s: number; ry: number; y?: number }
/** sun direction (towards the sun) and a 0..1 strength, written by Lighting each frame; leaves use it for light shining through */
export const sunU = { dir: new THREE.Vector3(0, 1, 0), k: { value: 1 } };

/** instanced meshes keep their full list; every few frames only the instances inside the camera frustum (plus a near ring, for off-screen shadow casters) and within maxDist are packed into the draw */
export interface CullData { mats: Float32Array; pos: Float32Array; cols?: Float32Array; n: number; r: number }
export function makeCull(items: Pt[], yAt: (x: number, z: number) => number, r: number, colorOf?: (i: number) => THREE.Color): CullData {
  const n = items.length, mats = new Float32Array(n * 16), pos = new Float32Array(n * 3), cols = colorOf ? new Float32Array(n * 3) : undefined;
  const d = new THREE.Object3D();
  items.forEach((it, i) => {
    const y = (it.y ?? yAt(it.x, it.z));
    d.position.set(it.x, y, it.z); d.rotation.set(0, it.ry, 0); d.scale.setScalar(it.s); d.updateMatrix(); d.matrix.toArray(mats, i * 16);
    pos[i * 3] = it.x; pos[i * 3 + 1] = y + r * 0.5; pos[i * 3 + 2] = it.z;
    if (cols && colorOf) { const c = colorOf(i); cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  });
  return { mats, pos, cols, n, r };
}
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere();
export function cullInstances(m: THREE.InstancedMesh, cam: THREE.Camera, cd: CullData, maxDist: number, near: number) {
  _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  const dst = m.instanceMatrix.array as Float32Array, dc = m.instanceColor ? (m.instanceColor.array as Float32Array) : null, cp = cam.position;
  let c = 0;
  for (let i = 0; i < cd.n; i++) {
    const x = cd.pos[i * 3], y = cd.pos[i * 3 + 1], z = cd.pos[i * 3 + 2], dx = x - cp.x, dz = z - cp.z, dd = Math.hypot(dx, dz);
    if (dd > maxDist) continue;
    if (dd > near) { _sp.center.set(x, y, z); _sp.radius = cd.r; if (!_fr.intersectsSphere(_sp)) continue; }
    dst.set(cd.mats.subarray(i * 16, i * 16 + 16), c * 16);
    if (dc && cd.cols) { dc[c * 3] = cd.cols[i * 3]; dc[c * 3 + 1] = cd.cols[i * 3 + 1]; dc[c * 3 + 2] = cd.cols[i * 3 + 2]; }
    c++;
  }
  m.count = c; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
}
