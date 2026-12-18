import * as THREE from "three";

/* Rig analysis and baking. Every person is ONE skinned mesh (one draw call): the model's body triangles get per-vertex colours
   (skin, hair, clothes), and hats, hair extras, bags and so on are baked into the same geometry as rigid vertices weighted to one bone. */

export interface Box { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
export interface Rig {
  mesh: THREE.SkinnedMesh;
  boneNames: string[];
  boneIndex: Map<string, number>;
  /** world units per natural metre (character height is 1.75 natural metres) and the foot-centre origin in world units */
  s: number; origin: THREE.Vector3;
  /** matrix taking world rest-pose positions to mesh-local (skinned mesh) space */
  toLocal: THREE.Matrix4;
  /** per material group: name and index range */
  groups: { name: string; index: ArrayLike<number> }[];
  /** bounds in natural metres of the vertices dominated by each bone (x left+, y up, z forward) */
  box: Record<string, Box>;
  /** the face: natural metres */
  head: { cx: number; cz: number; top: number; bottom: number; front: number; back: number; hw: number };
}

const cache = new Map<string, Rig>();

export function analyse(name: string, scene: THREE.Object3D): Rig {
  const hit = cache.get(name); if (hit) return hit;
  scene.updateMatrixWorld(true);
  // GLTFLoader makes one SkinnedMesh per glTF primitive (sharing the vertex attributes); each has one material and its own index
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((n) => { const m = n as THREE.SkinnedMesh; if (m.isSkinnedMesh) meshes.push(m); });
  const m = meshes[0];
  const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bones = m.skeleton.bones, boneNames = bones.map((b) => b.name);
  const boneIndex = new Map(boneNames.map((n, i) => [n, i]));
  const v = new THREE.Vector3();
  // world rest positions and dominant bone per vertex
  const wp = new Float32Array(pos.count * 3), dom = new Int16Array(pos.count);
  let minY = 1e9, maxY = -1e9, cx = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    wp[i * 3] = v.x; wp[i * 3 + 1] = v.y; wp[i * 3 + 2] = v.z;
    minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); cx += v.x;
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = [sw.getX, sw.getY, sw.getZ, sw.getW][k].call(sw, i); if (w > bw) { bw = w; best = [si.getX, si.getY, si.getZ, si.getW][k].call(si, i); } }
    dom[i] = best;
  }
  const s = (maxY - minY) / 1.75;
  const origin = new THREE.Vector3(cx / pos.count, minY, 0);
  let zs = 0; for (let i = 0; i < pos.count; i++) zs += wp[i * 3 + 2]; origin.z = zs / pos.count;
  const box: Record<string, Box> = {};
  for (let i = 0; i < pos.count; i++) {
    const n = boneNames[dom[i]]; const x = (wp[i * 3] - origin.x) / s, y = (wp[i * 3 + 1] - origin.y) / s, z = (wp[i * 3 + 2] - origin.z) / s;
    const b = box[n] ?? (box[n] = { minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9 });
    b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x); b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y); b.minZ = Math.min(b.minZ, z); b.maxZ = Math.max(b.maxZ, z);
  }
  const hb = box.Head ?? { minX: -0.08, maxX: 0.08, minY: 1.5, maxY: 1.72, minZ: -0.09, maxZ: 0.1 };
  // face front: the furthest-forward head vertex in the middle of the face (the nose and brow, not the hair)
  let front = -1e9;
  for (let i = 0; i < pos.count; i++) {
    if (boneNames[dom[i]] !== "Head") continue;
    const x = (wp[i * 3] - origin.x) / s, y = (wp[i * 3 + 1] - origin.y) / s, z = (wp[i * 3 + 2] - origin.z) / s;
    if (Math.abs(x) < 0.03 && y > hb.minY + (hb.maxY - hb.minY) * 0.25 && y < hb.minY + (hb.maxY - hb.minY) * 0.7) front = Math.max(front, z);
  }
  if (front < -1e8) front = hb.maxZ;
  const head = { cx: (hb.minX + hb.maxX) / 2, cz: (hb.minZ + hb.maxZ) / 2, top: hb.maxY, bottom: hb.minY, front, back: hb.minZ, hw: (hb.maxX - hb.minX) / 2 };
  const groups = meshes.map((x) => ({ name: (Array.isArray(x.material) ? x.material[0] : x.material).name, index: x.geometry.index!.array as ArrayLike<number> }));
  const rig: Rig = { mesh: m, boneNames, boneIndex, s, origin, toLocal: m.matrixWorld.clone().invert(), groups, box, head };
  cache.set(name, rig);
  return rig;
}

/** a rigid accessory part: geometry in natural metres (x left+, y up, z forward, origin at the foot centre), attached to one bone */
export interface Part { geo: THREE.BufferGeometry; bone: string }

export interface Baked { geometry: THREE.BufferGeometry; indexCount: number }

/** Builds the per-person geometry. The body attributes (position, normal, skin) are copied once into larger arrays with the accessories appended. */
export function bake(rig: Rig, colorOf: (material: string) => THREE.Color | null, parts: Part[]): THREE.BufferGeometry {
  const src = rig.mesh.geometry, N = src.attributes.position.count;
  const tmp = new THREE.Vector3(), nm = new THREE.Vector3();
  // accessory vertices
  let extra = 0; const prepared = parts.map((p) => { const g = p.geo.index ? p.geo.toNonIndexed() : p.geo; extra += g.attributes.position.count; return { g, bone: p.bone }; });
  const total = N + extra;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3), sidx = new Uint16Array(total * 4), swt = new Float32Array(total * 4);
  const sp = src.attributes.position, sn = src.attributes.normal, ssi = src.attributes.skinIndex, ssw = src.attributes.skinWeight;   // may be interleaved: copy through the accessors
  for (let i = 0; i < N; i++) {
    pos[i * 3] = sp.getX(i); pos[i * 3 + 1] = sp.getY(i); pos[i * 3 + 2] = sp.getZ(i);
    nor[i * 3] = sn.getX(i); nor[i * 3 + 1] = sn.getY(i); nor[i * 3 + 2] = sn.getZ(i);
    sidx[i * 4] = ssi.getX(i); sidx[i * 4 + 1] = ssi.getY(i); sidx[i * 4 + 2] = ssi.getZ(i); sidx[i * 4 + 3] = ssi.getW(i);
    swt[i * 4] = ssw.getX(i); swt[i * 4 + 1] = ssw.getY(i); swt[i * 4 + 2] = ssw.getZ(i); swt[i * 4 + 3] = ssw.getW(i);
  }
  // body indices with colours; materials the colour function returns null for are dropped (for example bald)
  const idx: number[] = [];
  const touched = new Uint8Array(N);
  for (const gr of rig.groups) {
    const c = colorOf(gr.name); if (!c) continue;
    for (let i = 0; i < gr.index.length; i++) { const vi = gr.index[i]; idx.push(vi); if (!touched[vi] || gr.name !== "Skin") { col[vi * 3] = c.r; col[vi * 3 + 1] = c.g; col[vi * 3 + 2] = c.b; touched[vi] = 1; } }
  }
  // accessories
  const w2m = new THREE.Matrix4().makeScale(rig.s, rig.s, rig.s).premultiply(new THREE.Matrix4().makeTranslation(rig.origin.x, rig.origin.y, rig.origin.z)).premultiply(rig.toLocal);
  const nmat = new THREE.Matrix3().getNormalMatrix(w2m);
  let o = N;
  for (const { g, bone } of prepared) {
    const bi = rig.boneIndex.get(bone) ?? 0, p = g.attributes.position, nn = g.attributes.normal, cc = g.attributes.color;
    for (let i = 0; i < p.count; i++, o++) {
      tmp.fromBufferAttribute(p, i).applyMatrix4(w2m); pos[o * 3] = tmp.x; pos[o * 3 + 1] = tmp.y; pos[o * 3 + 2] = tmp.z;
      nm.fromBufferAttribute(nn, i).applyMatrix3(nmat).normalize(); nor[o * 3] = nm.x; nor[o * 3 + 1] = nm.y; nor[o * 3 + 2] = nm.z;
      col[o * 3] = cc.getX(i); col[o * 3 + 1] = cc.getY(i); col[o * 3 + 2] = cc.getZ(i);
      sidx[o * 4] = bi; swt[o * 4] = 1;
      idx.push(o);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(sidx, 4)); geo.setAttribute("skinWeight", new THREE.BufferAttribute(swt, 4));
  geo.setIndex(new THREE.BufferAttribute(total > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
  return geo;
}
