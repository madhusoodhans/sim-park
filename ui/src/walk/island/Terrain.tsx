import { useMemo } from "react";
import * as THREE from "three";
import { COAST, GREEN, HILL, LIGHTHOUSE, POND_C, hillH, coastSD, roadDist, terrainH, SEA_LEVEL, inPoly } from "./layout";
import { TEX, tex } from "./mats";

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SB = { x0: -120, z0: -85, w: 240, h: 170, res: 0.5 };
export const SPLAT = SB;
let splatTex: THREE.DataTexture | null = null;
function makeSplat(): THREE.DataTexture {
  if (splatTex) return splatTex;
  const W = SB.w / SB.res, H = SB.h / SB.res, data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = SB.x0 + (i + 0.5) * SB.res, z = SB.z0 + (j + 0.5) * SB.res;
    const sd = coastSD(x, z);
    const bw = 10 + 4 * Math.sin(x * 0.07 + 0.5) + 3 * Math.sin(z * 0.09 + 1) + 2 * Math.sin(x * 0.21 + z * 0.17);
    let sand = smooth(-bw - 2.5, -bw + 2.5, sd);
    const rd = roadDist(x, z);
    let road = 1 - smooth(-0.35, 0.9, rd);
    let rock = Math.max(smooth(0.2, 1.8, hillH(x, z)), 1 - smooth(5, 12, Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z)));
    // scattered rocky shore on the north-east point
    const ang = Math.atan2(z, x);
    if (Math.abs(ang + 0.5) < 0.35 && sd > -9) rock = Math.max(rock, smooth(-9, -3, sd) * 0.8);
    const wet = smooth(-1.6, 1.4, sd);
    // the green stays lawn, the pond rim is bare earth
    const gx = Math.abs(x - GREEN.x) / GREEN.hw, gz = Math.abs(z - GREEN.z) / GREEN.hd;
    if (gx < 1.3 && gz < 1.3) sand *= smooth(1.1, 1.3, Math.max(gx, gz));
    const pr = Math.hypot((x - POND_C.x) / (POND_C.rx + 1.3), (z - POND_C.z) / (POND_C.rz + 1.3));
    const rim = 1 - smooth(0.85, 1.15, pr);
    if (sd > -2) road *= 0.2;
    sand = Math.max(sand, rim * 0.9);
    const o = (j * W + i) * 4;
    data[o] = Math.round(Math.min(1, sand) * 255); data[o + 1] = Math.round(Math.min(1, road) * 255); data[o + 2] = Math.round(Math.min(1, rock) * 255); data[o + 3] = Math.round(wet * 255);
  }
  splatTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  splatTex.magFilter = splatTex.minFilter = THREE.LinearFilter; splatTex.wrapS = splatTex.wrapT = THREE.ClampToEdgeWrapping; splatTex.needsUpdate = true;
  return splatTex;
}

const NOISE = `
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
`;

export function Terrain({ shadows = true }: { shadows?: boolean }) {
  const { geo, mat } = useMemo(() => {
    const X0 = -150, Z0 = -110, W = 300, H = 230, step = 2;
    const nx = W / step, nz = H / step;
    const g = new THREE.PlaneGeometry(W, H, nx, nz);
    g.rotateX(-Math.PI / 2); g.translate(X0 + W / 2, 0, Z0 + H / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, terrainH(x, z)); uv.setXY(i, x, z); }
    g.computeVertexNormals();
    // pushed back in depth: anything that lies exactly on the ground (the jetty root, whose deck top is y 0 where the sand is y 0) wins
    // instead of z-fighting with the terrain triangles (seen as a dark stepped pattern on the planks)
    const m = new THREE.MeshStandardMaterial({ roughness: 1, color: "#ffffff", polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    const dummy = tex(TEX.sand, "c"); m.map = dummy; m.normalMap = tex(TEX.sand, "n");
    const U = {
      tSplat: { value: makeSplat() }, uSB: { value: new THREE.Vector4(SB.x0, SB.z0, 1 / SB.w, 1 / SB.h) },
      tSand: { value: tex("Ground097", "c") }, tSandN: { value: tex("Ground097", "n") }, tGrass: { value: tex(TEX.grass, "c") }, tGrassN: { value: tex(TEX.grass, "n") },
      tDirt: { value: tex(TEX.dirt, "c") }, tDirtN: { value: tex(TEX.dirt, "n") }, tCob: { value: tex(TEX.cobbles, "c") }, tCobN: { value: tex(TEX.cobbles, "n") },
      tRock: { value: tex(TEX.rock, "c") }, tRockN: { value: tex(TEX.rock, "n") }, tWet: { value: tex("Ground094A", "c") }, tWetN: { value: tex("Ground094A", "n") },
    };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
uniform sampler2D tSplat; uniform vec4 uSB; uniform sampler2D tSand,tSandN,tGrass,tGrassN,tDirt,tDirtN,tCob,tCobN,tRock,tRockN,tWet,tWetN;
${NOISE}
vec4 gSp; float gN;
vec4 mixw(vec4 a, vec4 b, float t){ return mix(a,b,t); }`)
        .replace("#include <map_fragment>", `
vec2 W = vMapUv;
gSp = texture2D(tSplat, (W - uSB.xy) * uSB.zw);
gN = vn(W*0.35)*0.6 + vn(W*1.7)*0.3 + vn(W*7.0)*0.1;
float macro = 0.8 + 0.4*vn(W*0.08);
float wSand = smoothstep(0.12,0.88, gSp.r + (gN-0.5)*0.8);
float wRoad = smoothstep(0.40,0.60, gSp.g + (gN-0.5)*0.45);
float wRock = smoothstep(0.35,0.65, gSp.b + (gN-0.5)*0.6);
float wWet = smoothstep(0.3,0.7, gSp.a + (gN-0.5)*0.2);
vec3 cGrass = texture2D(tGrass, W/2.0).rgb * (0.9 + 0.2*texture2D(tGrass, W/11.0).g) * vec3(1.08,1.24,0.8) * macro * (0.85 + 0.3*texture2D(tGrass, W/0.7).g);
vec3 cSand = texture2D(tSand, W/2.6).rgb * mix(vec3(1.0), texture2D(tSand, W/0.9 + 0.37).rgb * 1.6, 0.5) * (0.82 + 0.36*texture2D(tSand, W/13.0).g) * (0.92 + 0.16*vn(W*0.11)) * vec3(1.32,1.2,1.02);
vec3 cDirt = texture2D(tDirt, W/2.0).rgb;
float dryP = smoothstep(0.55, 0.85, vn(W*0.11 + 7.0)*0.7 + vn(W*0.5)*0.3);
float soilP = smoothstep(0.7, 0.9, vn(W*0.37 + 19.0)*0.6 + vn(W*1.9)*0.4);
cGrass = mix(cGrass, cGrass * vec3(1.22, 1.02, 0.62), dryP * 0.5);
cGrass = mix(cGrass, cDirt * vec3(1.15, 1.05, 0.95), soilP * 0.4);
vec3 cCob = texture2D(tCob, W/2.0).rgb * 1.25;
vec3 cRoad = mix(cDirt*0.95, cCob, smoothstep(0.35,0.7,vn(W*0.5)+0.15));
vec3 cRock = texture2D(tRock, W/3.0).rgb * 1.15;
vec3 cWet = texture2D(tWet, W/2.6).rgb * 0.9 * vec3(1.1,0.95,0.8);
vec3 col = cGrass;
col = mix(col, cSand, wSand);
col = mix(col, cRoad, wRoad);
col = mix(col, cRock, wRock);
col = mix(col, cWet, wWet);
col *= 0.94 + 0.12*vn(W*3.1);
diffuseColor.rgb *= col;`)
        .replace("vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", `
vec3 nG = texture2D(tGrassN, W/2.0).xyz, nS = texture2D(tSandN, W/2.0).xyz, nD = texture2D(tDirtN, W/2.0).xyz, nC = texture2D(tCobN, W/2.0).xyz, nR = texture2D(tRockN, W/3.0).xyz;
vec3 nRoad = mix(nD, nC, smoothstep(0.35,0.7,vn(W*0.5)+0.15));
nS = mix(nS, texture2D(tSandN, W/0.9 + 0.37).xyz, 0.5);
vec3 nWt = texture2D(tWetN, W/2.6).xyz;
vec3 nn = mix(nG, nS, wSand); nn = mix(nn, nRoad, wRoad); nn = mix(nn, nR, wRock); nn = mix(nn, nWt, wWet);
vec3 mapN = nn * 2.0 - 1.0;`)
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(0.97, 0.9, wRoad) - wWet*0.35;`);
    };
    return { geo: g, mat: m };
  }, []);
  void HILL; void inPoly; void COAST; void SEA_LEVEL;
  return <mesh geometry={geo} material={mat} receiveShadow={shadows} userData={{ noLow: true }} />;
}
