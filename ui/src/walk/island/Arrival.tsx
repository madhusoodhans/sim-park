import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { emit, on } from "../../game/bus";
import { Humanoid } from "../Humanoid";
import type { Anim } from "../Humanoid";
import { JETTY_RECT, SEA_LEVEL } from "./layout";
import { boatDeckY, boatGroup } from "./boat";
import { finaleState } from "./finale";

/* The arrival: Old Pete's fishing boat brings the player to the jetty, the player steps ashore, Pete waves and leaves. ~13 s.
   Space / Enter / click skips. Trigger: window event "game-arrival" (U), dev: window.__arrival(t0?). Ends with "game-arrival-done". */
type Walk = { player: { x: number; z: number; yaw: number; vx: number; vz: number }; cam: { yaw: number; pitch: number; dist: number; orbitAt: number }; edge: number; snap: boolean };
const W = () => (window as unknown as { __walk: Walk }).__walk;
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const OPT = { len: 5.0, beam: 1.9, top: "#d9d3c1", band: "#3f5f4a", low: undefined as string | undefined };
const Y0 = SEA_LEVEL + 0.2;
const DOCK = { x: JETTY_RECT.x - 2.75, z: 74.5 };          // alongside the west side of the jetty, south of the arm
const START = { x: DOCK.x - 12, z: DOCK.z + 31 };
const CTRL = { x: DOCK.x, z: DOCK.z + 17 };
const T_DOCK = 7.4, T_STEP = 8.0, T_LAND = 9.3, T_WALK = 10.9, T_WAVE0 = 8.7, T_WAVE1 = 11.2, T_LEAVE = 10.6, TOTAL = 13.0;
const END = { x: JETTY_RECT.x, z: DOCK.z - 4.2, yaw: Math.PI };
const SEAT_Z = -1.35, PLAYER_Z = 0.5;

function bez(u: number) {
  const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
  return { x: a * START.x + b * CTRL.x + c * DOCK.x, z: a * START.z + b * CTRL.z + c * DOCK.z, dx: 2 * (1 - u) * (CTRL.x - START.x) + 2 * u * (DOCK.x - CTRL.x), dz: 2 * (1 - u) * (CTRL.z - START.z) + 2 * u * (DOCK.z - CTRL.z) };
}
function buildBoat(): THREE.Group {
  const g = boatGroup({ ...OPT, deck: "#9a7a52" });
  const dark = new THREE.MeshStandardMaterial({ color: "#2f2a26", roughness: 0.7 }), red = new THREE.MeshStandardMaterial({ color: "#8a2f26", roughness: 0.6 }), wood = new THREE.MeshStandardMaterial({ color: "#8a6a44", roughness: 0.9 }), rope = new THREE.MeshStandardMaterial({ color: "#cdb78a", roughness: 1 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const L = OPT.len, dz = (z: number) => boatDeckY(OPT, z);
  add(new THREE.BoxGeometry(0.34, 0.5, 0.3), red, 0, 0.95, -L / 2 - 0.1);                       // outboard motor
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), dark, 0, 0.35, -L / 2 - 0.12);
  add(new THREE.BoxGeometry(0.12, 0.12, 0.3), dark, 0, -0.05, -L / 2 - 0.12);
  add(new THREE.BoxGeometry(1.2, 0.06, 0.34), wood, 0, dz(SEAT_Z) + 0.4, SEAT_Z - 0.1);        // Pete's stern seat
  for (const sx of [-0.5, 0.5]) add(new THREE.BoxGeometry(0.06, 0.4, 0.3), wood, sx, dz(SEAT_Z) + 0.2, SEAT_Z - 0.1);
  add(new THREE.BoxGeometry(0.55, 0.3, 0.4), wood, -0.35, dz(1.5) + 0.15, 1.5);                 // fish box
  add(new THREE.BoxGeometry(0.5, 0.26, 0.38), wood, 0.3, dz(1.7) + 0.13, 1.7);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 6, 14), rope); ring.rotation.x = Math.PI / 2; ring.position.set(0.0, dz(2.0) + 0.06, 2.0); g.add(ring);
  return g;
}

export function Arrival() {
  const root = useRef<THREE.Group>(null), pete = useRef<THREE.Group>(null);
  const boat = useMemo(buildBoat, []);
  const peteAnim = useRef<Anim>({ walk: 0, speed: 0, talk: false, paused: false, pose: "sit" });
  const run = useRef({ on: false, t: 0, leave: -1, bx: DOCK.x, bz: DOCK.z, psi: Math.PI, v: 0, step: false });
  const done = useRef<() => void>(() => {});

  useEffect(() => {
    const r = run.current;
    const place = () => { const g = root.current; if (g) { g.position.set(r.bx, Y0, r.bz); g.rotation.y = r.psi; } };
    const finish = () => {
      if (!r.on) return;
      const w = W(); r.on = false; r.leave = r.leave < 0 ? 99 : r.leave;
      finaleState.active = false; finaleState.ctl = false; finaleState.camera = null; finaleState.y = null; finaleState.speed = 0; finaleState.pose = "";
      if (w) { w.edge = 0; const p = w.player; p.x = END.x; p.z = END.z; p.yaw = END.yaw; p.vx = 0; p.vz = 0; w.cam.yaw = 0; w.cam.pitch = 0.22; w.cam.dist = 7.5; w.snap = true; }
      emit("game-arrival-done");
    };
    done.current = finish;
    const start = () => {
      const w = W(); if (!w || r.on) return;
      r.on = true; r.t = 0; r.leave = -1; r.v = 0; r.step = false;
      w.edge = 99; w.snap = true;
      finaleState.active = true; finaleState.ctl = true; finaleState.pose = ""; finaleState.speed = 0; finaleState.t = 0; finaleState.camera = null; finaleState.y = null;
      peteAnim.current.pose = "sit";
      if (root.current) root.current.visible = true;
    };
    const off = on("game-arrival", start);
    const hook = (t0?: number) => { start(); if (t0) r.t = t0; };
    (window as unknown as Record<string, unknown>).__arrival = hook;
    (window as unknown as Record<string, unknown>).__arrivalT = (t?: number) => { if (t != null) r.t = t; return r.t; };
    const born = performance.now();
    const skip = (e: Event) => {
      if (!r.on || performance.now() - born < 0 || r.t < 0.8) return;
      if (e instanceof KeyboardEvent && !(e.code === "Space" || e.code === "Enter" || e.code === "Escape")) return;
      finish();
    };
    window.addEventListener("keydown", skip, true); window.addEventListener("pointerdown", skip, true);
    place();
    return () => { off(); window.removeEventListener("keydown", skip, true); window.removeEventListener("pointerdown", skip, true); };
  }, []);

  useFrame(({ clock }, dtRaw) => {
    const r = run.current, g = root.current; if (!g) return;
    const dt = Math.min(dtRaw, 0.1), w = W();
    const bob = Math.sin(clock.elapsedTime * 1.4) * 0.035;
    if (!r.on && r.leave < 0) { g.visible = false; return; }   // idle: hidden, parked at the jetty so Pete's avatar stays streamed in
    if (r.on) r.t += dt;
    const t = r.t;
    // ---- the boat
    if (r.leave >= 0 && !r.on) r.t += dt;
    if (t < T_DOCK) {
      const u = 1 - Math.pow(1 - t / T_DOCK, 1.75), q = bez(u);
      r.bx = q.x; r.bz = q.z; r.psi = Math.atan2(q.dx, q.dz);
      r.v = Math.hypot(q.dx, q.dz) * 0;
    } else if (t < T_LEAVE) {
      const f = sm(T_DOCK, T_DOCK + 1.2, t); r.bx = DOCK.x; r.bz = DOCK.z; r.psi = Math.PI; void f;
    } else {
      const u = t - T_LEAVE;
      r.v = Math.min(5.5, u * 1.4);
      const tgt = Math.PI * 2 - 0.15;                       // turn away from the jetty (west), then out to sea (south)
      r.psi = lerp(Math.PI, tgt, sm(0, 4.2, u));
      r.bx += Math.sin(r.psi) * r.v * dt; r.bz += Math.cos(r.psi) * r.v * dt; if (r.leave < 0) r.leave = 0;
      if (Math.hypot(r.bx - DOCK.x, r.bz - DOCK.z) > 90) { r.leave = 99; r.bx = DOCK.x; r.bz = DOCK.z; r.psi = Math.PI; g.position.set(DOCK.x, Y0, DOCK.z); g.visible = false; return; }
    }
    if (r.leave === 99 && !r.on) { g.visible = false; return; }
    const sway = Math.sin(clock.elapsedTime * 0.9) * 0.02;
    g.visible = true; g.position.set(r.bx, Y0 + bob, r.bz); g.rotation.set(0, r.psi, sway, "YXZ");
    // ---- Pete: at the stern; turns and waves at the player once he is ashore
    const pg = pete.current;
    if (!w) return;
    const p = w.player;
    if (pg) {
      pg.position.set(0, boatDeckY(OPT, SEAT_Z), SEAT_Z);
      const wave = t > T_WAVE0 && t < T_WAVE1;
      peteAnim.current.pose = wave ? "wave" : "sit";
      const wantYaw = wave ? Math.atan2(p.x - r.bx, p.z - r.bz) - r.psi : 0;
      pg.rotation.y += (Math.atan2(Math.sin(wantYaw - pg.rotation.y), Math.cos(wantYaw - pg.rotation.y))) * (1 - Math.exp(-dt * 6));
    }
    if (!r.on) return;
    // ---- the player
    const deckLocal = boatDeckY(OPT, PLAYER_Z);
    const s = Math.sin(r.psi), c = Math.cos(r.psi);
    const onBoat = (lx: number, lz: number) => ({ x: r.bx + c * lx + s * lz, z: r.bz - s * lx + c * lz });   // local (x right, z forward) -> world
    const boatY = Y0 + bob + deckLocal;
    if (t < T_STEP) {
      const q = onBoat(0, PLAYER_Z); p.x = q.x; p.z = q.z; p.yaw = r.psi; finaleState.y = boatY; finaleState.speed = 0;
    } else if (t < T_LAND) {
      const f = sm(T_STEP, T_LAND, t), a = onBoat(0, PLAYER_Z), tx = JETTY_RECT.x + 0.3, tz = DOCK.z - 0.4;
      p.x = lerp(a.x, tx, f); p.z = lerp(a.z, tz, f);
      finaleState.y = lerp(boatY, 0, f) + Math.sin(Math.PI * f) * 0.28;      // a small hop over the rail
      p.yaw = lerp(r.psi, Math.PI / 2, sm(T_STEP, T_STEP + 0.5, t)); finaleState.speed = 2.4;
    } else if (t < T_WALK) {
      const f = sm(T_LAND, T_WALK, t), tx = JETTY_RECT.x + 0.3, tz = DOCK.z - 0.4;
      p.x = lerp(tx, END.x, f); p.z = lerp(tz, END.z, f); finaleState.y = 0;
      p.yaw = lerp(Math.PI / 2, Math.PI, sm(T_LAND, T_LAND + 0.7, t)); finaleState.speed = 2.0 * (1 - sm(T_WALK - 0.6, T_WALK, t));
    } else { p.x = END.x; p.z = END.z; p.yaw = END.yaw; finaleState.y = 0; finaleState.speed = 0; }
    p.vx = 0; p.vz = 0;
    // ---- camera shots
    const cam = { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0 };
    const fin = (() => {   // where the normal follow camera would be behind the player at the end
      const yw = 0, pt = 0.22, d = 7.5, cp = Math.cos(pt), rx = Math.cos(yw), rz = -Math.sin(yw), fx = -Math.sin(yw), fz = -Math.cos(yw);
      return { px: END.x + Math.sin(yw) * cp * d + rx * 0.55, py: 1.5 + Math.sin(pt) * d + 0.3, pz: END.z + Math.cos(yw) * cp * d + rz * 0.55, tx: END.x + rx + fx * 2.2, ty: 1.35, tz: END.z + rz + fz * 2.2 };
    })();
    const boatP = { x: r.bx, y: 1.0, z: r.bz };
    if (t < 3.4) { cam.px = -5.6; cam.py = 2.3; cam.pz = 60.5; cam.tx = lerp(boatP.x, -9, 0.15); cam.ty = 1.0; cam.tz = boatP.z; }
    else if (t < T_STEP - 0.2) {
      const f = sm(3.4, 5.4, t);
      cam.px = lerp(-5.6, -5.0, f); cam.py = lerp(2.3, 1.7, f); cam.pz = lerp(60.5, 67.5, f); cam.tx = boatP.x; cam.ty = boatP.y; cam.tz = boatP.z;
    } else if (t < T_WALK) {
      const f = sm(T_STEP - 0.2, T_STEP + 1.4, t), tp = { x: p.x, z: p.z };
      cam.px = lerp(-5.0, -4.6, f); cam.py = lerp(1.7, 1.6, f); cam.pz = lerp(67.5, DOCK.z + 0.5, f);
      cam.tx = lerp(boatP.x, tp.x, 0.5); cam.ty = 1.2; cam.tz = lerp(boatP.z, tp.z, 0.5);
    } else {
      const f = sm(T_WALK - 0.4, TOTAL, t), a = { px: -4.6, py: 1.6, pz: DOCK.z + 0.5, tx: lerp(DOCK.x, END.x, 0.55), ty: 1.2, tz: DOCK.z - 1.5 };
      cam.px = lerp(a.px, fin.px, f); cam.py = lerp(a.py, fin.py, f); cam.pz = lerp(a.pz, fin.pz, f); cam.tx = lerp(a.tx, fin.tx, f); cam.ty = lerp(a.ty, fin.ty, f); cam.tz = lerp(a.tz, fin.tz, f);
    }
    finaleState.camera = cam;
    if (t >= TOTAL) done.current();
  });
  return (
    <group ref={root} visible={false}>
      <primitive object={boat} />
      <group ref={pete}><Humanoid id="old-pete" role="fisherman" anim={peteAnim} /></group>
    </group>
  );
}
