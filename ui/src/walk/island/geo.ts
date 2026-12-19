import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DEFS, matFor } from "./mats";

const col = new THREE.Color();
/** remap uvs of a box-like piece to metres/tile using the dominant normal axis (local frame, before the building transform) */
function remap(g: THREE.BufferGeometry, tile: number) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, s = 1 / tile;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    let u: number, v: number;
    if (ay > ax && ay > az) { u = x; v = z; } else if (ax > az) { u = -z * Math.sign(nx); v = y; } else { u = x * Math.sign(nz); v = y; }
    uv.setXY(i, u * s, v * s);
  }
}

/** collects geometry into one merged mesh per material (draw calls stay low) */
export class Bld {
  buckets = new Map<string, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private nm = new THREE.Matrix3();
  setT(x: number, y: number, z: number, ry = 0) { this.m.makeRotationY(ry).setPosition(x, y, z); this.nm.getNormalMatrix(this.m); }
  add(key: string, g: THREE.BufferGeometry, color = "#ffffff", uvTile = true) {
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (g.index) g = g.toNonIndexed();
    const tile = DEFS[key]?.tile ?? 0;
    if (tile && uvTile) remap(g, tile);
    g.applyMatrix4(this.m);
    const c = new Float32Array(g.attributes.position.count * 3); col.set(color);
    for (let i = 0; i < c.length; i += 3) { c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal" && a !== "uv" && a !== "color") g.deleteAttribute(a);
    const l = this.buckets.get(key) ?? []; l.push(g); this.buckets.set(key, l);
  }
  box(key: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color = "#ffffff") {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    if (w < 1e-4 || h < 1e-4 || d < 1e-4) return;
    const g = new THREE.BoxGeometry(w, h, d); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(key, g, color);
  }
  cyl(key: string, x: number, y0: number, z: number, r0: number, r1: number, h: number, color = "#ffffff", seg = 10) {
    const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1); g.translate(x, y0 + h / 2, z);
    this.add(key, g, color);
  }
  /** box tilted about the x axis through its lower edge (roof planes). slope angle a (rad), len along the slope, wide along x */
  slab(key: string, cx: number, y0: number, z0: number, wide: number, len: number, thick: number, a: number, color = "#ffffff", yaw = 0) {
    const g = new THREE.BoxGeometry(wide, thick, len);
    g.translate(0, thick / 2, len / 2);               // lower edge at origin, extends +z
    remap(g, DEFS[key]?.tile || 1);
    g.rotateX(-a);                                    // rises towards +z
    g.rotateY(yaw);
    g.translate(cx, y0, z0);
    this.add(key, g, color, false);
  }
  quad(key: string, p: THREE.Vector3[], color = "#ffffff", uvs?: [number, number][]) {
    const g = new THREE.BufferGeometry();
    const pos = [0, 1, 2, 0, 2, 3].flatMap((i) => [p[i].x, p[i].y, p[i].z]);
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const u = uvs ?? [[0, 0], [1, 0], [1, 1], [0, 1]];
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => u[i]), 2));
    g.computeVertexNormals();
    this.add(key, g, color, false);
  }
  tri(key: string, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color = "#ffffff", tile = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    g.computeVertexNormals();
    this.add(key, g, color, tile);
  }
  build(shadowKeys?: (k: string) => boolean): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [k, list] of this.buckets) {
      const g = mergeGeometries(list, false);
      list.forEach((x) => x.dispose());
      const m = new THREE.Mesh(g, matFor(k));
      m.name = "island_" + k; m.castShadow = shadowKeys ? shadowKeys(k) : true; m.receiveShadow = true;
      out.push(m);
    }
    this.buckets.clear();
    return out;
  }
}
