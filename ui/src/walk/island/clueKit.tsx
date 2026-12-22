import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { G } from "../../game/bus";
import { CLUE_SPOTS } from "./clues";
import type { ClueDef } from "./clues";

/* Shared bits of the clue objects: palette, canvas helpers, a merged-box builder, the "is its key current" test and the glow / "!" beacon. */
/** free a texture or geometry when its object goes away or is redrawn (they are built by hand, so React Three Fiber does not) */
export function useDispose(x: { dispose(): void } | null) { useEffect(() => () => x?.dispose(), [x]); }

export const PAL = { wood: "#6a4a2c", wood2: "#8a6a44", brass: "#b08a3c", cork: "#b98a5a", paper: "#f6efdc", ink: "#2a2118" };
export const COLS: Record<string, string> = { red: "#d63a2e", white: "#f4f0e6", blue: "#2f6aa8", green: "#3a9a5a", yellow: "#f2c230", orange: "#ec8a2a", black: "#26292b", grey: "#9a958a" };

export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) { const t = line ? line + " " + w : w; if (ctx.measureText(t.replace(/[[\]]/g, "")).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}
/** the biggest font (px) from `max` down to `min` at which the wrapped text fits in w x h */
export function fit(x: CanvasRenderingContext2D, text: string, w: number, h: number, max: number, min: number, family: string, lhMul = 1.25, bold = ""): { fs: number; lines: string[]; lh: number } {
  let fs = max, lines: string[] = [], lh = max;
  for (; fs >= min; fs -= 2) { x.font = `${bold}${fs}px ${family}`; lines = wrap(x, text, w); lh = Math.round(fs * lhMul); if (lines.length * lh <= h && lines.every((l) => x.measureText(l).width <= w)) break; }
  return { fs: Math.max(fs, min), lines, lh };
}
/** a canvas of logical size w x h drawn at `s` times the pixels (the context is pre-scaled, so drawing code keeps its logical coordinates) */
export function mkCanvas(w: number, h: number, s = 1): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement("canvas"); cv.width = Math.round(w * s); cv.height = Math.round(h * s); const x = cv.getContext("2d")!; if (s !== 1) x.scale(s, s); return [cv, x];
}
/** readable textures: mipmapped, and anisotropy 16 (three clamps it to the renderer's maximum) so they stay crisp at a grazing angle and up close in the inspect view */
export function toTex(cv: HTMLCanvasElement): THREE.CanvasTexture { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 16; return t; }

let _glow: THREE.CanvasTexture | null = null, _mark: THREE.CanvasTexture | null = null;
export function glowTex(): THREE.CanvasTexture {
  if (_glow) return _glow;
  const [cv, x] = mkCanvas(64, 64);
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, "rgba(255,220,110,.85)"); g.addColorStop(0.5, "rgba(255,200,80,.3)"); g.addColorStop(1, "rgba(255,200,80,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (_glow = new THREE.CanvasTexture(cv));
}
export function markTex(): THREE.CanvasTexture {
  if (_mark) return _mark;
  const [cv, x] = mkCanvas(128, 128);
  x.fillStyle = "#ffd23c"; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill(); x.strokeStyle = "#7a4a0a"; x.lineWidth = 6; x.stroke();
  x.fillStyle = "#4a2a00"; x.font = "bold 92px Georgia, serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("!", 64, 70);
  return (_mark = new THREE.CanvasTexture(cv));
}

/** merges boxes / geometries into one vertex-coloured geometry (one draw call per object) */
export class Parts {
  g: THREE.BufferGeometry[] = [];
  private paint(b: THREE.BufferGeometry, col: string) {
    const c = new THREE.Color(col), n = b.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    b.setAttribute("color", new THREE.BufferAttribute(a, 3)); b.deleteAttribute("uv"); this.g.push(b);
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, col: string, rot?: [number, number, number]) {
    const b = new THREE.BoxGeometry(w, h, d); if (rot) { b.rotateX(rot[0]); b.rotateY(rot[1]); b.rotateZ(rot[2]); } b.translate(x, y, z); this.paint(b.toNonIndexed(), col);
  }
  /** a box built around its own pivot (lx,ly,lz relative to the pivot), tilted about X, then moved to (px,py,pz) */
  boxPivot(w: number, h: number, d: number, lx: number, ly: number, lz: number, col: string, rotX: number, px: number, py: number, pz: number) {
    const b = new THREE.BoxGeometry(w, h, d); b.translate(lx, ly, lz); b.rotateX(rotX); b.translate(px, py, pz); this.paint(b.toNonIndexed(), col);
  }
  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, col: string, seg = 10) { const b = new THREE.CylinderGeometry(rt, rb, h, seg); b.translate(x, y, z); this.paint(b.toNonIndexed(), col); }
  add(b0: THREE.BufferGeometry, col: string) { this.paint(b0.index ? b0.toNonIndexed() : b0, col); }
  build(): THREE.BufferGeometry {
    let n = 0; for (const g of this.g) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
    for (const g of this.g) { pos.set(g.attributes.position.array as Float32Array, o * 3); nor.set(g.attributes.normal.array as Float32Array, o * 3); col.set(g.attributes.color.array as Float32Array, o * 3); o += g.attributes.position.count; }
    const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); out.setAttribute("color", new THREE.BufferAttribute(col, 3)); return out;
  }
}
export const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });

/** every clue (real or decoy) shows its "!" until it is read; the key it belongs to does not matter */
export function unread(c: ClueDef): boolean { return !!G.game && G.status === "playing" && !G.clueSeen.has(c.id); }

/** register the point in front of an object where E / Space reads it */
export function useSpot(c: ClueDef, x: number, z: number) {
  useEffect(() => {
    CLUE_SPOTS.push({ id: c.id, x, z, title: c.title });
    return () => { const i = CLUE_SPOTS.findIndex((q) => q.id === c.id); if (i >= 0) CLUE_SPOTS.splice(i, 1); };
  }, [c.id, c.title, x, z]);
}

/** a soft glow sprite and a bobbing "!" while the clue is unread; position is in the parent's frame */
export function Beacon({ c, pos, glow = 2.2, mark = 0.8, markY = 0.9 }: { c: ClueDef; pos: [number, number, number]; glow?: number; mark?: number; markY?: number }) {
  const gt = useMemo(glowTex, []), mt = useMemo(markTex, []);
  const g = useRef<THREE.Sprite>(null), m = useRef<THREE.Sprite>(null), cur = useRef(false), tick = useRef(0);
  useFrame(({ clock }, dt) => {
    tick.current -= dt; if (tick.current <= 0) { tick.current = 0.3; cur.current = unread(c); }
    const t = clock.elapsedTime;
    if (g.current) { g.current.visible = cur.current; (g.current.material as THREE.SpriteMaterial).opacity = 0.6 + Math.sin(t * 2.4) * 0.22; }
    if (m.current) { m.current.visible = cur.current; m.current.position.y = markY + Math.sin(t * 3) * 0.08; }
  });
  return (
    <group position={pos}>
      <sprite ref={g} scale={[glow, glow, 1]} visible={false}><spriteMaterial map={gt} transparent depthWrite={false} blending={THREE.AdditiveBlending} fog={false} toneMapped={false} /></sprite>
      <sprite ref={m} scale={[mark, mark, 1]} position={[0, markY, 0]} visible={false}><spriteMaterial map={mt} depthWrite={false} fog={false} toneMapped={false} /></sprite>
    </group>
  );
}
