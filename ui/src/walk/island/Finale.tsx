import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { EV, emit, on } from "../../game/bus";
import { BOAT } from "../world";
import { JETTY_RECT, SEA_LEVEL, SHORE_Z } from "./layout";
import { finaleRefs, finaleState } from "./finale";

/* The ending: the player jogs down the jetty, steps into the boat, the engine starts, the boat pulls away and heads out to sea towards
   the sun while the camera rises and the island falls behind. ~16 s. Esc or a click skips. Trigger: EV.finale, or window.__finale() for tests. */
type Walk = { player: { x: number; z: number; yaw: number; vx: number; vz: number }; cam: { yaw: number; pitch: number; dist: number }; edge: number; snap: boolean };
const W = () => (window as unknown as { __walk: Walk }).__walk;
const TOTAL = 16.5;
const HEAD = Math.atan2(-0.55, 0.83);   // out to sea, a little west of south: towards the sunset

const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const WAKE_N = 220;
const T_GO = 8.2;
function stepBoat(r: { t: number; bx: number; bz: number; psi: number; v: number }, dt: number) {
  if (r.t > T_GO) {
    const u = r.t - T_GO;
    r.v = Math.min(10.5, r.v + dt * (1.2 + u * 0.9));
    r.psi = lerp(BOAT.ry, HEAD, sm(0.5, 4.5, u));
    r.bx += Math.sin(r.psi) * r.v * dt; r.bz += Math.cos(r.psi) * r.v * dt;
  }
}
export function Finale() {
  const run = useRef({ on: false, t: 0, bx: 0, bz: 0, psi: 0, v: 0, done: false, head: 0 });
  const wake = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(WAKE_N * 3), 3));
    g.setAttribute("aLife", new THREE.BufferAttribute(new Float32Array(WAKE_N), 1));
    g.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(WAKE_N), 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: {},
      vertexShader: `attribute float aLife; attribute float aSize; varying float vL; void main(){ vL = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * (300.0 / -mv.z) * step(0.001, aLife); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vL; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.2, d) * vL * 0.75; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.95,0.98,1.0), a);\n#include <colorspace_fragment>\n}` });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; pts.visible = false;
    return { pts, g, vel: new Float32Array(WAKE_N * 3), head: 0, acc: 0 };
  }, []);

  useEffect(() => {
    const finish = () => {
      const r = run.current; if (!r.on) return;
      r.on = false; finaleState.active = false; wake.pts.visible = false;
      emit(EV.finaleDone);
    };
    const start = () => {
      const w = W(), r = run.current, boat = finaleRefs.boat;
      if (!w || !boat || r.on) return;
      r.on = true; r.t = 0; r.v = 0; r.bx = BOAT.x; r.bz = BOAT.z; r.psi = BOAT.ry; r.done = false;
      boat.userData.free = true; boat.rotation.order = "YXZ";
      w.edge = 99; w.snap = true;   // 99: Walk's "walked into the sea" respawn must not fire while the boat is out there
      w.player.x = JETTY_RECT.x; w.player.z = SHORE_Z + 8; w.player.yaw = 0;
      finaleState.active = true; finaleState.pose = ""; finaleState.t = 0;
      wake.pts.visible = true;
    };
    const off = on(EV.finale, start);
    (window as unknown as Record<string, unknown>).__finale = (t0?: number) => {
      start();
      const r = run.current;
      if (t0) { while (r.t < t0) { r.t += 0.05; stepBoat(r, 0.05); } }
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") finish(); };
    const click = () => finish();
    window.addEventListener("keydown", key); window.addEventListener("pointerdown", click);
    (run.current as unknown as { finish: () => void }).finish = finish;
    return () => { off(); window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", click); };
  }, [wake]);

  useFrame((_, dtRaw) => {
    const r = run.current;
    // wake particles age even after the end
    const dt = Math.min(dtRaw, 0.1);
    const pos = wake.g.attributes.position as THREE.BufferAttribute, life = wake.g.attributes.aLife as THREE.BufferAttribute, size = wake.g.attributes.aSize as THREE.BufferAttribute;
    for (let i = 0; i < WAKE_N; i++) {
      if (life.array[i] <= 0) continue;
      life.array[i] = Math.max(0, life.array[i] - dt * 0.45);
      pos.array[i * 3] += wake.vel[i * 3] * dt; pos.array[i * 3 + 1] += wake.vel[i * 3 + 1] * dt; pos.array[i * 3 + 2] += wake.vel[i * 3 + 2] * dt;
      wake.vel[i * 3 + 1] -= 4 * dt; if (pos.array[i * 3 + 1] < SEA_LEVEL + 0.05 && wake.vel[i * 3 + 1] < 0) { pos.array[i * 3 + 1] = SEA_LEVEL + 0.05; wake.vel[i * 3 + 1] = 0; wake.vel[i * 3] *= 0.3; wake.vel[i * 3 + 2] *= 0.3; }
      size.array[i] = Math.min(size.array[i] + dt * 0.9, 3.2);
    }
    pos.needsUpdate = life.needsUpdate = size.needsUpdate = true;
    if (!r.on) return;
    const w = W(), boat = finaleRefs.boat;
    if (!w || !boat) return;
    r.t += dt; finaleState.t = r.t;
    const t = r.t, p = w.player;
    const tStep = 5.6, tSeat = 7.0, tGo = T_GO;
    const zBench = BOAT.z - 2.7;
    // ---- player
    p.vx = 0; p.vz = 0;
    if (t < tStep) {
      const f = sm(0, tStep, t) * 0.0 + t / tStep;   // steady jog down the jetty
      p.x = JETTY_RECT.x; p.z = lerp(SHORE_Z + 8, zBench, f); p.yaw = 0;
      const sp = (zBench - (SHORE_Z + 8)) / tStep; const ex = Math.exp(11 * dt); p.vz = sp * ex; p.vx = 0;
      finaleState.pose = "";
    } else if (t < tSeat) {
      const f = sm(tStep, tSeat, t);
      p.x = lerp(JETTY_RECT.x, r.bx, f); p.z = zBench; p.yaw = Math.PI / 2 * (1 - f) + 0;
      p.yaw = lerp(Math.PI / 2, r.psi, f);
      const ex = Math.exp(11 * dt); p.vx = 1.4 * ex * (1 - f); p.vz = 0;
    } else {
      // seated: carried by the boat
      const s = Math.sin(r.psi), c = Math.cos(r.psi), off = -2.7;
      p.x = r.bx + s * off; p.z = r.bz + c * off; p.yaw = r.psi;
      finaleState.pose = "sit";
    }
    stepBoat(r, dt);
    const sway = Math.sin(t * 1.3) * 0.02;
    boat.position.set(r.bx, SEA_LEVEL + 0.2 + (t > tGo ? 0.1 * sm(tGo, tGo + 4, t) : Math.sin(t * 1.3) * 0.04), r.bz);
    boat.rotation.y = r.psi;
    boat.rotation.x = -0.07 * Math.min(1, r.v / 8);
    boat.rotation.z = sway - (t > tGo ? Math.sin(Math.PI * sm(tGo + 0.5, tGo + 4.5, t)) * 0.07 : 0);
    // ---- wake and spray
    if (t > tGo - 0.4 && r.v > 0.3) {
      wake.acc += dt * (10 + r.v * 4);
      while (wake.acc > 1) {
        wake.acc -= 1;
        const i = wake.head; wake.head = (wake.head + 1) % WAKE_N;
        const back = Math.random() < 0.6, s = Math.sin(r.psi), c = Math.cos(r.psi), px = c, pz = -s;
        const lat = (Math.random() - 0.5) * (back ? 1.6 : 0.8), along = back ? -3.4 : 3.2;
        pos.array[i * 3] = r.bx + s * along + px * lat; pos.array[i * 3 + 1] = SEA_LEVEL + 0.12; pos.array[i * 3 + 2] = r.bz + c * along + pz * lat;
        const side = Math.sign(lat || 1);
        wake.vel[i * 3] = px * side * (back ? 0.8 : 2.2) + (Math.random() - 0.5) * 0.6; wake.vel[i * 3 + 1] = back ? 0.2 : 1.6 + Math.random() * 1.4; wake.vel[i * 3 + 2] = pz * side * (back ? 0.8 : 2.2) + (Math.random() - 0.5) * 0.6;
        life.array[i] = 0.9; size.array[i] = back ? 0.9 : 0.35;
      }
    }
    // ---- camera: the player is the target; yaw/pitch/dist are the orbit
    const cam = w.cam;
    if (t < tStep) { cam.yaw = Math.PI - 0.95; cam.pitch = 0.2; cam.dist = 7.5; }
    else if (t < tGo) { const f = sm(tStep, tGo, t); cam.yaw = lerp(Math.PI - 0.95, Math.PI - 0.5, f); cam.pitch = lerp(0.2, 0.26, f); cam.dist = lerp(7.5, 9, f); }
    else {
      const f = sm(tGo, TOTAL, t);
      cam.yaw = lerp(Math.PI - 0.5, Math.PI * 2 + HEAD, sm(tGo + 1, TOTAL, t)); cam.pitch = lerp(0.26, 0.5, sm(tGo, TOTAL - 2, t)); cam.dist = lerp(9, 48, sm(tGo, TOTAL, t) ** 1.2);
    }
    if (t >= TOTAL && !r.done) { r.done = true; (r as unknown as { finish: () => void }).finish(); }
  });
  return <primitive object={wake.pts} />;
}
