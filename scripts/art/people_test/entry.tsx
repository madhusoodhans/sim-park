// Standalone people test page (bundled by shoot.py): a lineup of Humanoids on a ground plane, independent of the game build.
import { createRoot } from "react-dom/client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { Humanoid } from "../../../ui/src/walk/Humanoid";
import type { Anim } from "../../../ui/src/walk/Humanoid";

const q = new URLSearchParams(location.search);
const ids = (q.get("ids") ?? "gideon,dolly,pip,marguerite,grace,michael,helen,george,karen,joshua,cathy,walter").split(",");
const cols = Number(q.get("cols") ?? 6), gap = Number(q.get("gap") ?? 1.6);
const anims: Record<string, { current: Anim }> = {};
for (const id of ids) anims[id] = { current: { walk: 0, speed: 0, talk: false, paused: false } };
(window as unknown as Record<string, unknown>).anims = anims;
(window as unknown as Record<string, unknown>).__walk = { player: { x: 0, z: 6 } };

function Cam() {
  const { camera } = useThree();
  const p = (q.get("cam") ?? "0,1.5,6").split(",").map(Number), t = (q.get("look") ?? "0,1,0").split(",").map(Number);
  useFrame(() => { camera.position.set(p[0], p[1], p[2]); camera.lookAt(t[0], t[1], t[2]); });
  return null;
}
function Walker({ id, i }: { id: string; i: number }) {   // optional: ?walk=1 makes everybody walk in circles at ?speed=
  const g = useRef<THREE.Group>(null);
  const sp = Number(q.get("speed") ?? 1.4), walk = q.get("walk") === "1";
  useFrame((_, dt) => {
    const a = anims[id].current; if (!g.current) return;
    if (walk) { const R = 4 + i * 0.5, w = sp / R, t = performance.now() / 1000; a.speed = sp; g.current.position.set(Math.cos(t * w + i) * R, 0, Math.sin(t * w + i) * R); g.current.rotation.y = -(t * w + i) + Math.PI; }
    void dt;
  });
  const x = ((i % cols) - (cols - 1) / 2) * gap, z = -Math.floor(i / cols) * 2.2;
  return <group ref={g} position={walk ? [0, 0, 0] : [x, 0, z]}><Humanoid id={id} role="resident" anim={anims[id]} /></group>;
}
createRoot(document.getElementById("root")!).render(
  <Canvas shadows camera={{ fov: 40, near: 0.1, far: 300 }} gl={{ preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }} style={{ width: "100vw", height: "100vh" }}>
    <color attach="background" args={["#a9cfe8"]} />
    <hemisphereLight args={["#ffffff", "#8a9a70", 1.2]} />
    <directionalLight position={[8, 14, 10]} intensity={2.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-bias={-0.0004} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[200, 200]} /><meshStandardMaterial color="#8fa070" roughness={1} /></mesh>
    <gridHelper args={[40, 40, "#556", "#778"]} position={[0, 0.01, 0]} visible={q.get("grid") === "1"} />
    <Cam />
    {ids.map((id, i) => <Walker key={id} id={id} i={i} />)}
  </Canvas>,
);
