import * as THREE from "three";
import { reducedMotion } from "../quality";

const BASE = `${import.meta.env.BASE_URL}assets/world/`;
const loader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
let aniso = 8;
export const setAniso = (a: number) => { aniso = a; };
export function tex(id: string, kind: "c" | "n" | "r", repeat = true): THREE.Texture {
  const k = `${id}_${kind}`;
  let t = texCache.get(k);
  if (!t) {
    t = loader.load(`${BASE}tex/${k}.webp`);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (kind === "c") t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(k, t);
  }
  return t;
}

/** ambientCG ids per slot (see assets/world/tex/index.json) */
export const TEX = { sand: "Ground080", wetSand: "Ground095A", grass: "Grass004", dirt: "Ground079S", rock: "Rock051", cobbles: "PavingStones150", limewash: "Plaster007", siding: "WoodSiding008", darkWood: "Planks037A", roofTile: "RoofingTiles014A", tin: "CorrugatedSteel005", thatch: "ThatchedRoof001A", fieldstone: "Rock064", canvas: "Fabric030", gravel: "Gravel041", brick: "Bricks097", plaster: "PaintedPlaster017", concrete: "Concrete034", wood: "Wood066", asphalt: "Asphalt026B", bark: "Bark001" };

export interface MatDef { canv?: "hull" | "deck" | "letters"; paint?: boolean; gain?: number; tex?: string; tile: number; rough: number; color?: string; ns?: number; metal?: number; vc?: boolean; env?: number }
/** bucket key -> material. tile = metres per texture repeat (0: uvs are authored). Everything uses vertex colours as the tint. */
export const DEFS: Record<string, MatDef> = {
  limewash: { tex: TEX.limewash, tile: 2, rough: 0.92, ns: 0.8 },
  plaster: { tex: TEX.plaster, tile: 3, rough: 0.9, ns: 0.7 },
  siding: { tex: TEX.siding, tile: 1.5, rough: 0.78, ns: 1, gain: 1.3, paint: true },
  stone: { tex: TEX.fieldstone, tile: 1.5, rough: 0.95, ns: 1, gain: 1.7 },
  brick: { tex: TEX.brick, tile: 1.9, rough: 0.9, ns: 1 },
  concrete: { tex: TEX.concrete, tile: 3, rough: 0.9 },
  darkWood: { tex: TEX.darkWood, tile: 2, rough: 0.82, ns: 1, paint: true },
  wood: { tex: TEX.wood, tile: 1.6, rough: 0.8, paint: true },
  roofTile: { tex: TEX.roofTile, tile: 1.2, rough: 0.85, ns: 1 },
  tin: { tex: TEX.tin, tile: 1.5, rough: 0.55, ns: 1, metal: 0.35 },
  thatch: { tex: TEX.thatch, tile: 1.5, rough: 1, ns: 1 },
  canvas: { tex: TEX.canvas, tile: 0.5, rough: 0.95 },
  paint: { tile: 0, rough: 0.55 },
  enamel: { tile: 0, rough: 0.62, env: 0.6 },
  rope: { tile: 0, rough: 1 },
  iron: { tile: 0, rough: 0.5, metal: 0.8 },
  glass: { tile: 0, rough: 0.06, metal: 0.0, color: "#46606f", env: 3.2 },
  glassLit: { tile: 0, rough: 0.06, color: "#2a3a46", env: 3.0 },
  interior: { tile: 0, rough: 1, env: 0 },
  boat: { tile: 0, rough: 0.5 },
  hull: { canv: "hull", tile: 0, rough: 0.55, env: 0.8 },
  deck: { canv: "deck", tile: 0, rough: 0.58, env: 0.8, gain: 1.15 },
  letters: { canv: "letters", tile: 0, rough: 0.5 },
  signs: { tile: 0, rough: 0.7 },
  bark: { tex: TEX.bark, tile: 1.5, rough: 0.95, ns: 1 },
  hedge: { tex: TEX.grass, tile: 0.7, rough: 0.9, ns: 1, gain: 1.5 },
  awning: { tex: TEX.canvas, tile: 0.8, rough: 0.9, gain: 2.0 },
};
const WEATHER = new Set(["hull", "deck", "wood", "limewash", "plaster", "siding", "stone", "brick", "concrete", "roofTile", "tin", "thatch", "darkWood"]);
const DOUBLE = new Set(["roofTile", "tin", "thatch", "awning", "canvas"]);

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function matFor(key: string): THREE.MeshStandardMaterial {
  let m = matCache.get(key);
  if (m) return m;
  const d = DEFS[key] ?? { tile: 0, rough: 0.7 };
  const fade = d.paint ? 0.84 : 0.93;
  m = new THREE.MeshStandardMaterial({ color: d.color ?? "#ffffff", roughness: d.rough, metalness: d.metal ?? 0, vertexColors: true, envMapIntensity: d.env ?? 1 });
  if (d.tex) { m.map = tex(d.tex, "c"); m.normalMap = tex(d.tex, "n"); m.normalScale.set(d.ns ?? 1, d.ns ?? 1); }
  if (d.canv) {
    const c = boatCanvas(d.canv);
    m.map = c; if (d.canv === "letters") { m.alphaTest = 0.5; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.roughness = 0.45; }
    else { m.bumpMap = c; m.bumpScale = d.canv === "hull" ? 0.9 : 1.6; }
  }
  if (key === "signs") m.map = signTex();
  if (WEATHER.has(key)) {
    const gain = d.gain ?? 1, roof = key === "roofTile" || key === "tin" || key === "thatch";
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vWP;
float wh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float wn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(wh(i),wh(i+vec2(1,0)),f.x), mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x), f.y); }`).replace("#include <color_fragment>", `#ifdef USE_COLOR
diffuseColor.rgb *= mix(vec3(dot(vColor.rgb, vec3(0.3333))), vColor.rgb, ${fade.toFixed(2)});
#endif`).replace("#include <map_fragment>", `#include <map_fragment>
{
  float g = ${roof ? "1.0" : "smoothstep(0.0, 1.4, vWP.y)"};
  float patch_ = wn(vWP.xz * 0.45 + vWP.y * 0.3) * 0.6 + wn(vWP.xz * 2.1 + vWP.y * 1.3) * 0.4;
  float streak = wn(vec2((vWP.x + vWP.z) * 2.6, vWP.y * 0.35));
  float grime = ${roof ? "0.0" : "smoothstep(0.55, 0.95, streak) * 0.16 * (1.0 - smoothstep(0.5, 3.5, vWP.y))"};
  vec3 tintv = mix(vec3(0.8, 0.78, 0.72), vec3(1.0), g);
  ${d.paint ? "{ float tl = dot(texture2D(map, vMapUv).rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.05; diffuseColor.rgb = vec3(1.0 * (0.8 + 0.2 * clamp(tl, 0.2, 2.0))); }" : ""}
  float moss = ${key === "roofTile" ? "smoothstep(0.62, 0.9, wn(vWP.xz * 0.9 + 3.0) * 0.6 + wn(vWP.xz * 4.0) * 0.4)" : "0.0"};
  diffuseColor.rgb *= tintv * (0.88 + 0.24 * patch_) * (1.0 - grime) * ${gain.toFixed(2)};
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.95, 0.55), moss * 0.7);
  ${key === "tin" ? "float rust = smoothstep(0.58, 0.85, wn(vWP.xz * 1.1 + 9.0) * 0.55 + wn(vWP.xz * 5.0 + 2.0) * 0.45); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.16, 0.08) * (0.8 + 0.4 * wn(vWP.xz * 14.0)), rust * 0.65);" : ""}
}`);
    };
  } else if (d.gain) m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>\ndiffuseColor.rgb *= ${d.gain!.toFixed(2)};`); };
  // trim, roof coverings and concrete caps are laid over walls and each other (fascia on slab, ridge cap, window frames on wall faces): a small polygon offset toward the camera
  // settles every coplanar overlap the same way and ends the roof / ledge z-fighting. The dark interior shell is pushed the other way.
  if (key === "paint") { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
  else if (key === "tin" || key === "roofTile" || key === "thatch") { m.polygonOffset = true; m.polygonOffsetFactor = -0.5; m.polygonOffsetUnits = -1; }
  else if (key === "concrete") { m.polygonOffset = true; m.polygonOffsetFactor = -0.5; m.polygonOffsetUnits = -1; }
  else if (key === "interior") { m.polygonOffset = true; m.polygonOffsetFactor = 2; m.polygonOffsetUnits = 2; }
  if (DOUBLE.has(key)) m.side = THREE.DoubleSide;
  if (key === "glass") { m.emissive = new THREE.Color("#2a4458"); m.emissiveIntensity = 0.35; }
  if (key === "glassLit") { m.emissive = new THREE.Color("#ffc46b"); m.emissiveIntensity = 0; }
  matCache.set(key, m);
  return m;
}
/* ---------- procedural boat textures: painted planking with chips, teak deck with caulked seams, name lettering ---------- */
const canvCache = new Map<string, THREE.CanvasTexture>();
function rng32(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gray = (v: number, a = 1) => { const c = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgba(${c},${c},${c},${a})`; };
/** uv rects (u0, v0, u1, v1) inside the "letters" texture */
export const LETTER_UV = { bow: [0, 0.8, 1, 1] as [number, number, number, number], transom: [0, 0, 1, 0.78] as [number, number, number, number] };
export function boatCanvas(kind: "hull" | "deck" | "letters"): THREE.CanvasTexture {
  const hit = canvCache.get(kind);
  if (hit) return hit;
  const W = 512, c = document.createElement("canvas"), r = rng32(kind === "hull" ? 11 : 29);
  let g: CanvasRenderingContext2D;
  if (kind === "letters") {
    c.width = 1024; c.height = 512; g = c.getContext("2d")!;
    const font = (px: number) => `700 ${px}px Georgia, 'DejaVu Serif', 'Times New Roman', serif`;
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#1c3350";
    g.font = font(118); (g as unknown as { letterSpacing: string }).letterSpacing = "14px"; g.fillText("SALT WREN", 512, 52);
    g.font = font(150); (g as unknown as { letterSpacing: string }).letterSpacing = "18px"; g.fillText("SALT WREN", 512, 255);
    g.font = font(70); (g as unknown as { letterSpacing: string }).letterSpacing = "20px"; g.fillText("QUESTOPIA", 512, 390);
  } else {
    c.width = c.height = W; g = c.getContext("2d")!;
    const wrap = (fn: (dx: number, dy: number) => void) => { for (const dx of [-W, 0, W]) for (const dy of [-W, 0, W]) fn(dx, dy); };
    if (kind === "hull") {
      g.fillStyle = gray(0.93); g.fillRect(0, 0, W, W);
      for (let p = 0; p < 8; p++) {
        g.fillStyle = gray(0.9 + 0.06 * r()); g.fillRect(0, p * 64 + 2, W, 62);
        const bx = (p * 173 + 60) % W; g.fillStyle = gray(0.5); g.fillRect(bx, p * 64 + 2, 2, 62);
        g.fillStyle = gray(0.45); g.fillRect(0, p * 64, W, 3); g.fillStyle = gray(1, 0.5); g.fillRect(0, p * 64 + 3, W, 1.5);
      }
      for (let i = 0; i < 260; i++) { const y = r() * W, x = r() * W, l = 30 + r() * 170; g.fillStyle = r() > 0.5 ? gray(1, 0.05) : gray(0, 0.05); g.fillRect(x, y, l, 1 + r() * 1.5); }
      for (let i = 0; i < 110; i++) {   // paint chips: mostly along seams, showing bare wood and primer
        const nearSeam = r() < 0.7, y0 = nearSeam ? Math.floor(r() * 8) * 64 + (r() - 0.5) * 12 : r() * W, x0 = r() * W, sz = 2 + r() * r() * 14, n = 6 + Math.floor(r() * 4);
        const pts: [number, number][] = []; for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, rr = sz * (0.55 + 0.6 * r()); pts.push([Math.cos(a) * rr * 1.5, Math.sin(a) * rr * 0.7]); }
        wrap((dx, dy) => { if (x0 + dx < -30 || x0 + dx > W + 30 || y0 + dy < -30 || y0 + dy > W + 30) return; g.beginPath(); pts.forEach((q, k) => (k ? g.lineTo(x0 + dx + q[0], y0 + dy + q[1]) : g.moveTo(x0 + dx + q[0], y0 + dy + q[1]))); g.closePath(); g.fillStyle = `rgb(${96 + Math.floor(r() * 26)},${78 + Math.floor(r() * 22)},${58 + Math.floor(r() * 18)})`; g.fill(); g.lineWidth = 1; g.strokeStyle = gray(0.7, 0.8); g.stroke(); });
      }
    } else {
      g.fillStyle = gray(0.8); g.fillRect(0, 0, W, W);
      for (let p = 0; p < 16; p++) {
        const x = p * 32, base = 0.74 + 0.22 * r();
        g.fillStyle = gray(base); g.fillRect(x + 2, 0, 28, W);
        for (let i = 0; i < 40; i++) { g.fillStyle = r() > 0.5 ? gray(1, 0.07) : gray(0, 0.09); g.fillRect(x + 3 + r() * 26, r() * W, 0.8 + r() * 1.6, 30 + r() * 220); }
        for (let j = 0, y = r() * 200; y < W + 200; j++, y += 170 + r() * 150) { const yy = y % W; g.fillStyle = gray(0.12); g.fillRect(x + 1, yy, 31, 2.5); g.fillStyle = gray(0.2); g.beginPath(); g.arc(x + 8, yy + 8, 1.6, 0, 7); g.arc(x + 24, yy + 8, 1.6, 0, 7); g.fill(); }
        g.fillStyle = gray(0.1); g.fillRect(x, 0, 2.5, W);
      }
    }
    const im = g.getImageData(0, 0, W, W), d = im.data;   // fine paint / grain noise
    for (let i = 0; i < d.length; i += 4) { const n = 1 + (r() - 0.5) * 0.07; d[i] = Math.min(255, d[i] * n); d[i + 1] = Math.min(255, d[i + 1] * n); d[i + 2] = Math.min(255, d[i + 2] * n); }
    g.putImageData(im, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  if (kind !== "letters") t.wrapS = t.wrapT = THREE.RepeatWrapping;
  canvCache.set(kind, t);
  return t;
}
export function setNight(night: number) {
  const g = matCache.get("glassLit");
  if (g) g.emissiveIntensity = night * 2.2;
}
export const isStill = reducedMotion;

/* ---------- sign atlas: every shop sign painted once on one canvas ---------- */
const AW = 2048, AH = 1024, SW = 512, SH = 128;
let atlas: HTMLCanvasElement | null = null, atlasTex: THREE.CanvasTexture | null = null;
const slots = new Map<string, [number, number, number, number]>();
let nextSlot = 0;
export function signTex(): THREE.CanvasTexture {
  if (!atlas) {
    atlas = document.createElement("canvas"); atlas.width = AW; atlas.height = AH;
    const g = atlas.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, AW, AH);
    atlasTex = new THREE.CanvasTexture(atlas); atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 8;
  }
  return atlasTex!;
}
/** returns [u0, v0, u1, v1] for a painted sign: wooden board with carved lettering */
export function signUV(text: string, fg: string, bg: string, style: "board" | "plain" = "board"): [number, number, number, number] {
  const key = `${text}|${fg}|${bg}|${style}`;
  const hit = slots.get(key);
  if (hit) return hit;
  signTex();
  const col = nextSlot % 4, row = Math.floor(nextSlot / 4) % 8; nextSlot++;
  const x = col * SW, y = row * SH, g = atlas!.getContext("2d")!;
  g.save(); g.beginPath(); g.rect(x, y, SW, SH); g.clip();
  g.fillStyle = bg; g.fillRect(x, y, SW, SH);
  if (style === "board") {
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(${i % 2 ? "255,255,255" : "0,0,0"},${0.02 + (i % 7) * 0.006})`; g.fillRect(x, y + ((i * 37) % SH), SW, 1 + (i % 3)); }
    g.strokeStyle = fg; g.globalAlpha = 0.55; g.lineWidth = 4; g.strokeRect(x + 6, y + 6, SW - 12, SH - 12); g.globalAlpha = 1;
  }
  let fs = 74;
  g.font = `700 ${fs}px Georgia, 'Times New Roman', serif`;
  while (g.measureText(text).width > SW - 44 && fs > 20) { fs -= 3; g.font = `700 ${fs}px Georgia, 'Times New Roman', serif`; }
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = fg;
  g.shadowColor = "rgba(0,0,0,.25)"; g.shadowBlur = 2; g.shadowOffsetY = 2;
  g.fillText(text, x + SW / 2, y + SH / 2 + 3);
  g.restore();
  atlasTex!.needsUpdate = true;
  const eps = 0.002;
  const r: [number, number, number, number] = [x / AW + eps, 1 - (y + SH) / AH + eps, (x + SW) / AW - eps, 1 - y / AH - eps];
  slots.set(key, r);
  return r;
}

/** paint any picture into one atlas slot (512x128); returns the uv rect of the whole slot */
export function paintUV(key: string, draw: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void): [number, number, number, number] {
  const hit = slots.get(key);
  if (hit) return hit;
  signTex();
  const col = nextSlot % 4, row = Math.floor(nextSlot / 4) % 8; nextSlot++;
  const x = col * SW, y = row * SH, g = atlas!.getContext("2d")!;
  g.save(); g.beginPath(); g.rect(x, y, SW, SH); g.clip(); draw(g, x, y, SW, SH); g.restore();
  atlasTex!.needsUpdate = true;
  const r: [number, number, number, number] = [x / AW, 1 - (y + SH) / AH, (x + SW) / AW, 1 - y / AH];
  slots.set(key, r);
  return r;
}
