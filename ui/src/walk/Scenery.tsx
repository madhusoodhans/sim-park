import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { Anchor, BookOpen, Building2, Cross, BedDouble, GraduationCap, House, Landmark, Landmark as Bank, ShieldCheck, ShoppingCart, Coffee, TreePine, UtensilsCrossed, Wrench, Drama, Laptop, Film } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import * as THREE from "three";
import type { Group } from "three";
import { Inst } from "./Inst";
import type { Item } from "./Inst";
import { KitBuilding, KitProp, useKitMesh } from "./Kit";
import { Props } from "./Props";
import { asphalt, grass, repeated, slabs, crosswalk } from "./textures";
import { BUILDINGS, EAST_X, HOMES, LAMPS, PARK, POND, PROJECTOR, WEST_X } from "./world";
import { Landmarks } from "./Landmarks";
import { Furniture } from "./gfx/Furniture";
import { LampGlow, NearLamps, lampRy } from "./gfx/Lamps";
import { Atmosphere } from "./gfx/Particles";
void Anchor; void Bank;

export const ICONS: Record<string, LucideIcon> = {
  cafe: Coffee, supermarket: ShoppingCart, city_hall: Landmark, library: BookOpen, hospital: Cross, gym: BedDouble, garage: Wrench, restaurant: UtensilsCrossed, park: TreePine,
  bank: Landmark, office: Laptop, theatre: Drama, police: ShieldCheck, school: GraduationCap, homes: House, market: Building2, projector: Film,
};
export const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const G = { win: new THREE.BoxGeometry(1, 1, 1) };
void G;

export const Scenery = memo(function Scenery({ night, anim = true, hour, wet = 0, shadows = true, low = false }: { night: number; anim?: boolean; hour: number; wet?: number; shadows?: boolean; low?: boolean }) {
  void hour; void low;
  const root = useRef<Group>(null);
  useLayoutEffect(() => { root.current?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.Material).transparent && !m.userData.noshadow) m.receiveShadow = shadows; }); }, [shadows]);
  const asphaltMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9 }), []);
  asphaltMat.roughness = 0.9 - wet * 0.55;
  const mats = useRef(new Map<string, THREE.MeshStandardMaterial>());
  const tex = (key: string, t: THREE.Texture, rx: number, ry: number, c = "#ffffff", rough = 0.85) => { const k = `${key}:${rx}:${ry}:${c}`; let m = mats.current.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, map: repeated(t, rx, ry), roughness: rough }); mats.current.set(k, m); } m.roughness = rough - wet * 0.45; return m; };
  const lamp = useKitMesh("roads/light-square");
  const lampMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3a3f47", metalness: 0.55, roughness: 0.42 }), []);
  const lampItems = useMemo<Item[]>(() => LAMPS.map(([x, z]) => ({ p: [x, 0, z], s: [8, 8, 8], ry: lampRy(x, z) })), []);
  const marks = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (let x = -74; x < 74; x += 6) out.push({ p: [x, 0.075, 0], s: [3, 0.02, 0.18] });                          // high street centre line
    for (let z = -50; z < 52; z += 6) if (Math.abs(z) > 6) out.push({ p: [WEST_X, 0.075, z], s: [0.18, 0.02, 3] });
    for (let z = 6; z < 56; z += 6) out.push({ p: [EAST_X, 0.075, z], s: [0.18, 0.02, 3] });
    return out;
  }, []);
  const cw = useMemo(() => [[WEST_X - 5.2, 0, "h"], [WEST_X + 5.2, 0, "h"], [EAST_X + 5.2, 0, "h"], [WEST_X, 6.2, "v"], [WEST_X, -6.2, "v"]] as [number, number, string][], []);
  return (
    <group ref={root}>
      {/* grass, streets and sidewalks */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow material={tex("grass", grass(), 30, 24, "#c9e8a8", 1)}><planeGeometry args={[240, 190]} /></mesh>
      {[-5.5, 5.5].map((z) => <mesh key={z} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, z]} receiveShadow material={tex("slab", slabs(), 68, 1.5)}><planeGeometry args={[150, 3.1]} /></mesh>)}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} receiveShadow material={tex("asp", asphalt(), 37.5, 2, "#ffffff", 0.9)}><planeGeometry args={[150, 8]} /></mesh>
      {[-5.5, 5.5].map((o) => <mesh key={o} rotation={[-Math.PI / 2, 0, 0]} position={[WEST_X + o, 0.05, 0]} receiveShadow material={tex("slab", slabs(), 1.5, 47)}><planeGeometry args={[3.1, 100]} /></mesh>)}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[WEST_X, 0.07, 0]} receiveShadow material={tex("asp", asphalt(), 2, 25, "#ffffff", 0.9)}><planeGeometry args={[8, 100]} /></mesh>
      {[-5.5, 5.5].map((o) => <mesh key={o} rotation={[-Math.PI / 2, 0, 0]} position={[EAST_X + o, 0.05, 27]} receiveShadow material={tex("slab", slabs(), 1.5, 27)}><planeGeometry args={[3.1, 54]} /></mesh>)}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[EAST_X, 0.07, 26]} receiveShadow material={tex("asp", asphalt(), 2, 13.7, "#ffffff", 0.9)}><planeGeometry args={[8, 52]} /></mesh>
      {cw.map(([x, z, o], i) => <mesh key={i} rotation={[-Math.PI / 2, 0, o === "v" ? Math.PI / 2 : 0]} position={[x, 0.085, z]} receiveShadow material={tex("cw", crosswalk(), 1, 1, "#ffffff", 0.8)}><planeGeometry args={[3, 7.4]} /></mesh>)}
      <Inst geo={G.win} items={marks} color="#f4efe1" />
      {/* park: lawn, path and pond */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[PARK.x, 0.03, PARK.z]} receiveShadow material={tex("lawn", grass(), 6, 8, "#b4e08a", 1)}><planeGeometry args={[PARK.hw * 2, PARK.hd * 2]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[PARK.x, 0.05, PARK.z - 4]} receiveShadow material={tex("slab", slabs(), 1.2, 6)}><planeGeometry args={[2.4, 14]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[POND.x, 0.06, POND.z]} scale={[POND.rx + 0.7, POND.rz + 0.7, 1]}><circleGeometry args={[1, 32]} /><meshStandardMaterial color="#d9cfa8" roughness={1} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[POND.x, 0.09, POND.z]} scale={[POND.rx, POND.rz, 1]}><circleGeometry args={[1, 32]} /><meshStandardMaterial color="#4f9fc8" roughness={0.15} metalness={0.2} emissive="#0b4a6a" emissiveIntensity={0.3} /></mesh>
      {/* buildings, homes and parked cars */}
      {[...BUILDINGS, ...HOMES].map((b) => <KitBuilding key={b.kind} b={b} night={night} shadows={shadows} />)}
      {/* trees and street lights */}
      <Inst geo={lamp.geo} mat={lampMat} items={lampItems} cast />
      <Landmarks night={night} />
      <Props night={night} wet={wet} low={low} anim={anim} />
      <Furniture anim={anim} />
      <NearLamps night={night} />
      <LampGlow night={night} />
      <Atmosphere night={night} />
    </group>
  );
});

export const PLACE_LABELS: { id: string; pos: [number, number, number] }[] = [
  ...BUILDINGS.map((b) => ({ id: b.id, pos: [b.x, Math.min(b.h + 1.6, 13), b.z] as [number, number, number] })),
  { id: "park", pos: [PARK.x, 5, PARK.z] }, { id: "projector", pos: [PROJECTOR.x, 6.2, PROJECTOR.z] }, { id: "homes", pos: [EAST_X + 7.5, 9, 19] },
];
