import { useEffect, useMemo, useRef } from "react";
import type { MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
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

export function modelFor(id: string, role: string, kind: "npc" | "director" | "player" | "visitor"): (typeof MODELS)[number] {
  if (kind === "player") return "Male_LongSleeve";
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
  const { obj, scale } = useMemo(() => {
    const o = cloneSkinned(gltf.scene) as THREE.Object3D;
    const skin = new THREE.Color(SKIN[h % SKIN.length]), hair = new THREE.Color(kind === "player" ? "#3a2418" : HAIR[(h >> 4) % HAIR.length]);
    const cloth = new THREE.Color(clothes(role, kind, h >> 6)), pants = new THREE.Color(PANTS[(h >> 9) % PANTS.length]);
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
          else if (nm === "Jacket") cc.color.copy(cloth).multiplyScalar(0.8);
          else if (nm === "LightJacket") cc.color.copy(cloth).lerp(new THREE.Color("#ffffff"), 0.25);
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
    const k = (kind === "director" ? 1.64 : 1.56 + ((h >> 3) % 9) / 100) / Math.max(0.5, hy + 0.08 * hy);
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
    return { obj: o, scale: k };
  }, [gltf, h, kind, role]);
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
  return <group ref={holder} scale={scale}><primitive object={obj} /></group>;
}
