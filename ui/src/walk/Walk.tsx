import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor, useProgress } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Rain, SkyDome, skyColors, sunAt } from "./Sky";
import type { Quality } from "./quality";
import { EnvMap } from "./gfx/Env";
import { GradeEffect } from "./gfx/Grade";
import { PRESETS, autoQuality, initialQuality, installQualityApi, isManualQuality, subscribeQuality } from "./quality";
import * as THREE from "three";
import type { Group } from "three";
import { Check, KeyRound } from "lucide-react";
import { Kbd, Prompt } from "../game/ui/kit";
import { W, fmt, getJSON, postJSON } from "../api";
import { EV, G, emit, on } from "../game/bus";
import "./walk.css";
import type { J } from "../api";
import { useStore } from "../store";
import { TownScene } from "../townart";
import { first, placeName, town } from "../names";
import { DECISION_COLOR } from "../ui";
import { Humanoid } from "./Humanoid";
import { finaleState } from "./island/finale";
import { Lineup } from "./people/Debug";
import type { Anim } from "./Humanoid";
import { ShowCam, TourCam } from "./Tour";
import type { TourShot } from "./Tour";
import { CasePicker, CaseCard, MysteryButton, SolveForm, SuccessScreen } from "./Mystery";
import { abandonCase, dismissEnd, loadIds, refresh as refreshMystery, solveCase, startCase, useMystery, worthIds, askChips, setGuide } from "../mystery";
import { ICONS, PLACE_LABELS, Scenery, reduced } from "./Scenery";
import { LabelLayer, LabelProjector, L } from "./Labels";
import type { LabelSpec } from "./Labels";
import { WalkChat } from "./Chat";
import { useTalk } from "./talk/useTalk";
import { Overheard } from "./talk/Overheard";
import { sunU } from "./island/windfx";
import { clueNearest, surfaceAt } from "./island/clues";
import { HOOKS, hook, rt } from "./hooks";
import { INSPECT_POSES, inspectDist, inspectState } from "./island/inspect";
import { SPEC_BY_KEY } from "./island/layout";
import { PROJECTOR, SPAWN, DOORS, SPOTS3, clearAlong, standY, edgeFog, layoutPlace, onLand, pastEdge, resolve, route, zoneOf } from "./world";
import type { Spot } from "./world";

/* ---------- shared mutable state (read by HUD at 4 Hz, written per frame) ---------- */
const S = {
  player: { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, moving: false, sp: 0, vx: 0, vz: 0 },
  cam: { yaw: SPAWN.yaw + Math.PI, pitch: 0.22, dist: 7.5, orbitAt: 0, nudged: false },
  paused: false,
  edge: 0,
  snap: false,
  tourOn: false,
  npc: new Map<string, { x: number; z: number; walking: boolean }>(),
  keys: new Set<string>(),
  fps: 60,
  run: 0,
  talk: { id: null as string | null, until: 0 },
  focus: null as null | { x: number; z: number; t0: number; ms: number },
};
rt.walk = S;
hook("__walk", S);
{
  rt.focusOn = (x: number, z: number, ms = 2800) => { S.focus = { x, z, t0: performance.now(), ms }; };
  rt.teleport = (x: number, z: number, yaw?: number) => { const p = S.player; p.x = x; p.z = z; p.vx = 0; p.vz = 0; if (yaw != null) { p.yaw = yaw; S.cam.yaw = yaw + Math.PI; } S.cam.pitch = 0.22; S.snap = true; S.run = 0; };
  // the start spot: in the open on the street, 3 m out from the Motel door (past its veranda), facing the Motel, so the camera sits behind the player in open air (never inside the building)
  const m = DOORS.gym, ms = SPEC_BY_KEY.motel, ry = ms ? ms.ry : 0, OUT = 3.2;
  rt.spawn = ms ? { x: m.x + Math.sin(ry) * OUT, z: m.z + Math.cos(ry) * OUT, yaw: ry + Math.PI } : { x: m.x, z: m.z, yaw: SPAWN.yaw };
  hook("__focusOn", rt.focusOn); hook("__teleport", rt.teleport); hook("__SPAWN", rt.spawn);
}
hook("__G", { G, emit });   // debug hook: write G, then emit("game-state")
/** side cases (the old mysteries) come back in Medium; the code paths stay, switched off */
const SIDE_CASES = false;
/** the loop clock (06:00-24:00) onto the sun clock: dusk about 20:30, dark by 21:30, lamps on */
function sunHourOf(h: number): number { return 9.0 + ((Math.min(h, 18.5) - 6) * (17.3 - 9.0)) / 12; }   // game day 06:00-18:00 -> a bright morning to a warm late afternoon; never night
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);

function daylight(hour: number): number { return sunAt(hour).day; }

/** sun, moon, fill light and a shadow map that follows the player */
function Lighting({ hour, cloud, q }: { hour: number; cloud: number; q: Quality }) {
  const sun = useRef<THREE.DirectionalLight>(null);
  const scene = useThree((st) => st.scene);
  const cam0 = useThree((st) => st.camera);
  useEffect(() => { hook("__scene", scene); hook("__cam", cam0); }, [scene, cam0]);
  const P = PRESETS[q];
  const { hor, s } = useMemo(() => skyColors(hour, cloud), [hour, cloud]);
  const warm = new THREE.Color("#fff1d6").lerp(new THREE.Color("#ff9a52"), s.golden);
  const sunI = THREE.MathUtils.smoothstep(s.elev, -0.04, 0.22) * (3.6 - cloud * 1.6) * (0.75 + s.golden * 0.1);
  const morning = hour < 9 ? THREE.MathUtils.smoothstep(hour, 9, 5.5) : 0;   // low mist at first light
  const fogNear = (q === "low" ? 60 : 140) - morning * 60, fogFar = (q === "low" ? 260 : 1300) - morning * 500;   // soft aerial perspective only: the sea runs to the horizon
  useFrame(() => {
    // near the loop edge the roads fade into thick fog
    const f = scene.fog as THREE.Fog | null;
    if (f) { (S as unknown as { fog: unknown }).fog = [f.near, f.far]; const e = edgeFog(S.player.x, S.player.z), k = e * e * (3 - 2 * e); f.near = fogNear * (1 - k) + 2 * k; f.far = fogFar * (1 - k) + 28 * k; }
    sunU.dir.copy(s.dir); sunU.k.value = Math.min(1, sunI / 3);
    const l = sun.current; if (!l) return;
    // the shadow box follows the player, snapped to shadow texels so edges do not shimmer; low sun keeps its real angle
    const d = s.dir, up = Math.abs(d.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(up, d).normalize(), upv = new THREE.Vector3().crossVectors(d, right).normalize();
    const texel = (2 * P.shadowRange) / Math.max(P.shadowMap, 1), c = new THREE.Vector3(S.player.x, 0, S.player.z);
    const sx = Math.round(c.dot(right) / texel) * texel, sy = Math.round(c.dot(upv) / texel) * texel;
    c.addScaledVector(right, sx - c.dot(right)).addScaledVector(upv, sy - c.dot(upv));
    const dir = new THREE.Vector3(d.x, Math.max(0.1, d.y), d.z).normalize();
    l.target.position.copy(c); l.position.copy(c).addScaledVector(dir, 90); l.target.updateMatrixWorld();
  });
  return (
    <>
      <fog attach="fog" args={[hor, fogNear, fogFar]} />
      <EnvMap hour={hour} cloud={cloud} q={q} />
      <hemisphereLight args={[new THREE.Color("#a8c4ee").lerp(new THREE.Color("#b2c4ec"), s.golden).lerp(new THREE.Color("#4d62b0"), s.night), new THREE.Color("#8fa872").lerp(new THREE.Color("#a08a6a"), s.golden).lerp(new THREE.Color("#35456a"), s.night), (0.3 + s.day * 0.2 + s.golden * 0.2 + s.night * 0.25) * (P.envSize ? 0.85 : 1.2) * (1 + 0.7 * s.day)]} />
      <directionalLight key={q} ref={sun} color={warm} intensity={sunI} castShadow={q !== "low" && sunI > 0.2} shadow-mapSize={[P.shadowMap || 512, P.shadowMap || 512]} shadow-bias={-0.0004} shadow-normalBias={0.06} shadow-radius={q === "high" ? 3 : 2} shadow-camera-left={-P.shadowRange} shadow-camera-right={P.shadowRange} shadow-camera-top={P.shadowRange} shadow-camera-bottom={-P.shadowRange} shadow-camera-near={5} shadow-camera-far={190} />
      {s.night > 0.05 && <directionalLight position={[-25, 55, -30]} color="#7f9cff" intensity={s.night * 1.25} />}
      {s.day > 0.05 && [1, -1].map((k) => <directionalLight key={k} position={[-s.dir.z * 40 * k, 16, s.dir.x * 40 * k]} color="#c2d4f0" intensity={0.5 * s.day * (1 - cloud * 0.4)} />)}   {/* side fills: walls turned edge-on to the sun (east/west at noon) are never left black */}
      {s.day > 0.05 && <directionalLight position={[-s.dir.x * 40, 22, -s.dir.z * 40]} color="#b6cdee" intensity={0.6 * s.day * (1 - s.golden * 0.35) * (1 - cloud * 0.4)} />}   {/* cool sky fill from the shaded side: shadowed walls read blue-grey, never black */}
    </>
  );
}

/** post-processing, dropped step by step when the frame rate is low: bloom, a light time-of-day grade, vignette, ACES, SMAA; AO on high */
function Post({ q, hour, cloud }: { q: Quality; hour: number; cloud: number }) {
  const P = PRESETS[q];
  const grade = useMemo(() => new GradeEffect(), []);
  const bloom = useRef<{ intensity: number; luminanceMaterial: { threshold: number } } | null>(null);
  const { s } = useMemo(() => skyColors(hour, cloud), [hour, cloud]);
  useEffect(() => {
    const warm: [number, number, number] = [1.1, 0.98, 0.82], cool: [number, number, number] = [0.8, 0.92, 1.2], one: [number, number, number] = [1, 1, 1];
    const mix = (a: [number, number, number], b: [number, number, number], t: number) => a.map((v, i) => v + (b[i] - v) * t) as [number, number, number];
    const earlyMorning = hour < 8.5 ? THREE.MathUtils.smoothstep(hour, 8.5, 6) : 0;
    let tint = mix(one, warm, Math.min(1, s.golden * 0.9 + earlyMorning * 0.35));
    tint = mix(tint, cool, s.night * 0.9);
    grade.set(tint, 1.12 + s.golden * 0.08 - s.night * 0.2, 1.1 + s.night * 0.06, 0);
    if (bloom.current) { bloom.current.intensity = 0.22 + s.night * 0.9 + s.golden * 0.25; bloom.current.luminanceMaterial.threshold = 1.0 - s.night * 0.4; }
  }, [grade, s, hour]);
  if (q === "low") return null;
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {P.ssao ? <N8AO aoRadius={1.3} intensity={1.3} distanceFalloff={1.0} quality={q === "high" ? "medium" : "low"} /> : <></>}
      <Bloom ref={bloom as never} intensity={0.5} luminanceThreshold={1} luminanceSmoothing={0.2} mipmapBlur radius={0.75} />
      <primitive object={grade} />
      <Vignette offset={0.3} darkness={0.5} />
      <ToneMapping mode={ToneMappingMode.AGX} />
      {P.smaa ? <SMAA /> : <></>}
    </EffectComposer>
  );
}

/* ---------- player ---------- */
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function Player({ chatOpen, onFrame, onEdge }: { chatOpen: boolean; onFrame: () => void; onEdge: () => void }) {
  const [female, setFemale] = useState(() => G.game?.gender === "female");   // game.gender picks the avatar (male by default)
  useEffect(() => { const rd = () => setFemale(G.game?.gender === "female"); rd(); return on(EV.state, rd); }, []);
  void chatOpen;
  const g = useRef<Group>(null);
  const anim = useRef<Anim>({ walk: 0, speed: 0, talk: false, paused: false });
  const { camera, gl } = useThree();
  const spawned = useRef(false);
  const camDist = useRef(10);
  const boostRef = useRef(0);
  const wasTalk = useRef(false);
  const stepAcc = useRef(0);
  const animSp = useRef(0), gap = useRef(0);   // animation speed from the real displacement; seconds since a movement key was last down
  useEffect(() => {
    const el = gl.domElement;
    let drag = false, lx = 0, ly = 0;
    const down = (e: PointerEvent) => { drag = true; lx = e.clientX; ly = e.clientY; el.setPointerCapture(e.pointerId); };
    const up = () => { drag = false; };
    const move = (e: PointerEvent) => { if (!drag) return; const sens = (window as unknown as { __sens?: number }).__sens ?? 1; S.cam.yaw -= (e.clientX - lx) * 0.006 * sens; S.cam.pitch = Math.max(0.04, Math.min(1.25, S.cam.pitch + (e.clientY - ly) * 0.004 * sens)); S.cam.orbitAt = performance.now(); lx = e.clientX; ly = e.clientY; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); S.cam.dist = Math.max(3, Math.min(18, S.cam.dist + e.deltaY * 0.01)); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointerup", up); el.addEventListener("pointermove", move); el.addEventListener("wheel", wheel, { passive: false });
    return () => { el.removeEventListener("pointerdown", down); el.removeEventListener("pointerup", up); el.removeEventListener("pointermove", move); el.removeEventListener("wheel", wheel); };
  }, [gl]);
  const tgt = useMemo(() => new THREE.Vector3(), []);
  const smooth = useRef(new THREE.Vector3(S.player.x, 1.5, S.player.z));
  const fpsAcc = useRef({ n: 0, t: 0 });
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.2);
    // finale: seated on the boat bench once the island scene says so
    if (finaleState.active) anim.current.pose = finaleState.pose || undefined; else if (anim.current.pose === "sit") anim.current.pose = undefined;
    // fps
    const f = fpsAcc.current; f.n++; f.t += dtRaw;
    if (f.t > 1) { S.fps = Math.round(f.n / f.t); f.n = 0; f.t = 0; }
    if (S.tourOn) { onFrame(); return; }   // the tour camera is in charge
    const k = S.keys, p = S.player, c = S.cam;
    const now = performance.now();
    // camera keys: A/D orbit, W/S tilt
    if (k.has("KeyA")) { c.yaw += dt * 1.8; c.orbitAt = now; }
    if (k.has("KeyD")) { c.yaw -= dt * 1.8; c.orbitAt = now; }
    if (k.has("KeyW")) { c.pitch = Math.max(0.04, c.pitch - dt * 0.9); c.orbitAt = now; }
    if (k.has("KeyS")) { c.pitch = Math.min(1.2, c.pitch + dt * 0.9); c.orbitAt = now; }
    const paused = S.paused || G.status !== "playing" || S.edge > 0;   // paused, on a title/intro/won screen, or fading at the edge
    if (S.snap) { S.snap = false; spawned.current = false; smooth.current.set(p.x, 1.5, p.z); if (g.current) { g.current.userData.y = undefined; g.current.visible = true; } camDist.current = 10; boostRef.current = 0; }
    // camera-relative walking: Up goes away from the camera, Down toward it, Left and Right sideways. The character turns to face where it goes.
    let fwd = 0, sd = 0;
    if (!paused) {
      if (k.has("ArrowUp")) fwd += 1;
      if (k.has("ArrowDown")) fwd -= 1;
      if (k.has("ArrowRight")) sd += 1;
      if (k.has("ArrowLeft")) sd -= 1;
    }
    const any = fwd !== 0 || sd !== 0;
    if (any) { S.run += dt; gap.current = 0; } else { gap.current += dt; if (gap.current > 0.25) S.run = 0; }   // walk, then run after ~1 s and keep running while a key is held (switching keys does not reset it)
    const speed = any ? (S.run > 0.9 ? 7.4 : 2.6) : 0;
    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    let dx = -sy * fwd + cy * sd, dz = -cy * fwd - sy * sd;
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const ease = 1 - Math.exp(-dt * (any ? 8 : 11));
    p.vx += (dx * speed - p.vx) * ease; p.vz += (dz * speed - p.vz) * ease;
    if (!any && Math.hypot(p.vx, p.vz) < 0.08) { p.vx = 0; p.vz = 0; }
    const ctl = finaleState.active && finaleState.ctl;
    if (ctl) { p.vx = 0; p.vz = 0; }
    const sp = Math.hypot(p.vx, p.vz), ox = p.x, oz = p.z;
    if (sp > 0) {
      const total = sp * dt, n = Math.max(1, Math.ceil(total / 0.3));
      for (let i = 0; i < n; i++) {
        const r = resolve(p.x, p.z, p.x + (p.vx * dt) / n, p.z + (p.vz * dt) / n);   // slides along walls instead of sticking
        p.x = r.x; p.z = r.z;
      }
    }
    const real = dt > 0 ? Math.hypot(p.x - ox, p.z - oz) / dt : sp;   // blocked by a wall or the shore: the legs slow down instead of running on the spot
    animSp.current += ((ctl ? finaleState.speed : Math.min(sp, real * 1.15 + 0.05)) - animSp.current) * (1 - Math.exp(-dt * 14));
    // footfalls: one step every ~1.3 m walking, ~2.4 m running
    { const mv = Math.hypot(p.x - ox, p.z - oz); if (mv < 3 && (animSp.current > 0.3 || ctl)) { stepAcc.current += mv; const stride = animSp.current > 3.1 ? 2.4 : 1.3; if (stepAcc.current >= stride) { stepAcc.current = 0; emit("game-step", { surface: surfaceAt(p.x, p.z), run: animSp.current > 3.1 }); } } else if (animSp.current <= 0.3) stepAcc.current = 0.9; }
    if (sp > 0.3 && !ctl) p.yaw += angDiff(p.yaw, Math.atan2(p.vx, p.vz)) * (1 - Math.exp(-dt * 12));
    p.sp = sp; p.moving = sp > 0.3;
    { const tk = S.talk.id != null && S.talk.until > Date.now(); if (tk && !wasTalk.current) anim.current.greet = performance.now(); wasTalk.current = tk; }   // the traveller waves when a chat starts
    anim.current.speed = animSp.current < 0.12 ? 0 : animSp.current; anim.current.paused = S.paused;
    if (!S.edge && pastEdge(p.x, p.z)) { S.edge = 1; onEdge(); }
    if (g.current) { const u = g.current.userData, ty = finaleState.active ? (finaleState.y ?? 0) : standY(p.x, p.z); u.y = u.y === undefined ? ty : u.y + (ty - u.y) * (1 - Math.exp(-dt * 30)); g.current.position.set(p.x, u.y, p.z); g.current.rotation.y = p.yaw; }
    // the camera follows behind the walking direction: while walking away from it, and gently after the keys are released
    if (!paused && !ctl && now - c.orbitAt > 900) {
      if (fwd > 0 && sp > 0.5) c.yaw += angDiff(c.yaw, p.yaw + Math.PI) * (1 - Math.exp(-dt * 0.9));
      else if (!any && now - c.orbitAt > 900) c.yaw += angDiff(c.yaw, p.yaw + Math.PI) * (1 - Math.exp(-dt * 0.7));
      if (!k.has("KeyW") && !k.has("KeyS")) c.pitch += (0.22 - c.pitch) * (1 - Math.exp(-dt * 0.9));
    }
    // camera target follows with a little lag
    smooth.current.lerp(tgt.set(p.x, 1.5, p.z), 1 - Math.exp(-dt * 9));
    tgt.copy(smooth.current);
    // camera: nominal position first; if a building is in the way, lift the camera over it before pulling it in
    const pos = (d: number, pitch: number) => { const cp = Math.cos(pitch), sp2 = Math.sin(pitch); return new THREE.Vector3(tgt.x + Math.sin(c.yaw) * cp * d, tgt.y + sp2 * d + 0.3, tgt.z + Math.cos(c.yaw) * cp * d); };
    let bestBoost = 0, bestD = 0;
    for (const boost of [0, 0.3, 0.6, 0.9]) {
      const pp = Math.min(1.3, c.pitch + boost), full = pos(c.dist, pp);
      const d = Math.max(1.8, c.dist * clearAlong(tgt.x, tgt.y, tgt.z, full.x, full.y, full.z));
      if (d > bestD + 0.4 || boost === 0) { bestD = d; bestBoost = boost; }
      if (bestD >= c.dist - 0.1) break;
    }
    boostRef.current += (bestBoost - boostRef.current) * Math.min(1, dt * 3);
    const wantD = bestD;
    camDist.current += (wantD - camDist.current) * Math.min(1, dt * (wantD < camDist.current ? 14 : 2.5));
    (S as unknown as { camD: unknown }).camD = [camDist.current, wantD, boostRef.current];
    const want = pos(camDist.current, Math.min(1.3, c.pitch + boostRef.current));
    if (!spawned.current) { camera.position.copy(want); camDist.current = wantD; spawned.current = true; }
    // over the shoulder: camera and view point shift to the right, and the view looks a little ahead, so the traveller sits left of centre
    const rxv = Math.cos(c.yaw), rzv = -Math.sin(c.yaw), fxv = -Math.sin(c.yaw), fzv = -Math.cos(c.yaw);
    want.x += rxv * 0.55; want.z += rzv * 0.55;
    const look = new THREE.Vector3(tgt.x + rxv * 1.0 + fxv * 2.2, tgt.y - 0.15, tgt.z + rzv * 1.0 + fzv * 2.2);
    const fc = finaleState.active ? finaleState.camera : null;
    if (fc) { camera.position.set(fc.px, fc.py, fc.pz); camera.lookAt(fc.tx, fc.ty, fc.tz); onFrame(); return; }   // a cutscene shot
    const fo = S.focus;
    if (fo) {   // "Show me": pan to a point and back
      const el = performance.now() - fo.t0, k0 = Math.min(1, el / 700, (fo.ms - el) / 700);
      if (el > fo.ms) S.focus = null;
      else { const f = Math.max(0, k0), e = f * f * (3 - 2 * f), cp = Math.cos(0.5); want.lerp(new THREE.Vector3(fo.x + Math.sin(c.yaw) * cp * 11, 1.5 + Math.sin(0.5) * 11, fo.z + Math.cos(c.yaw) * cp * 11), e); look.lerp(new THREE.Vector3(fo.x, 1.5, fo.z), e); }
    }
    // inspect view: blend (about 0.6 s, eased) from the follow camera to the clue object's straight-on pose, and back out when it ends
    const ins = inspectState, ip = (ins.id && INSPECT_POSES.get(ins.id)) || null;
    if (ip) ins.last = ip;
    ins.k = Math.max(0, Math.min(1, ins.k + (ip ? dt : -dt) / 0.6));
    if (g.current) g.current.visible = !(ins.id && ins.k > 0.35) && !(!ins.id && ins.k > 0.65);   // the traveller is hidden while the camera is close
    { const pc = camera as THREE.PerspectiveCamera, nn = 0.4 - 0.25 * Math.min(1, ins.k * 3); if (Math.abs(pc.near - nn) > 0.004) { pc.near = nn; pc.updateProjectionMatrix(); } }   // a far near plane (0.4) in the follow view keeps roof and ledge faces from z-fighting; 0.15 only while a clue is inspected up close
    if (ins.k > 0 && ins.last) {
      const q = ins.last, cam = camera as THREE.PerspectiveCamera, e = ins.k * ins.k * (3 - 2 * ins.k), d = inspectDist(q, cam.fov, cam.aspect);
      want.lerp(new THREE.Vector3(q.tx + q.dx * d, q.ty + q.dy * d, q.tz + q.dz * d), e); look.lerp(new THREE.Vector3(q.tx, q.ty, q.tz), e);
      camera.position.copy(want); camera.lookAt(look); onFrame(); return;
    }
    camera.position.lerp(want, 1 - Math.exp(-dt * (S.focus ? 5 : 12)));
    camera.lookAt(look);
    onFrame();
  });
  return (
    <group ref={g}>
      <Humanoid id={female ? "traveller-you-f" : "traveller-you"} role="traveller" kind="player" anim={anim} />
    </group>
  );
}

/* ---------- NPCs ---------- */
interface NpcUi { live?: J; low?: boolean }
function Npc({ n, target, ui }: { n: J; target: Spot; ui: NpcUi }) {
  const g = useRef<Group>(null), ring = useRef<THREE.Mesh>(null), dots = useRef<Group>(null);
  const anim = useRef<Anim>({ walk: 0, speed: 0, talk: false, paused: false, fade: 1 });
  const ph = useMemo(() => (n.id as string).split("").reduce((a: number, c: string) => a + c.charCodeAt(0), 0), [n.id]);
  // x,z,yaw: pose; v: damped walking speed; path: waypoints; tx,tz: the target the path leads to; want: the latest target from the town; vanish: >0 while fading out for a long relocation
  const st = useRef<{ x: number; z: number; yaw: number; v: number; path: { x: number; z: number }[]; tx: number; tz: number; init: boolean; want: { x: number; z: number }; vanish: number }>({ x: target.x, z: target.z, yaw: 0, v: 0, path: [], tx: target.x, tz: target.z, init: false, want: { x: target.x, z: target.z }, vanish: 0 });
  const wasHolding = useRef(false);
  const face = useRef({ x: target.fx, z: target.fz }); face.current = { x: target.fx, z: target.fz };
  useEffect(() => {
    const s = st.current;
    if (!s.init) { s.init = true; s.x = target.x; s.z = target.z; s.tx = target.x; s.tz = target.z; s.yaw = Math.atan2(target.fx - target.x, target.fz - target.z); return; }
    s.want = { x: target.x, z: target.z };   // queued: the frame loop starts walking unless this NPC is being talked to
  }, [target.x, target.z]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1), s = st.current, A = anim.current;
    if (g.current) g.current.visible = !(inspectState.id && inspectState.k > 0.35) && !(!inspectState.id && inspectState.k > 0.65);   // inspect view: nobody stands in front of the object
    if (S.paused) { A.speed = 0; A.paused = true; return; }
    A.paused = false;
    const holding = S.talk.id === n.id && S.talk.until > Date.now();
    if (holding && !wasHolding.current) A.greet = performance.now();   // wave when a chat starts
    wasHolding.current = holding;
    // ---- a new target from the town: small shifts (crowd re-spacing) are ignored, long trips are walked, very long ones fade out and in ----
    if (!holding && s.vanish === 0 && Math.hypot(s.want.x - s.tx, s.want.z - s.tz) > 0.8) {
      const far = Math.hypot(s.want.x - s.x, s.want.z - s.z) > 40;
      if (far) {
        const seen = Math.min(Math.hypot(S.player.x - s.x, S.player.z - s.z), Math.hypot(S.player.x - s.want.x, S.player.z - s.want.z)) < 60;
        if (seen) { s.vanish = 1; s.tx = s.want.x; s.tz = s.want.z; }
        else { s.x = s.want.x; s.z = s.want.z; s.tx = s.want.x; s.tz = s.want.z; s.path = []; s.v = 0; }
      } else { s.tx = s.want.x; s.tz = s.want.z; s.path = route({ x: s.x, z: s.z }, s.want); }
    }
    if (s.vanish > 0) {   // fade out where it stands, reappear at the target, fade in
      s.vanish -= dt / 0.5; s.v = 0; A.fade = Math.max(0, s.vanish);
      if (s.vanish <= 0) { s.vanish = -1; s.x = s.tx; s.z = s.tz; s.path = []; }
    } else if (s.vanish < 0) { A.fade = Math.min(1, (A.fade ?? 0) + dt / 0.5); if (A.fade >= 1) s.vanish = 0; }
    let wantYaw: number | null = null, tv = 0, rate = 2.5, k = 3;
    if (holding) {
      s.v = 0; s.path = [];
      wantYaw = Math.atan2(S.player.x - s.x, S.player.z - s.z) + (reduced ? 0 : Math.sin(clock.elapsedTime * 1.1 + ph) * 0.05);
    } else if (s.path.length && s.vanish === 0) {
      const w = s.path[0], dx = w.x - s.x, dz = w.z - s.z, d = Math.hypot(dx, dz), last = s.path.length === 1;
      tv = last ? Math.max(0.45, Math.min(1.7, d * 1.6)) : 1.7;   // ease out into the last waypoint
      s.v += (tv - s.v) * (1 - Math.exp(-dt * 5));
      const step = s.v * dt;
      if (d <= Math.max(step, 0.03)) { s.x = w.x; s.z = w.z; s.path.shift(); if (!s.path.length) s.v = 0; }
      else { s.x += (dx / d) * step; s.z += (dz / d) * step; wantYaw = Math.atan2(dx, dz); }
      rate = 6; k = 9;
    } else {
      s.v = 0;
      const dx = S.player.x - s.x, dz = S.player.z - s.z;
      if (Math.hypot(dx, dz) < 5) { const ty = Math.atan2(dx, dz); if (Math.abs(angDiff(s.yaw, ty)) > 0.12) wantYaw = ty; }   // dead band: no fidgeting while the player stands near
      else wantYaw = Math.atan2(face.current.x - s.x, face.current.z - s.z) + (reduced ? 0 : Math.sin(clock.elapsedTime * 0.35 + ph) * 0.15);
    }
    if (wantYaw != null) { const a = angDiff(s.yaw, wantYaw), da = a * (1 - Math.exp(-dt * k)), mx = rate * dt; s.yaw += Math.max(-mx, Math.min(mx, da)); }
    const walking = s.v > 0.1;
    A.speed = walking ? s.v : 0; A.talk = holding;
    if (g.current) { const u = g.current.userData, ty = standY(s.x, s.z); u.y = u.y === undefined ? ty : u.y + (ty - u.y) * (1 - Math.exp(-dt * 30)); g.current.position.set(s.x, u.y, s.z); g.current.rotation.y = s.yaw; }
    S.npc.set(n.id, { x: s.x, z: s.z, walking });
    L.npc.set(n.id, { x: s.x, z: s.z });
    if (ring.current && !reduced) { const kk = 1 + Math.sin(clock.elapsedTime * 4) * 0.08; ring.current.scale.set(kk, kk, 1); }
    if (dots.current && !reduced) dots.current.children.forEach((m, i) => { m.position.y = Math.sin(clock.elapsedTime * 6 + i * 0.8) * 0.08; });
  });
  useEffect(() => () => { S.npc.delete(n.id); L.npc.delete(n.id); }, [n.id]);
  const rgb = ui.live ? ({ think: "#e58f00", chatter: "#1f7dcf", story: "#009e84", director: "#7128a5" } as Record<string, string>)[ui.live.decision as string] ?? "#1f7dcf" : "#1f7dcf";
  return (
    <group ref={g}>
      <Humanoid id={n.id} role={n.role} kind={n.tier === 0 ? "director" : "npc"} anim={anim} />
      {ui.live && <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}><ringGeometry args={[0.6, 0.78, 28]} /><meshBasicMaterial color={rgb} transparent opacity={0.9} /></mesh>}
      {ui.live && <group ref={dots} position={[0, 2.35, 0]}>{[-0.2, 0, 0.2].map((x, i) => <mesh key={i} position={[x, 0, 0]}><sphereGeometry args={[0.07, 8, 6]} /><meshBasicMaterial color={rgb} /></mesh>)}</group>}
    </group>
  );
}

/** low preset: swap PBR materials for cheap Lambert ones and drop tone mapping; restored when quality goes back up */
function LowMaterials({ low }: { low: boolean }) {
  const { scene, gl, camera } = useThree();
  const cache = useRef(new Map<string, THREE.Material>());
  useEffect(() => {
    camera.far = low ? 200 : 1600; camera.updateProjectionMatrix();
    gl.toneMapping = low ? THREE.NoToneMapping : THREE.AgXToneMapping;
    const apply = () => scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material) || m.userData.noLow) return;
      const cur = m.material as THREE.Material & { isMeshStandardMaterial?: boolean };
      if (low && cur.isMeshStandardMaterial) {
        const st = cur as THREE.MeshStandardMaterial;
        let l = cache.current.get(st.uuid);
        if (!l) { l = new THREE.MeshLambertMaterial({ color: st.color, map: st.map, emissive: st.emissive, emissiveMap: st.emissiveMap, emissiveIntensity: st.emissiveIntensity, vertexColors: st.vertexColors, transparent: st.transparent, opacity: st.opacity, side: st.side }); l.userData.orig = st; cache.current.set(st.uuid, l); }
        m.material = l;
      } else if (!low && (cur as THREE.MeshLambertMaterial).isMeshLambertMaterial && cur.userData.orig) m.material = cur.userData.orig as THREE.Material;
    });
    apply();
    if (!low) return;
    const t = setInterval(apply, 1500);
    return () => clearInterval(t);
  }, [low, scene, gl]);
  return null;
}

/** the world inside the Suspense boundary is on screen: mounts only after every model in it has loaded and React has committed it */
const worldReady = { v: false, subs: new Set<() => void>() };
function WorldReady() {
  useEffect(() => { worldReady.v = true; worldReady.subs.forEach((f) => f()); }, []);
  return null;
}
function Loading() {
  const { active, progress, item, loaded } = useProgress();
  const [gone, setGone] = useState(false);
  const [ready, setReady] = useState(worldReady.v);
  useEffect(() => { const f = () => setReady(true); worldReady.subs.add(f); if (worldReady.v) f(); return () => { worldReady.subs.delete(f); }; }, []);
  const [sizes, setSizes] = useState<Record<string, number> | null>(null);
  const seen = useRef(new Set<string>());
  const [bytes, setBytes] = useState(0);
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}assets/manifest.json`).then((r) => r.json()).then(setSizes).catch(() => {}); }, []);
  useEffect(() => {
    if (!sizes || !item) return;
    const key = Object.keys(sizes).find((k) => item.endsWith(k));
    if (key && !seen.current.has(key)) { seen.current.add(key); setBytes((b) => b + sizes[key]); }
  }, [item, loaded, sizes]);
  // hide only when the loader is idle AND the island is really on screen (the loader can report 100% between batches, before React shows the world)
  useEffect(() => { if (ready && !active && progress >= 100) { const t = setTimeout(() => setGone(true), 500); return () => clearTimeout(t); } }, [ready, active, progress]);
  if (gone) return null;
  const total = sizes ? Object.values(sizes).reduce((a, b) => a + b, 0) : 0;
  const mb = (n: number) => (n / 1048576).toFixed(1);
  const done = total ? Math.min(bytes, total) : 0;
  const pct = Math.min(ready ? 100 : 99, total ? Math.round((done / total) * 100) : Math.round(progress));
  return (
    <div className="w3-loading" role="status">
      <div>
        <h2>Sailing to {town.name}</h2>
        <p className="muted">{total ? `Loading the island… ${mb(done)} / ${mb(total)} MB (${pct}%)` : `Loading the island… ${pct}%`}</p>
        <div className="bar"><i style={{ width: `${pct}%` }} /></div>
        <p className="muted small">The island and its people are downloaded once, then kept by your browser.</p>
      </div>
    </div>
  );
}

/** picks a quality preset from the measured frame rate: starts medium, drops AO/shadows/bloom when slow */
function AutoQuality({ q }: { q: Quality }) {
  const t = useRef({ n: 0, acc: 0, done: 0 });
  const curQ = useRef(q); curQ.current = q;
  const gl0 = useThree((st) => st.gl);
  useEffect(() => { gl0.info.autoReset = false; return () => { gl0.info.autoReset = true; }; }, [gl0]);
  useFrame(({ gl }) => { gl.info.reset(); }, -100);   // count the whole frame (shadow, scene, post passes)
  useEffect(() => { hook("__gfx", () => { const i = gl0.info; return { calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries, quality: curQ.current }; }); }, [gl0]);
  useFrame(({ gl }, dt) => {
    (S as unknown as { info: unknown }).info = { calls: gl.info.render.calls, tris: gl.info.render.triangles };
    const a = t.current; a.n++; a.acc += dt;
    if (a.acc > 4) {
      const fps = a.n / a.acc; a.n = 0; a.acc = 0; a.done++;
      if (isManualQuality()) return;
      if (fps < 27) autoQuality(curQ.current === "high" ? "medium" : "low");
      else if (fps > 58 && a.done < 4) autoQuality(curQ.current === "low" ? "medium" : "high");
    }
  });
  return null;
}

/* ---------- main ---------- */
/** id of the last inbox row seen; kept while the page lives, so a remounted view does not greet twice */
let inboxAt: number | null = null;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const DEFAULT_Q = ["What's new in town?", "What do you do here?", "What can I buy here?"];
const PLACE_Q: Record<string, string[]> = { bakery: ["How much is a loaf?", "What's fresh today?", "What's new in town?"], inn: ["How much is a room?", "What's on the menu?", "Any rumours?"], harbour: ["What's the catch today?", "When does the next boat leave?", "What's new in town?"] };

export default function Walk() {
  const hasGl = useMemo(() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } }, []);
  if (!hasGl) return <div className="walk walk-note">This browser cannot run WebGL, so the 3D walk is unavailable. The Town tab shows the same town in 2D.</div>;
  return <WalkInner />;
}

function WalkInner() {
  const { role, world, npcs, overview, events, seenAt, now, kpi, reqs, routerConfig } = useStore();
  const [, setTick] = useState(0);
  const [ui, setUi] = useState<{ near: J[]; tags: Set<string>; focus: string | null; bubbles: Map<string, string>; proj: boolean; clue: { id: string; title: string } | null }>({ near: [], tags: new Set(), focus: null, bubbles: new Map(), proj: false, clue: null });
  const [chatId, setChatId] = useState<string | null>(null);
  const [talkBubble, setTalkBubble] = useState<{ id: string; text: string } | null>(null);
  const [fade, setFade] = useState(0);
  const [gTick, setGTick] = useState(0);
  const [tour, setTour] = useState(false);
  const [tourShot, setTourShot] = useState<{ i: number; shot: TourShot } | null>(null);
  const ms = useMystery();
  const [mOpen, setMOpen] = useState(false);
  const [solving, setSolving] = useState(false);
  useEffect(() => { if (SIDE_CASES) { void refreshMystery(); void loadIds(); } }, []);
  useEffect(() => { if (!SIDE_CASES || !mOpen) return; const t = setInterval(() => { void refreshMystery(); }, 5000); return () => clearInterval(t); }, [mOpen]);
  useEffect(() => { if (SIDE_CASES && ms.data?.active && !mOpen && !ms.ended) { const t = setInterval(() => { void refreshMystery(); }, 15000); return () => clearInterval(t); } }, [ms.data?.active, mOpen, ms.ended]);
  const [youSay, setYouSay] = useState<{ text: string; until: number } | null>(null);
  const [thought, setThought] = useState<string | null>(null);
  const [q, setQ] = useState<Quality>(initialQuality);
  useEffect(() => { installQualityApi(); return subscribeQuality(setQ); }, []);
  const [zone, setZone] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [mind, setMind] = useState<Record<string, string>>({});
  const [keepers, setKeepers] = useState<Map<string, J>>(new Map());
  const [greet, setGreet] = useState<Record<string, { text: string; at: number }>>({});
  const focusIdx = useRef(0);
  const nearSent = useRef(new Map<string, number>());
  const dbg = useMemo(() => new URLSearchParams(HOOKS ? location.search : ""), []);   // ?at= ?hour= ?lineup= ... are debug hooks too
  const hour = dbg.get("hour") ? Number(dbg.get("hour")) : G.hour != null ? sunHourOf(G.hour) : world.data?.hour ?? 12;
  useMemo(() => { const at = dbg.get("at"); if (at) { const [x, z] = at.split(",").map(Number); S.player.x = x; S.player.z = z; } const yw = dbg.get("yaw"); if (yw) { S.cam.yaw = Number(yw); S.player.yaw = Number(yw) + Math.PI; } const pt = dbg.get("pitch"); if (pt) S.cam.pitch = Number(pt); const dist = dbg.get("dist"); if (dist) S.cam.dist = Number(dist); return 0; }, [dbg]);
  const night = Math.round((1 - daylight(hour)) * 10) / 10;
  void gTick;
  const qHour = Math.round(hour * 4) / 4;

  const nmap = useMemo(() => new Map((npcs.data ?? []).map((x) => [x.id, x])), [npcs.data]);
  const active = useMemo(() => (npcs.data ?? []).filter((n) => n.active && n.place), [npcs.data]);
  // ambient talk (G): scene bubbles, "Overheard", and the NPC who walks up to the player (client-side only, the shared town is unchanged)
  const talk = useTalk({
    player: () => S.player, npcPos: () => S.npc, paused: () => S.paused, chatId, nameOf: (id) => String(nmap.get(id)?.name ?? id), events, seenAt,
    onApproach: (name) => { emit(EV.tip, { id: "approach" }); setToast(`${first(name)} walks up to you. Press Space to answer`); setTimeout(() => setToast(null), 7000); },
  });
  const held = useRef(new Map<string, { place: string; sp: Spot }>());
  const targets = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const n of active) (by.get(n.place) ?? by.set(n.place, []).get(n.place)!).push(n.id);
    const t = new Map<string, Spot>();
    // people already standing at a place keep their spot when someone arrives or leaves (the whole crowd must not reshuffle)
    const prev = held.current, next = new Map<string, { place: string; sp: Spot }>();
    for (const [pid, ids] of by) {
      const lay = layoutPlace(pid, ids), kept = ids.filter((id) => prev.get(id)?.place === pid);
      for (const id of ids) {
        let sp = lay.get(id)!;
        if (kept.includes(id)) sp = prev.get(id)!.sp;
        else if (kept.some((k) => Math.hypot(prev.get(k)!.sp.x - sp.x, prev.get(k)!.sp.z - sp.z) < 1.1)) sp = { ...sp, x: sp.x + 1.3 };   // do not stack on someone who stayed
        t.set(id, sp); next.set(id, { place: pid, sp });
      }
    }
    held.current = next;
    if (talk.spot && t.has(talk.spot.id)) t.set(talk.spot.id, { x: talk.spot.x, z: talk.spot.z, fx: talk.spot.fx, fz: talk.spot.fz });
    return t;
  }, [active, talk.spot?.id, talk.spot?.x, talk.spot?.z]); // eslint-disable-line react-hooks/exhaustive-deps

  // keepers (404 tolerated)
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const d = await getJSON<J>(`${W}/api/keepers`);
        const arr: J[] = Array.isArray(d) ? d : Array.isArray(d?.keepers) ? d.keepers : Object.entries(d ?? {}).map(([place, v]) => ({ place, ...(typeof v === "object" ? (v as J) : { npc: v }) }));
        const m = new Map<string, J>();
        for (const k of arr) { const id = k.npc ?? k.id ?? k.npc_id; if (id) m.set(String(id), k); }
        if (!stop) setKeepers(m);
      } catch { /* not available yet */ }
    };
    load();
    const t = setInterval(load, 60000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  // inbox greetings: one poll loop for the life of the view (the villager list refreshes every few seconds and must not restart it)
  const nmapRef = useRef(nmap); nmapRef.current = nmap;
  useEffect(() => {
    let stop = false, timer: number | undefined;
    const poll = async () => {
      try {
        const d = await getJSON<J>(`${W}/api/player/inbox${inboxAt == null ? "" : `?since=${inboxAt}`}`);
        const items: J[] = Array.isArray(d) ? d : d?.items ?? [];
        if (stop) return;   // not shown: leave the read position where it was
        const old = inboxAt == null;   // the first read only finds where the inbox ends: nothing old is replayed
        for (const it of items) {
          inboxAt = Math.max(inboxAt ?? 0, it.id ?? 0);
          if (old || !it.npc) continue;
          setGreet((g) => ({ ...g, [it.npc]: { text: String(it.text ?? ""), at: Date.now() } }));
          setToast(`${first(nmapRef.current.get(it.npc)?.name ?? it.npc)} says hello. Press E near them to reply`);
          setTimeout(() => setToast(null), 7000);
        }
        inboxAt ??= 0;
      } catch { /* inbox not available yet */ }
      if (!stop) timer = window.setTimeout(poll, 3000);
    };
    void poll();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  // report the player's position about once a second
  useEffect(() => {
    let lastZone: string | null | undefined, lastSent = 0, fails = 0;
    const t = setInterval(() => {
      const p = S.player, z = zoneOf(p.x, p.z);
      setZone((o) => (o === z ? o : z));
      const nowMs = Date.now();
      if ((p.moving || z !== lastZone) && nowMs - lastSent > (fails > 3 ? 10000 : 900)) {
        lastSent = nowMs; lastZone = z;
        postJSON(`${W}/api/player/move`, { place: z, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }).then(() => { fails = 0; }).catch(() => { fails++; });
      }
    }, 500);
    return () => clearInterval(t);
  }, []);

  // 4 Hz: who is near, tags, bubbles
  const recompute = useCallback(() => {
    const p = S.player;
    const near: J[] = [];
    for (const n of active) { const q = S.npc.get(n.id); if (!q) continue; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < 15) near.push({ ...n, d }); }
    near.sort((a, b) => a.d - b.d);
    const nowT = Date.now();
    for (const n of near) if (n.d < 8 && nowT - (nearSent.current.get(n.id) ?? 0) > 60000) { nearSent.current.set(n.id, nowT); postJSON(`${W}/api/player/near`, { npc: n.id }).catch(() => {}); }
    const talkable = near.filter((n) => n.d < 4.2);
    const tags = new Set(near.filter((n) => n.d < 6).slice(0, 4).map((n) => n.id));
    const focus = talkable.length ? talkable[focusIdx.current % talkable.length].id : null;
    const bubbles = new Map<string, string>();
    const nearIds = new Set(near.map((n) => n.id));
    const nowMs = Date.now();
    for (let i = events.length - 1; i >= 0 && bubbles.size < 3; i--) {
      const e = events[i];
      if (e.kind !== "say" || !nearIds.has(e.npc) || bubbles.has(e.npc) || (e.target === "player" && !e.mine)) continue;
      const seen = seenAt.get(e.id);
      if (seen && nowMs - seen < 11000) bubbles.set(e.npc, clip(String(e.text), 110));
    }
    for (const [id, g] of Object.entries(greet)) if (nowMs - g.at < 10000 && nearIds.has(id)) bubbles.set(id, clip(g.text, 110));
    if (talkBubble) bubbles.set(talkBubble.id, clip(talkBubble.text, 160));
    const proj = G.status === "playing" && !S.paused && Math.hypot(p.x - PROJECTOR.useX, p.z - PROJECTOR.useZ) < PROJECTOR.reach;
    const cl = G.status === "playing" && !S.paused && !finaleState.active ? clueNearest(p.x, p.z) : null;
    const clue = cl && !proj && !chatId && cl.d < (talkable[0]?.d ?? 99) ? { id: cl.id, title: cl.title } : null;
    setUi({ near, tags, focus, bubbles, proj, clue });
  }, [active, events, seenAt, greet, talkBubble, chatId]);
  useEffect(() => { const t = setInterval(recompute, 250); return () => clearInterval(t); }, [recompute]);

  // the target person's current thought or action, as one small line
  const targetId = chatId ?? ui.focus;
  useEffect(() => {
    if (!targetId || role !== "owner") { setThought(null); return; }   // the server refuses /mind to players
    let stop = false;
    const load = async () => {
      try {
        const d = await getJSON<J>(`${W}/api/npc/${targetId}/mind?limit=8`);
        const it: J[] = (d.items ?? []).slice().reverse();
        const pick = it.find((x) => x.kind === "think" || x.kind === "speak") ?? it.find((x) => x.kind === "act") ?? it[0];
        if (!stop) setThought(pick ? (pick.kind === "act" ? `Using ${String(pick.tool ?? "a tool").replace(/_/g, " ")}${pick.args?.text ? `: "${clip(String(pick.args.text), 70)}"` : ""}` : clip(String(pick.text ?? "").replace(/\s+/g, " "), 130)) : null);
      } catch { /* ignore */ }
    };
    load();
    const t = setInterval(load, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [targetId, role]);

  // game shell events: pause freezes the player and the NPC animation; state changes (clock, status, keys) re-render the lighting and markers
  useEffect(() => {
    let sig = "";
    const read = () => {
      const s2 = `${G.status}|${G.paused}|${G.hour == null ? "" : Math.round(G.hour * 4)}|${(G.game?.keys ?? []).map((k: J) => k.status).join(",")}`;
      if (S.paused !== G.paused) { S.paused = G.paused; S.keys.clear(); }
      if (s2 !== sig) { sig = s2; setGTick((t) => t + 1); if (G.status === "title" || G.status === "intro" || G.status === "won") setChatId(null); }
    };
    read();
    const off = [on(EV.pause, (d) => { S.paused = !!d.paused; S.keys.clear(); setGTick((t) => t + 1); }), on(EV.state, read)];
    return () => { off.forEach((f) => f()); S.paused = false; };
  }, []);
  // the loop edge: fade out, back to the welcome sign facing into town, fade in
  const onEdge = useCallback(() => {
    setChatId(null); S.keys.clear(); setFade(1);
    setTimeout(() => { const p = S.player; p.x = SPAWN.x; p.z = SPAWN.z; p.yaw = SPAWN.yaw; p.vx = 0; p.vz = 0; S.cam.yaw = SPAWN.yaw + Math.PI; S.cam.pitch = 0.22; S.snap = true; emit(EV.edge); }, 700);
    setTimeout(() => setFade(0), 1000);
    setTimeout(() => { S.edge = 0; }, 1500);
  }, []);

  // talking: freeze the NPC, face each other, tell the backend
  useEffect(() => {
    if (!chatId) return;
    S.talk.id = chatId; S.talk.until = Infinity;
    S.keys.clear();
    const q = S.npc.get(chatId);
    if (q) S.player.yaw = Math.atan2(q.x - S.player.x, q.z - S.player.z);
    const say = (npc: string | null) => postJSON(`${W}/api/player/talk`, { npc }).catch(() => {});
    say(chatId);
    const t = setInterval(() => say(chatId), 30000);
    const bye = () => { try { navigator.sendBeacon(`${W}/api/player/talk`, new Blob([JSON.stringify({ npc: null })], { type: "application/json" })); } catch { /* ignore */ } };
    window.addEventListener("pagehide", bye);
    return () => { clearInterval(t); window.removeEventListener("pagehide", bye); S.talk.until = Date.now() + 5000; say(null); };
  }, [chatId]);

  // keyboard controller: a global key-state map by e.code (capture phase, so tabs and buttons never see the keys),
  // movement is integrated per frame in Player, so nothing depends on key-repeat events.
  const chatNpc = chatId ? nmap.get(chatId) : null;
  const talkable = useMemo(() => ui.near.filter((n) => n.d < 6), [ui.near]);
  const keyState = useRef({ talkable, focus: ui.focus, chatId, recompute, proj: ui.proj });
  keyState.current = { talkable, focus: ui.focus, chatId, recompute, proj: ui.proj };
  useEffect(() => {
    const NAV = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyE", "KeyQ"]);
    const focusInput = () => setTimeout(() => document.querySelector<HTMLInputElement>(".g-chat input")?.focus(), 80);
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) { if (e.code === "Escape") { const el = e.target as HTMLElement; setTimeout(() => el.blur(), 0); } return; }   // typing: keys go to the input only; Esc releases focus (the shell ignores that Esc, it opens the menu otherwise)
      if (e.ctrlKey || e.metaKey || e.altKey || !NAV.has(e.code)) return;
      e.preventDefault(); e.stopPropagation();
      const ks = keyState.current;
      if (e.repeat) return;
      if (S.paused || G.status !== "playing" || S.edge || finaleState.active) return;
      if (e.code === "KeyE" || e.code === "Space") {   // a clue board closer than the nearest person wins
        const c = clueNearest(S.player.x, S.player.z);
        if (c && !ks.chatId) { let dn = 1e9; for (const n of ks.talkable) { const q = S.npc.get(n.id); if (q) dn = Math.min(dn, Math.hypot(q.x - S.player.x, q.z - S.player.z)); } if (c.d < dn && !(ks.proj)) { emit("game-clue", { id: c.id }); return; } }
      }
      if (e.code === "Space") {
        if (ks.proj && !ks.chatId) { emit(EV.projector); return; }   // near the projector Space uses it instead of talking
        const t = ks.chatId ?? ks.focus ?? ks.talkable[0]?.id;
        if (!t) { setToast("Nobody close enough. Walk up to someone."); setTimeout(() => setToast(null), 2500); return; }
        setChatId(t); focusInput(); return;
      }
      if (e.code === "KeyE" && ks.proj && !ks.chatId) { emit(EV.projector); return; }   // E starts the boat when standing at it
      if (e.code === "KeyE") {
        const list = ks.talkable; if (!list.length) return;
        const cur = ks.chatId ?? ks.focus;
        const next = list[(list.findIndex((n) => n.id === cur) + 1) % list.length];
        focusIdx.current = list.indexOf(next);
        if (ks.chatId) { setChatId(next.id); focusInput(); } else ks.recompute();
        return;
      }
      if (e.code === "KeyQ") { setChatId(null); return; }
      S.keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => { if (isTyping(e.target) || !NAV.has(e.code)) return; e.preventDefault(); S.keys.delete(e.code); };
    const clear = () => S.keys.clear();
    const vis = () => { if (document.hidden) S.keys.clear(); };
    const click = (e: MouseEvent) => { const ae = document.activeElement; if (ae instanceof HTMLInputElement && ae.closest(".g-chat") && !(e.target as HTMLElement).closest(".g-chat")) ae.blur(); };
    window.addEventListener("keydown", down, true); window.addEventListener("keyup", up, true); window.addEventListener("blur", clear); document.addEventListener("visibilitychange", vis); window.addEventListener("pointerdown", click);
    (document.activeElement as HTMLElement | null)?.blur?.();       // the tab trigger that was clicked must not keep keyboard focus
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); window.removeEventListener("blur", clear); document.removeEventListener("visibilitychange", vis); window.removeEventListener("pointerdown", click); S.keys.clear(); };
  }, []);
  // leaving the chat NPC's range closes the chat
  useEffect(() => { if (chatId && !ui.near.some((n) => n.id === chatId && n.d < 14)) setChatId(null); }, [ui.near, chatId]);

  const onStream = useCallback((id: string, text: string | null) => setTalkBubble(text ? { id, text } : null), []);
  const onSay = useCallback((text: string) => setYouSay({ text, until: Date.now() + 7000 }), []);
  useEffect(() => { if (!youSay) return; const t = setTimeout(() => setYouSay(null), Math.max(0, youSay.until - Date.now())); return () => clearTimeout(t); }, [youSay]);
  // ---- booth tour: starts after 60 s without input or from the button; any key or click exits
  const mOpenRef = useRef(false); mOpenRef.current = mOpen && (ms.data?.active === true) && solving;
  const tourData = useRef<J>({});
  tourData.current = { active, nmap, events, reqs, routerConfig: routerConfig.data, overview, world: world.data, kpi, seenAt };
  const startTour = useCallback(() => { if (S.paused) return; setChatId(null); S.keys.clear(); S.tourOn = true; setTour(true); }, []);
  const stopTour = useCallback(() => { S.tourOn = false; setTour(false); setTourShot(null); }, []);
  const getPlan = useCallback((): TourShot[] => {
    const d = tourData.current;
    const counts = new Map<string, number>();
    for (const n of d.active ?? []) counts.set(n.place, (counts.get(n.place) ?? 0) + 1);
    const top = [...counts.entries()].filter(([pl]) => SPOTS3[pl]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([pl]) => pl);
    const shots: TourShot[] = [{ kind: "fly", dur: 14, a: [-52, 5.4, -1.8], b: [-14, 5.4, -1.8], look: [-36, 2, 0], lookB: [8, 2, 0] }];
    for (const pl of top) { const sp = SPOTS3[pl]; const cz = sp.cz >= 0 ? sp.cz - 6.5 : sp.cz + 6.5; shots.push({ kind: "place", dur: 7, place: pl, a: [sp.cx - 6.5, 3.4, cz], b: [sp.cx - 3.5, 3.2, cz], look: [sp.cx, 1.6, sp.cz] }); }
    let talker: string | undefined;
    for (let i = (d.events ?? []).length - 1; i >= 0 && !talker; i--) { const e = d.events[i]; const seen = d.seenAt?.get(e.id); if (e.kind === "say" && e.npc && S.npc.has(e.npc) && seen && Date.now() - seen < 25000) talker = e.npc; }
    if (!talker) talker = Object.keys(d.overview?.live?.agents ?? {}).find((id) => S.npc.has(id)) ?? [...S.npc.keys()][0];
    shots.push({ kind: "follow", dur: 12, npc: talker, a: [0, 2.3, 0], b: [0, 2.3, 0], look: [0, 1.5, 0] });
    shots.push({ kind: "fly", dur: 13, a: [34, 9, 7], b: [-26, 9, 7], look: [20, 2, 0], lookB: [-40, 2, 0] });
    return shots;
  }, []);
  const [cap, setCap] = useState<{ head: string; line: string } | null>(null);
  useEffect(() => {
    if (!tour || !tourShot) { setCap(null); return; }
    const make = () => {
      const d = tourData.current, sh = tourShot.shot, ov = d.overview ?? {}, w = d.world ?? {};
      const cutoff = Date.now() / 1000 - 60, calls = (d.reqs ?? []).filter((r: J) => r.ts >= cutoff).length;
      const rate = ov.router?.decisions_per_s ? Object.values<number>(ov.router.decisions_per_s).reduce((a, b) => a + b, 0) * 60 : 0;
      const perMin = calls > 40 ? calls : Math.round(rate);
      const capTps = ov.serving?.capacity?.output_tps, load = ov.serving?.load_pct;
      const stats = `${fmt(ov.serving?.busy_output_tps, 0)} tok/s output while generating · ${capTps ? `load ${fmt(ov.serving?.output_tps, 0)} / ${fmt(capTps, 0)} tok/s (${fmt(load, load != null && load < 10 ? 1 : 0)}%)` : ""} · ${fmt(d.kpi?.decodeMed, 0)} tok/s per NPC (1/TPOT) · TTFT p95 ${fmt(d.kpi?.ttftP95, 2)} s · GPU use ${fmt(ov.gpu?.busy_pct, 0)}%`;
      let head = "", line = stats;
      if (sh.kind === "fly" && tourShot.i === 0) head = `${w.n_active ?? 16} AI agents are living here right now`;
      else if (sh.kind === "fly") { head = `About ${perMin} model calls a minute on one AMD MI300X`; }
      else if (sh.kind === "place" && sh.place) {
        const here = (d.active ?? []).filter((n: J) => n.place === sh.place);
        head = `${placeName(sh.place)}: ${here.length} ${here.length === 1 ? "person" : "people"} right now`;
        for (let i = (d.events ?? []).length - 1; i >= 0; i--) { const e = d.events[i]; if (e.kind === "say" && here.some((n: J) => n.id === e.npc)) { line = `${first(d.nmap?.get(e.npc)?.name ?? e.npc)}: “${clip(String(e.text), 110)}”`; break; } }
      } else if (sh.kind === "follow" && sh.npc) {
        const n = d.nmap?.get(sh.npc), nm = first(n?.name ?? sh.npc);
        const r = [...(d.reqs ?? [])].reverse().find((x: J) => x.agent === sh.npc);
        const dec = r?.decision as string | undefined;
        const think = (d.routerConfig?.recipes?.[0]?.decisions ?? []).find((x: J) => x.name === dec)?.thinking;
        head = dec ? `${nm} just decided: ${dec} → Qwen4, thinking ${think ? "on" : "off"} (D3, ${fmt(ov.d3?.gpu?.ms_p50, 0)} ms)` : `${nm}, the ${n?.role ?? "townsperson"}, is one of the agents`;
        for (let i = (d.events ?? []).length - 1; i >= 0; i--) { const e = d.events[i]; if (e.kind === "say" && e.npc === sh.npc) { line = `“${clip(String(e.text), 140)}”`; break; } }
      }
      setCap({ head, line });
    };
    make();
    const t = setInterval(make, 1500);
    return () => clearInterval(t);
  }, [tour, tourShot]);
  useEffect(() => {
    if (!tour) return;
    const exit = (e: Event) => { if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey)) return; e.preventDefault(); e.stopPropagation(); stopTour(); };
    window.addEventListener("keydown", exit, true); window.addEventListener("pointerdown", exit, true); window.addEventListener("wheel", exit, { capture: true, passive: false });
    return () => { window.removeEventListener("keydown", exit, true); window.removeEventListener("pointerdown", exit, true); window.removeEventListener("wheel", exit, true); };
  }, [tour, stopTour]);
  // the booth tour (button and 60 s idle start) is off in the game; startTour stays for Medium and the other demos
  // the title screen and the cold open run on the cinematic camera (ShowCam): the player controller stands down until the day starts
  useEffect(() => { const sync = () => { S.tourOn = tour || G.status === "title" || G.status === "intro"; }; sync(); const off = on(EV.state, sync); return () => { off(); S.tourOn = false; }; }, [tour]);
  void startTour;

  const liveAgents: Record<string, J> = overview?.live?.agents ?? {};
  const focusN = ui.focus ? nmap.get(ui.focus) : null;
  const keeperSign = (id: string) => { const k = keepers.get(id); return k ? String(k.title ?? `Ask me about the ${placeName(k.place ?? nmap.get(id)?.place).toLowerCase()}`) : undefined; };
  const suggestions = (() => { const k = chatId ? keepers.get(chatId) : null; const s = k?.suggestions ?? k?.questions; if (Array.isArray(s) && s.length) return s.slice(0, 4).map(String); if (k?.items?.length) return [`How much is a ${k.items[0].name}?`, "What's on sale today?", "What's new in town?"]; return PLACE_Q[chatNpc?.place ?? ""] ?? DEFAULT_Q; })();

  const dpr = q === "high" ? 1.25 : q === "medium" ? 1 : 0.6;
  const dbgRain = dbg.get("rain");
  const day = world.data?.day ?? 1;
  const raining = dbgRain ? dbgRain === "1" : G.hour == null && day % 4 === 3 && hour > 13 && hour < 19;
  const cloud = raining ? 0.9 : 0.35;
  const rootRef = useRef<HTMLDivElement>(null);
  const labels = useMemo<LabelSpec[]>(() => {
    const out: LabelSpec[] = PLACE_LABELS.map((pl) => { const Icon = ICONS[pl.id]; return { key: "p:" + pl.id, kind: "place" as const, prio: 20, pos: pl.pos, node: <div className="w3-label"><Icon size={18} strokeWidth={1.75} />{placeName(pl.id)}</div> }; });
    for (const k of ((G.game?.keys as J[] | undefined) ?? [])) {
      const pl = PLACE_LABELS.find((x) => x.id === k.place); if (!pl) continue;
      out.push({ key: "km:" + k.id, kind: "place", prio: 30, pos: [pl.pos[0], pl.pos[1] + 2.6, pl.pos[2]], node: k.status === "earned" ? <div className="w3-keymark done" title="Key earned"><Check size={14} strokeWidth={2.25} /></div> : <div className={`w3-keymark ${k.status === "in_progress" ? "live" : ""}`} title="A key is held here"><KeyRound size={15} strokeWidth={2} /></div> });
    }
    out.push({ key: "you", kind: "you", prio: 95, dy: 2.05, node: <div className="w3-tag you">You</div> });
    const nearIds = ui.near.slice(0, 12);
    let tags = 0, keepersShown = 0;
    for (const n of nearIds) {
      const k = keepers.get(n.id);
      const sign = k ? String(k.title ?? `Ask me about the ${placeName(k.place ?? n.place).toLowerCase()}`) : null;
      const isTarget = ui.focus === n.id || chatId === n.id;
      const name = <div className={`w3-tag ${isTarget ? "focus" : ""}`}>{n.name}<small>{n.role}</small></div>;
      if (isTarget) out.push({ key: "t:" + n.id, kind: "target", prio: 100, npc: n.id, dy: 2.55, node: <div className="w3-keeper">{name}{sign && <div className="w3-sign">{sign}</div>}{thought && <div className="w3-thought">{thought}</div>}</div> });
      else if (sign && n.d < 10 && keepersShown < 4) { keepersShown++; out.push({ key: "k:" + n.id, kind: "keeper", prio: 60, npc: n.id, dy: 2.55, node: <div className="w3-keeper">{name}<div className="w3-sign">{sign}</div></div> }); }
      else if (n.d < 6 && tags < 4) { tags++; out.push({ key: "g:" + n.id, kind: "tag", prio: 40, npc: n.id, dy: 2.5, node: name }); }
      const b = ui.bubbles.get(n.id);
      if (b && talkBubble?.id !== n.id) out.push({ key: "b:" + n.id, kind: "bubble", prio: 80, npc: n.id, dy: 3.1, node: <div className="w3-bubble"><b>{first(n.name)}</b><span className="w3-clamp">{b}</span></div> });

    }
    for (const [id, b] of talk.bubbles) if (talkBubble?.id !== id && nmap.has(id)) out.push({ key: "s:" + id, kind: "bubble", prio: 85, npc: id, dy: 3.1, node: <div key={b.key} className="w3-bubble w3-fadeb" style={{ "--ms": `${b.ms}ms` } as React.CSSProperties}><b>{first(nmap.get(id)?.name ?? "")}</b><span className="w3-clamp">{clip(b.text, 140)}</span></div> });
    if (talkBubble) out.push({ key: "c:" + talkBubble.id, kind: "conv", prio: 120, npc: talkBubble.id, dy: 3.2, node: <div className="w3-speech"><b>{first(nmap.get(talkBubble.id)?.name ?? "")}</b><div className="w3-speech-t"><p>{talkBubble.text}</p></div></div> });
    if (youSay) out.push({ key: "ys", kind: "yousay", prio: 120, dy: 3.0, node: <div className="w3-speech you"><b>You</b><div className="w3-speech-t"><p>{youSay.text}</p></div></div> });
    return out;
  }, [ui, keepers, chatId, talkBubble, youSay, thought, nmap, gTick, talk.sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (focusN && !chatId && G.status === "playing") emit(EV.tip, { id: "near_person" }); }, [focusN?.id, chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ui.proj && !chatId && (G.game?.keys_earned ?? 0) < 5) emit(EV.tip, { id: "boat_near" }); }, [ui.proj, chatId]);

  return (
    <div className="walk" data-fps={S.fps} ref={rootRef}>
      <Canvas dpr={dpr} shadows={q !== "low" ? "soft" : false} camera={{ fov: 50, near: 0.4, far: 1600, position: [-8, 8, 18] }} gl={{ antialias: q === "low" ? false : true, powerPreference: "high-performance", toneMapping: THREE.AgXToneMapping, toneMappingExposure: 1.0 }}>
        <PerformanceMonitor flipflops={3} onDecline={() => { if (!isManualQuality()) setQ((x) => (x === "high" ? "medium" : "low")); }} />
        {q === "low" ? <color attach="background" args={[skyColors(qHour, cloud).hor.clone().lerp(skyColors(qHour, cloud).zen, 0.45)]} /> : <SkyDome hour={qHour} cloud={cloud} />}
        <Lighting hour={qHour} cloud={cloud} q={q} />
        <Suspense fallback={null}>
          <Scenery night={night} anim={!reduced} hour={qHour} wet={raining ? 1 : 0} shadows={q !== "low"} low={q === "low"} />
          <Rain on={raining} />
          {dbg.get("lineup") && <Lineup mode={dbg.get("lineup")!} x={Number(dbg.get("lx") ?? -52)} z={Number(dbg.get("lz") ?? 2)} talk={dbg.get("talk")} greet={dbg.get("greet")} />}
          <Player chatOpen={chatId != null} onEdge={onEdge} onFrame={() => { L.player.x = S.player.x; L.player.z = S.player.z; L.player.yaw = S.player.yaw; }} />
          {active.map((n) => {
            const t = targets.get(n.id);
            return t ? <Suspense key={n.id} fallback={null}><Npc n={n} target={t} ui={{ live: liveAgents[n.id] ?? (!overview && n.activity === "thinking" ? {} : undefined), low: q === "low" }} /></Suspense> : null;
          })}
          <WorldReady />
        </Suspense>
        <Post q={q} hour={qHour} cloud={cloud} />
        <LabelProjector root={rootRef} />
        <AutoQuality q={q} />
        <TourCam active={tour} getPlan={getPlan} getNpc={(id) => S.npc.get(id)} onShot={(i, shot) => setTourShot({ i, shot })} />
        <ShowCam />
        <LowMaterials low={q === "low"} />
      </Canvas>
      <LabelLayer labels={labels} />

      {G.status === "playing" && <Overheard lines={talk.over} />}
      {dbg.get("debug") && <div className="g-debug">{q} quality · {S.fps} fps</div>}

      {ui.proj && !chatId && G.status === "playing" && <Prompt keys={["E"]}>Start the boat <small>({G.game?.keys_earned ?? 0}/5 keys)</small></Prompt>}
      {ui.clue && !chatId && G.status === "playing" && !G.paused && !finaleState.active && <Prompt keys={["E"]}>Read <b>{ui.clue.title}</b></Prompt>}
      {focusN && !chatId && !ui.proj && !ui.clue && G.status === "playing" && (
        <Prompt keys={["Space"]}>Talk to <b>{first(focusN.name)}</b><small>{focusN.role}</small>{talkable.length > 1 && <small>· <Kbd>E</Kbd> next person</small>}</Prompt>
      )}
      {toast && <div className="w3-toast" role="status">{toast}</div>}
      {chatNpc && G.status !== "won" && <WalkChat key={chatNpc.id} npc={chatNpc} onClose={() => setChatId(null)} onStream={onStream} onSay={onSay} thought={thought} suggestions={suggestions} askChips={ms.data?.active && (ms.data.visit ?? []).some((v) => v.npc === chatNpc.id) ? askChips(ms.data.title) : undefined} />}

      {tour && cap && (
        <div className="w3-tour" role="status" aria-live="polite">
          <b>{cap.head}</b>
          <span className="stats muted">{cap.line}</span>
          <span className="small muted">Press any key or click to take control</span>
        </div>
      )}
      {SIDE_CASES && ms.toast && <div className="w3-toast clue" role="status">{ms.toast}</div>}
      {SIDE_CASES && mOpen && !ms.ended && !solving && (ms.data?.active
        ? <CaseCard c={ms.data} visited={ms.visited} guide={ms.guide} onGuide={setGuide} busy={ms.busy} onSolve={() => setSolving(true)} onGiveUp={() => void abandonCase()} onClose={() => setMOpen(false)} />
        : <CasePicker ids={ms.ids} cases={ms.data?.cases} busy={ms.busy} onStart={(id) => void startCase(id)} onClose={() => setMOpen(false)} />)}
      {SIDE_CASES && solving && ms.data?.active && <div className="w3-pause"><div><SolveForm busy={ms.busy} result={ms.lastResult} onCancel={() => setSolving(false)} onSubmit={async (a) => { const r = await solveCase(a); if (r?.result === "correct") setSolving(false); }} /></div></div>}
      {SIDE_CASES && ms.ended && ms.data && <SuccessScreen solved={ms.ended === "solved"} title={ms.data.title ?? ""} reveal={ms.data.reveal} elapsed={ms.data.elapsed_s ?? 0} attempts={ms.data.attempts ?? 0} onClose={() => { dismissEnd(); setSolving(false); setMOpen(false); }} />}
      <Loading />
      <div className="w3-edgefade" style={{ opacity: fade }} aria-hidden="true" />
      <span hidden>{now}{onLand(0, 0) ? "" : ""}{setTick.length}</span>
    </div>
  );
}
