import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Group } from "three";
import { Inst } from "./Inst";
import type { Item } from "./Inst";
import { glow, sign } from "./textures";
import { placeName } from "../names";
import { BUILDINGS, EAST_X, HOMES, LAMPS, PARK, WEST_X } from "./world";
import type { Box } from "./world";
import { reducedMotion } from "./quality";

const G = {
  seat: new THREE.BoxGeometry(2, 0.12, 0.55).translate(0, 0.5, 0),
  back: new THREE.BoxGeometry(2, 0.5, 0.1).translate(0, 0.9, -0.25),
  fbox: new THREE.BoxGeometry(1.3, 0.32, 0.38),
  bloom: new THREE.SphereGeometry(0.17, 8, 6),
  post: new THREE.BoxGeometry(0.14, 1.15, 0.14).translate(0, 0.57, 0),
  rail: new THREE.BoxGeometry(2.2, 0.09, 0.07),
  flag: new THREE.ConeGeometry(0.09, 0.26, 3).rotateX(Math.PI),
  pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  hedge: new THREE.BoxGeometry(1.4, 0.7, 0.6),
};
const COLORS = ["#d9573e", "#f2c14a", "#3f8f94", "#e8738a", "#7a5aa8", "#ffffff"];
const V3 = (x: number, y: number, z: number) => [x, y, z] as [number, number, number];
const nb = (id: string) => BUILDINGS.find((b) => b.id === id)!;

/** a point in front of a building's door: `out` metres in front of the wall, `side` metres to the right of the door */
function front(b: Box, side: number, out: number): [number, number] {
  const r = b.rot ?? 0, fx = Math.sin(r), fz = Math.cos(r);
  const depth = (Math.abs(fx) > 0.5 ? b.w : b.d) / 2;
  return [b.x + fx * (depth + out) + Math.cos(r) * side, b.z + fz * (depth + out) - Math.sin(r) * side];
}

/** junction signposts: boards pointing the way to each place; the other face reads the opposite way */
const JUNCTIONS: { x: number; z: number; boards: { t: string; dir: "E" | "W" | "N" | "S" }[] }[] = [
  { x: -49, z: -3.7, boards: [{ t: "Café", dir: "E" }, { t: "City Hall", dir: "E" }] },
  { x: WEST_X + 3.4, z: -3.7, boards: [{ t: "Hospital", dir: "N" }, { t: "School", dir: "S" }, { t: "Library", dir: "E" }, { t: "Café", dir: "W" }] },
  { x: 10.5, z: -3.7, boards: [{ t: "Theatre", dir: "E" }, { t: "Tech Office", dir: "E" }, { t: "City Hall", dir: "W" }] },
  { x: EAST_X + 3.4, z: 3.7, boards: [{ t: "Park", dir: "S" }, { t: "Homes", dir: "S" }, { t: "Motel", dir: "W" }] },
];
const arrow = (t: string, d: "E" | "W" | "N" | "S", face: "front" | "back") => {
  const rightOnFront = d === "E" || d === "S";                      // eastbound travellers: east and south are on their right
  const right = face === "front" ? rightOnFront : !rightOnFront;
  return right ? `${t}  →` : `←  ${t}`;
};
function Signpost({ j }: { j: (typeof JUNCTIONS)[number] }) {
  return (
    <group position={[j.x, 0, j.z]}>
      <mesh position={[0, 1.7, 0]}><cylinderGeometry args={[0.08, 0.1, 3.4, 6]} /><meshStandardMaterial color="#59616b" /></mesh>
      <mesh position={[0, 3.45, 0]}><sphereGeometry args={[0.13, 8, 6]} /><meshStandardMaterial color="#cfd6dd" /></mesh>
      {j.boards.map((b, i) => {
        const y = 3.0 - i * 0.62;
        return (
          <group key={b.t + i} position={[0, y, 0]} rotation={[0, -Math.PI / 3, 0]}>
            <mesh position={[0, 0, 0.07]}><planeGeometry args={[2.1, 0.58]} /><meshStandardMaterial map={sign(arrow(b.t, b.dir, "front"), "#1f6b4a", "#fff7d8")} roughness={0.7} /></mesh>
            <mesh position={[0, 0, -0.07]} rotation={[0, Math.PI, 0]}><planeGeometry args={[2.1, 0.58]} /><meshStandardMaterial map={sign(arrow(b.t, b.dir, "back"), "#1f6b4a", "#fff7d8")} roughness={0.7} /></mesh>
          </group>
        );
      })}
    </group>
  );
}


function line(ax: number, az: number, bx: number, bz: number, step: number, y = 0, ry?: boolean): Item[] {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.floor(len / step));
  const ang = Math.atan2(-(bz - az), bx - ax);
  return Array.from({ length: n + 1 }, (_, i) => ({ p: V3(ax + ((bx - ax) * i) / n, y, az + ((bz - az) * i) / n), ry: ry ? ang : 0 }));
}

/** park benches, hedges, flower beds, lamp light pools, place signs, junction signposts, birds */
export function Props({ night, anim, low = false }: { night: number; wet?: number; anim: boolean; low?: boolean }) {
  const benches = useMemo<Item[]>(() => [[PARK.x - 5.5, PARK.z - 6, Math.PI / 2], [PARK.x + 5.5, PARK.z - 6, -Math.PI / 2], [PARK.x - 7, PARK.z + 1, Math.PI / 2], [PARK.x + 7, PARK.z + 1, -Math.PI / 2], [PARK.x, PARK.z + 6.8, Math.PI], [-9, 6.4, Math.PI], [-25, -6.4, 0], [30, -6.4, 0]].map(([x, z, r]) => ({ p: V3(x, 0, z), ry: r })), []);
  const hedges = useMemo<Item[]>(() => [...line(PARK.x - PARK.hw, PARK.z + PARK.hd, PARK.x + PARK.hw, PARK.z + PARK.hd, 1.3, 0.35), ...line(PARK.x - PARK.hw, PARK.z - PARK.hd + 1, PARK.x - PARK.hw, PARK.z + PARK.hd, 1.3, 0.35), ...line(PARK.x + PARK.hw, PARK.z - PARK.hd + 1, PARK.x + PARK.hw, PARK.z + PARK.hd, 1.3, 0.35)], []);
  const fboxes = useMemo<Item[]>(() => HOMES.map((b) => { const [x, z] = front(b, 0, 3.2); return { p: V3(x, 0.3, z), ry: b.rot ?? 0 }; }), []);
  const blooms = useMemo<Item[]>(() => fboxes.flatMap((f, i) => [-1, -0.5, 0, 0.5, 1].map((dx, k) => ({ p: V3(f.p[0] + Math.cos(f.ry ?? 0) * dx, f.p[1] + 0.3, f.p[2] - Math.sin(f.ry ?? 0) * dx), c: COLORS[(i + k) % COLORS.length] }))), [fboxes]);
  const pools = useMemo<Item[]>(() => LAMPS.map(([x, z]) => ({ p: V3(x, 0.09, z), s: V3(9, 1, 9) })), []);
  const glowMat = useMemo(() => new THREE.MeshBasicMaterial({ map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }), []);
  glowMat.opacity = Math.min(0.9, night * 0.95) * 0.4;
  const birds = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!anim || reducedMotion || !birds.current) return;
    const t = clock.elapsedTime;
    birds.current.children.forEach((g, i) => { const a = t * (0.25 + i * 0.03) + i * 1.9; g.position.set(0 + Math.cos(a) * (30 + i * 4), 14 + Math.sin(t * 0.7 + i) * 1.2 + i, 5 + Math.sin(a) * (14 + i * 2)); g.rotation.y = -a; const f = Math.sin(t * 7 + i) * 0.5; g.children[0].rotation.z = f; g.children[1].rotation.z = -f; });
  });
  return (
    <group>
      <Inst geo={G.seat} items={benches} color="#8b6b4a" />
      <Inst geo={G.back} items={benches} color="#8b6b4a" />
      <Inst geo={G.hedge} items={hedges} color="#4d8f45" />
      <Inst geo={G.fbox} items={fboxes} color="#5c8f45" />
      <Inst geo={G.bloom} items={blooms} color="#ffffff" />
      {!low && <Inst geo={G.pool} items={pools} mat={glowMat} />}
      {/* plain-name signs above each shop door, facing the street */}
      {BUILDINGS.map((b) => {
        const [x, z] = front(b, 0, 0.9), r = b.rot ?? 0, nm = placeName(b.id);
        return (
          <group key={b.id} position={[x, Math.min(b.h * 0.34 + 1.6, 4.2), z]} rotation={[0, r, 0]}>
            <mesh><planeGeometry args={[3.6, 1.1]} /><meshStandardMaterial map={sign(nm, "#1d2530", "#ffffff")} roughness={0.6} emissive="#ffffff" emissiveMap={sign(nm, "#1d2530", "#ffffff")} emissiveIntensity={night * 0.7} side={THREE.DoubleSide} /></mesh>
          </group>
        );
      })}
      {JUNCTIONS.map((j, i) => <Signpost key={i} j={j} />)}
      <group ref={birds}>
        {Array.from({ length: 5 }).map((_, i) => (
          <group key={i}>
            <mesh position={[-0.3, 0, 0]}><boxGeometry args={[0.6, 0.03, 0.2]} /><meshStandardMaterial color="#3b3f47" /></mesh>
            <mesh position={[0.3, 0, 0]}><boxGeometry args={[0.6, 0.03, 0.2]} /><meshStandardMaterial color="#3b3f47" /></mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
