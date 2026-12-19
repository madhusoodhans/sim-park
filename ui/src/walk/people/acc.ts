import * as THREE from "three";

/* Small procedural accessories attached to bones of the Rocketbox skeleton (bone x = up, y = forward, z = left; units: the bone chain is scaled 0.01,
   so accessories are built in metres in a frame (X left, Y up, Z forward) and scaled x100). */
const FRAME = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: string, r = 0.8) => { const k = c + r; let m = mats.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 }); mats.set(k, m); } return m; };
const geos = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, f: () => THREE.BufferGeometry) => { let g = geos.get(k); if (!g) { g = f(); geos.set(k, g); } return g; };
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; return o; };

function frame(bone: THREE.Object3D, name: string) { const f = new THREE.Group(); f.name = name; f.quaternion.copy(FRAME); f.scale.setScalar(100); bone.add(f); return f; }

export function addAccessories(root: THREE.Object3D, list: string[], hair: string | undefined): void {
  const pre = root.getObjectByName("Bip02") ? "Bip02" : "Bip01", B = (n: string) => root.getObjectByName(n.replace("Bip01", pre));
  const head = B("Bip01_Head"), s1 = B("Bip01_Spine1"), s2 = B("Bip01_Spine2"), neck = B("Bip01_Neck");
  for (const item of list) {
    const [name, col = "#888888"] = item.split(":");
    if (name === "beanie" && head) {
      const f = frame(head, "acc"), m = mat(col, 0.95);
      const cap = mesh(geo("beanieCap", () => new THREE.SphereGeometry(0.104, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)), m, 0, 0.135, -0.016); cap.scale.set(1.0, 0.95, 1.1);
      const rim = mesh(geo("beanieRim", () => new THREE.TorusGeometry(0.1, 0.013, 6, 22)), mat(new THREE.Color(col).multiplyScalar(0.82).getStyle(), 0.95), 0, 0.124, -0.016); rim.rotation.x = Math.PI / 2; rim.scale.set(1, 1.1, 1);
      f.add(cap, rim, mesh(geo("pom", () => new THREE.SphereGeometry(0.022, 8, 6)), m, 0, 0.238, -0.016));
    } else if (name === "cap" && head) {
      const f = frame(head, "acc"), m = mat(col, 0.85);
      const dome = mesh(geo("capDome", () => new THREE.SphereGeometry(0.104, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)), m, 0, 0.12, -0.012); dome.scale.set(1, 1, 1.1);
      const brim = mesh(geo("capBrim", () => new THREE.CylinderGeometry(0.09, 0.09, 0.006, 14, 1, false, -Math.PI / 2, Math.PI)), m, 0, 0.122, 0.07); brim.rotation.y = Math.PI; brim.position.set(0, 0.118, 0.07); brim.scale.set(1, 1, 0.85);
      f.add(dome, brim);
    } else if (name === "glasses" && head) {
      const f = frame(head, "acc"), m = mat("#2b2623", 0.4);
      const ring = geo("lens", () => new THREE.TorusGeometry(0.024, 0.0022, 6, 18));
      for (const sx of [-1, 1]) { const l = mesh(ring, m, sx * 0.033, 0.108, 0.096); f.add(l); const arm = mesh(geo("arm", () => new THREE.BoxGeometry(0.003, 0.003, 0.1)), m, sx * 0.072, 0.108, 0.045); f.add(arm); }
      f.add(mesh(geo("bridge", () => new THREE.BoxGeometry(0.02, 0.003, 0.003)), m, 0, 0.112, 0.096));
    } else if (name === "bandana" && head) {
      const f = frame(head, "acc"), m = mat(col, 0.9);
      const dome = mesh(geo("bandana", () => new THREE.SphereGeometry(0.103, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)), m, 0, 0.128, -0.014); dome.scale.set(1, 1.05, 1.1);
      f.add(dome, mesh(geo("knot", () => new THREE.SphereGeometry(0.024, 8, 6)), m, 0, 0.14, -0.125));
    } else if (name === "headset" && head) {
      const f = frame(head, "acc"), m = mat("#202024", 0.5);
      const arc = mesh(geo("hs", () => new THREE.TorusGeometry(0.094, 0.005, 6, 20, Math.PI)), m, 0, 0.1, -0.006); arc.rotation.y = 0;
      for (const sx of [-1, 1]) { const e = mesh(geo("ear", () => new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10)), m, sx * 0.094, 0.1, -0.006); e.rotation.z = Math.PI / 2; f.add(e); }
      f.add(arc, mesh(geo("mic", () => new THREE.CapsuleGeometry(0.006, 0.07, 4, 6)), m, 0.07, 0.055, 0.075));
    } else if (name === "scarf" && neck) {
      const f = frame(neck, "acc"), m = mat(col, 0.9);
      const ring = mesh(geo("scarfRing", () => new THREE.TorusGeometry(0.066, 0.026, 8, 20)), m, 0, 0.03, 0.005); ring.rotation.x = Math.PI / 2; ring.scale.set(1, 1.1, 1);
      f.add(ring, mesh(geo("scarfTail", () => new THREE.BoxGeometry(0.06, 0.26, 0.014)), m, 0.03, -0.1, 0.1));
    } else if (name === "apron" && s1) {
      const f = frame(s1, "acc"), m = mat(col, 0.9);
      const a = mesh(geo("apron", () => new THREE.BoxGeometry(0.3, 0.58, 0.012)), m, 0, -0.1, 0.128); a.rotation.x = -0.04;
      f.add(a, mesh(geo("strap", () => new THREE.BoxGeometry(0.2, 0.012, 0.012)), m, 0, 0.19, 0.12));
    } else if (name === "tie" && s2) {
      const f = frame(s2, "acc"), m = mat(col, 0.6);
      const t = mesh(geo("tie", () => new THREE.BoxGeometry(0.04, 0.2, 0.01)), m, 0, -0.07, 0.15); t.rotation.x = -0.06;
      f.add(t, mesh(geo("knotT", () => new THREE.BoxGeometry(0.036, 0.03, 0.016)), m, 0, 0.045, 0.148));
    } else if (name === "lanyard" && s2) {
      const f = frame(s2, "acc"), m = mat("#2d3340", 0.8);
      for (const sx of [-1, 1]) { const l = mesh(geo("lan", () => new THREE.BoxGeometry(0.008, 0.2, 0.004)), m, sx * 0.03, 0.03, 0.148); l.rotation.z = sx * 0.2; f.add(l); }
      f.add(mesh(geo("stamp", () => new THREE.BoxGeometry(0.05, 0.05, 0.03)), mat("#6b3a24", 0.6), 0, -0.1, 0.16));
    } else if (name === "backpack" && s2) {
      const f = frame(s2, "acc"), m = mat(col, 0.85);
      f.add(mesh(geo("bp", () => new THREE.BoxGeometry(0.3, 0.4, 0.16)), m, 0, -0.04, -0.15), mesh(geo("bpTop", () => new THREE.BoxGeometry(0.3, 0.06, 0.17)), mat(new THREE.Color(col).multiplyScalar(0.7).getStyle(), 0.85), 0, 0.17, -0.15), mesh(geo("bpPocket", () => new THREE.BoxGeometry(0.2, 0.15, 0.05)), mat(new THREE.Color(col).multiplyScalar(0.85).getStyle(), 0.85), 0, -0.1, -0.25));
      for (const sx of [-1, 1]) f.add(mesh(geo("strapB", () => new THREE.BoxGeometry(0.04, 0.38, 0.012)), mat("#2a2a2e", 0.9), sx * 0.09, 0.0, 0.105));
    } else if (name === "guitar" && s1) {
      const f = frame(s1, "acc"), m = mat("#9a5a2b", 0.55);
      const body = mesh(geo("gBody", () => new THREE.CylinderGeometry(0.15, 0.15, 0.07, 18)), m, 0, -0.2, -0.17); body.rotation.x = Math.PI / 2; body.scale.set(1, 1, 1.15);
      const neckG = mesh(geo("gNeck", () => new THREE.BoxGeometry(0.04, 0.55, 0.025)), mat("#3a2a1c", 0.6), 0.04, 0.2, -0.17); neckG.rotation.z = -0.25;
      f.add(body, neckG, mesh(geo("gHole", () => new THREE.CircleGeometry(0.04, 12)), mat("#1c1410", 0.9), 0, -0.2, -0.2).rotateY(Math.PI));
    } else if (name === "pin" && s2) {
      frame(s2, "acc").add(mesh(geo("pin", () => new THREE.SphereGeometry(0.009, 8, 6)), mat(col, 0.3), 0.07, 0.085, 0.118));
    } else if (name === "torch" && s1) {
      const f = frame(s1, "acc");
      f.add(mesh(geo("torch", () => new THREE.CylinderGeometry(0.018, 0.026, 0.14, 8)), mat("#2d2f38", 0.5), 0.12, -0.2, 0.1), mesh(geo("ribbon", () => new THREE.BoxGeometry(0.008, 0.3, 0.004)), mat("#6a3fa0", 0.8), 0.07, -0.02, 0.122));
    }
  }
  void hair;
}
