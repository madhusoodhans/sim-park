// Offscreen three.js portrait renderer (bundled by render_portraits.py with esbuild). Reuses the game's tint + accessory code so portraits match the 3D people.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { personalise } from "../../../ui/src/walk/people/tint";
import { addAccessories } from "../../../ui/src/walk/people/acc";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const W = 512;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
renderer.setSize(W, W); renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);
const cast = await (await fetch("/assets/characters/cast.json")).json();
(window as unknown as Record<string, unknown>).__ids = Object.keys(cast.people);
const cache = new Map<string, THREE.Group>(), clips = new Map<string, THREE.AnimationClip>();
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
async function avatar(f: string) { if (!cache.has(f)) cache.set(f, (await loader.loadAsync(`/assets/characters/avatars/${f}.glb`)).scene); return cache.get(f)!; }
async function idle(g: string) { if (!clips.has(g)) { const a = (await loader.loadAsync(`/assets/characters/anim/${g}_idle_neutral_01.glb`)).animations[0]; clips.set(g, new THREE.AnimationClip("idle", a.duration, a.tracks.filter((t) => !t.name.startsWith("Bip01.")))); } return clips.get(g)!; }
const BG = ["#dfe9f0", "#efe6d8", "#e4eddc", "#eadfee", "#f0e3e0", "#dcebe9", "#f1ecd2", "#e0e4f2"];

(window as unknown as Record<string, unknown>).portrait = async (id: string) => {
  const p = cast.people[id]; const g = p.avatar.includes("Female") ? "f" : "m";
  const scene = new THREE.Scene(); const bg = BG[hash(id) % BG.length]; scene.background = new THREE.Color(bg);
  const obj = cloneSkinned(await avatar(p.avatar)) as THREE.Object3D; obj.updateMatrixWorld(true);
  const fade = { value: 1 };
  obj.traverse((n) => { const m = n as THREE.SkinnedMesh; if (m.isSkinnedMesh) { m.frustumCulled = false; m.material = personalise(m.material as THREE.Material, { cloth: p.cloth, hair: p.hair, fade }); } });
  addAccessories(obj, p.acc ?? [], p.hair);
  const pre = obj.getObjectByName("Bip02") ? "Bip02" : "Bip01"; const mixer = new THREE.AnimationMixer(obj); { const c = await idle(g); const ch = pre === "Bip02"; mixer.clipAction(new THREE.AnimationClip("i", c.duration, c.tracks.filter((t) => !(ch && t.name.endsWith(".position"))).map((t) => { const n = t.clone(); if (ch) n.name = t.name.replace(/^Bip01/, "Bip02"); return n; }).filter((t) => obj.getObjectByName(t.name.slice(0, t.name.indexOf("."))))) ).play(); } mixer.update(0.8);
  scene.add(obj); obj.updateMatrixWorld(true);
  const head = obj.getObjectByName(pre + "_Head")!, hp = new THREE.Vector3(); head.getWorldPosition(hp);
  const rot = new THREE.Quaternion(); head.getWorldQuaternion(rot);
  // look at the face from the front (+Z of the model), slightly from the left and above
  const c = new THREE.Vector3(hp.x, hp.y + 0.075, hp.z + 0.01);
  const cam = new THREE.PerspectiveCamera(21, 1, 0.1, 20); cam.position.set(c.x + 0.16, c.y + 0.05, c.z + 1.55); cam.lookAt(c.x, c.y - 0.1, c.z);
  scene.add(new THREE.HemisphereLight("#ffffff", "#9aa7b0", 1.1));
  const key = new THREE.DirectionalLight("#fff1dd", 2.2); key.position.set(1.5, 2.2, 2.5); scene.add(key);
  const fill = new THREE.DirectionalLight("#cfe0ff", 0.8); fill.position.set(-2, 0.8, 1.5); scene.add(fill);
  const rim = new THREE.DirectionalLight("#ffffff", 0.9); rim.position.set(-1, 2, -2); scene.add(rim);
  renderer.render(scene, cam);
  obj.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh && (m.material as THREE.Material).dispose) (m.material as THREE.Material).dispose(); });
  return { head: hp.toArray(), rot: [rot.x, rot.y, rot.z, rot.w] };
};
(window as unknown as Record<string, unknown>).ready = true;
