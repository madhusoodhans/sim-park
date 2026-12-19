import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { BASE } from "./cast";

/* Asset manager for the people: avatar GLBs (parsed once, shared geometry and textures, LRU-disposed) and the shared animation clips (loaded once per skeleton). */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function fetchGlb(url: string): Promise<{ gltf: import("three/examples/jsm/loaders/GLTFLoader.js").GLTF; bytes: number }> {
  const r = await fetch(url); if (!r.ok) throw new Error(url + " " + r.status);
  const buf = await r.arrayBuffer();
  const gltf = await loader.parseAsync(buf, BASE);
  return { gltf, bytes: buf.byteLength };
}

export interface Avatar { scene: THREE.Object3D; raw: number; bytes: number }
interface Entry { p: Promise<Avatar>; refs: number; last: number; done?: Avatar }
const cache = new Map<string, Entry>();
const CACHE_MAX = 40;   // parsed avatars kept (referenced ones are never evicted)

/** load (or reuse) an avatar file; call release(file) when the instance is gone */
export function acquire(file: string): Promise<Avatar> {
  let e = cache.get(file);
  if (!e) {
    e = { refs: 0, last: performance.now(), p: fetchGlb(`${BASE}avatars/${file}.glb`).then(({ gltf, bytes }) => {
      const scene = gltf.scene; scene.updateMatrixWorld(true);
      const head = scene.getObjectByName(bipOf(scene) + "_Head"), v = new THREE.Vector3();
      const raw = (head ? head.getWorldPosition(v).y : 1.55) + 0.2;   // standing height of the rest pose: head bone + about 0.2 m to the crown
      const a: Avatar = { scene, raw, bytes }; cache.get(file)!.done = a; return a;
    }) };
    cache.set(file, e);
  }
  e.refs++; e.last = performance.now();
  return e.p;
}
export function release(file: string) {
  const e = cache.get(file); if (!e) return;
  e.refs = Math.max(0, e.refs - 1); e.last = performance.now();
  if (cache.size > CACHE_MAX) {
    const idle = [...cache.entries()].filter(([, x]) => x.refs === 0).sort((a, b) => a[1].last - b[1].last);
    while (cache.size > CACHE_MAX && idle.length) { const [k, x] = idle.shift()!; cache.delete(k); if (x.done) disposeScene(x.done.scene); }
  }
}
function disposeScene(o: THREE.Object3D) {
  o.traverse((n) => {
    const m = n as THREE.Mesh; if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mt of mats) { for (const k of Object.keys(mt)) { const t = (mt as unknown as Record<string, unknown>)[k]; if (t instanceof THREE.Texture) t.dispose(); } mt.dispose(); }
  });
}

/* ---- shared clips ---- */
export type ClipKey = "idle" | "idle2" | "look" | "wait" | "walk" | "run" | "talk" | "wave" | "sit";
const FILES: Record<ClipKey, string> = { idle: "idle_neutral_01", idle2: "idle_neutral_05", look: "idle_look_around_01", wait: "idle_waiting_01", walk: "walk_neutral", run: "run_neutral", talk: "gestic_talk_neutral_01", wave: "wave_01", sit: "sit_chair_idle_neutral_01" };
export interface ClipInfo { clip: THREE.AnimationClip; stride: number; dur: number }
const clips = new Map<string, Promise<ClipInfo | null>>(), clipDone = new Map<string, ClipInfo | null>();
let clipBytes = 0;
/** the clip if it is already loaded; otherwise starts loading it and returns null */
export function clipNow(g: "m" | "f", k: ClipKey): ClipInfo | null {
  const key = g + k;
  if (!clips.has(key)) {
    clips.set(key, fetchGlb(`${BASE}anim/${g}_${FILES[k]}.glb`).then(({ gltf, bytes }) => {
      clipBytes += bytes;
      const src = gltf.animations[0]; let stride = 0;
      const root = src.tracks.find((t) => t.name === "Bip01.position");
      if (root && src.duration > 0) { const v = root.values, n = v.length / 3; stride = Math.hypot(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 1] - v[1], v[(n - 1) * 3 + 2] - v[2]) / src.duration; }
      const clip = new THREE.AnimationClip(k, src.duration, src.tracks.filter((t) => !t.name.startsWith("Bip01.")));   // the root node is driven by the game, not by the clip
      const info = { clip, stride, dur: src.duration }; clipDone.set(key, info); return info;
    }).catch(() => { clipDone.set(key, null); return null; }));
  }
  return clipDone.get(key) ?? null;
}
export function clipAsync(g: "m" | "f", k: ClipKey): Promise<ClipInfo | null> { clipNow(g, k); return clips.get(g + k)!; }

/** the clip without tracks for bones this avatar does not have (keeps the console quiet); cached per avatar */
const fitted = new Map<string, THREE.AnimationClip>();
/** skeleton name prefix: adults and teens are "Bip01", the child avatars "Bip02" (their clips are retargeted by renaming; pelvis translation is dropped because their rest pose is shorter) */
export const bipOf = (o: THREE.Object3D) => (o.getObjectByName("Bip02") ? "Bip02" : "Bip01");
export function fitClip(file: string, info: ClipInfo, obj: THREE.Object3D): THREE.AnimationClip {
  const key = file + "|" + info.clip.name + "|" + info.dur;
  let c = fitted.get(key);
  if (!c) {
    const child = bipOf(obj) === "Bip02";
    const tracks: THREE.KeyframeTrack[] = [];
    for (const t of info.clip.tracks) {
      if (child && t.name.endsWith(".position")) continue;
      const nt = child ? t.clone() : t; if (child) nt.name = t.name.replace(/^Bip01/, "Bip02");
      if (obj.getObjectByName(nt.name.slice(0, nt.name.indexOf(".")))) tracks.push(nt);
    }
    c = new THREE.AnimationClip(info.clip.name, info.dur, tracks); fitted.set(key, c); }
  return c;
}

/* ---- streaming budget ---- */
export interface Inst { dist: number; shown: boolean; evict: () => void }
export const MAX_LOADED = 28, LOAD_DIST = 70, KEEP_DIST = 84;
export const live = new Set<Inst>();
/** may this instance load now? (reserves a slot: the instance is in `live` from here until it unloads) Evicts the farthest loaded person when the budget is full and this one is closer. */
export function admit(me: Inst): boolean {
  if (live.size < MAX_LOADED) { live.add(me); return true; }
  let far: Inst | null = null; for (const i of live) if (!far || i.dist > far.dist) far = i;
  if (far && far.dist > me.dist + 4) { far.evict(); live.add(me); return true; }
  return false;
}
export const stats = { requested: 0 };
(window as unknown as { __people: unknown }).__people = () => {
  let bytes = clipBytes, cached = 0, drawn = 0;
  for (const e of cache.values()) if (e.done) { bytes += e.done.bytes; cached++; }
  for (const i of live) if (i.shown) drawn++;
  return { loaded: live.size, drawn, bytes, cached, clips: clipDone.size };
};
