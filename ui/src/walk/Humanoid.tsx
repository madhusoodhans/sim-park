import { useEffect, useMemo, useRef } from "react";
import type { MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HAIR, SKIN, hash } from "../avatar";

/* People: Quaternius "Animated Men" and "Animated Women" packs (CC0), rigged glTF with walk, run and idle,
   converted from FBX and trimmed, bundled in public/assets/characters. Skin, hair and clothes are recoloured per person. */
export interface Anim { walk: number; speed: number; talk: boolean; paused: boolean }
const BASE = import.meta.env.BASE_URL + "assets/characters/";
export const MODELS = ["Male_Casual", "Male_LongSleeve", "Male_Shirt", "Male_Suit", "Female_Alternative", "Female_Casual", "Female_Dress", "Female_TankTop"] as const;
for (const m of MODELS) useGLTF.preload(BASE + m + ".glb");

const FORMAL = ["mayor", "clerk", "registrar", "bookkeeper", "treasurer", "changer", "editor", "inspector", "archivist", "schoolmaster", "doctor", "director"];
const GUARD = ["watch", "captain", "guard"];
const WORK = ["smith", "baker", "miller", "farmer", "fisher", "ferry", "harbour", "fishmonger", "keeper", "mechanic", "tinker", "clockmaker", "runner", "apprentice", "hand"];

/** Escape Sim Park: simple distinct looks for the villains and the key holders (a fuller character pass is Phase 2). No labels give the villains away. */
type Acc = "beanie" | "cap" | "glasses" | "pin" | "trolley" | "stamp" | "torch" | "whistle";
interface Look { model: (typeof MODELS)[number]; cloth: string; pants?: string; hair?: string; skin?: string; tie?: string; acc?: Acc[]; height?: number }
export const LOOKS: Record<string, Look> = {
  gideon: { model: "Male_Suit", cloth: "#8b8e95", pants: "#45464e", hair: "#9a9aa0", skin: "#f1cfae", tie: "#d6a21a", acc: ["stamp", "glasses"] },
  dolly: { model: "Female_Alternative", cloth: "#1f9a98", pants: "#2c3340", hair: "#c9b79a", skin: "#e9b98f", acc: ["trolley"] },
  pip: { model: "Male_Casual", cloth: "#4b73ad", pants: "#3a5b8c", hair: "#5a3a22", skin: "#e9b98f", acc: ["beanie", "whistle"], height: 1.52 },
  marguerite: { model: "Female_Alternative", cloth: "#7e4fb0", pants: "#3d3548", hair: "#e4e2e6", skin: "#f1cfae", acc: ["pin", "torch"], height: 1.5 },
  grace: { model: "Female_Alternative", cloth: "#3f8f5d", pants: "#3a3328", hair: "#6b3f22", acc: ["glasses"] },
  michael: { model: "Male_Suit", cloth: "#243a63", pants: "#1f2638", hair: "#2b1d14", tie: "#b3262b" },
  helen: { model: "Female_Casual", cloth: "#6a4fb0", pants: "#2a2f3a", hair: "#2b1d14", acc: ["glasses"] },
  george: { model: "Male_Casual", cloth: "#a9c8e6", pants: "#a9c8e6", hair: "#e6e6ea", skin: "#e9c4a0", height: 1.6 },
  karen: { model: "Female_Alternative", cloth: "#22385f", pants: "#1b2538", hair: "#3a2418", acc: ["cap"] },
};

export function modelFor(id: string, role: string, kind: "npc" | "director" | "player" | "visitor"): (typeof MODELS)[number] {
  if (kind === "player") return "Male_LongSleeve";
  if (LOOKS[id]) return LOOKS[id].model;
  if (kind === "visitor") return "Male_Casual";
  if (kind === "director") return "Male_Suit";
  const h = hash(id), r = role.toLowerCase();
  const has = (k: string[]) => k.some((x) => r.includes(x));
  const pick = <T,>(a: readonly T[]) => a[h % a.length];
  if (has(GUARD)) return "Male_LongSleeve";
  if (has(FORMAL)) return pick(["Male_Suit", "Female_Alternative", "Male_Suit", "Female_Alternative"] as const);
  if (has(WORK)) return pick(["Male_Shirt", "Male_Casual", "Female_Casual", "Female_TankTop", "Male_Shirt"] as const);
  return pick(["Male_Casual", "Female_Casual", "Female_Dress", "Male_Shirt", "Female_TankTop", "Male_LongSleeve"] as const);
}

/** job clothes colour (shirt/dress) */
function clothes(role: string, kind: string, h: number): string {
  if (kind === "player") return "#e07a2e";
  if (kind === "director") return "#1d2a4a";
  const r = role.toLowerCase(); const has = (...k: string[]) => k.some((x) => r.includes(x));
  if (has("watch", "captain", "guard")) return "#2c4a7a";
  if (has("baker")) return "#f1e7d0";
  if (has("smith")) return "#4a4540";
  if (has("fisher", "ferry", "harbour", "fishmonger", "captain")) return "#2f6f8f";
  if (has("farmer", "miller")) return "#6f8f4a";
  if (has("doctor", "nurse", "midwife")) return "#e8f0f0";
  if (has("mayor")) return "#5a2f6a";
  if (has("clerk", "registrar", "bookkeeper", "treasurer", "changer")) return "#35424f";
  const pal = ["#b8523a", "#3f7f94", "#c9a43a", "#7a5aa8", "#4f8a5a", "#c4687a", "#8a6a4a", "#5a78b8"];
  return pal[h % pal.length];
}
const PANTS = ["#2a2f3a", "#3a3328", "#2d3a2f", "#4a3a30", "#26262b"];

export function Humanoid({ id, role, kind = "npc", anim }: { id: string; role: string; kind?: "npc" | "director" | "player" | "visitor"; anim: MutableRefObject<Anim> }) {
  const model = modelFor(id, role, kind);
  const gltf = useGLTF(BASE + model + ".glb");
  const h = hash(id);
  const holder = useRef<THREE.Group>(null);
  const look = kind === "npc" ? LOOKS[id] : undefined;
  const { obj, scale } = useMemo(() => {
    const o = cloneSkinned(gltf.scene) as THREE.Object3D;
    const skin = new THREE.Color(look?.skin ?? SKIN[h % SKIN.length]), hair = new THREE.Color(look?.hair ?? (kind === "player" ? "#3a2418" : HAIR[(h >> 4) % HAIR.length]));
    const cloth = new THREE.Color(look?.cloth ?? clothes(role, kind, h >> 6)), pants = new THREE.Color(look?.pants ?? PANTS[(h >> 9) % PANTS.length]);
    const cache = new Map<THREE.Material, THREE.Material>();
    o.traverse((n) => {
      const m = n as THREE.SkinnedMesh;
      if (!m.isMesh && !m.isSkinnedMesh) return;
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      const arr = Array.isArray(m.material) ? m.material : [m.material];
      const out = arr.map((src) => {
        let c = cache.get(src);
        if (!c) {
          const cc = (src as THREE.MeshStandardMaterial).clone(); const nm = src.name;
          if (nm === "Skin") cc.color.copy(skin);
          else if (/^Hair|Eyebrows/.test(nm)) cc.color.copy(hair);
          else if (nm === "Shirt" || nm === "Dress") cc.color.copy(cloth);
          else if (nm === "Pants") cc.color.copy(pants);
          else if (nm === "Jacket") cc.color.copy(cloth).multiplyScalar(look ? 1 : 0.8);
          else if (nm === "LightJacket") cc.color.copy(cloth).lerp(new THREE.Color("#ffffff"), look ? 0 : 0.25);
          else if (look?.tie && nm === "TieTexture") { cc.map = null; cc.color.set(look.tie); }
          cc.transparent = false; cc.opacity = 1; cc.emissive.set("#000000"); cc.depthWrite = true;   // the FBX materials export with alpha 0 and an emissive copy of the colour
          if (nm === "Eyes") cc.color.set("#0a0a0a");
          cc.roughness = 0.85; cc.metalness = 0; c = cc; cache.set(src, c);
        }
        return c;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    });
    // scale so the head sits at about 1.62 m (people vary a little in height)
    o.updateMatrixWorld(true);
    const head = o.getObjectByName("Head");
    const hy = head ? new THREE.Vector3().setFromMatrixPosition(head.matrixWorld).y : 150;
    const k = (kind === "director" ? 1.64 : look?.height ?? 1.56 + ((h >> 3) % 9) / 100) / Math.max(0.5, hy + 0.08 * hy);
    (window as unknown as { __hum: unknown }).__hum = { hy, k, box: new THREE.Box3().setFromObject(o).max.toArray() };
    // job hat or traveller kit attached to the head and torso bones
    const attach = (bone: THREE.Object3D | undefined, geo: THREE.BufferGeometry | null, lift: number, sc: number, back = 0) => {
      if (!bone || !geo) return;
      bone.updateWorldMatrix(true, false);
      const ws = new THREE.Vector3().setFromMatrixScale(bone.matrixWorld).x || 1;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
      mesh.castShadow = true;
      const f = sc / (ws * k);
      mesh.scale.setScalar(f);
      mesh.position.set(0, lift / (ws * k), back / (ws * k));
      bone.add(mesh);
    };
    if (kind === "player") {
      const pack = new THREE.BoxGeometry(0.3, 0.42, 0.16); const col = new Float32Array(pack.attributes.position.count * 3); const c = new THREE.Color("#8a5a2e"); for (let i = 0; i < col.length; i += 3) { col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; } pack.setAttribute("color", new THREE.BufferAttribute(col, 3));
      attach(o.getObjectByName("Torso"), pack, 0.02, 1, -0.17);
    }
    // look accessories, built from a few coloured primitives merged into one vertex-coloured geometry
    if (look?.acc) {
      const part = (geo: THREE.BufferGeometry, color: string) => { const g = geo.index ? geo.toNonIndexed() : geo; const c = new THREE.Color(color); const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; } g.setAttribute("color", new THREE.BufferAttribute(a, 3)); for (const n of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(n)) g.deleteAttribute(n); return g; };
      const merge = (...ps: THREE.BufferGeometry[]) => mergeGeometries(ps, false)!;
      const head = o.getObjectByName("Head"), torso = o.getObjectByName("Torso");
      for (const a of look.acc) {
        if (a === "beanie") attach(head, merge(part(new THREE.SphereGeometry(0.135, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#f2c21b"), part(new THREE.TorusGeometry(0.133, 0.028, 6, 16).rotateX(Math.PI / 2), "#d9a50f"), part(new THREE.SphereGeometry(0.035, 6, 5).translate(0, 0.14, 0), "#f2c21b")), 0.1, 1);
        if (a === "cap") attach(head, merge(part(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#1b2a4a"), part(new THREE.BoxGeometry(0.2, 0.012, 0.12).translate(0, 0.005, 0.15), "#111a30"), part(new THREE.BoxGeometry(0.05, 0.04, 0.012).translate(0, 0.06, 0.128), "#e0b43e")), 0.11, 1);
        if (a === "glasses") attach(head, merge(part(new THREE.TorusGeometry(0.036, 0.007, 5, 12).translate(-0.05, 0, 0), "#1f1f26"), part(new THREE.TorusGeometry(0.036, 0.007, 5, 12).translate(0.05, 0, 0), "#1f1f26"), part(new THREE.BoxGeometry(0.03, 0.007, 0.007), "#1f1f26")), 0.06, 1, 0.115);
        if (a === "pin") attach(torso, part(new THREE.SphereGeometry(0.02, 8, 6), "#f6f1e6"), 0.1, 1, 0.12);
        if (a === "stamp") attach(torso, merge(part(new THREE.BoxGeometry(0.06, 0.05, 0.05).translate(0, -0.02, 0), "#6a3f22"), part(new THREE.BoxGeometry(0.012, 0.18, 0.006).translate(0, 0.09, -0.02), "#222")), 0.02, 1, 0.13);
        if (a === "torch") attach(torso, merge(part(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8).translate(0, -0.06, 0), "#2b2b30"), part(new THREE.CylinderGeometry(0.03, 0.018, 0.04, 8).translate(0, 0.02, 0), "#9a9aa0")), 0, 1, 0.13);
        if (a === "whistle") attach(torso, part(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 6).rotateZ(Math.PI / 2), "#c9c9d0"), 0.03, 1, 0.14);
      }
    }
    return { obj: o, scale: k };
  }, [gltf, h, kind, role, look]);
  const { actions, mixer } = useAnimations(gltf.animations, holder);
  const keys = useMemo(() => { const find = (s: string) => Object.keys(actions).find((k) => k.endsWith(s)); return { idle: find("_Idle"), walk: find("_Walk"), run: find("_Run"), stand: find("_Standing") }; }, [actions]);
  const cur = useRef<string | undefined>(undefined);
  useEffect(() => { const a = keys.idle ? actions[keys.idle] : null; a?.reset().play(); cur.current = keys.idle; }, [actions, keys]);
  useFrame(() => {
    const a = anim.current;
    mixer.timeScale = a.paused ? 0 : 1;
    const want = a.talk ? keys.stand ?? keys.idle : a.speed > 3.6 ? keys.run : a.speed > 0.25 || a.speed < -0.2 ? keys.walk : keys.idle;
    if (want && want !== cur.current && actions[want]) {
      actions[want]!.reset().fadeIn(0.22).play();
      if (cur.current) actions[cur.current]?.fadeOut(0.22);
      cur.current = want;
    }
    const act = cur.current ? actions[cur.current] : null;
    if (act) act.timeScale = cur.current === keys.walk ? THREE.MathUtils.clamp(Math.abs(a.speed) / 1.4, 0.6, 2.2) * (a.speed < 0 ? -1 : 1) : cur.current === keys.run ? THREE.MathUtils.clamp(a.speed / 3.6, 0.8, 1.6) : 1;
  });
  return (
    <>
      <group ref={holder} scale={scale}><primitive object={obj} /></group>
      {look?.acc?.includes("trolley") && (
        <group position={[0.55, 0, -0.55]}>
          <mesh position={[0, 0.42, 0]} castShadow><boxGeometry args={[0.4, 0.5, 0.3]} /><meshStandardMaterial color="#c24a3a" roughness={0.8} /></mesh>
          <mesh position={[0, 0.78, 0]}><boxGeometry args={[0.44, 0.04, 0.34]} /><meshStandardMaterial color="#8c2f24" /></mesh>
          {[-0.17, 0.17].map((x) => <mesh key={x} position={[x, 0.07, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.07, 0.07, 0.05, 10]} /><meshStandardMaterial color="#222" /></mesh>)}
        </group>
      )}
    </>
  );
}
