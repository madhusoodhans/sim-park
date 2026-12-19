import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Anchor, BookOpen, Building2, Cross, BedDouble, GraduationCap, House, Landmark, Landmark as Bank, ShieldCheck, ShoppingCart, Coffee, TreePine, UtensilsCrossed, Wrench, Drama, Laptop, Film } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import * as THREE from "three";
import type { Group } from "three";
import { BUILDINGS, BOAT, PARK, SPOTS3 } from "./world";
import { SEA_LEVEL, SPECS, JETTY_ARM, JETTY_RECT, SHORE_Z, POND_C, LIGHTHOUSE } from "./island/layout";
import type { Spec } from "./island/layout";
import { Bld } from "./island/geo";
import { addBuildings, LIGHT_Y } from "./island/buildings";
import { buildProps } from "./island/props";
import { setNight, matFor, signTex } from "./island/mats";
import { boatGroup } from "./island/boat";
import { finaleRefs } from "./island/finale";
import { Terrain } from "./island/Terrain";
import { Sea } from "./island/Sea";
import { Vegetation, Glb } from "./island/Veg";
import type { Pt } from "./island/Veg";
import { useQuality } from "./quality";
import { LampGlow, NearLamps } from "./gfx/Lamps";
import { Atmosphere } from "./gfx/Particles";
import { Finale } from "./island/Finale";
import { Arrival } from "./island/Arrival";
import { Clues } from "./island/Clues";
void Anchor; void Bank;

export const ICONS: Record<string, LucideIcon> = {
  cafe: Coffee, supermarket: ShoppingCart, city_hall: Landmark, library: BookOpen, hospital: Cross, gym: BedDouble, garage: Wrench, restaurant: UtensilsCrossed, park: TreePine,
  bank: Landmark, office: Laptop, theatre: Drama, police: ShieldCheck, school: GraduationCap, homes: House, market: Building2, projector: Film,
};
export const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const place = (s: Spec, u: number, t: number): { x: number; z: number } => ({ x: s.x + Math.sin(s.ry) * (s.d / 2 + t) + Math.cos(s.ry) * u, z: s.z + Math.cos(s.ry) * (s.d / 2 + t) - Math.sin(s.ry) * u });
const spec = (k: string) => SPECS.find((s) => s.key === k)!;

function props(): Record<string, Pt[]> {
  const P = (x: number, z: number, ry = 0, s = 1): Pt => ({ x, z, ry, s });
  const doorPlants: Pt[] = [], baskets: Pt[] = [], chalk: Pt[] = [], benches: Pt[] = [], barrels: Pt[] = [], crates: Pt[] = [], buoys: Pt[] = [], tables: Pt[] = [], stools: Pt[] = [], flowersPots: Pt[] = [];
  for (const s of SPECS) {
    if (s.id === "homes" && s.feat === "stilts") continue;
    for (const u of [-(s.doorU ?? 0) - 1.5 + (s.doorU ?? 0) * 0, (s.doorU ?? 0) + 1.5]) { const p = place(s, u, 0.55); doorPlants.push(P(p.x, p.z, s.ry + 0.4 * u, 0.9)); }
  }
  for (const k of ["cafe", "diner"]) { const s = spec(k), p = place(s, s.w / 2 - 1.4, 1.0); chalk.push(P(p.x, p.z, s.ry + 0.3, 1)); }
  { const s = spec("store"); for (const [u, t, r] of [[-s.w / 2 + 1.0, 1.5, 0.2], [s.w / 2 - 1.2, 1.6, -0.3]] as number[][]) { const p = place(s, u, t); barrels.push(P(p.x, p.z, r)); } const p2 = place(s, s.w / 2 - 2.2, 1.5); crates.push(P(p2.x, p2.z, 0.4)); }
  for (const [x, z, r] of [[GREEN.x - 6, GREEN.z + 7.5, 0], [GREEN.x + 6, GREEN.z + 7.5, 0], [GREEN.x - 8.5, GREEN.z - 4, Math.PI / 2], [GREEN.x + 8.5, GREEN.z + 3, -Math.PI / 2], [GREEN.x, GREEN.z - 7, Math.PI]] as number[][]) benches.push(P(x, z, r));
  const sb = spec("bank"), pb = place(sb, 4.8, 0.6); benches.push(P(pb.x, pb.z, sb.ry));
  const sh = spec("hall"), ph = place(sh, -6.8, 0.8); benches.push(P(ph.x, ph.z, sh.ry));
  tables.push(P(GREEN.x - 3, GREEN.z + 5.6, 0.2), P(GREEN.x + 3.5, GREEN.z - 5.5, 1.2));
  for (const m of [-18, -13, -8]) baskets.push(P(m + 0.4, 8.55 - 1.2, 0.3), P(m - 0.4, 8.55 - 1.0, 1.3));
  // harbour
  const jz = SHORE_Z;
  barrels.push(P(-1, 44, 0.2), P(-19.8, 44.6, 0));   // (the jetty cargo is built in island/props.ts so it sits on the deck)
  crates.push(P(-4, 45.5, 0.3), P(-20, 42, 0.8));
  buoys.push(P(-12.6, jz + 10.9, 0, 0.5), P(-17, 41.4, 0, 0.6), P(-17.2, 42.3, 0, 0.5), P(5.3, 44.2, 0, 0.55));
  stools.push(P(-16.2, 45, 0), P(5.9, 44.8, 0.5));
  return { doorPlants, baskets, chalk, benches, barrels, crates, buoys, tables, stools, flowersPots };
}
const GREEN = { x: PARK.x, z: PARK.z };

function Bob({ children, amp = 0.05, ph = 0, pos, ry = 0 }: { children: React.ReactNode; amp?: number; ph?: number; pos: [number, number, number]; ry?: number }) {
  const g = useRef<Group>(null);
  useFrame(({ clock }) => { const t = reduced ? 0 : clock.elapsedTime + ph; if (g.current) { g.current.position.y = pos[1] + Math.sin(t * 1.3) * amp; g.current.rotation.z = Math.sin(t * 0.9) * 0.025; g.current.rotation.x = Math.sin(t * 1.1 + 1) * 0.015; } });
  return <group ref={g} position={pos} rotation={[0, ry, 0]}>{children}</group>;
}

function Boats() {
  const esc = useMemo(() => boatGroup({ len: 7.2, beam: 2.5, top: "#d9cfb6", band: "#26486e", cabin: true, cabinCol: "#e2d9c2", roofCol: "#2c4a6b" }), []);
  const small = useMemo(() => [boatGroup({ len: 3.8, beam: 1.5, top: "#f1e9d4", band: "#c9453a" }), boatGroup({ len: 3.6, beam: 1.5, top: "#e9d9a8", band: "#2f7d6a" }), boatGroup({ len: 4.2, beam: 1.6, top: "#f4f0e6", band: "#2f6aa8" })], []);
  const fish = useMemo(() => [boatGroup({ len: 6.4, beam: 2.3, top: "#f3efe4", band: "#b9473a", cabin: true, cabinCol: "#e9e2d0", roofCol: "#7a3a30" }), boatGroup({ len: 5.8, beam: 2.1, top: "#f2ecda", band: "#2f7d8a", cabin: true, cabinCol: "#f4efe0", roofCol: "#2f5a66" })], []);
  const g = useRef<Group>(null);
  useEffect(() => { finaleRefs.boat = g.current; return () => { finaleRefs.boat = null; }; }, []);
  const y = SEA_LEVEL + 0.2;
  return (
    <>
      <group ref={g} position={[BOAT.x, y, BOAT.z]} rotation={[0, BOAT.ry, 0]}><BobInner><primitive object={esc} /></BobInner></group>
      <Bob pos={[JETTY_ARM.x0 + 2.2, y, JETTY_ARM.z + 2.8]} ry={1.55} amp={0.04}><primitive object={small[0]} /></Bob>
      <Bob pos={[JETTY_ARM.x0 + 6.2, y, JETTY_ARM.z + 2.8]} ry={1.62} ph={2} amp={0.04}><primitive object={small[1]} /></Bob>
      <Bob pos={[JETTY_ARM.x0 + 4.2, y, JETTY_ARM.z - 2.8]} ry={-1.57} ph={4} amp={0.04}><primitive object={small[2]} /></Bob>
      <Bob pos={[-24, y, SHORE_Z + 18]} ry={0.5} ph={1} amp={0.06}><primitive object={fish[0]} /></Bob>
      <Bob pos={[9, y, SHORE_Z + 24]} ry={2.4} ph={3} amp={0.06}><primitive object={fish[1]} /></Bob>
    </>
  );
}
function BobInner({ children }: { children: React.ReactNode }) {
  const g = useRef<Group>(null);
  useFrame(({ clock }) => { const t = reduced ? 0 : clock.elapsedTime; const f = finaleRefs.boat; if (g.current && f && !(f.userData.free)) { g.current.position.y = Math.sin(t * 1.3) * 0.04; g.current.rotation.z = Math.sin(t * 0.9) * 0.02; } });
  return <group ref={g}>{children}</group>;
}

function BoatYard() {
  const hull = useMemo(() => boatGroup({ len: 7.4, beam: 2.6, top: "#efe6d0", band: "#9a3a30", low: "#3a5a4a" }), []);
  // cradle in the hull frame (local z = hull axis): two bunks with side blocks + a keel timber, hull keel at y 1.19
  const st = useMemo(() => {
    const b = new Bld(); b.setT(14.5, 0, 41, 0.35 + Math.PI / 2);
    for (const z of [-2.2, 1.4]) {
      b.box("darkWood", -1.3, 0, z - 0.14, 1.3, 0.12, z + 0.14, "#6a5238");                      // sleeper on the ground
      for (const x of [-0.85, 0.85]) b.box("darkWood", x - 0.07, 0.12, z - 0.07, x + 0.07, 1.26, z + 0.07, "#7a6248");   // legs up to the bilge
      b.box("darkWood", -0.07, 0.12, z - 0.07, 0.07, 1.05, z + 0.07, "#7a6248");                 // keel post
      b.box("darkWood", -1.0, 1.1, z - 0.06, 1.0, 1.18, z + 0.06, "#6a5238");                    // cross tie
    }
    b.box("darkWood", -0.1, 1.05, -3.0, 0.1, 1.185, 1.5, "#6a5238");                              // keel timber
    return b.build();
  }, []);
  return <><group position={[14.5, 1.75, 41]} rotation={[0, 0.35 + Math.PI / 2, 0]}><primitive object={hull} /></group>{st.map((m, i) => <primitive key={i} object={m} />)}</>;
}

/** two small dinghies pulled up on the sand, one upturned */
function Dinghies() {
  const hulls = useMemo(() => [
    { g: boatGroup({ len: 3.3, beam: 1.45, top: "#e9dfc6", band: "#2f6f8a", low: "#8a3a30", deck: "#b89a6a" }), p: [-17.5, 0.37, SHORE_Z - 5.8] as [number, number, number], r: [0, 0.7, 0.03] as [number, number, number] },
    { g: boatGroup({ len: 3.0, beam: 1.35, top: "#d9c9a0", band: "#9a3a30", low: "#3a5a4a", deck: "#a88a5a" }), p: [-1.2, 0.36, SHORE_Z - 3.2] as [number, number, number], r: [0, -0.5, -0.03] as [number, number, number] },
  ], []);
  return <>{hulls.map((h, i) => <group key={i} position={h.p} rotation={h.r}><primitive object={h.g} /></group>)}</>;
}

function Pond() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3a8a9a", roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.82, envMapIntensity: 1.6 }), []);
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[POND_C.x, -0.32, POND_C.z]} scale={[POND_C.rx * 1.02, POND_C.rz * 1.02, 1]} material={mat}><circleGeometry args={[1, 40]} /></mesh>;
}

function Lighthouse({ night }: { night: number }) {
  const beam = useRef<THREE.Mesh>(null), lamp = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => { if (beam.current) beam.current.rotation.y = clock.elapsedTime * 0.9; });
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ffe8b0", transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }), []);
  mat.opacity = night * 0.22;
  const geo = useMemo(() => { const g = new THREE.ConeGeometry(5, 70, 16, 1, true); g.rotateZ(-Math.PI / 2); g.translate(35, 0, 0); return g; }, []);
  return (
    <group position={[LIGHTHOUSE.x, LIGHT_Y, LIGHTHOUSE.z]}>
      {night > 0.05 && <mesh ref={beam} geometry={geo} material={mat} frustumCulled={false} />}
      <pointLight ref={lamp} color="#ffd89a" intensity={night * 60} distance={40} decay={2} />
    </group>
  );
}

function DistantIslands() {
  const mats = useMemo(() => new THREE.MeshLambertMaterial({ color: "#7f9fa8", flatShading: true }), []);
  const geo = useMemo(() => { const g = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, p.getY(i) * (1 + 0.35 * Math.sin(x * 4) * Math.cos(z * 3))); } g.computeVertexNormals(); return g; }, []);
  const items: [number, number, number, number][] = [[-700, 420, 120, 30], [620, 600, 170, 40], [-150, 900, 200, 30], [950, -250, 160, 50], [-900, -150, 150, 36], [250, -900, 190, 32]];
  return <>{items.map(([x, z, r, h], i) => <mesh key={i} geometry={geo} material={mats} position={[x, SEA_LEVEL - 1, z]} scale={[r, h, r * 0.7]} rotation={[0, i, 0]} />)}</>;
}

export const Scenery = memo(function Scenery({ night, anim = true, hour, wet = 0, shadows = true, low = false }: { night: number; anim?: boolean; hour: number; wet?: number; shadows?: boolean; low?: boolean }) {
  void anim;
  const q = useQuality();
  const cloud = 0.22;
  const root = useRef<Group>(null);
  const meshes = useMemo(() => { signTex(); const b = new Bld(); addBuildings(b); buildProps(b); return b.build(); }, []);
  useEffect(() => { (window as unknown as Record<string, unknown>).__islandMeshes = meshes;
    (window as unknown as Record<string, unknown>).__islandHide = (n: string, v: boolean) => meshes.forEach((m) => { if (m.name === "island_" + n) m.visible = v; });
    (window as unknown as Record<string, unknown>).__islandTris = () => Object.fromEntries(meshes.map((m) => [m.name, Math.round(m.geometry.attributes.position.count / 3)])); }, [meshes]);
  useLayoutEffect(() => { meshes.forEach((m) => { m.castShadow = shadows; }); }, [meshes, shadows]);
  useEffect(() => { setNight(night); }, [night]);
  matFor("tin").roughness = 0.55 - wet * 0.3;
  const P = useMemo(props, []);
  return (
    <group ref={root}>
      <Terrain shadows={shadows} />
      {!low || true ? <Sea hour={hour} cloud={cloud} /> : null}
      {meshes.map((m) => <primitive key={m.uuid} object={m} />)}
      <Boats />
      <Finale />
      <Arrival />
      <Clues />
      <BoatYard />
      <Dinghies />
      <Pond />
      <Lighthouse night={night} />
      <DistantIslands />
      <Vegetation q={q} />
      <Glb model="potted_plant_01" cast={false} items={P.doorPlants} wind={0.03} hmax={1.3} />
      <Glb model="wicker_basket_01" cast={false} items={P.baskets} />
      <Glb model="painted_wooden_bench" items={P.benches} />
      <Glb model="wooden_barrels_01" items={P.barrels} />
      <Glb model="wooden_crate_01" items={P.crates} />
      <Glb model="ocean_buoy" items={P.buoys} />
      <Glb model="wooden_picnic_table" items={P.tables} />
      <Glb model="wooden_stool_01" items={P.stools} />
      <NearLamps night={night} />
      <LampGlow night={night} />
      <Atmosphere night={night} />
    </group>
  );
});

export const PLACE_LABELS: { id: string; pos: [number, number, number] }[] = [
  ...BUILDINGS.map((b) => ({ id: b.id, pos: [b.x, Math.min(b.h + 1.6, 9), b.z] as [number, number, number] })),
  { id: "park", pos: [PARK.x, 5, PARK.z] }, { id: "projector", pos: [BOAT.x, 5.2, BOAT.z] }, { id: "homes", pos: [43, 6.5, 17] }, { id: "market", pos: [-14, 4.5, 8.5] },
];
void SPOTS3; void JETTY_RECT;
