import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { W, getJSON } from "../../api";
import { G, EV, on } from "../../game/bus";

import { SPECS, terrainH } from "./layout";
import type { Spec } from "./layout";
import { DOORS } from "../world";
import { FALLBACK_CLUES } from "./clues";
import type { ClueDef } from "./clues";
import { COLS, PAL, Parts, fit, frameMat, glowTex, markTex, unread, mkCanvas, toTex, useSpot, wrap } from "./clueKit";
import { ScatteredClue } from "./ClueProps";
import { poseOf, useInspectPose } from "./inspect";

/* Physical, readable clue boards: one per place (Library shelf list, Bank ledger, Tech Office printer screen, Hospital notice, Police case board)
   plus the pinned cipher note. Real text on a canvas texture. While unread (real or decoy alike): a soft glow and a floating "!".
   E / Space is handled in Walk.tsx (event game-clue {id}). The scattered clues (notes, carvings, chalk, rocks, ...) live in ClueProps.tsx. */


const BOARD_KINDS: string[] = ["board", "number", "word", "sequence", "cipher"];
/** the cipher note pinned at the Police Station is a "note" with place police: drawn with the old cipher look */
const norm = (c: ClueDef): ClueDef => (c.kind === "note" && c.place === "police" && !/puzzle/.test(c.id) ? { ...c, kind: "cipher" } : c);
const isBoard = (c: ClueDef) => BOARD_KINDS.includes(norm(c).kind);
const BSIZE: Record<string, [number, number]> = { library: [2.5, 1.85], bank: [2.1, 1.55], office: [2.1, 1.4], hospital: [2.1, 1.4], police: [2.7, 1.7] };
const LSIZE: Record<string, [number, number]> = { number: [1.7, 1.05], word: [1.6, 1.1], sequence: [1.7, 1.08], cipher: [1.7, 1.08] };
const sizeOf = (c: ClueDef): [number, number] => (c.kind === "board" ? BSIZE[c.place] ?? [1.7, 1.1] : LSIZE[c.kind] ?? [1.7, 1.08]);
const HAND = '"Segoe Script","Bradley Hand","Comic Sans MS","Comic Neue",cursive';

/* ---------- canvas drawings (logical 640 wide, drawn at 1024) ---------- */
function drawLibrary(x: CanvasRenderingContext2D, W2: number, H: number, c: ClueDef) {
  x.fillStyle = "#efe6cc"; x.fillRect(0, 0, W2, H);
  x.fillStyle = "#3f6b63"; x.fillRect(0, 0, W2, 62);
  x.textBaseline = "middle"; x.fillStyle = "#fff"; x.font = "bold 28px Georgia, serif"; x.fillText(c.title.toUpperCase(), 20, 33);
  const lines = c.text.split("\n").map((l) => l.trim()).filter(Boolean), top = 72, bot = H - 12, n = Math.max(lines.length, 9), rh = Math.min(48, (bot - top) / n);
  lines.forEach((l, i) => {
    const y = top + i * rh, out = /\bout\b/i.test(l);
    const m = l.match(/^\s*((?:shelf|book)?\s*\w{1,3})\s*[:.)]\s*(.*)$/i);
    const left = m ? m[1].replace(/^\w/, (q) => q.toUpperCase()) : "", rest = (m ? m[2] : l).replace(/[\s\-–—(]*\bout\b\)?\s*$/i, "");
    x.fillStyle = out ? "#f8c9c0" : i % 2 ? "rgba(63,107,99,.10)" : "rgba(0,0,0,0)"; x.fillRect(8, y, W2 - 16, rh);
    x.strokeStyle = "rgba(60,50,30,.25)"; x.lineWidth = 1; x.beginPath(); x.moveTo(8, y + rh); x.lineTo(W2 - 8, y + rh); x.stroke();
    const fs = Math.min(27, Math.floor(rh * 0.6)); x.font = `bold ${fs}px Georgia, serif`; x.fillStyle = out ? "#8a1d14" : "#3f6b63"; x.fillText(left, 20, y + rh / 2 + 1);
    x.font = `${out ? "italic " : ""}${fs}px Georgia, serif`; x.fillStyle = out ? "#8a1d14" : PAL.ink;
    let t = rest; while (x.measureText(t).width > W2 - 250 && t.length > 6) t = t.slice(0, -2);
    x.fillText(t, 138, y + rh / 2 + 1);
    if (out) { x.save(); x.translate(W2 - 66, y + rh / 2); x.rotate(-0.12); x.strokeStyle = "#c0261a"; x.lineWidth = 3; x.strokeRect(-38, -15, 76, 30); x.fillStyle = "#c0261a"; x.font = "bold 24px Arial, sans-serif"; x.textAlign = "center"; x.fillText("OUT", 0, 1); x.restore(); x.textAlign = "left"; }
  });
}
function drawLedger(x: CanvasRenderingContext2D, W2: number, H: number, c: ClueDef) {
  x.fillStyle = "#ebdfb8"; x.fillRect(0, 0, W2, H);
  x.strokeStyle = "rgba(60,90,140,.28)"; x.lineWidth = 1.5; for (let y = 120; y < H; y += 38) { x.beginPath(); x.moveTo(0, y); x.lineTo(W2, y); x.stroke(); }
  x.strokeStyle = "rgba(190,50,40,.55)"; x.lineWidth = 2; for (const vx of [26, 30, W2 - 150]) { x.beginPath(); x.moveTo(vx, 0); x.lineTo(vx, H); x.stroke(); }
  x.fillStyle = "#4a2e14"; x.textBaseline = "middle"; x.textAlign = "center"; x.font = "bold 32px Georgia, serif";
  const tl = wrap(x, c.title.toUpperCase(), W2 - 80); tl.slice(0, 2).forEach((l, i) => x.fillText(l, W2 / 2, 36 + i * 36));
  x.strokeStyle = "#4a2e14"; x.lineWidth = 3; x.beginPath(); x.moveTo(40, 94); x.lineTo(W2 - 40, 94); x.moveTo(40, 100); x.lineTo(W2 - 40, 100); x.stroke(); x.textAlign = "left";
  const lines = c.text.split("\n").map((l) => l.trim()).filter(Boolean), rh = Math.min(38, (H - 126) / Math.max(lines.length, 6));
  lines.forEach((l, i) => {
    const y = 120 + i * 38 + 19, bad = /\?|blur|smudg|smear/i.test(l), m = l.match(/^(.*\S)\s+([$£€]?[\d?][\d?,.]*\s?\w{0,3})$/), fs = Math.min(27, Math.floor(rh * 0.78));
    x.save(); if (bad) x.filter = "blur(2.2px)"; x.fillStyle = "#1d2a4a"; x.font = `italic ${fs}px ${HAND}`;
    if (m) { x.fillText(m[1], 40, y); x.textAlign = "right"; x.fillText(m[2], W2 - 28, y); x.textAlign = "left"; } else x.fillText(l, 40, y);
    x.restore();
    if (bad) { x.fillStyle = "rgba(70,45,20,.18)"; x.beginPath(); x.ellipse(W2 - 150 + (i % 2) * 60, y, 70, 14, 0.1, 0, 7); x.fill(); }
  });
  x.strokeStyle = "rgba(110,70,30,.35)"; x.lineWidth = 6; x.beginPath(); x.arc(W2 - 78, H - 60, 30, 0, 6.1); x.stroke();   // a coffee ring
}
function drawScreen(x: CanvasRenderingContext2D, W2: number, H: number, c: ClueDef) {
  x.fillStyle = "#06120d"; x.fillRect(0, 0, W2, H);
  x.fillStyle = "#12382a"; x.fillRect(0, 0, W2, 48); x.fillStyle = "#7dffb0"; x.textBaseline = "middle"; x.font = "bold 24px monospace"; x.fillText("> " + c.title.toUpperCase(), 18, 25);
  const lines = c.text.split("\n").map((l) => l.trim()).filter(Boolean), rh = Math.min(62, (H - 110) / Math.max(lines.length, 4));
  lines.forEach((l, i) => {
    const err = /^units error/i.test(l) || /error/i.test(l), y = 78 + i * rh + rh / 2, fs = Math.min(38, Math.floor(rh * 0.62));
    if (err) { x.fillStyle = "#6a1410"; x.fillRect(10, y - rh / 2 + 3, W2 - 20, rh - 6); }
    x.font = `bold ${fs}px monospace`; x.fillStyle = err ? "#ffb4a8" : "#7dffb0"; let t = l; while (x.measureText(t).width > W2 - 36 && t.length > 5) t = t.slice(0, -1); x.fillText(t, 20, y);
  });
  x.fillStyle = "#7dffb0"; x.fillRect(20, H - 34, 16, 6);
  x.fillStyle = "rgba(0,0,0,.18)"; for (let y = 0; y < H; y += 4) x.fillRect(0, y, W2, 1.5);
}
function drawCases(x: CanvasRenderingContext2D, W2: number, H: number, c: ClueDef) {
  x.fillStyle = PAL.cork; x.fillRect(0, 0, W2, H);
  for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(${60 + (i * 37) % 50},40,20,.08)`; x.fillRect((i * 97) % W2, (i * 53) % H, 3, 3); }
  x.fillStyle = "#f2ead2"; x.fillRect(W2 / 2 - 150, 12, 300, 44); x.strokeStyle = "#2c4a78"; x.lineWidth = 3; x.strokeRect(W2 / 2 - 146, 16, 292, 36);
  x.fillStyle = "#1f3a6a"; x.textBaseline = "middle"; x.textAlign = "center"; x.font = "bold 24px Georgia, serif"; x.fillText(c.title.toUpperCase(), W2 / 2, 35);
  const lines = c.text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6), cw = 190, ch = 138, pts: [number, number][] = [];
  lines.forEach((l, i) => {
    const row = i < 3 ? 0 : 1, cnt = row ? lines.length - 3 : Math.min(3, lines.length), col = row ? i - 3 : i;
    const px = W2 / 2 - (cnt * cw + (cnt - 1) * 14) / 2 + col * (cw + 14), py = 76 + row * (ch + 22) + ((i * 7) % 5) - 2;
    x.save(); x.translate(px + cw / 2, py + ch / 2); x.rotate(((i * 5) % 7 - 3) * 0.012); x.translate(-cw / 2, -ch / 2);
    x.fillStyle = "rgba(0,0,0,.22)"; x.fillRect(5, 6, cw, ch); x.fillStyle = "#f6f0dc"; x.fillRect(0, 0, cw, ch);
    x.fillStyle = "#c43c30"; x.fillRect(0, 0, cw, 5);
    const m = l.match(/^\s*([\w-]{2,6})\s*[:.\-–]\s*(.*)$/), code = m ? m[1].toUpperCase() : "CASE", body = m ? m[2] : l;
    x.fillStyle = "#1f3a6a"; x.textAlign = "left"; x.font = "bold 26px Georgia, serif"; x.fillText(code, 12, 26);
    x.fillStyle = PAL.ink; const f = fit(x, body, cw - 24, ch - 58, 24, 14, "Georgia, serif"); x.font = `${f.fs}px Georgia, serif`; f.lines.forEach((t, k) => x.fillText(t, 12, 56 + k * f.lh));
    x.fillStyle = "#b52b20"; x.beginPath(); x.arc(cw / 2, 4, 7, 0, 7); x.fill(); x.restore();
    pts.push([px + cw / 2, py + 4]);
  });
  x.strokeStyle = "rgba(190,30,24,.8)"; x.lineWidth = 2.5; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); x.textAlign = "left";
}
/** the older look: framed paper, or paper pinned on cork (hospital notice, cipher note); a decoder strip under a cipher */
function drawCard(x: CanvasRenderingContext2D, W2: number, H: number, c: ClueDef, cork: boolean) {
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
  if (c.kind === "cipher" && y < paper.y + paper.h - 90) {
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", sw = (paper.w - 60) / 26, yy = paper.y + paper.h - 96;
    x.font = "bold 18px monospace"; x.textAlign = "center";
    for (let i = 0; i < 26; i++) { const cx = paper.x + 30 + sw * (i + 0.5); x.fillStyle = "#e9dcb4"; x.fillRect(cx - sw / 2 + 1, yy, sw - 2, 62); x.fillStyle = "#7a2e24"; x.fillText(A[i], cx, yy + 6); x.fillStyle = PAL.ink; x.fillText(A[(i + 25) % 26], cx, yy + 36); }
    x.textAlign = "left";
  }
}
function drawBoardTex(c: ClueDef, bw: number, bh: number): THREE.CanvasTexture {
  const LW = 640, LH = Math.round((LW * bh) / bw), k = 2, [cv, x] = mkCanvas(LW, LH, k);
  if (c.kind === "board" && c.place === "library") drawLibrary(x, LW, LH, c);
  else if (c.kind === "board" && c.place === "bank") drawLedger(x, LW, LH, c);
  else if (c.kind === "board" && c.place === "office") drawScreen(x, LW, LH, c);
  else if (c.kind === "board" && c.place === "police") drawCases(x, LW, LH, c);
  else drawCard(x, LW, LH, c, c.kind === "word" || c.kind === "cipher" || (c.kind === "board" && c.place === "hospital"));
  return toTex(cv);
}

/* ---------- geometry ---------- */
function boardParts(c: ClueDef): THREE.BufferGeometry {
  const [bw, bh] = sizeOf(c), p = new Parts(), by = 1.1 + bh / 2;
  if (c.kind === "board" && c.place === "office") {   // a desk with a monochrome monitor and the printer beside it
    p.box(1.7, 0.06, 0.8, 0, 0.8, 0.1, "#9a9a92");
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(0.06, 0.78, 0.06, sx * 0.78, 0.39, 0.1 + sz * 0.34, "#4a4f55");
    p.box(0.5, 0.03, 0.3, 0, 0.845, 0, "#23272b"); p.box(0.16, 0.3, 0.08, 0, 0.99, -0.05, "#23272b");
    p.box(bw + 0.16, bh + 0.16, 0.12, 0, by, -0.06, "#2b3036"); p.box(bw + 0.16, 0.05, 0.14, 0, by - bh / 2 - 0.07, -0.05, "#1d2125");
    p.box(0.62, 0.24, 0.42, 1.05 - 0.28 - 0.0, 0.95, 0.15, "#d9d9d2"); p.box(0.5, 0.02, 0.2, 0.77, 1.08, 0.0, "#f4f4ee", [-0.5, 0, 0]);
    p.box(0.7, 0.03, 0.22, 0, 0.84, 0.36, "#c8c8c0");
    return p.build();
  }
  const post = c.kind === "number" || c.kind === "board" ? PAL.wood : "#7a5a38";
  for (const sx of [-1, 1]) p.box(0.09, by + bh / 2 + 0.12, 0.09, sx * (bw / 2 + 0.05), (by + bh / 2 + 0.12) / 2, -0.06, post);
  const fr = c.kind === "board" && c.place === "bank" ? PAL.brass : c.kind === "board" && c.place === "library" ? "#3f6b63" : c.kind === "board" && c.place === "police" ? "#2c4a78" : PAL.wood2;
  p.box(bw + 0.16, bh + 0.16, 0.07, 0, by, -0.03, fr);
  p.box(bw + 0.3, 0.07, 0.2, 0, by + bh / 2 + 0.14, -0.04, "#5a3e24");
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
function place(c0: ClueDef, flip: boolean): Placed | null {
  const c = norm(c0), s = SPECS.find((q) => q.id === c.place), d = DOORS[c.place]; if (!s || !d) return null;
  const { rx, rz, nx, nz } = R(s);
  const u = (LATERAL[c.place] ?? 3.2) * (flip ? -1 : 1), o = c.offset ?? [0, 0];   // the offset (world metres) nudges the default spot beside the door
  const x = d.x + rx * u + nx * 0.55 + o[0], z = d.z + rz * u + nz * 0.55 + o[1];
  const out: Placed = { c, x, z, ry: s.ry, y: terrainH(x, z) };
  if (c.kind === "sequence") {
    const cols = [...c.text.toLowerCase().matchAll(/red|white|blue|green|yellow|orange|black/g)].map((m) => m[0]).slice(-3);
    out.buoy = { x: d.x + rx * (u + 2.3) + nx * 0.55 + o[0], z: d.z + rz * (u + 2.3) + nz * 0.55 + o[1], cols: cols.length >= 2 ? cols : ["red", "white", "red"] };
  }
  return out;
}

function Board({ p }: { p: Placed }) {
  const { c } = p, [bw, bh] = sizeOf(c);
  const tex = useMemo(() => drawBoardTex(c, bw, bh), [c, bh, bw]);
  const geo = useMemo(() => boardParts(c), [c]);
  const buoy = useMemo(() => (p.buoy ? buoyParts(p.buoy.cols) : null), [p.buoy]);
  const gt = useMemo(glowTex, []), mt = useMemo(markTex, []);
  const glow = useRef<THREE.Mesh>(null), mark = useRef<THREE.Sprite>(null);
  const cur = useRef(false), tick = useRef(0);
  const by = 1.1 + bh / 2, screen = c.kind === "board" && c.place === "office";
  useFrame(({ clock }, dt) => {
    tick.current -= dt; if (tick.current <= 0) { tick.current = 0.3; cur.current = unread(c); }
    const t = clock.elapsedTime, k = cur.current ? 1 : 0;
    if (glow.current) { glow.current.visible = !!k; (glow.current.material as THREE.MeshBasicMaterial).opacity = 0.4 + Math.sin(t * 2.4) * 0.15; }
    if (mark.current) { mark.current.visible = !!k; mark.current.position.y = by + bh / 2 + 0.75 + Math.sin(t * 3) * 0.09; }
  });
  useSpot(c, p.x + Math.sin(p.ry) * 1.1, p.z + Math.cos(p.ry) * 1.1);
  useInspectPose(c.id, poseOf([p.x, p.y, p.z], p.ry, [0, by, 0.012], [0, 0, 1], bw, bh));
  return (
    <>
      <group position={[p.x, p.y, p.z]} rotation={[0, p.ry, 0]}>
        <mesh geometry={geo} material={frameMat} />
        <mesh position={[0, by, screen ? 0.006 : 0.012]}><planeGeometry args={[bw, bh]} /><meshBasicMaterial map={tex} color="#ffffff" toneMapped={false} /></mesh>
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
      try { const c = await getJSON(`${W}/api/game/content`); if (!stop && Array.isArray(c?.clues) && c.clues.length) setDefs((d) => (fromGame.current ? d : (c.clues as ClueDef[]))); }
      catch { if (!stop && n++ < 6) window.setTimeout(go, 5000); }
    };
    go();
    return () => { stop = true; };
  }, []);
  // the player's own list (real clues plus this game's decoys) from GET /api/game: `clues_all`; rebuilt only when the id list changes
  const fromGame = useRef(false), sig = useRef("");
  useEffect(() => {
    const read = () => {
      const all = G.game?.clues_all;
      if (!Array.isArray(all) || !all.length) return;
      const sg = all.map((c: ClueDef) => c.id).join("|");
      if (sg === sig.current) return;
      sig.current = sg; fromGame.current = true; setDefs(all as ClueDef[]);
    };
    read();
    return on(EV.state, read);
  }, []);
  const boards = useMemo(() => defs.filter(isBoard).map((c) => place(c, norm(c).kind === "cipher" && defs.some((d) => d.kind === "board" && d.place === c.place))).filter((q): q is Placed => !!q), [defs]);
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__clues = () => boards.map((q) => ({ id: q.c.id, x: +q.x.toFixed(1), z: +q.z.toFixed(1), ry: q.ry }));
  }, [boards]);
  const scattered = useMemo(() => defs.filter((c) => !isBoard(c)), [defs]);
  return <>{boards.map((p) => <Board key={p.c.id} p={p} />)}{scattered.map((c) => <ScatteredClue key={c.id} c={c} />)}</>;
}
