import { useMemo } from "react";
import * as THREE from "three";
import { standY } from "../world";
import { DEFAULT_AT, FALLBACK_CLUES } from "./clues";
import { poseOf, useInspectPose } from "./inspect";
import type { ClueDef } from "./clues";
import { Beacon, COLS, Parts, fit, frameMat, mkCanvas, toTex, useSpot } from "./clueKit";

/* The scattered clues, each a small physical object with its text drawn on it (canvas texture):
   note on the road, numbers carved in a palm, stencil on a crate, sticky note on a fence post, chalk sign, painted rocks, faded harbour chart, words scratched on a plank.
   Static meshes are merged (one draw call per part), no shadows. Contract: notes/phase5-contract.md section 1, spots: notes/phase5-requests.md. */

const HAND = '"Segoe Script","Bradley Hand","Comic Sans MS","Comic Neue",cursive';
const rnd = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hash = (s: string) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
const mat = (map: THREE.Texture, extra: Partial<THREE.MeshBasicMaterialParameters> = {}) => new THREE.MeshBasicMaterial({ map, toneMapped: false, ...extra });
const REAL = new Set(FALLBACK_CLUES.map((q) => q.id));   // decoys (any other id) are placed by their own `at`
const isCrate = (c: ClueDef) => /harbou?r|crate|quay|dock/i.test(c.place + " " + c.id);

interface At { x: number; z: number; ry: number }
/** the phase 6 puzzle notes (paper on the ground), by id; the fallback is by key for any other kind=note clue that is not a phase 5 clue (notes/phase6-requests.md) */
const PUZZLE_AT: Record<string, [number, number, number]> = {   // fallback only: content/escape.json `at` ([x, z, facing]) wins and is kept in step with these
  puzzle_library: [60, 25, 1.5], puzzle_bank: [-62, -14, 1.2], puzzle_office: [36, 44, 3.14], puzzle_hospital: [-36, -33, 0.3], puzzle_police: [-58, 34, 1.2],
  decoy_prime: [8.5, 40, 1.57], decoy_cipher: [27, 33, 3.14],
};
const PUZZLE_BY_KEY: Record<string, [number, number, number]> = { "1": PUZZLE_AT.puzzle_library, "2": PUZZLE_AT.puzzle_bank, "3": PUZZLE_AT.puzzle_office, "4": PUZZLE_AT.puzzle_hospital, "5": PUZZLE_AT.puzzle_police };
/** Phase 7: every scattered clue, puzzle note and decoy lies in a hidden corner of the island (beaches, palms, dock, hill foot, tree line, behind houses).
    The spot comes from the content `at` ([x, z, facing]), so the 3D prop, the E trigger and the map pin all read the same numbers; DEFAULT_AT / PUZZLE_AT are the fallbacks. */
function spotOf(c: ClueDef): At | null {
  if (c.at && c.at.length >= 2) return { x: c.at[0], z: c.at[1], ry: Number((c.at as number[])[2] ?? 0) || 0 };
  const pz = PUZZLE_AT[c.id] ?? (c.kind === "note" && !REAL.has(c.id) && c.key != null ? PUZZLE_BY_KEY[String(c.key)] : undefined);
  if (pz) return { x: pz[0], z: pz[1], ry: pz[2] };
  const key = c.kind === "carving" ? (isCrate(c) ? "carving:harbour" : "carving:green") : `${c.kind}:${c.place}`;
  const d = DEFAULT_AT[key] ?? DEFAULT_AT[Object.keys(DEFAULT_AT).find((k) => k.startsWith(c.kind + ":")) ?? ""];
  return d ? { x: d[0], z: d[1], ry: d[2] } : null;
}
const ahead = (a: At, d: number): [number, number] => [a.x + Math.sin(a.ry) * d, a.z + Math.cos(a.ry) * d];

/** a weathered post (and board) behind a sticky note, a chart or a scratched plank, so it never floats in the air now that it no longer hangs on a wall.
    Item-local frame: the item's centre is the origin, its readable face looks along +z, `drop` is its height above the ground. */
function Backing({ drop, w, h, front = 0, legs = 1 }: { drop: number; w: number; h: number; front?: number; legs?: 1 | 2 }) {
  const geo = useMemo(() => {
    const p = new Parts(), top = h / 2 + 0.12;
    p.box(w, h, 0.06, 0, 0, front - 0.03, "#7a5a3a");
    const xs = legs === 2 ? [-(w / 2 - 0.1), w / 2 - 0.1] : [0];
    for (const x of xs) p.box(0.13, top + drop, 0.13, x, (top - drop) / 2, front - 0.1, "#6a4e32");
    return p.build();
  }, [drop, w, h, front, legs]);
  return <mesh geometry={geo} material={frameMat} />;
}

/* ---------- note on the road ---------- */
function drawPaper(c: ClueDef, w: number, h: number, ink: string, font: string, bg = "#f4ecd2"): THREE.CanvasTexture {
  const [cv, x] = mkCanvas(w, h, 1.8);
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  const r = rnd(hash(c.id)); for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(110,80,40,${0.03 + r() * 0.05})`; x.fillRect(r() * w, r() * h, 2 + r() * 6, 2 + r() * 6); }
  x.strokeStyle = "rgba(90,60,30,.3)"; x.lineWidth = 3; x.strokeRect(10, 10, w - 20, h - 20);
  x.fillStyle = ink; x.textBaseline = "top";
  const f = fit(x, c.text, w - 80, h - 90, 62, 26, font); x.font = `${f.fs}px ${font}`;
  const th = f.lines.length * f.lh; f.lines.forEach((l, i) => x.fillText(l, 40 + (i % 2) * 5, (h - th) / 2 + i * f.lh));
  return toTex(cv);
}
function RoadNote({ c, a }: { c: ClueDef; a: At }) {
  const tex = useMemo(() => drawPaper(c, 640, 470, "#14203f", HAND, REAL.has(c.id) ? "#fff6cf" : ["#fff6cf", "#f4ecd8", "#f8efd2"][hash(c.id) % 3]), [c]);
  const geo = useMemo(() => { const p = new Parts(); p.box(0.16, 0.07, 0.12, 0.6, 0.03, 0.34, "#8d8a82", [0.2, 0.5, 0.1]); p.box(0.1, 0.05, 0.09, -0.6, 0.02, 0.36, "#7b7871", [0, 0.2, 0.2]); return p.build(); }, []);
  const y = standY(a.x, a.z) + 0.03;
  useSpot(c, ...ahead(a, 0.9));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 0.065, 0], [0, 0.96, 0.28], 1.02, 0.75));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.02, -0.004, 0.02]}><planeGeometry args={[1.08, 0.84]} /><meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} polygonOffset polygonOffsetFactor={-3} /></mesh>
      <mesh rotation={[-Math.PI / 2 + 0.04, 0, 0]} position={[0, 0.03, 0]}><planeGeometry args={[1.02, 0.75]} /><primitive object={mat(tex, { polygonOffset: true, polygonOffsetFactor: -4, fog: false })} attach="material" /></mesh>
      <mesh geometry={geo} material={frameMat} />
      <Beacon c={c} pos={[0, 0.2, 0]} glow={1.8} mark={0.75} markY={1.0} />
    </group>
  );
}

/* ---------- numbers carved in a palm ---------- */
let _frond: THREE.CanvasTexture | null = null;
function frondTex(): THREE.CanvasTexture {
  if (_frond) return _frond;
  const [cv, x] = mkCanvas(128, 256); x.strokeStyle = "#fff"; x.lineCap = "round";
  x.lineWidth = 5; x.beginPath(); x.moveTo(64, 0); x.lineTo(64, 256); x.stroke(); x.lineWidth = 7;
  for (let y = 0; y < 250; y += 9) for (const s of [-1, 1]) { x.beginPath(); x.moveTo(64, y); x.lineTo(64 + s * 62, y + 20 + y * 0.05); x.stroke(); }
  return (_frond = new THREE.CanvasTexture(cv));
}
function crown(seed: number): THREE.BufferGeometry {
  const r = rnd(seed), pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], N = 11, rows = 7, base = new THREE.Color();
  for (let f = 0; f < N; f++) {
    const a = (f / N) * Math.PI * 2 + r() * 0.3, L = 2.0 + r() * 0.6, dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx, g = 0.9 + r() * 0.2;
    base.set("#4e8c3a").multiplyScalar(g);
    const v0 = pos.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, rr = L * t * 0.95, y = L * (0.5 * t - 0.78 * t * t), w = 0.5 * (1 - t * t * 0.8) + 0.03;
      for (const s of [-1, 1]) { pos.push(dx * rr + sx * s * w, y + w * 0.18, dz * rr + sz * s * w); uv.push(s < 0 ? 0 : 1, t); col.push(base.r, base.g, base.b); }
      if (i) { const k = v0 + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function drawCarving(c: ClueDef, w: number, h: number): THREE.CanvasTexture {
  const [cv, x] = mkCanvas(w, h, 1.8);
  const g = x.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.62); g.addColorStop(0, "rgba(214,176,118,.95)"); g.addColorStop(0.8, "rgba(196,154,98,.85)"); g.addColorStop(1, "rgba(180,140,90,0)");
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.textAlign = "center"; x.textBaseline = "middle";
  const f = fit(x, c.text, w - 90, h - 100, 130, 40, "Georgia, serif", 1.2, "bold "); x.font = `bold ${f.fs}px Georgia, serif`;
  const y0 = h / 2 - ((f.lines.length - 1) * f.lh) / 2;
  f.lines.forEach((l, i) => { const y = y0 + i * f.lh; x.fillStyle = "rgba(255,236,196,.8)"; x.fillText(l, w / 2 + 3, y + 3); x.fillStyle = "#3a2210"; x.fillText(l, w / 2, y); });
  return toTex(cv);
}
function PalmCarving({ c, a }: { c: ClueDef; a: At }) {
  const bark = useMemo(() => {
    const [cv, x] = mkCanvas(128, 128); x.fillStyle = "#8a6a48"; x.fillRect(0, 0, 128, 128);
    const r = rnd(5); for (let y = 0; y < 128; y += 11) { x.fillStyle = "rgba(50,34,18,.55)"; x.fillRect(0, y, 128, 3); x.fillStyle = "rgba(190,160,120,.25)"; x.fillRect(0, y + 3, 128, 2); }
    for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(60,40,20,${r() * 0.25})`; x.fillRect(r() * 128, r() * 128, 1 + r() * 3, 3 + r() * 8); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 12); return t;
  }, []);
  const tex = useMemo(() => drawCarving(c, 560, 600), [c]);
  const R = 0.24, y = standY(a.x, a.z);
  const crownG = useMemo(() => crown(hash(c.id)), [c.id]);
  const nuts = useMemo(() => { const p = new Parts(); for (const [dx, dz] of [[0.18, 0.1], [-0.12, 0.2], [0.02, -0.2]]) { const s = new THREE.SphereGeometry(0.15, 8, 6); s.translate(dx, 5.3, dz); p.add(s, "#6a5a2a"); } return p.build(); }, []);
  useSpot(c, ...ahead(a, 1.5));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 1.55, 0], [0, 0.04, 1], 0.6, 0.7));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <group position={[0, 0, -R]}>
        <mesh position={[0, 2.8, 0]}><cylinderGeometry args={[0.16, 0.26, 5.6, 14, 1]} /><meshStandardMaterial map={bark} roughness={0.95} /></mesh>
        <mesh geometry={crownG} position={[0, 5.55, 0]}><meshStandardMaterial map={frondTex()} vertexColors alphaTest={0.45} side={THREE.DoubleSide} roughness={0.7} /></mesh>
        <mesh geometry={nuts} material={frameMat} />
        <mesh position={[0, 1.55, 0]}>
          <cylinderGeometry args={[0.241, 0.249, 0.7, 18, 1, true, -1.25, 2.5]} />
          <primitive object={mat(tex, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })} attach="material" />
        </mesh>
      </group>
      <Beacon c={c} pos={[0, 1.6, 0.1]} glow={2.6} mark={0.85} markY={1.4} />
    </group>
  );
}

/* ---------- stencil on a crate ---------- */
function CrateStencil({ c, a }: { c: ClueDef; a: At }) {
  const tex = useMemo(() => {
    const [cv, x] = mkCanvas(640, 480, 1.75); x.fillStyle = "#a07a48"; x.fillRect(0, 0, 640, 480);
    const r = rnd(hash(c.id));
    for (let i = 0; i < 4; i++) { x.fillStyle = `rgba(${40 + i * 6},26,10,.55)`; x.fillRect(0, i * 120, 640, 4); }
    for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(60,36,14,${r() * 0.14})`; x.fillRect(r() * 640, r() * 480, 20 + r() * 90, 1 + r() * 2); }
    x.fillStyle = "rgba(60,36,14,.9)"; for (const nx of [18, 622]) for (const ny of [60, 180, 300, 420]) { x.beginPath(); x.arc(nx, ny, 4, 0, 7); x.fill(); }
    x.strokeStyle = "rgba(255,255,255,.5)"; x.lineWidth = 6; x.strokeRect(34, 28, 572, 424);
    x.textAlign = "center"; x.textBaseline = "middle";
    const fam = "Impact, 'Arial Narrow', sans-serif", f = fit(x, c.text.toUpperCase(), 520, 380, 96, 32, fam, 1.15, "bold "); x.font = `bold ${f.fs}px ${fam}`;
    const y0 = 240 - ((f.lines.length - 1) * f.lh) / 2;
    f.lines.forEach((l, i) => { x.fillStyle = "#f4f0e6"; x.fillText(l, 320, y0 + i * f.lh); });
    x.fillStyle = "#a07a48"; for (let i = 0; i < 70; i++) x.fillRect(34 + r() * 570, 28 + r() * 420, 14, 2);
    return toTex(cv);
  }, [c]);
  const geo = useMemo(() => {
    const p = new Parts(), W2 = 1.1, H = 0.82, D = 0.8;
    p.box(W2, H, D, 0, H / 2, 0, "#a07a48"); for (const sx of [-1, 1]) p.box(0.1, H + 0.02, D + 0.02, sx * (W2 / 2 - 0.05), H / 2, 0, "#7a5630");
    p.box(W2 + 0.02, 0.1, D + 0.02, 0, 0.05, 0, "#7a5630"); p.box(W2 + 0.02, 0.1, D + 0.02, 0, H - 0.05, 0, "#7a5630");
    p.box(0.7, 0.56, 0.7, 0.95, 0.28, 0.35, "#94704a", [0, 0.5, 0]);
    for (let i = 0; i < 3; i++) { const g = new THREE.TorusGeometry(0.2 - i * 0.02, 0.04, 6, 14); g.rotateX(Math.PI / 2); g.translate(-0.95, 0.05 + i * 0.07, 0.5); p.add(g, "#cdb78a"); }
    return p.build();
  }, []);
  const y = standY(a.x, a.z);
  useSpot(c, ...ahead(a, 1.7));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 0.41, 0], [0, 0.08, 1], 0.86, 0.64));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <mesh geometry={geo} material={frameMat} position={[0, 0, -0.4]} />
      <mesh position={[0, 0.41, 0.003]}><planeGeometry args={[0.86, 0.64]} /><primitive object={mat(tex, { color: "#e0dccf" })} attach="material" /></mesh>
      <Beacon c={c} pos={[0, 0.5, 0.3]} glow={2.2} mark={0.8} markY={1.35} />
    </group>
  );
}

/* ---------- sticky note on a door ---------- */
function StickyNote({ c, a }: { c: ClueDef; a: At }) {
  const tex = useMemo(() => {
    const [cv, x] = mkCanvas(320, 320, 3.4); const g = x.createLinearGradient(0, 0, 0, 320); g.addColorStop(0, "#fff08a"); g.addColorStop(1, "#f7d94c");
    x.fillStyle = g; x.fillRect(0, 0, 320, 320); x.fillStyle = "rgba(0,0,0,.06)"; x.fillRect(0, 0, 320, 26);
    x.fillStyle = "#26324a"; x.textBaseline = "top"; const f = fit(x, c.text, 270, 250, 54, 24, HAND); x.font = `${f.fs}px ${HAND}`;
    const th = f.lines.length * f.lh; f.lines.forEach((l, i) => x.fillText(l, 26, 40 + (250 - th) / 2 + i * f.lh)); return toTex(cv);
  }, [c]);
  const y = standY(a.x, a.z) + 1.5;
  useSpot(c, ...ahead(a, 1.1));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 0, 0.016], [0, 0, 1], 0.32, 0.32));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <Backing drop={1.5} w={0.5} h={0.5} />
      <mesh position={[0.01, -0.015, 0.012]} rotation={[0, 0, 0.07]}><planeGeometry args={[0.34, 0.34]} /><meshBasicMaterial color="#000" transparent opacity={0.3} depthWrite={false} /></mesh>
      <mesh position={[0, 0, 0.016]} rotation={[0, 0, 0.07]}><planeGeometry args={[0.32, 0.32]} /><primitive object={mat(tex)} attach="material" /></mesh>
      <Beacon c={c} pos={[0, 0, 0.1]} glow={1.6} mark={0.6} markY={0.55} />
    </group>
  );
}

/* ---------- chalk A-frame sign ---------- */
function ChalkSign({ c, a }: { c: ClueDef; a: At }) {
  const tex = useMemo(() => {
    const [cv, x] = mkCanvas(512, 700, 1.5); x.fillStyle = "#26352c"; x.fillRect(0, 0, 512, 700);
    const r = rnd(hash(c.id)); for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,255,255,${r() * 0.05})`; x.fillRect(r() * 512, r() * 700, 60 + r() * 200, 8 + r() * 30); }
    x.strokeStyle = "rgba(245,245,235,.85)"; x.lineWidth = 5; x.setLineDash([22, 12]); x.strokeRect(22, 22, 468, 656); x.setLineDash([]);
    const fam = `"Chalkduster","Segoe Print","Comic Sans MS",cursive`;
    x.fillStyle = "#f5f2e6"; x.textAlign = "center"; x.textBaseline = "middle";
    const f = fit(x, c.text, 400, 460, 74, 30, fam); x.font = `${f.fs}px ${fam}`;
    const y0 = 330 - ((f.lines.length - 1) * f.lh) / 2; f.lines.forEach((l, i) => x.fillText(l, 256, y0 + i * f.lh));
    x.strokeStyle = "#f5f2e6"; x.lineWidth = 4; x.beginPath(); x.moveTo(110, 610); x.lineTo(400, 610); for (let i = 0; i <= 10; i++) { x.moveTo(110 + i * 29, 610); x.lineTo(110 + i * 29, i % 5 ? 595 : 580); } x.stroke();
    return toTex(cv);
  }, [c]);
  const geo = useMemo(() => {
    const p = new Parts(), t = 0.2, fw = 0.05, W2 = 0.8, H = 1.1;
    for (const s of [1, -1]) {
      const pz = s * 0.22, rx = s * -t;
      p.boxPivot(W2 + 0.08, fw, 0.04, 0, 0, 0, "#8a5a2e", rx, 0, 0, pz); p.boxPivot(W2 + 0.08, fw, 0.04, 0, H, 0, "#8a5a2e", rx, 0, 0, pz);
      for (const sx of [-1, 1]) p.boxPivot(fw, H, 0.04, sx * (W2 / 2 + 0.015), H / 2, 0, "#8a5a2e", rx, 0, 0, pz);
      if (s < 0) p.boxPivot(W2, H, 0.02, 0, H / 2, 0, "#5a3e24", rx, 0, 0, pz);
    }
    p.box(0.04, 0.04, 0.5, 0, 1.0, 0, "#6a4a2c"); p.box(0.1, 0.02, 0.07, -0.25, 0.02, 0.32, "#f0eee4");
    return p.build();
  }, []);
  const y = standY(a.x, a.z);
  useSpot(c, ...ahead(a, 1.3));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 0.544, 0.137], [0, 0.2, 0.98], 0.78, 1.08));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <mesh geometry={geo} material={frameMat} />
      <group position={[0, 0, 0.22]} rotation={[-0.2, 0, 0]}><mesh position={[0, 0.55, 0.026]}><planeGeometry args={[0.78, 1.08]} /><primitive object={mat(tex, { color: "#dcdcd0" })} attach="material" /></mesh></group>
      <Beacon c={c} pos={[0, 0.6, 0.3]} glow={2.4} mark={0.8} markY={1.5} />
    </group>
  );
}

/* ---------- painted rocks ---------- */
function PaintedRocks({ c, a }: { c: ClueDef; a: At }) {
  const cols = useMemo(() => { const m = [...c.text.toLowerCase().matchAll(/red|white|blue|green|yellow|orange|black/g)].map((q) => q[0]).slice(-3); if (m.length === 3) return m; const r = rnd(hash(c.id)), all = ["red", "white", "blue", "green", "yellow", "orange"]; return REAL.has(c.id) ? ["red", "white", "red"] : [0, 1, 2].map(() => all[Math.floor(r() * all.length)]); }, [c.text, c.id]);
  const geo = useMemo(() => {
    const p = new Parts(), r = rnd(hash(c.id));
    const rock = (x: number, z: number, rad: number, col: string, sy = 0.72) => {
      const g = new THREE.IcosahedronGeometry(rad, 1), pos = g.attributes.position;
      const ph = r() * 9;   // the bump depends on the vertex position, so faces that share a corner move together (no gaps up close)
      for (let i = 0; i < pos.count; i++) { const X = pos.getX(i), Y = pos.getY(i), Z = pos.getZ(i), k = 1 + Math.sin(X * 9 + ph) * Math.cos(Z * 8 + ph * 1.3) * 0.08 + Math.sin(Y * 11 + ph) * 0.05; pos.setXYZ(i, X * k * 1.1, Math.max(Y, -rad * 0.3) * sy * k, Z * k); }
      g.rotateY(r() * 6); g.translate(x, rad * sy * 0.55, z); g.computeVertexNormals(); p.add(g, col);
    };
    cols.forEach((col, i) => rock((i - 1) * 0.78, 0, 0.3, COLS[col] ?? "#d63a2e", 0.78));
    for (const [x, z, s, col] of [[-1.5, 0.3, 0.1, "#8e8a80"], [1.55, -0.2, 0.13, "#9a958a"], [-0.4, 0.55, 0.08, "#7f7b72"], [0.5, -0.5, 0.09, "#8a867c"], [1.2, 0.5, 0.07, "#a29d92"], [-1.1, -0.45, 0.08, "#87837a"]] as [number, number, number, string][]) rock(x, z, s, col, 0.8);
    return p.build();
  }, [cols, c.id]);
  const y = standY(a.x, a.z);
  useSpot(c, ...ahead(a, 1.5));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 0.14, 0], [0, 0.62, 0.78], 2.3, 0.7));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <mesh geometry={geo} material={frameMat} />
      <Beacon c={c} pos={[0, 0.3, 0]} glow={2.6} mark={0.8} markY={1.3} />
    </group>
  );
}

/* ---------- faded harbour chart on the wall ---------- */
function drawChart(c: ClueDef): THREE.CanvasTexture {
  const w = 900, h = 640, [cv, x] = mkCanvas(w, h, 1.2), r = rnd(REAL.has(c.id) ? 11 : hash(c.id));
  x.fillStyle = "#dccb9f"; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(150,110,60,${0.03 + r() * 0.05})`; x.beginPath(); x.ellipse(r() * w, r() * h, 20 + r() * 90, 10 + r() * 50, r() * 3, 0, 7); x.fill(); }
  x.fillStyle = "rgba(120,160,170,.28)"; x.fillRect(20, 20, w - 40, h - 130);
  x.fillStyle = "#cdb583"; x.beginPath(); x.moveTo(20, 20); x.lineTo(20, 480); x.lineTo(150, 500); x.lineTo(250, 530); x.lineTo(330, 510); x.lineTo(360, 440); x.lineTo(290, 400); x.lineTo(210, 380); x.lineTo(140, 300); x.lineTo(100, 150); x.lineTo(130, 20); x.closePath(); x.fill();
  x.strokeStyle = "#6a5a3a"; x.lineWidth = 3; x.stroke();
  x.fillStyle = "#7a5a34"; x.fillRect(330, 470, 60, 8); x.font = "bold 20px Georgia, serif"; x.fillText("HARBOUR", 232, 462);
  x.strokeStyle = "rgba(60,90,100,.35)"; x.lineWidth = 2; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(600 + i * 10, 40); x.lineTo(600 + i * 10, 330); x.stroke(); }
  x.fillStyle = "rgba(100,40,30,.7)"; x.font = "bold 22px Georgia, serif"; x.fillText("REEF", 640, 195);
  x.setLineDash([10, 8]); x.strokeStyle = "#2a3a5a"; x.lineWidth = 5; x.beginPath(); x.moveTo(400, 490); x.bezierCurveTo(400, 400, 370, 330, 430, 260); x.bezierCurveTo(470, 210, 420, 130, 440, 50); x.stroke(); x.setLineDash([]);
  const arrow = (px: number, py: number, ang: number) => { x.save(); x.translate(px, py); x.rotate(ang); x.fillStyle = "#2a3a5a"; x.beginPath(); x.moveTo(0, -22); x.lineTo(15, 8); x.lineTo(0, 0); x.lineTo(-15, 8); x.closePath(); x.fill(); x.restore(); };
  arrow(396, 420, -0.05); arrow(402, 300, 0.5); arrow(448, 150, -0.2);
  const buoy = (px: number, py: number, col: string) => { x.fillStyle = col; x.strokeStyle = "#3a2a1a"; x.lineWidth = 3; x.beginPath(); x.arc(px, py, 17, 0, 7); x.fill(); x.stroke(); };
  buoy(480, 390, "#c83a2e"); buoy(520, 270, "#f4f0e6"); buoy(560, 120, "#c83a2e");
  x.fillStyle = "#2a3a5a"; x.font = "bold 30px Georgia, serif"; if (REAL.has(c.id)) x.fillText("OUT", 330, 70);
  x.save(); x.translate(800, 120); x.strokeStyle = "#5a4630"; x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 44, 0, 7); x.stroke(); x.fillStyle = "#7a2e24"; x.beginPath(); x.moveTo(0, -60); x.lineTo(9, 0); x.lineTo(0, 12); x.lineTo(-9, 0); x.closePath(); x.fill(); x.fillStyle = "#5a4630"; x.beginPath(); x.moveTo(0, 60); x.lineTo(7, 0); x.lineTo(-7, 0); x.closePath(); x.fill(); x.font = "bold 22px Georgia, serif"; x.textAlign = "center"; x.fillText("N", 0, -66); x.restore();
  x.fillStyle = "rgba(244,236,214,.9)"; x.fillRect(20, h - 100, w - 40, 80); x.strokeStyle = "#6a5a3a"; x.lineWidth = 3; x.strokeRect(20, h - 100, w - 40, 80);
  x.fillStyle = "#2a2118"; x.textAlign = "center"; x.textBaseline = "middle"; const f = fit(x, c.text, w - 100, 64, 40, 20, "Georgia, serif"); x.font = `italic ${f.fs}px Georgia, serif`;
  f.lines.forEach((l, i) => x.fillText(l, w / 2, h - 60 + (i - (f.lines.length - 1) / 2) * f.lh));
  x.fillStyle = "rgba(235,220,180,.22)"; x.fillRect(0, 0, w, h);
  return toTex(cv);
}
function HarbourChart({ c, a }: { c: ClueDef; a: At }) {
  const tex = useMemo(() => drawChart(c), [c]);
  const geo = useMemo(() => { const p = new Parts(); p.box(1.3, 0.96, 0.05, 0, 0, 0, "#5a3e24"); p.box(0.06, 0.06, 0.07, -0.6, 0.45, 0.0, "#b08a3c"); p.box(0.06, 0.06, 0.07, 0.6, 0.45, 0.0, "#b08a3c"); return p.build(); }, []);
  const y = standY(a.x, a.z) + 1.5;   // eye height
  useSpot(c, ...ahead(a, 1.3));
  useInspectPose(c.id, poseOf([a.x, y, a.z], a.ry, [0, 0, 0.14], [0, 0, 1], 1.2, 0.86));
  return (
    <group position={[a.x, y, a.z]} rotation={[0, a.ry, 0]}>
      <Backing drop={1.5} w={1.34} h={1.0} front={0.07} legs={2} />
      <mesh geometry={geo} material={frameMat} position={[0, 0, 0.1]} />
      <mesh position={[0, 0, 0.14]}><planeGeometry args={[1.2, 0.86]} /><primitive object={mat(tex)} attach="material" /></mesh>
      <Beacon c={c} pos={[0, 0, 0.5]} glow={2.6} mark={0.8} markY={1.1} />
    </group>
  );
}

/* ---------- words scratched into a plank by the lighthouse ---------- */
function ScratchDoor({ c, a }: { c: ClueDef; a: At }) {
  const tex = useMemo(() => {
    const [cv, x] = mkCanvas(400, 840, 1.25), r = rnd(hash(c.id)); x.fillStyle = "#4a3020"; x.fillRect(0, 0, 400, 840);
    for (let i = 0; i < 5; i++) { x.fillStyle = i % 2 ? "rgba(0,0,0,.18)" : "rgba(255,200,140,.05)"; x.fillRect(i * 80, 0, 80, 840); x.fillStyle = "rgba(0,0,0,.5)"; x.fillRect(i * 80, 0, 3, 840); }
    for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(20,10,0,${r() * 0.2})`; x.fillRect(r() * 400, r() * 840, 1 + r() * 2, 20 + r() * 70); }
    x.fillStyle = "#c9a24a"; for (const y of [150, 690]) x.fillRect(0, y, 400, 22);
    x.strokeStyle = "rgba(230,215,185,.45)"; x.lineWidth = 1.5; for (let i = 0; i < 22; i++) { const y = 230 + r() * 400, xx = r() * 400; x.beginPath(); x.moveTo(xx, y); x.lineTo(xx + (r() - 0.5) * 120, y + (r() - 0.5) * 60); x.stroke(); }
    x.textAlign = "center"; x.textBaseline = "middle";
    const font = "'Courier New', monospace", f = fit(x, c.text, 330, 400, 62, 26, font, 1.3, "bold "); x.font = `bold ${f.fs}px ${font}`;
    const y0 = 420 - ((f.lines.length - 1) * f.lh) / 2;
    f.lines.forEach((l, i) => { for (const [dx, dy, col] of [[2, 2, "rgba(0,0,0,.6)"], [0, 0, "rgba(236,226,200,.95)"], [1, -1, "rgba(236,226,200,.5)"]] as [number, number, string][]) { x.fillStyle = col; x.fillText(l, 200 + dx + ((i * 7) % 5) - 2, y0 + i * f.lh + dy + ((i * 3) % 3) - 1); } });
    return toTex(cv);
  }, [c]);
  useSpot(c, ...ahead(a, 1.1));
  useInspectPose(c.id, poseOf([a.x, 1.75, a.z], a.ry, [0, 0, 0.012], [0, 0, 1], 1.0, 1.3));
  return (
    <group position={[a.x, 1.75, a.z]} rotation={[0, a.ry, 0]}>
      <Backing drop={1.75} w={1.06} h={2.16} legs={2} />
      <mesh position={[0, 0, 0.012]}><planeGeometry args={[1.0, 2.1]} /><primitive object={mat(tex, { color: "#d8d0c4" })} attach="material" /></mesh>
      <Beacon c={c} pos={[0, 0, 0.2]} glow={3.0} mark={0.85} markY={1.7} />
    </group>
  );
}

export function ScatteredClue({ c }: { c: ClueDef }) {
  const a = useMemo(() => spotOf(c), [c]);
  if (!a) return null;
  switch (c.kind) {
    case "note": return <RoadNote c={c} a={a} />;
    case "carving": return isCrate(c) ? <CrateStencil c={c} a={a} /> : <PalmCarving c={c} a={a} />;
    case "sticky": return <StickyNote c={c} a={a} />;
    case "chalk": return <ChalkSign c={c} a={a} />;
    case "rocks": return <PaintedRocks c={c} a={a} />;
    case "chart": return <HarbourChart c={c} a={a} />;
    case "scratch": return <ScratchDoor c={c} a={a} />;
    default: return null;
  }
}
