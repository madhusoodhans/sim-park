import { rt } from "../hooks";
import { useFrame, useThree } from "@react-three/fiber";
import { Humanoid } from "../Humanoid";
import { castIds, useSpec } from "./cast";
import type { Anim } from "../Humanoid";

/* Debug lineup: ?lineup=1 shows the villains and key holders, ?lineup=town a mixed set of residents by job, ?lineup=all both, ?lineup=cast everybody in cast.json.
   ?lx= and ?lz= move the row (default near the spawn point), ?talk=ID makes one person talk, ?greet=ID makes one wave. */
const TOWN: [string, string][] = [
  ["andrew", "police officer"], ["sarah", "doctor"], ["monica", "nurse"], ["joshua", "mechanic"], ["hannah", "mechanic"], ["cathy", "café owner"], ["carl", "chef"], ["lily", "waitress"],
  ["susan", "mayor"], ["tony", "teller"], ["laura", "city clerk"], ["mark", "school principal"], ["julie", "teacher"], ["nick", "freelance developer"], ["rachel", "QA engineer"], ["ryan", "park ranger"],
  ["frank", "butcher and fish counter manager"], ["leo", "musician"], ["mia", "student"], ["katie", "shuttle driver"], ["danny", "trainer"], ["adam", "reporter"], ["chris", "caretaker"], ["steve", "stage technician"],
  ["olivia", "midwife"], ["richard", "head librarian"], ["zoe", "park maintenance"], ["john", "retired teacher"],
];
const KEYS = ["gideon", "dolly", "pip", "marguerite", "grace", "michael", "helen", "george", "karen", "joshua", "cathy", "walter"];
const CAFE: [string, string][] = ["cathy", "donna", "chloe", "lucy", "pip", "lily", "adam", "alice", "leo", "mia", "tim", "katie"].map((i) => [i, "resident"]);
const STILL = { current: { walk: 0, speed: 0, talk: false, paused: false } as Anim };

/** ?lcam=INDEX&lcd=DIST&lch=HEIGHT&lcs=SIDE puts the camera in front of one person (for close-ups); person INDEX counts from 0 along the row */
function LineupCam({ x, z, i, d, hgt, side, abs }: { x: number; z: number; i: number; d: number; hgt: number; side: number; abs?: number[][] }) {
  const { camera } = useThree();
  const px = x + (i % 7) * 1.5, pz = z + Math.floor(i / 7) * 2.2;
  (rt.walk as unknown as { tourOn: boolean }).tourOn = true;
  useFrame(() => { if (abs) { camera.position.set(abs[0][0], abs[0][1], abs[0][2]); camera.lookAt(abs[1][0], abs[1][1], abs[1][2]); } else { camera.position.set(px + side, hgt, pz - d); camera.lookAt(px, hgt - 0.05, pz); } });
  return null;
}
/** crowd: 20 residents spread over a 5 x 4 block that walks away from the camera (positions are relative to x,z) */
const crowdAt = (i: number): [number, number] => [x0(i), z0(i)];
const x0 = (i: number) => (i % 5) * 2.6 + ((i * 7) % 3) * 0.5, z0 = (i: number) => Math.floor(i / 5) * 4.5 + ((i * 5) % 4) * 0.6;

export function Lineup({ mode, x, z, talk, greet }: { mode: string; x: number; z: number; talk?: string | null; greet?: string | null }) {
  useSpec("gideon", "x", "npc");   // re-render when cast.json arrives
  const q = new URLSearchParams(location.search), lc = q.get("lcam");
  const keys = KEYS.map((id) => [id, "resident"] as [string, string]);
  const crowd = mode === "crowd", list = mode === "none" ? [] : mode === "cast" ? castIds().map((id) => [id, "resident"] as [string, string]) : mode === "cafe" ? CAFE : mode === "town" ? TOWN : mode === "all" ? [...keys, ...TOWN] : crowd ? [...keys.slice(0, 5), ...TOWN.slice(0, 15)] : keys;
  const pa = q.get("lcp")?.split(",").map(Number), ta = q.get("lct")?.split(",").map(Number);
  return (
    <>
      {(lc != null || pa) && <LineupCam abs={pa && ta ? [pa, ta] : undefined} x={x} z={z} i={Number(lc ?? 0)} d={Number(q.get("lcd") ?? 3)} hgt={Number(q.get("lch") ?? 1.2)} side={Number(q.get("lcs") ?? 0)} />}
      {list.map(([id, role], i) => {
        const anim = { current: { walk: 0, speed: 0, talk: id === talk, paused: false, greet: id === greet ? performance.now() + 1e9 : undefined } as Anim };
        void STILL;
        return <group key={id} position={crowd ? [x + crowdAt(i)[0], 0, z + crowdAt(i)[1]] : [x + (i % 7) * 1.5, 0, z + Math.floor(i / 7) * 2.2]} rotation={[0, crowd ? Math.PI * 0.85 + (i % 3) * 0.5 : Number(q.get("lry") ?? Math.PI), 0]}><Humanoid id={id} role={role} anim={anim} /></group>;
      })}
    </>
  );
}
