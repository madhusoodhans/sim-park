import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { W, getJSON } from "../../api";
import { G, emit } from "../../game/bus";
import { SPECS } from "./layout";
import type { Spec } from "./layout";
import { DOORS } from "../world";
import { terrainH } from "./layout";
import { CLUE_SPOTS, FALLBACK_CLUES } from "./clues";
import type { ClueDef } from "./clues";

/* Physical, readable clue boards: a framed board on posts with the real text on a canvas texture, a row of coloured buoys for the sequence clue.
   While its key is current: a soft glow and a floating "!" . E / Space is handled in Walk.tsx (event game-clue {id}). */

const PAL = { wood: "#6a4a2c", wood2: "#8a6a44", brass: "#b08a3c", cork: "#b98a5a", paper: "#f6efdc", ink: "#2a2118" };
const COLS: Record<string, string> = { red: "#d63a2e", white: "#f4f0e6", blue: "#2f6aa8", green: "#3a9a5a", yellow: "#f2c230", orange: "#ec8a2a", black: "#26292b" };

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) { const t = line ? line + " " + w : w; if (ctx.measureText(t.replace(/[[\]]/g, "")).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}
function drawCard(c: ClueDef, W2: number, H: number): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = W2; cv.height = H;
  const x = cv.getContext("2d")!;
  const cork = c.kind === "word" || c.kind === "cipher";
  x.fillStyle = cork ? PAL.cork : PAL.paper; x.fillRect(0, 0, W2, H);
  const paper = cork ? { x: 28, y: 24, w: W2 - 56, h: H - 48 } : { x: 0, y: 0, w: W2, h: H };
  if (cork) { x.fillStyle = "rgba(0,0,0,.18)"; x.fillRect(paper.x + 6, paper.y + 8, paper.w, paper.h); x.fillStyle = PAL.paper; x.fillRect(paper.x, paper.y, paper.w, paper.h); x.fillStyle = "#c43c30"; x.beginPath(); x.arc(W2 / 2, paper.y + 14, 9, 0, 7); x.fill(); }
  x.strokeStyle = "rgba(42,33,24,.35)"; x.lineWidth = 3; x.strokeRect(paper.x + 8, paper.y + 8, paper.w - 16, paper.h - 16);
  x.fillStyle = PAL.ink; x.textBaseline = "top";
  x.font = "bold 34px Georgia, serif"; let y = paper.y + 30;
  for (const l of wrap(x, c.title.toUpperCase(), paper.w - 60)) { x.fillText(l, paper.x + 30, y); y += 40; }
  x.fillStyle = "#b08a3c"; x.fillRect(paper.x + 30, y + 2, paper.w - 60, 4); y += 20;
  let fs = 44, lines: string[] = [], lh = 44;
  for (; fs >= 20; fs -= 2) { x.font = `${fs}px Georgia, serif`; lines = wrap(x, c.text, paper.w - 60); lh = Math.round(fs * 1.25); if (y + lines.length * lh < paper.y + paper.h - (c.kind === "cipher" ? 110 : 30)) break; }
  for (const l of lines) {
    let px = paper.x + 30;
    for (const part of l.split(/(\[[^\]]+\])/)) {
      if (!part) continue;
      const hi = part.startsWith("["), t = hi ? part.slice(1, -1) : part, wdt = x.measureText(t).width;
      if (hi) { x.fillStyle = "#ffe14a"; x.fillRect(px - 4, y - 2, wdt + 8, lh - 4); }
      x.fillStyle = PAL.ink; x.fillText(t, px, y); px += wdt + (hi ? 8 : 0);
    }
    y += lh;
  }
  if (c.kind === "cipher" && y < paper.y + paper.h - 90) {   // a decoder strip: the code letter over the plain letter, shifted back by one
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", sw = (paper.w - 60) / 26, yy = paper.y + paper.h - 96;
    x.font = "bold 18px monospace"; x.textAlign = "center";
    for (let i = 0; i < 26; i++) { const cx = paper.x + 30 + sw * (i + 0.5); x.fillStyle = "#e9dcb4"; x.fillRect(cx - sw / 2 + 1, yy, sw - 2, 62); x.fillStyle = "#7a2e24"; x.fillText(A[i], cx, yy + 6); x.fillStyle = PAL.ink; x.fillText(A[(i + 25) % 26], cx, yy + 36); }
    x.textAlign = "left";
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function glowTex(): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = cv.height = 64; const x = cv.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, "rgba(255,220,110,.85)"); g.addColorStop(0.5, "rgba(255,200,80,.3)"); g.addColorStop(1, "rgba(255,200,80,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv);
}
function markTex(): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128; const x = cv.getContext("2d")!;
  x.fillStyle = "#ffd23c"; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill(); x.strokeStyle = "#7a4a0a"; x.lineWidth = 6; x.stroke();
  x.fillStyle = "#4a2a00"; x.font = "bold 92px Georgia, serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("!", 64, 70);
  return new THREE.CanvasTexture(cv);
}

/** merges boxes into one vertex-coloured geometry */
class Parts {
  g: THREE.BufferGeometry[] = [];
  box(w: number, h: number, d: number, x: number, y: number, z: number, col: string) {
    const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z);
    const c = new THREE.Color(col), n = b.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    b.setAttribute("color", new THREE.BufferAttribute(a, 3)); this.g.push(b.toNonIndexed());
  }
  add(b0: THREE.BufferGeometry, col: string) {
    const b = b0.index ? b0.toNonIndexed() : b0, c = new THREE.Color(col), n = b.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    b.setAttribute("color", new THREE.BufferAttribute(a, 3)); b.deleteAttribute("uv"); this.g.push(b);
  }
  build(): THREE.BufferGeometry {
    const gs = this.g.map((g) => { const c = g.clone(); c.deleteAttribute("uv"); return c; });
    let n = 0; for (const g of gs) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
    for (const g of gs) { pos.set(g.attributes.position.array as Float32Array, o * 3); nor.set(g.attributes.normal.array as Float32Array, o * 3); col.set(g.attributes.color.array as Float32Array, o * 3); o += g.attributes.position.count; }
    const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); out.setAttribute("color", new THREE.BufferAttribute(col, 3)); return out;
  }
}
const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });

/* local frame: +z faces the viewer, y up, origin on the ground at the board's foot */
const SIZE = { number: [1.7, 1.05], word: [1.6, 1.1], sequence: [1.7, 1.08], cipher: [1.7, 1.08] } as const;
function boardParts(c: ClueDef): THREE.BufferGeometry {
  const [bw, bh] = SIZE[c.kind], p = new Parts(), by = 1.0 + bh / 2 + 0.1;
  const post = c.kind === "number" ? PAL.wood : "#7a5a38";
  for (const sx of [-1, 1]) p.box(0.09, by + bh / 2 + 0.12, 0.09, sx * (bw / 2 + 0.05), (by + bh / 2 + 0.12) / 2, -0.06, post);
  const fr = c.kind === "number" && c.place === "bank" ? PAL.brass : PAL.wood2;
  p.box(bw + 0.16, bh + 0.16, 0.07, 0, by, -0.03, fr);   // frame, the panel plane sits just in front of it
  p.box(bw + 0.3, 0.07, 0.2, 0, by + bh / 2 + 0.14, -0.04, "#5a3e24");   // little roof
  p.box(0.5, 0.05, 0.25, 0, 0.9, 0.05, "#5a3e24");
  return p.build();
}
function buoyParts(cols: string[]): THREE.BufferGeometry {
  const p = new Parts();
  for (const sx of [-1, 1]) p.box(0.1, 1.5, 0.1, sx * (cols.length * 0.26 + 0.15), 0.75, 0, "#6a4a2c");
  p.box(cols.length * 0.52 + 0.5, 0.08, 0.1, 0, 1.45, 0, "#6a4a2c");
  cols.forEach((c, i) => {
    const x = (i - (cols.length - 1) / 2) * 0.54;
    const s = new THREE.SphereGeometry(0.22, 12, 9); s.scale(1, 1.15, 1); s.translate(x, 0.95, 0.02); p.add(s, COLS[c] ?? "#d63a2e");
    const ring = new THREE.TorusGeometry(0.08, 0.022, 6, 10); ring.translate(x, 1.2, 0.02); p.add(ring, "#555");
    p.box(0.02, 0.2, 0.02, x, 1.34, 0.02, "#c8b48a");
  });
  return p.build();
}

interface Placed { c: ClueDef; x: number; z: number; ry: number; y: number; buoy?: { x: number; z: number; cols: string[] } }
const R = (s: Spec) => ({ rx: Math.cos(s.ry), rz: -Math.sin(s.ry), nx: Math.sin(s.ry), nz: Math.cos(s.ry) });
const LATERAL: Record<string, number> = { library: 3.4, bank: -3.2, office: 3.6, hospital: 3.4, police: 3.2 };
function place(c: ClueDef): Placed | null {
  const s = SPECS.find((q) => q.id === c.place), d = DOORS[c.place]; if (!s || !d) return null;
  const { rx, rz, nx, nz } = R(s);
  let x: number, z: number;
  const u = LATERAL[c.place] ?? 3.2, o = c.offset ?? [0, 0];   // the offset (world metres) nudges the default spot beside the door
  x = d.x + rx * u + nx * 0.55 + o[0]; z = d.z + rz * u + nz * 0.55 + o[1];
  const out: Placed = { c, x, z, ry: s.ry, y: terrainH(x, z) };
  if (c.kind === "sequence") {
    const cols = [...c.text.toLowerCase().matchAll(/red|white|blue|green|yellow|orange|black/g)].map((m) => m[0]).slice(-3);
    out.buoy = { x: d.x + rx * (u + 2.3) + nx * 0.55 + o[0], z: d.z + rz * (u + 2.3) + nz * 0.55 + o[1], cols: cols.length >= 2 ? cols : ["red", "white", "red"] };
  }
  return out;
}

function keyCurrent(c: ClueDef): boolean {
  const ks: { id: string; status: string }[] = G.game?.keys ?? [];
  if (!ks.length) return false;
  const k = ks.find((q, i) => q.id === c.key || i + 1 === c.key || String(i + 1) === String(c.key));
  if (!k) return false;
  if (ks.some((q) => q.status === "current")) return k.status === "current" || k.status === "in_progress";
  const first = ks.find((q) => q.status !== "earned");   // until the server marks one "current": the lowest key not yet earned
  return !!first && first.id === k.id;
}

function Board({ p, onEnter }: { p: Placed; onEnter: () => void }) {
  void onEnter;
  const { c } = p, [bw, bh] = SIZE[c.kind];
  const tex = useMemo(() => drawCard(c, 640, Math.round(640 * bh / bw)), [c, bh, bw]);
  const geo = useMemo(() => boardParts(c), [c]);
  const buoy = useMemo(() => (p.buoy ? buoyParts(p.buoy.cols) : null), [p.buoy]);
  const gt = useMemo(glowTex, []), mt = useMemo(markTex, []);
  const glow = useRef<THREE.Mesh>(null), mark = useRef<THREE.Sprite>(null), grp = useRef<THREE.Group>(null);
  const cur = useRef(false), tick = useRef(0);
  const by = 1.1 + bh / 2;
  useFrame(({ clock }, dt) => {
    tick.current -= dt; if (tick.current <= 0) { tick.current = 0.3; cur.current = keyCurrent(c); }
    const t = clock.elapsedTime, k = cur.current ? 1 : 0;
    if (glow.current) { glow.current.visible = !!k; (glow.current.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 2.4) * 0.2; }
    if (mark.current) { mark.current.visible = !!k; mark.current.position.y = by + bh / 2 + 0.75 + Math.sin(t * 3) * 0.09; }
    void grp;
  });
  useEffect(() => { CLUE_SPOTS.push({ id: c.id, x: p.x + Math.sin(p.ry) * 1.1, z: p.z + Math.cos(p.ry) * 1.1, title: c.title }); return () => { const i = CLUE_SPOTS.findIndex((q) => q.id === c.id); if (i >= 0) CLUE_SPOTS.splice(i, 1); }; }, [c, p]);
  return (
    <>
      <group position={[p.x, p.y, p.z]} rotation={[0, p.ry, 0]}>
        <mesh geometry={geo} material={frameMat} />
        <mesh position={[0, by, 0.012]}><planeGeometry args={[bw, bh]} /><meshBasicMaterial map={tex} color="#e6e2d8" toneMapped={false} /></mesh>
        <mesh ref={glow} position={[0, by, -0.1]} visible={false}><planeGeometry args={[bw + 1.6, bh + 1.6]} /><meshBasicMaterial map={gt} transparent depthWrite={false} blending={THREE.AdditiveBlending} fog={false} toneMapped={false} /></mesh>
        <sprite ref={mark} scale={[0.55, 0.55, 1]} position={[0, by + bh / 2 + 0.75, 0]} visible={false}><spriteMaterial map={mt} depthWrite={false} fog={false} toneMapped={false} /></sprite>
      </group>
      {p.buoy && buoy && <group position={[p.buoy.x, terrainH(p.buoy.x, p.buoy.z), p.buoy.z]} rotation={[0, p.ry, 0]}><mesh geometry={buoy} material={frameMat} /></group>}
    </>
  );
}

export function Clues() {
  const [defs, setDefs] = useState<ClueDef[]>(FALLBACK_CLUES);
  useEffect(() => {
    let stop = false, n = 0;
    const go = async () => {
      try { const c = await getJSON(`${W}/api/game/content`); if (!stop && Array.isArray(c?.clues) && c.clues.length) setDefs(c.clues as ClueDef[]); }
      catch { if (!stop && n++ < 6) window.setTimeout(go, 5000); }
    };
    go();
    (window as unknown as Record<string, unknown>).__clues = () => defs.map((d) => place(d)).filter(Boolean).map((q) => ({ id: q!.c.id, x: +q!.x.toFixed(1), z: +q!.z.toFixed(1), ry: q!.ry }));
    return () => { stop = true; };
  }, [defs]);
  const placed = useMemo(() => defs.map(place).filter((q): q is Placed => !!q), [defs]);
  return <>{placed.map((p) => <Board key={p.c.id} p={p} onEnter={() => emit("game-clue", { id: p.c.id })} />)}</>;
}
