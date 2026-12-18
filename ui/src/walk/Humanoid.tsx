import { useEffect, useMemo, useRef } from "react";
import type { MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { hash } from "../avatar";
import { MODELS, LOOKS, lookFor } from "./people/looks";
import type { Kind, Look } from "./people/looks";
import { gear } from "./people/gear";
import { analyse, bake } from "./people/rig";
import { MOUTHS, faceGeometry, faceMaterial } from "./people/face";
import type { FaceStyle } from "./people/face";

/* People: Quaternius "Animated Men" and "Animated Women" packs (CC0), rigged glTF with walk, run, idle, standing and clapping, bundled in
   public/assets/characters (primitives merged per material by scripts/prep_characters.mjs). Each person is ONE skinned mesh with per-vertex colours:
   skin, hair and clothes are painted per person, accessories (hats, hair, glasses, bags, aprons) are baked into the same geometry, a canvas face decal
   sits on the head, and a small procedural layer adds gestures, glances and a wave on top of the clips. See people/*. */
export interface Anim { walk: number; speed: number; talk: boolean; paused: boolean; /** performance.now() when a chat started: the person waves for about 2.4 s */ greet?: number }
export { LOOKS, MODELS };
const BASE = import.meta.env.BASE_URL + "assets/characters/";
for (const m of MODELS) useGLTF.preload(BASE + m + ".glb");

const BODY = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0 });

/** shared per-frame culling state */
const FR = { t: -1, f: new THREE.Frustum(), m: new THREE.Matrix4() };
function frustum(cam: THREE.Camera, t: number) { if (FR.t !== t) { FR.t = t; FR.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); FR.f.setFromProjectionMatrix(FR.m); } return FR.f; }
export const peopleStats = { drawn: 0, total: 0 };

const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _d = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Sphere();
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
function worldQ(n: THREE.Object3D | null, root: THREE.Object3D) { if (!n || n === root) return; worldQ(n.parent, root); _p.multiply(n.quaternion); }
/** rotate a bone by `ang` around a model-frame axis (x right-to-left, y up, z forward), after the clips have posed it */
function turn(b: THREE.Object3D | undefined, root: THREE.Object3D, ax: THREE.Vector3, ang: number) {
  if (!b || Math.abs(ang) < 1e-4) return;
  _p.identity(); worldQ(b.parent, root);
  _d.setFromAxisAngle(ax, ang);
  _q.copy(_p).invert().multiply(_d).multiply(_p).multiply(b.quaternion); b.quaternion.copy(_q);
}
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function colours(look: Look, kind: Kind) {
  const C = (hex: string) => new THREE.Color(hex);
  const skin = C(look.skin ?? "#e9b98f"), hair = C(look.hair ?? "#3a2418"), cloth = C(look.cloth), outer = C(look.outer ?? look.cloth);
  const pants = C(look.pants ?? "#2a2f3a"), shoes = C(look.shoes ?? "#1c1c20");
  const dark = (c: THREE.Color, k: number) => c.clone().multiplyScalar(k), light = (c: THREE.Color, k: number) => c.clone().lerp(C("#ffffff"), k);
  const out = look.outer ? outer : dark(cloth, 0.8);
  const tie = look.tie ? C(look.tie) : dark(cloth, 0.7);
  void kind;
  return (name: string): THREE.Color | null => {
    switch (name) {
      case "Skin": case "Eyes": case "Eyebrows": return skin;
      case "Hair": case "HairBase": case "Hair2": return look.bald ? null : hair;
      case "Shirt": case "Dress": return cloth;
      case "Shirt2": return light(cloth, 0.3);
      case "Jacket": return out;
      case "LightJacket": return look.outer ? light(outer, 0.12) : light(cloth, 0.25);
      case "Pants": return pants;
      case "Shoes": return shoes;
      case "Socks": return C("#e8e4dc");
      case "Details": return C("#25252b");
      case "TieTexture": return tie;
      default: return cloth;
    }
  };
}

export function Humanoid({ id, role, kind = "npc", anim }: { id: string; role: string; kind?: Kind; anim: MutableRefObject<Anim> }) {
  const look = useMemo(() => lookFor(id, role, kind), [id, role, kind]);
  const gltf = useGLTF(BASE + look.model + ".glb");
  const h = hash(id);
  const root = useRef<THREE.Group>(null), holder = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const built = useMemo(() => {
    const rig = analyse(look.model, gltf.scene);
    const skinHex = look.skin ?? "#e9b98f", hairHex = look.hair ?? "#3a2418";
    const parts = gear(look.acc ?? [], { rig, hair: hairHex, accent: look.accent, skin: skinHex, cloth: look.cloth });
    const geo = bake(rig, colours(look, kind), parts);
    const o = cloneSkinned(gltf.scene) as THREE.Object3D;
    let sk: THREE.SkinnedMesh | null = null;
    const extra: THREE.Object3D[] = [];
    o.traverse((n) => { const m = n as THREE.SkinnedMesh; if (m.isSkinnedMesh) { if (!sk) sk = m; else extra.push(m); } });
    extra.forEach((m) => m.removeFromParent());
    const body = sk as unknown as THREE.SkinnedMesh;
    body.geometry = geo; body.material = BODY; body.castShadow = true; body.receiveShadow = true; body.frustumCulled = false;
    o.updateMatrixWorld(true);
    const bones: Record<string, THREE.Object3D | undefined> = {};
    for (const n of ["Hips", "Abdomen", "Torso", "Neck", "Head", "UpperArmL", "UpperArmR", "LowerArmL", "LowerArmR", "ShoulderL", "ShoulderR"]) bones[n] = o.getObjectByName(n) ?? undefined;
    // face decal, attached to the head bone (positioned from the rest pose)
    const hd = rig.head, fh = 0.15, fw = Math.max(0.17, hd.hw * 2.2);
    const eyeFrac = 0.47, eyeY = hd.bottom + (hd.top - hd.bottom) * eyeFrac;
    const faceY = eyeY - 0.2 * fh;
    const style: FaceStyle = { iris: look.iris ?? "#5a3a22", brow: look.bald || !look.hair ? "#3a2a20" : new THREE.Color(look.hair).lerp(new THREE.Color("#1a120c"), 0.55).getStyle(), lip: new THREE.Color(look.skin ?? "#e9b98f").lerp(new THREE.Color("#a03a3a"), 0.6).multiplyScalar(0.6).getStyle(), lash: !!look.female };
    const face = new THREE.Mesh(faceGeometry(fw, fh, hd.hw), faceMaterial(style, 1, false));
    face.renderOrder = 1;
    const head = bones.Head;
    if (head) {
      const M = new THREE.Matrix4().makeTranslation(rig.origin.x + hd.cx * rig.s, rig.origin.y + faceY * rig.s, rig.origin.z + (hd.front + 0.006) * rig.s).multiply(new THREE.Matrix4().makeScale(rig.s, rig.s, rig.s));
      // bone space = inverse bind matrix * bind matrix * mesh-local: the same chain the baked accessories use (rest node poses are not exactly the bind pose)
      const hi = body.skeleton.bones.indexOf(head as THREE.Bone);
      face.applyMatrix4(body.skeleton.boneInverses[hi].clone().multiply(body.bindMatrix).multiply(rig.toLocal).multiply(M));
      head.add(face);
    }
    const k = (look.height ?? 1.6) / (1.75 * rig.s);
    return { o, k, style, face, bones, geo };
  }, [gltf, look, kind]);
  const { o, k, style, face, bones, geo } = built;
  const mixer = useMemo(() => new THREE.AnimationMixer(o), [o]);
  const acts = useMemo(() => {
    const find = (s: string) => gltf.animations.find((c) => c.name.endsWith(s));
    const mk = (s: string) => { const c = find(s); return c ? mixer.clipAction(c) : null; };
    return { idle: mk("_Idle"), stand: mk("_Standing"), walk: mk("_Walk"), run: mk("_Run") };
  }, [gltf, mixer]);
  const st = useRef({ cur: null as THREE.AnimationAction | null, acc: 0, t: h % 100, mouth: 1, blink: false, nextBlink: 2 + (h % 30) / 10, nextMouth: 0, talkW: 0, waveW: 0, idleAlt: false, nextAlt: 5 + (h % 70) / 10, mouthT: 0, clean: {} as Record<string, THREE.Quaternion>, dirty: false, faceMat: null as THREE.MeshLambertMaterial | null, shadow: true, lastShow: true });
  useEffect(() => { const a = acts.idle; if (a) { a.reset().play(); st.current.cur = a; } return () => { mixer.stopAllAction(); }; }, [acts, mixer]);
  useEffect(() => () => { geo.dispose(); mixer.uncacheRoot(o); face.geometry.dispose(); }, [geo, mixer, o, face]);
  const ph = (h % 628) / 100;
  const own = useMemo(() => (kind === "npc" ? 1 : 0), [kind]);
  void own;
  useFrame((state, dtRaw) => {
    const s = st.current, a = anim.current, r = root.current; if (!r) return;
    peopleStats.total++;
    r.getWorldPosition(_v);
    const dist = _v.distanceTo(camera.position);
    _s.center.set(_v.x, _v.y + 0.9, _v.z); _s.radius = 1.4;
    const inView = dist < 12 || frustum(camera, state.clock.elapsedTime).intersectsSphere(_s);
    if (holder.current && holder.current.visible !== inView) holder.current.visible = inView;
    s.acc += Math.min(dtRaw, 0.2);
    if (!inView || a.paused) { if (!inView) return; mixer.timeScale = 0; }
    else mixer.timeScale = 1;
    peopleStats.drawn++;
    // far people are updated less often
    const every = dist < 18 ? 0 : dist < 32 ? 1 / 20 : dist < 55 ? 1 / 10 : 1 / 5;
    if (s.acc < every) return;
    const dt = s.acc; s.acc = 0; s.t += dt;
    const near = dist < 20;
    if (s.shadow !== dist < 30) { s.shadow = dist < 30; (o.getObjectByProperty("isSkinnedMesh", true) as THREE.Mesh).castShadow = s.shadow; }
    // clip choice: walk, run, idle (alternating idle and standing for variety), standing while talking
    const walking = a.speed > 0.25 || a.speed < -0.2;
    if (!walking && !a.talk) { s.nextAlt -= dt; if (s.nextAlt <= 0) { s.idleAlt = !s.idleAlt; s.nextAlt = 5 + ((h >>> (s.idleAlt ? 3 : 9)) % 80) / 10 + (s.t % 3); } }
    const want = a.talk ? acts.stand ?? acts.idle : a.speed > 3.6 ? acts.run : walking ? acts.walk : s.idleAlt && acts.stand ? acts.stand : acts.idle;
    if (want && want !== s.cur) { const fade = walking || a.speed > 3.6 ? 0.22 : 0.45; want.reset().fadeIn(fade).play(); s.cur?.fadeOut(fade); s.cur = want; }
    if (s.cur) s.cur.timeScale = s.cur === acts.walk ? THREE.MathUtils.clamp(Math.abs(a.speed) / 1.4, 0.6, 2.2) * (a.speed < 0 ? -1 : 1) : s.cur === acts.run ? THREE.MathUtils.clamp(a.speed / 3.6, 0.8, 1.6) : 1;
    if (s.dirty) { for (const n in s.clean) bones[n]!.quaternion.copy(s.clean[n]); s.dirty = false; }   // undo last frame's gesture deltas before the clips pose the bones again
    mixer.update(a.paused ? 0 : dt);
    if (!near) return;
    // ---- procedural layer on top of the clips ----
    for (const n in bones) { const b = bones[n]; if (b) (s.clean[n] ??= new THREE.Quaternion()).copy(b.quaternion); }
    s.dirty = true;
    const t = s.t, still = !walking && a.speed < 0.25;
    const now = performance.now();
    const waving = a.greet != null && now - a.greet < 2400 && still;
    s.talkW += ((a.talk && !waving ? 1 : 0) - s.talkW) * Math.min(1, dt * 6);
    s.waveW += ((waving ? 1 : 0) - s.waveW) * Math.min(1, dt * 8);
    const B = bones, T = s.talkW, Wv = s.waveW;
    if (look.stoop) { turn(B.Abdomen, o, AX.x, look.stoop * 0.5); turn(B.Torso, o, AX.x, look.stoop * 0.6); turn(B.Head, o, AX.x, -look.stoop * 0.7); }
    if (still) {
      // breathing, weight shift, glances
      turn(B.Torso, o, AX.x, Math.sin(t * 1.7 + ph) * 0.006);
      turn(B.Torso, o, AX.z, Math.sin(t * 0.55 + ph) * 0.018);
      turn(B.Head, o, AX.y, (Math.sin(t * 0.41 + ph) * 0.5 + Math.sin(t * 0.17 + ph * 2) * 0.5) * 0.4 * (1 - T));
      turn(B.Head, o, AX.x, Math.sin(t * 0.33 + ph) * 0.04);
    }
    if (T > 0.01) {
      const g1 = sm(-0.2, 0.7, Math.sin(t * 1.5 + ph)), g2 = sm(-0.3, 0.8, Math.sin(t * 1.1 + ph * 1.7 + 1));
      turn(B.Torso, o, AX.y, Math.sin(t * 0.8 + ph) * 0.08 * T);
      turn(B.Head, o, AX.x, (Math.sin(t * 2.6 + ph) * 0.06 + 0.02) * T);
      turn(B.Head, o, AX.y, Math.sin(t * 0.9 + ph) * 0.18 * T);
      turn(B.UpperArmR, o, AX.x, -(0.25 + 0.55 * g1) * T); turn(B.LowerArmR, o, AX.x, -(0.5 + 0.7 * g1 + Math.sin(t * 5 + ph) * 0.12 * g1) * T); turn(B.UpperArmR, o, AX.z, -0.18 * g1 * T);
      turn(B.UpperArmL, o, AX.x, -(0.15 + 0.4 * g2) * T); turn(B.LowerArmL, o, AX.x, -(0.4 + 0.6 * g2) * T); turn(B.UpperArmL, o, AX.z, 0.15 * g2 * T);
    }
    if (Wv > 0.01) {
      turn(B.UpperArmR, o, AX.z, -2.35 * Wv); turn(B.UpperArmR, o, AX.x, -0.25 * Wv);
      turn(B.LowerArmR, o, AX.z, (-0.35 + Math.sin(t * 9) * 0.5) * Wv);
      turn(B.Head, o, AX.z, 0.08 * Wv);
    }
    // ---- face: blink and mouth ----
    if (dist < 18) {
      face.visible = true;
      s.nextBlink -= dt; if (s.nextBlink <= 0) { s.blink = !s.blink; s.nextBlink = s.blink ? 0.12 : 2.2 + ((h >>> 5) % 40) / 10 + Math.abs(Math.sin(t * 3.1)) * 2; }
      let mouth = s.mouth;
      if (a.talk) { s.nextMouth -= dt; if (s.nextMouth <= 0) { s.nextMouth = 0.09 + Math.abs(Math.sin(t * 7.3 + ph)) * 0.12; const x = Math.abs(Math.sin(t * 13.1 + ph * 3)); mouth = x < 0.3 ? 2 : x < 0.7 ? 3 : x < 0.85 ? 1 : 2; } }
      else mouth = (h & 4) || waving ? 1 : 0;
      const key = mouth * 2 + (s.blink ? 1 : 0);
      if (key !== s.mouthT || !s.faceMat) { s.mouthT = key; s.mouth = mouth; s.faceMat = faceMaterial(style, Math.min(MOUTHS - 1, mouth), s.blink); face.material = s.faceMat; }
    } else if (face.visible) face.visible = false;
  });
  const gold = look.acc?.includes("trolley");
  return (
    <group ref={root}>
      <group ref={holder} scale={[k * (look.width ?? 1), k, k * (look.width ?? 1)]}><primitive object={o} /></group>
      {gold && (
        <group position={[0.55, 0, -0.55]}>
          <mesh position={[0, 0.42, 0]} castShadow><boxGeometry args={[0.4, 0.5, 0.3]} /><meshStandardMaterial color="#c24a3a" roughness={0.8} /></mesh>
          <mesh position={[0, 0.78, 0]}><boxGeometry args={[0.44, 0.04, 0.34]} /><meshStandardMaterial color="#8c2f24" /></mesh>
          {[-0.17, 0.17].map((x) => <mesh key={x} position={[x, 0.07, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.07, 0.07, 0.05, 10]} /><meshStandardMaterial color="#222" /></mesh>)}
        </group>
      )}
    </group>
  );
}
