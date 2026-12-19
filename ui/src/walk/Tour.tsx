import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { reducedMotion } from "./quality";
import { G } from "../game/bus";
import { anchor, boat, bounds, jetty } from "../game/island";

export interface TourShot { dur: number; kind: "fly" | "place" | "follow"; a: [number, number, number]; b: [number, number, number]; look: [number, number, number]; lookB?: [number, number, number]; place?: string; npc?: string }

/** Camera for the booth tour: flies along scripted shots (or cuts between them when motion is reduced). Costs one lerp per frame. */
export function TourCam({ active, getPlan, getNpc, onShot }: { active: boolean; getPlan: () => TourShot[]; getNpc: (id: string) => { x: number; z: number } | undefined; onShot: (i: number, s: TourShot, plan: TourShot[]) => void }) {
  const st = useRef({ t: 0, idx: -1, plan: [] as TourShot[], look: new THREE.Vector3(), started: false });
  useFrame(({ camera }, dtRaw) => {
    if (!active) { st.current.started = false; st.current.idx = -1; return; }
    const s = st.current, dt = Math.min(dtRaw, 0.2);
    if (!s.started) { s.started = true; s.t = 0; s.idx = -1; s.plan = getPlan(); }
    s.t += dt;
    let acc = 0, idx = 0;
    const total = s.plan.reduce((a, x) => a + x.dur, 0);
    if (s.t >= total) { s.t = 0; s.plan = getPlan(); s.idx = -1; }
    for (; idx < s.plan.length; idx++) { if (s.t < acc + s.plan[idx].dur) break; acc += s.plan[idx].dur; }
    idx = Math.min(idx, s.plan.length - 1);
    const shot = s.plan[idx];
    if (idx !== s.idx) { s.idx = idx; onShot(idx, shot, s.plan); }
    const u = reducedMotion ? 0 : (s.t - acc) / shot.dur;
    const e = u * u * (3 - 2 * u);
    let a = shot.a, b = shot.b, look = shot.look;
    if (shot.kind === "follow" && shot.npc) { const q = getNpc(shot.npc); if (q) { a = [q.x - 3.6, 2.3, q.z + 3.2]; b = [q.x - 3.0, 2.3, q.z + 3.8]; look = [q.x, 1.5, q.z]; } }
    const px = a[0] + (b[0] - a[0]) * e, py = a[1] + (b[1] - a[1]) * e, pz = a[2] + (b[2] - a[2]) * e;
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 5);
    camera.position.lerp(new THREE.Vector3(px, py, pz), k);
    const lb = shot.lookB ?? look;
    s.look.lerp(new THREE.Vector3(look[0] + (lb[0] - look[0]) * e, look[1] + (lb[1] - look[1]) * e, look[2] + (lb[2] - look[2]) * e), reducedMotion ? 1 : 1 - Math.exp(-dt * 5));
    camera.lookAt(s.look);
  });
  return null;
}

/** What the title / cold-open camera shows. The shell sets `SHOW.mode`; ShowCam flies there. */
export const SHOW: { mode: string; t0: number } = { mode: "title", t0: 0 };
export function setShow(mode: string) { if (SHOW.mode !== mode) { SHOW.mode = mode; SHOW.t0 = performance.now(); } }

const sm = (u: number) => { const c = Math.max(0, Math.min(1, u)); return c * c * (3 - 2 * c); };
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

/** Cinematic camera behind the title screen and the cold open: slow orbit and flybys of the island, harbour, boatyard and motel. Only runs while the game shows title or intro. */
export function ShowCam() {
  const look = useRef(new THREE.Vector3()), init = useRef(false), cam = useRef(new THREE.Vector3());
  useFrame(({ camera }, dtRaw) => {
    if (G.status !== "title" && G.status !== "intro") { init.current = false; return; }
    const dt = Math.min(dtRaw, 0.2), t = reducedMotion ? 0 : (performance.now() - SHOW.t0) / 1000, now = reducedMotion ? 0 : performance.now() / 1000;
    const b = bounds(), j = jetty(), bt = boat();
    const out = Math.atan2(j.z - b.cz, j.x - b.cx);          // direction from the island centre to the jetty (the open sea side)
    let pos: [number, number, number], at: [number, number, number];
    const m = SHOW.mode;
    const place = (id: string, dx: number, dz: number, h: number): [[number, number, number], [number, number, number]] => {
      const a = anchor(id) ?? { x: b.cx, z: b.cz };
      const away = Math.atan2(a.z - b.cz, a.x - b.cx);
      const px = a.x + Math.cos(away) * dx - Math.sin(away) * dz, pz = a.z + Math.sin(away) * dx + Math.cos(away) * dz;
      return [[px, h, pz], [a.x, 2, a.z]];
    };
    if (m === "open0") {         // arriving by sea: low over the water, gliding towards the jetty
      const u = sm(t / 9), d = mix(58, 26, u), side = mix(14, 4, u);
      pos = [j.x + Math.cos(out) * d - Math.sin(out) * side, mix(7, 4.2, u), j.z + Math.sin(out) * d + Math.cos(out) * side];
      at = [j.x, 2.2, j.z];
    } else if (m === "open1" || m === "open2") {   // Boatyard, then Motel: a slow drift past the building
      const [p, a] = place(m === "open1" ? "garage" : "gym", 16, mix(-10, 8, sm(t / 9)), 7.5);
      pos = p; at = a;
    } else if (m === "open3") {  // the whole island from high up, turning
      const ang = out + mix(0.5, -0.5, sm(t / 12)), R = b.r * 1.35;
      pos = [b.cx + Math.cos(ang) * R, b.r * 0.7 + 10, b.cz + Math.sin(ang) * R]; at = [b.cx, 0, b.cz];
    } else if (m === "howto") {  // circling the boat: this is where you are headed
      const ang = out + 0.9 + now * 0.07;
      pos = [bt.x + Math.cos(ang) * 17, 7.5, bt.z + Math.sin(ang) * 17]; at = [bt.x, 1.8, bt.z];
    } else {                     // title: a slow orbit of the island, high enough to clear the rooftops
      const ang = out + 0.35 + now * 0.035, R = b.r * 1.25;
      pos = [b.cx + Math.cos(ang) * R, b.r * 0.42 + 12, b.cz + Math.sin(ang) * R]; at = [b.cx, 1, b.cz];
    }
    const tp = new THREE.Vector3(...pos), ta = new THREE.Vector3(...at);
    if (!init.current) { init.current = true; cam.current.copy(tp); look.current.copy(ta); }
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 2.2);
    cam.current.lerp(tp, k); look.current.lerp(ta, k);
    camera.position.copy(cam.current); camera.lookAt(look.current);
  });
  return null;
}
