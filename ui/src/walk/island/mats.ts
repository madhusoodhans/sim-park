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

export interface MatDef { paint?: boolean; gain?: number; tex?: string; tile: number; rough: number; color?: string; ns?: number; metal?: number; vc?: boolean; env?: number }
/** bucket key -> material. tile = metres per texture repeat (0: uvs are authored). Everything uses vertex colours as the tint. */
export const DEFS: Record<string, MatDef> = {
  limewash: { tex: TEX.limewash, tile: 2, rough: 0.92, ns: 0.8 },
  plaster: { tex: TEX.plaster, tile: 3, rough: 0.9, ns: 0.7 },
  siding: { tex: TEX.siding, tile: 1.5, rough: 0.78, ns: 1, gain: 1.0, paint: true },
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
  rope: { tile: 0, rough: 1 },
  iron: { tile: 0, rough: 0.5, metal: 0.8 },
  glass: { tile: 0, rough: 0.06, metal: 0.0, color: "#46606f", env: 3.2 },
  glassLit: { tile: 0, rough: 0.06, color: "#2a3a46", env: 3.0 },
  interior: { tile: 0, rough: 1, env: 0 },
  boat: { tile: 0, rough: 0.5 },
  signs: { tile: 0, rough: 0.7 },
  bark: { tex: TEX.bark, tile: 1.5, rough: 0.95, ns: 1 },
  hedge: { tex: TEX.grass, tile: 0.7, rough: 0.9, ns: 1, gain: 1.5 },
  awning: { tex: TEX.canvas, tile: 0.8, rough: 0.9, gain: 2.0 },
};
const WEATHER = new Set(["wood", "limewash", "plaster", "siding", "stone", "brick", "concrete", "roofTile", "tin", "thatch", "darkWood"]);
const DOUBLE = new Set(["roofTile", "tin", "thatch", "awning", "canvas"]);

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function matFor(key: string): THREE.MeshStandardMaterial {
  let m = matCache.get(key);
  if (m) return m;
  const d = DEFS[key] ?? { tile: 0, rough: 0.7 };
  const fade = d.paint ? 0.84 : 0.93;
  m = new THREE.MeshStandardMaterial({ color: d.color ?? "#ffffff", roughness: d.rough, metalness: d.metal ?? 0, vertexColors: true, envMapIntensity: d.env ?? 1 });
  if (d.tex) { m.map = tex(d.tex, "c"); m.normalMap = tex(d.tex, "n"); m.normalScale.set(d.ns ?? 1, d.ns ?? 1); }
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
  ${d.paint ? "{ float tl = dot(texture2D(map, vMapUv).rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.05; diffuseColor.rgb = vec3(1.06 * (0.62 + 0.38 * clamp(tl, 0.2, 2.2))); }" : ""}
  float moss = ${key === "roofTile" ? "smoothstep(0.62, 0.9, wn(vWP.xz * 0.9 + 3.0) * 0.6 + wn(vWP.xz * 4.0) * 0.4)" : "0.0"};
  diffuseColor.rgb *= tintv * (0.88 + 0.24 * patch_) * (1.0 - grime) * ${gain.toFixed(2)};
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.95, 0.55), moss * 0.7);
  ${key === "tin" ? "float rust = smoothstep(0.58, 0.85, wn(vWP.xz * 1.1 + 9.0) * 0.55 + wn(vWP.xz * 5.0 + 2.0) * 0.45); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.16, 0.08) * (0.8 + 0.4 * wn(vWP.xz * 14.0)), rust * 0.65);" : ""}
}`);
    };
  } else if (d.gain) m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>\ndiffuseColor.rgb *= ${d.gain!.toFixed(2)};`); };
  if (DOUBLE.has(key)) m.side = THREE.DoubleSide;
  if (key === "glass") { m.emissive = new THREE.Color("#2a4458"); m.emissiveIntensity = 0.35; }
  if (key === "glassLit") { m.emissive = new THREE.Color("#ffc46b"); m.emissiveIntensity = 0; }
  matCache.set(key, m);
  return m;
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
