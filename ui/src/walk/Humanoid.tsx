import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { hash } from "../avatar";
import { useSpec } from "./people/cast";
import type { Kind, Spec } from "./people/cast";
import { acquire, release, clipNow, clipAsync, fitClip, bipOf, admit, live, LOAD_DIST, KEEP_DIST } from "./people/assets";
import type { ClipKey, ClipInfo, Inst } from "./people/assets";
import { personalise } from "./people/tint";
import type { Fade } from "./people/tint";
import { addAccessories } from "./people/acc";
import { Trolley } from "./people/Trolley";
import { initialQuality } from "./quality";
import { rt } from "./hooks";

/* People: Microsoft Rocketbox avatars (MIT) as skinned glTF, one avatar per named person (people/cast.ts, public/assets/characters/cast.json),
   shared animation clips per skeleton (idle x3, look around, waiting, walk, run, talk, wave, sit). Avatars stream in: a person loads only when within
   ~70 m of the camera, at most 28 are loaded (farthest evicted), and fades in after its first posed frame (no T-pose). */
export interface Anim {
  walk: number; speed: number; talk: boolean; paused: boolean;
  /** performance.now() when a chat started: the person waves for about 2.4 s */ greet?: number;
  /** 0..1 visibility (a person fading out before a long relocation); default 1 */ fade?: number;
  /** forced state, e.g. for the finale: "sit" (seated, boat), "wave", "idle", "walk" */ pose?: "sit" | "wave" | "idle" | "walk";
}
export type { Kind };

const FR = { t: -1, f: new THREE.Frustum(), m: new THREE.Matrix4() };
function frustum(cam: THREE.Camera, t: number) { if (FR.t !== t) { FR.t = t; FR.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); FR.f.setFromProjectionMatrix(FR.m); } return FR.f; }
const _v = new THREE.Vector3(), _s = new THREE.Sphere(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const IDLES: ClipKey[] = ["idle", "idle", "idle2", "look", "wait"];

interface Rig {
  obj: THREE.Object3D; mixer: THREE.AnimationMixer; mats: THREE.Material[]; skinned: THREE.SkinnedMesh[]; spec: Spec; k: number;
  acts: Partial<Record<ClipKey, THREE.AnimationAction>>; info: Partial<Record<ClipKey, ClipInfo>>; cur: ClipKey | null;
  fade: Fade; born: number; head: THREE.Object3D | null; neck: THREE.Object3D | null; lookW: number; look: number;
  idleKey: ClipKey; nextIdle: number; t: number; acc: number; run: boolean; shadow: boolean;
}

export function Humanoid({ id, role, kind = "npc", anim, pose }: { id: string; role: string; kind?: Kind; anim: MutableRefObject<Anim>; pose?: "sit" }) {
  const spec = useSpec(id, role, kind);
  const root = useRef<THREE.Group>(null), holder = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const st = useRef({ rig: null as Rig | null, loading: false, wanted: false, next: 0, inst: null as Inst | null, gone: false, dist: 1e9, checkAt: 0 });
  const h = hash(id), ph = (h % 628) / 100;

  const unload = () => {
    const s = st.current, r = s.rig; if (s.inst) live.delete(s.inst);
    if (!r || !spec) return;
    s.rig = null;
    holder.current?.remove(r.obj); r.mixer.stopAllAction(); r.mixer.uncacheRoot(r.obj);
    for (const m of r.mats) m.dispose();
    for (const m of r.skinned) m.skeleton.dispose();   // each clone has its own skeleton, and its bone texture stays on the GPU until disposed
    release(spec.avatar);
  };
  const load = async () => {
    const s = st.current; if (!spec || s.loading || s.rig) return;
    s.loading = true;
    try {
      const A = await acquire(spec.avatar);
      const info = await clipAsync(spec.g, "idle");
      if (s.gone || !s.wanted || !holder.current || !info) { release(spec.avatar); return; }
      const obj = cloneSkinned(A.scene) as THREE.Object3D;
      const fade: Fade = { value: 0 }, mats: THREE.Material[] = [], skinned: THREE.SkinnedMesh[] = [];
      obj.traverse((n) => {
        const m = n as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return;
        m.frustumCulled = false; m.receiveShadow = true;
        const pm = personalise(m.material as THREE.Material, { cloth: spec.cloth, hair: spec.hair, fade });
        m.material = pm; mats.push(pm); skinned.push(m);
      });
      addAccessories(obj, spec.acc, spec.hair);
      const k = spec.h / A.raw;
      obj.scale.multiplyScalar(1); obj.visible = true;
      const mixer = new THREE.AnimationMixer(obj);
      const rig: Rig = { obj, mixer, mats, skinned, spec, k, acts: {}, info: { idle: info }, cur: null, fade, born: performance.now(), head: obj.getObjectByName(bipOf(obj) + "_Head") ?? null, neck: obj.getObjectByName(bipOf(obj) + "_Neck") ?? null, lookW: 0, look: 0, idleKey: "idle", nextIdle: 4 + (h % 90) / 10, t: (h % 1000) / 10, acc: 0, run: false, shadow: false };
      const a = mixer.clipAction(fitClip(spec.avatar, info, obj)); rig.acts.idle = a; a.play(); a.time = ((h >>> 4) % 1000) / 1000 * info.dur; rig.cur = "idle";
      mixer.update(0);   // pose the skeleton before it is ever drawn
      holder.current.scale.setScalar(k);
      holder.current.add(obj);
      s.rig = rig;
      for (const key of ["walk", "talk", "wave"] as ClipKey[]) clipNow(spec.g, key);
    } catch { s.wanted = false; } finally { s.loading = false; if (!s.rig && s.inst) live.delete(s.inst); }
  };

  useEffect(() => {
    const s = st.current; s.gone = false;
    s.inst = { dist: 1e9, shown: false, evict: () => { s.wanted = false; unload(); } };
    return () => { s.gone = true; s.wanted = false; unload(); s.inst = null; };
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((state, dtRaw) => {
    const s = st.current, r0 = root.current; if (!r0 || !spec || !s.inst) return;
    const t = state.clock.elapsedTime;
    // ---- streaming: check the distance a few times a second ----
    if (t >= s.checkAt) {
      s.checkAt = t + 0.2 + (h % 10) / 100;
      r0.getWorldPosition(_v); s.dist = _v.distanceTo(camera.position); s.inst.dist = s.dist;
      if (!s.wanted && s.dist < LOAD_DIST) { s.wanted = admit(s.inst); if (s.wanted) load(); }
      else if (s.wanted && s.dist > KEEP_DIST) { s.wanted = false; unload(); }
    }
    const rig = s.rig; if (!rig) return;
    const a = anim.current, dist = s.dist;
    // ---- visibility / culling ----
    r0.getWorldPosition(_v); _s.center.set(_v.x, _v.y + 0.9, _v.z); _s.radius = 1.4;
    const inView = dist < 10 || frustum(camera, t).intersectsSphere(_s);
    s.inst.shown = inView;
    if (holder.current && holder.current.visible !== inView) holder.current.visible = inView;
    if (!inView) return;
    // far people update less often
    rig.acc += Math.min(dtRaw, 0.2);
    const every = dist < 20 ? 0 : dist < 40 ? 1 / 30 : 1 / 15;
    if (rig.acc < every) return;
    const dt = rig.acc; rig.acc = 0; rig.t += dt;
    // fade in after the first posed frame
    rig.fade.value = Math.min(1, (performance.now() - rig.born) / 450, a.fade ?? 1);
    const cast = initialQuality() !== "low" && dist < 45;
    if (cast !== rig.shadow) { rig.shadow = cast; for (const m of rig.skinned) m.castShadow = cast; }

    // ---- which clip ----
    const now = performance.now(), sp = a.speed, ab = Math.abs(sp);
    const forced = a.pose ?? pose ?? null;
    const moving = !forced && ab > 0.15;
    if (moving) { if (!rig.run && ab > 3.1) rig.run = true; else if (rig.run && ab < 2.7) rig.run = false; } else rig.run = false;
    const waving = forced === "wave" || (!moving && !forced && a.greet != null && now - a.greet < 2400);
    let want: ClipKey;
    if (forced === "sit") want = "sit";
    else if (forced === "walk" || moving) want = rig.run ? "run" : "walk";
    else if (waving) want = "wave";
    else if (a.talk) want = "talk";
    else {
      rig.nextIdle -= dt;
      if (rig.nextIdle <= 0) { rig.nextIdle = 6 + ((h >>> 3) % 60) / 10 + (rig.t % 5); rig.idleKey = IDLES[Math.floor(Math.abs(Math.sin(rig.t * 12.9898 + ph) * 43758.5453) % 1 * IDLES.length)]; }
      want = rig.idleKey;
    }
    let act = rig.acts[want];
    if (!act) {
      const info = clipNow(spec.g, want);
      if (info) { rig.info[want] = info; act = rig.mixer.clipAction(fitClip(spec.avatar, info, rig.obj)); act.setLoop(THREE.LoopRepeat, Infinity); rig.acts[want] = act; }
      else if (want !== "idle") { want = rig.cur === "idle" || rig.cur == null ? "idle" : rig.cur; act = rig.acts[want]; }
    }
    if (act && want !== rig.cur) {
      const fd = want === "walk" || want === "run" || rig.cur === "walk" || rig.cur === "run" ? 0.22 : 0.4;
      const prev = rig.cur ? rig.acts[rig.cur] : null;
      act.reset().setEffectiveWeight(1).fadeIn(fd).play();
      if (want === "idle" || want === "idle2" || want === "look" || want === "wait" || want === "talk") act.time = ((h >>> 6) % 1000) / 1000 * (rig.info[want]?.dur ?? 10) * (rig.cur == null ? 1 : 0.2);
      if (want === "walk" || want === "run") { const other = rig.cur === "walk" || rig.cur === "run" ? prev : null; if (other) act.time = (other.time / other.getClip().duration) * act.getClip().duration; }
      prev?.fadeOut(fd);
      rig.cur = want;
    }
    // walk / run playback speed matched to the movement speed (stride = metres per second of the clip at avatar scale)
    if (act && (want === "walk" || want === "run")) { const stride = (rig.info[want]?.stride ?? 1.4) * rig.k; act.timeScale = THREE.MathUtils.clamp(ab / stride, 0.45, 3.4) * (sp < 0 ? -1 : 1); }
    else if (act) act.timeScale = 1;
    rig.mixer.update(a.paused ? 0 : dt);

    // ---- turn the head toward the player when chatting or close by ----
    const P = rt.walk?.player;
    let tgt = 0;
    if (P && kind !== "player" && !moving && !forced && dist < 25) {
      const dx = P.x - _v.x, dz = P.z - _v.z, d = Math.hypot(dx, dz);
      if (d < (a.talk || waving ? 12 : 5)) { r0.getWorldQuaternion(_q); _e.setFromQuaternion(_q); tgt = THREE.MathUtils.clamp(angDiff(_e.y, Math.atan2(dx, dz)), -1.15, 1.15); }
    }
    rig.look += (tgt - rig.look) * Math.min(1, dt * 4);
    if (rig.head && Math.abs(rig.look) > 0.01 && dist < 25) { rig.neck?.rotateX(rig.look * 0.35); rig.head.rotateX(rig.look * 0.65); }
  });

  const trolley = spec?.acc.includes("trolley");
  return (
    <group ref={root}>
      <group ref={holder} />
      {trolley && <Trolley />}
    </group>
  );
}
