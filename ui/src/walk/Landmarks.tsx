import { useMemo } from "react";
import * as THREE from "three";
import { glow } from "./textures";
import { useQuality } from "./quality";
import { BUILDINGS, PROJECTOR, WELCOME } from "./world";
import type { Box } from "./world";

/* Escape Sim Park landmarks: the welcome sign at the town entrance, the old projector booth by the Theatre,
   and the Motel / Diner dressing (the `gym` and `restaurant` buildings keep their ids). Original art, all primitives. */

const cache = new Map<string, THREE.CanvasTexture>();
interface Line { t: string; px: number; color: string; y: number }
/** a painted board: background, inner border and centred text lines */
function plaque(key: string, w: number, h: number, bg: string, border: string, lines: Line[], font = "700"): THREE.CanvasTexture {
  const hit = cache.get(key); if (hit) return hit;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = border; g.lineWidth = Math.max(4, w / 90); g.strokeRect(g.lineWidth * 2, g.lineWidth * 2, w - g.lineWidth * 4, h - g.lineWidth * 4);
  g.textAlign = "center"; g.textBaseline = "middle";
  for (const l of lines) { g.fillStyle = l.color; g.font = `${font} ${l.px}px Inter, system-ui, sans-serif`; g.fillText(l.t, w / 2, l.y); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  cache.set(key, t); return t;
}
const stripes = (key: string, a: string, b: string, n: number) => {
  const hit = cache.get(key); if (hit) return hit;
  const c = document.createElement("canvas"); c.width = 256; c.height = 64; const g = c.getContext("2d")!;
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect((i * 256) / n, 0, 256 / n, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; cache.set(key, t); return t;
};

const nb = (id: string) => BUILDINGS.find((b) => b.id === id)!;
/** a point in front of a building's door: `out` metres in front of the wall, `side` metres to the right of the door */
function front(b: Box, side: number, out: number): [number, number] {
  const r = b.rot ?? 0, fx = Math.sin(r), fz = Math.cos(r);
  const depth = (Math.abs(fx) > 0.5 ? b.w : b.d) / 2;
  return [b.x + fx * (depth + out) + Math.cos(r) * side, b.z + fz * (depth + out) - Math.sin(r) * side];
}

function Board({ tex, w, h, night, glowAmt = 0.8 }: { tex: THREE.Texture; w: number; h: number; night: number; glowAmt?: number }) {
  return (
    <mesh castShadow>
      <boxGeometry args={[w, h, 0.12]} />
      <meshStandardMaterial attach="material-0" color="#2a2a30" /><meshStandardMaterial attach="material-1" color="#2a2a30" /><meshStandardMaterial attach="material-2" color="#2a2a30" /><meshStandardMaterial attach="material-3" color="#2a2a30" />
      <meshStandardMaterial attach="material-4" map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.08 + night * glowAmt * 2.4} roughness={0.6} />
      <meshStandardMaterial attach="material-5" color="#2a2a30" />
    </mesh>
  );
}

function WelcomeSign({ night }: { night: number }) {
  const tex = useMemo(() => plaque("welcome", 1024, 352, "#1f6b4a", "#f6efd2", [{ t: "Welcome to", px: 82, color: "#f6efd2", y: 100 }, { t: "SIM PARK", px: 176, color: "#ffffff", y: 220 }, { t: "Please stay as long as you like", px: 44, color: "#f2c14a", y: 305 }]), []);
  return (
    <group position={[WELCOME.x, 0, WELCOME.z]} rotation={[0, WELCOME.ry, 0]}>
      {[-2.9, 2.9].map((x) => <mesh key={x} position={[x, 1.7, -0.15]} castShadow><boxGeometry args={[0.28, 3.4, 0.28]} /><meshStandardMaterial color="#6b4a2f" roughness={0.9} /></mesh>)}
      <group position={[0, 3.3, 0]}><Board tex={tex} w={7} h={2.4} night={night} /></group>
      <mesh position={[0, 4.65, 0]}><boxGeometry args={[7.3, 0.14, 0.3]} /><meshStandardMaterial color="#4a3320" /></mesh>
      {/* flower beds under the board */}
      {[-1.8, 0, 1.8].map((x, i) => (
        <group key={x} position={[x, 0, 0.9]}>
          <mesh position={[0, 0.2, 0]}><boxGeometry args={[1.5, 0.4, 0.6]} /><meshStandardMaterial color="#7a5232" /></mesh>
          {[-0.5, -0.17, 0.17, 0.5].map((dx, k) => <mesh key={k} position={[dx, 0.5, 0]}><sphereGeometry args={[0.17, 8, 6]} /><meshStandardMaterial color={["#e8738a", "#f2c14a", "#ffffff", "#7a5aa8"][(i + k) % 4]} /></mesh>)}
        </group>
      ))}
      {/* two small lamps that light the board after dark */}
      {[-2.2, 2.2].map((x) => <mesh key={x} position={[x, 4.3, 0.45]}><sphereGeometry args={[0.1, 8, 6]} /><meshBasicMaterial color={night > 0.4 ? [3, 2.5, 1.4] : [0.35, 0.35, 0.3]} /></mesh>)}
    </group>
  );
}

function ProjectorBooth({ night }: { night: number }) {
  const P = PROJECTOR;
  const marquee = useMemo(() => plaque("marquee", 768, 200, "#3a1220", "#f2c14a", [{ t: "OLD PROJECTOR", px: 84, color: "#ffe9a8", y: 74 }, { t: "One last showing", px: 50, color: "#f2c14a", y: 148 }]), []);
  const glowTex = useMemo(() => glow(), []);
  const bulbs = useMemo(() => Array.from({ length: 12 }, (_, i) => -1.5 + (i * 3) / 11), []);
  const beam = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ffe2a0", transparent: true, opacity: 0.16 + night * 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), [night]);
  return (
    <group position={[P.x, 0, P.z]}>
      {/* body, roof and plinth */}
      <mesh position={[0, 0.15, 0]} receiveShadow><boxGeometry args={[P.w + 0.5, 0.3, P.d + 0.5]} /><meshStandardMaterial color="#6d6862" roughness={1} /></mesh>
      <mesh position={[0, 1.75, 0]} castShadow receiveShadow><boxGeometry args={[P.w, 3.0, P.d]} /><meshStandardMaterial color="#5a3d52" roughness={0.85} /></mesh>
      <mesh position={[0, 3.35, 0]} castShadow><boxGeometry args={[P.w + 0.5, 0.25, P.d + 0.5]} /><meshStandardMaterial color="#2a2030" roughness={0.8} /></mesh>
      {/* film reels on the roof */}
      {[-0.7, 0.7].map((x, i) => (
        <group key={x} position={[x, 4.1 + i * 0.3, 0.2]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh castShadow><cylinderGeometry args={[0.62, 0.62, 0.1, 20]} /><meshStandardMaterial color="#c9ccd2" metalness={0.4} roughness={0.4} /></mesh>
          {[0, 1, 2, 3, 4, 5].map((k) => <mesh key={k} position={[Math.cos((k * Math.PI) / 3) * 0.36, 0.06, Math.sin((k * Math.PI) / 3) * 0.36]}><cylinderGeometry args={[0.12, 0.12, 0.04, 10]} /><meshStandardMaterial color="#3a3f48" /></mesh>)}
          <mesh position={[0, 0.07, 0]}><cylinderGeometry args={[0.09, 0.09, 0.06, 10]} /><meshStandardMaterial color="#8a8f98" /></mesh>
        </group>
      ))}
      <mesh position={[-0.7, 3.62, 0.2]}><boxGeometry args={[0.1, 0.6, 0.1]} /><meshStandardMaterial color="#2a2030" /></mesh><mesh position={[0.7, 3.62, 0.2]}><boxGeometry args={[0.1, 0.8, 0.1]} /><meshStandardMaterial color="#2a2030" /></mesh>
      {/* front: marquee with chaser bulbs, glowing window, door */}
      <group position={[0, 2.75, P.d / 2 + 0.22]}>
        <Board tex={marquee} w={3.1} h={0.82} night={night} glowAmt={0.9} />
        {bulbs.map((x, i) => (
          <group key={i}>
            <mesh position={[x, 0.46, 0.04]}><sphereGeometry args={[0.045, 6, 4]} /><meshBasicMaterial color={(i + (night > 0.4 ? 1 : 0)) % 2 ? [night > 0.3 ? 3.2 : 1, night > 0.3 ? 2.4 : 0.8, night > 0.3 ? 0.8 : 0.3] : [night > 0.3 ? 3 : 1, night > 0.3 ? 2.9 : 0.95, night > 0.3 ? 2.4 : 0.8]} /></mesh>
            <mesh position={[x, -0.46, 0.04]}><sphereGeometry args={[0.045, 6, 4]} /><meshBasicMaterial color={(i + (night > 0.4 ? 0 : 1)) % 2 ? [night > 0.3 ? 3.2 : 1, night > 0.3 ? 2.4 : 0.8, night > 0.3 ? 0.8 : 0.3] : [night > 0.3 ? 3 : 1, night > 0.3 ? 2.9 : 0.95, night > 0.3 ? 2.4 : 0.8]} /></mesh>
          </group>
        ))}
      </group>
      <mesh position={[-0.75, 1.45, P.d / 2 + 0.02]}><planeGeometry args={[1.0, 0.8]} /><meshStandardMaterial color="#ffd27a" emissive="#ffb347" emissiveIntensity={0.9 + night * 2.2} /></mesh>
      <mesh position={[0.75, 1.0, P.d / 2 + 0.02]}><planeGeometry args={[0.9, 1.7]} /><meshStandardMaterial color="#2b1d26" roughness={0.7} /></mesh>
      <mesh position={[0.45, 1.0, P.d / 2 + 0.05]}><sphereGeometry args={[0.05, 6, 6]} /><meshStandardMaterial color="#e0b43e" metalness={0.6} roughness={0.3} /></mesh>
      {/* a soft beam from the window to the pavement, and a glow where the player stands to use it */}
      <mesh position={[-0.75, 0.95, P.d / 2 + 1.6]} rotation={[Math.PI / 2 + 0.35, 0, 0]} material={beam}><coneGeometry args={[0.9, 3.4, 14, 1, true]} /></mesh>
      <mesh position={[P.useX - P.x, 0.12, P.useZ - P.z]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[3.6, 3.6]} /><meshBasicMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.35 + night * 0.4} /></mesh>
    </group>
  );
}

/** Motel: a roadside pylon sign and a strip of numbered room doors across the front */
function Motel({ night }: { night: number }) {
  const b = nb("gym");
  const pylon = useMemo(() => plaque("motel", 384, 640, "#10243a", "#ff5a5a", [{ t: "MOTEL", px: 98, color: "#ff8a8a", y: 130 }, { t: "Rooms", px: 62, color: "#ffe9a8", y: 290 }, { t: "VACANCY", px: 64, color: "#7fe3a0", y: 470 }, { t: "Room 6", px: 46, color: "#ffffff", y: 560 }]), []);
  const doors = useMemo(() => plaque("motel-doors", 1024, 128, "#1f7f86", "#e8f6f4", [{ t: "1    2    3    4    5    6", px: 70, color: "#ffffff", y: 68 }]), []);
  const [px, pz] = front(b, 3.6, 0.9), [dx, dz] = front(b, 0, 0.12);
  const r = b.rot ?? 0;
  return (
    <>
      <group position={[px, 0, pz]} rotation={[0, r, 0]}>
        <mesh position={[0, 2.6, 0]} castShadow><cylinderGeometry args={[0.08, 0.1, 5.2, 6]} /><meshStandardMaterial color="#59616b" /></mesh>
        <group position={[0, 5.2, 0]}><Board tex={pylon} w={1.5} h={2.5} night={night} glowAmt={1} /></group>
      </group>
      <group position={[dx, 3.0, dz]} rotation={[0, r, 0]}><mesh><boxGeometry args={[b.w * 0.92, 0.5, 0.1]} /><meshStandardMaterial map={doors} emissiveMap={doors} emissive="#ffffff" emissiveIntensity={0.15 + night * 0.5} /></mesh></group>
    </>
  );
}

/** Diner: a red and white awning over the door and a neon sign standing on the roof */
function Diner({ night }: { night: number }) {
  const b = nb("restaurant");
  const awn = useMemo(() => stripes("awning", "#d9342f", "#f7f2e6", 10), []);
  const neon = useMemo(() => plaque("diner", 768, 256, "#1b1220", "#5ad1ff", [{ t: "DINER", px: 150, color: "#ff7ab8", y: 100 }, { t: "open late", px: 56, color: "#7fe3ff", y: 200 }]), []);
  const [ax, az] = front(b, 0, 0.9), r = b.rot ?? 0;
  const roofY = b.h + 0.2;
  const [rx, rz] = front(b, 0, -0.6);
  return (
    <>
      <group position={[ax, 3.3, az]} rotation={[0, r, 0]}>
        <mesh rotation={[0.45, 0, 0]} castShadow><boxGeometry args={[b.w * 0.8, 0.08, 1.9]} /><meshStandardMaterial map={awn} roughness={0.85} /></mesh>
        <mesh position={[0, -0.55, 0.85]}><boxGeometry args={[b.w * 0.8, 0.3, 0.05]} /><meshStandardMaterial map={awn} /></mesh>
      </group>
      <group position={[rx, roofY, rz]} rotation={[0, r, 0]}>
        {[-1.4, 1.4].map((x) => <mesh key={x} position={[x, 0.45, 0]}><boxGeometry args={[0.1, 0.9, 0.1]} /><meshStandardMaterial color="#59616b" /></mesh>)}
        <group position={[0, 1.55, 0]}><Board tex={neon} w={4} h={1.33} night={night} glowAmt={1} /></group>
      </group>
    </>
  );
}

/** real coloured light from the neon, high preset only; medium relies on emissive + bloom */
function NeonLights({ night }: { night: number }) {
  const q = useQuality();
  if (q !== "high") return null;
  const d = nb("restaurant"), m = nb("gym"), [dx, dz] = front(d, 0, 1.6), [mx, mz] = front(m, 3.6, 1.8);
  return (
    <>
      <pointLight position={[dx, d.h + 1.6, dz]} color="#ff7ab8" intensity={night * 45} distance={16} decay={2} />
      <pointLight position={[mx, 4.2, mz]} color="#ff5a5a" intensity={night * 45} distance={13} decay={2} />
      <pointLight position={[PROJECTOR.x, 2.8, PROJECTOR.z + 2.4]} color="#ffc060" intensity={night * 40} distance={12} decay={2} />
    </>
  );
}

export function Landmarks({ night }: { night: number }) {
  return (
    <group>
      <NeonLights night={night} />
      <WelcomeSign night={night} />
      <ProjectorBooth night={night} />
      <Motel night={night} />
      <Diner night={night} />
    </group>
  );
}
