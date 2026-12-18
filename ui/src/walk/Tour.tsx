import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { reducedMotion } from "./quality";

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
