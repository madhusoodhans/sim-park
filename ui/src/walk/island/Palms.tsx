import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { coastSD, mulberry, terrainH } from "./layout";
import { tex } from "./mats";
import { sway, makeCull, cullInstances } from "./windfx";
import type { Pt } from "./windfx";
import { sunU } from "./windfx";

/* Coconut palms built from real geometry: a ringed, curved trunk with a flared base, a crown of curved rachises each carrying dozens of
   tapering, drooping leaflets (two sided, painted midrib, brown tips, torn gaps), a skirt of dead fronds and coconut clusters. */

interface PalmSpec { seed: number; h: number; lean: number; fronds: number; dry: number; len: number; droop: number; dens: number }
export const PALM_SPECS: PalmSpec[] = [
  { seed: 3, h: 8.2, lean: 1.5, fronds: 15, dry: 4, len: 3.9, droop: 1.35, dens: 1 },
  { seed: 8, h: 10.2, lean: 2.3, fronds: 14, dry: 2, len: 3.6, droop: 1.6, dens: 1 },
  { seed: 14, h: 6.8, lean: 0.9, fronds: 17, dry: 5, len: 4.1, droop: 1.1, dens: 1 },
  { seed: 21, h: 9.0, lean: 1.9, fronds: 14, dry: 0, len: 3.7, droop: 1.45, dens: 1 },
  { seed: 29, h: 7.4, lean: -1.2, fronds: 16, dry: 3, len: 3.8, droop: 1.25, dens: 1 },
];

/** leaflet texture: soft midrib, fine parallel veins, darker edges. Luminance only; the hue comes from vertex colours */
export function leafTexture(): THREE.CanvasTexture {
  const W = 64, H = 256, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const gr = g.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, "#8e8e8e"); gr.addColorStop(0.35, "#d6d6d6"); gr.addColorStop(0.5, "#ffffff"); gr.addColorStop(0.65, "#d6d6d6"); gr.addColorStop(1, "#8e8e8e");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const r = mulberry(7);
  g.lineWidth = 1;
  for (let y = -20; y < H; y += 6) { g.strokeStyle = `rgba(60,60,60,${0.1 + r() * 0.1})`; g.beginPath(); g.moveTo(W / 2, y + 14); g.lineTo(2, y); g.stroke(); g.beginPath(); g.moveTo(W / 2, y + 14); g.lineTo(W - 2, y); g.stroke(); }
  g.fillStyle = "rgba(255,255,255,0.55)"; g.fillRect(W / 2 - 1.5, 0, 3, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

const GREENS = ["#7aa32e", "#6a9a2a", "#5a8a24", "#4c7d20", "#3f6e1c", "#356418", "#82a936"].map((h) => new THREE.Color(h));
const DRYS = ["#8a6a36", "#7a5a2e", "#9a7a42", "#6a4e2a"].map((h) => new THREE.Color(h));
const BROWN = new THREE.Color("#7d5f2c");

function palmGeometry(sp: PalmSpec, q: number) {
  const r = mulberry(sp.seed), h = sp.h;
  const lean = sp.lean;
  const centre = (t: number) => new THREE.Vector3(lean * (t * t * 0.9 + 0.1 * t) + 0.12 * Math.sin(t * 5 + sp.seed), t * h, 0.25 * Math.sin(t * 3.1 + sp.seed * 2) * t);
  /* ---- trunk ---- */
  const R = 96, S = 10, pos: number[] = [], uv: number[] = [], idx: number[] = [], col: number[] = [];
  for (let i = 0; i <= R; i++) {
    const t = i / R, c0 = centre(t), y = t * h;
    const flare = 1 + 1.1 * Math.exp(-y * 2.2);
    const groove = Math.pow(1 - Math.abs(Math.sin(y * 18.5 + 0.5 * Math.sin(y * 1.7))), 5);   // leaf-scar rings every ~17 cm
    const rad = 0.17 * (1 - t * 0.34) * flare * (0.935 + 0.065 * (1 - groove));
    const ahead = centre(Math.min(1, t + 0.03)).sub(centre(Math.max(0, t - 0.03))).normalize();
    const side = new THREE.Vector3(0, 0, 1).cross(ahead).normalize(), up = ahead.clone().cross(side).normalize();
    const tone = 1.0 - 0.55 * groove - 0.12 * Math.exp(-y * 1.6) + (r() - 0.5) * 0.05;
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * Math.PI * 2, wob = 1 + 0.03 * Math.sin(a * 3 + y);
      const p = c0.clone().addScaledVector(side, Math.cos(a) * rad * wob).addScaledVector(up, Math.sin(a) * rad * wob);
      pos.push(p.x, p.y, p.z); uv.push((k / S) * 1.0, y / 1.4);
      col.push(tone * 0.62, tone * 0.5, tone * 0.38);
    }
  }
  for (let i = 0; i < R; i++) for (let k = 0; k < S; k++) { const a = i * (S + 1) + k, b = a + S + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); trunk.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); trunk.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  trunk.setIndex(idx); trunk.computeVertexNormals();

  const top = centre(1);
  /* ---- coconuts ---- */
  const nuts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28, g = new THREE.SphereGeometry(0.13 + r() * 0.03, 8, 6); g.scale(1, 1.15, 1);
    g.translate(top.x + Math.cos(a) * 0.3, top.y - 0.35 - r() * 0.25, top.z + Math.sin(a) * 0.3);
    const green = r() < 0.65, cc = green ? new THREE.Color().setRGB(0.32 + r() * 0.08, 0.42, 0.14) : new THREE.Color("#6b4a2a");
    const n = g.attributes.position.count, ca = new Float32Array(n * 3); for (let j = 0; j < n; j++) { ca[j * 3] = cc.r; ca[j * 3 + 1] = cc.g; ca[j * 3 + 2] = cc.b; }
    g.setAttribute("color", new THREE.BufferAttribute(ca, 3)); nuts.push(g);
  }
  const nutGeo = mergeSimple(nuts);

  /* ---- fronds ---- */
  const fp: number[] = [], fu: number[] = [], fn: number[] = [], fc: number[] = [], fi: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const NR = 12;   // samples along the rachis
  const pushV = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color, k: number) => { fp.push(p.x, p.y, p.z); fn.push(n.x, n.y, n.z); fu.push(u, v); fc.push(c.r * k, c.g * k, c.b * k); return fp.length / 3 - 1; };
  const tmpC = new THREE.Color();
  const total = sp.fronds + sp.dry;
  for (let f = 0; f < total; f++) {
    const dry = f >= sp.fronds;
    const az = f * 2.399 + r() * 0.35;                       // golden angle: even spread around the crown
    const age = dry ? 1.3 : (f % sp.fronds) / sp.fronds;     // 0 young (upright) .. 1 old (hanging)
    const ageK = dry ? 1 : Math.pow(age, 0.85);
    const a0 = dry ? -0.35 + r() * 0.2 : 1.35 - ageK * 1.25 + (r() - 0.5) * 0.18;
    const droop = (dry ? 2.3 : sp.droop * (0.55 + 0.75 * ageK)) * (0.85 + r() * 0.3);
    const len = sp.len * (dry ? 0.62 : 0.78 + 0.22 * ageK + (r() - 0.5) * 0.12);
    const D = new THREE.Vector3(Math.cos(az), 0, Math.sin(az)), Sd = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az));
    const pts: THREE.Vector3[] = [], tans: THREE.Vector3[] = [];
    let ang = a0, p = new THREE.Vector3(top.x, top.y + 0.05, top.z);
    for (let i = 0; i <= NR; i++) {
      const s = i / NR;
      if (i > 0) { ang -= (droop / NR) * (0.35 + 1.3 * s); p = p.clone().addScaledVector(D, Math.cos(ang) * len / NR).addScaledVector(up, Math.sin(ang) * len / NR); }
      pts.push(p.clone()); tans.push(D.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang)).normalize());
    }
    const hueIdx = Math.floor(r() * GREENS.length), frondTint = dry ? DRYS[Math.floor(r() * DRYS.length)] : GREENS[(hueIdx + (age > 0.7 ? 3 : 0)) % GREENS.length];
    const brownTip = !dry && r() < 0.45 + age * 0.3;
    // rachis as a thin ribbon
    {
      const w = 0.045, base = fp.length / 3;
      for (let i = 0; i <= NR; i++) {
        const s = i / NR, ww = w * (1 - s * 0.85), n = new THREE.Vector3().copy(Sd).cross(tans[i]).normalize();
        tmpC.copy(dry ? DRYS[1] : new THREE.Color("#b4b86a"));
        pushV(pts[i].clone().addScaledVector(Sd, -ww), n, 0.5, s, tmpC, 1.1); pushV(pts[i].clone().addScaledVector(Sd, ww), n, 0.5, s, tmpC, 1.1);
      }
      for (let i = 0; i < NR; i++) { const a = base + i * 2; fi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    // leaflets
    const pairs = Math.round((dry ? 22 : 38) * sp.dens * q);
    for (let li = 0; li < pairs; li++) {
      const s = 0.1 + 0.9 * ((li + 0.5) / pairs), fi_ = s * NR, i0 = Math.min(NR - 1, Math.floor(fi_)), fr = fi_ - i0;
      const P = pts[i0].clone().lerp(pts[i0 + 1], fr), T = tans[i0].clone().lerp(tans[i0 + 1], fr).normalize();
      const env = Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + s * 0.92)), 0.65);
      const baseLen = (dry ? 0.62 : 1.0) * (0.25 + 0.75 * env) * len * 0.27;
      const sideV = new THREE.Vector3().copy(T).cross(up).normalize();   // horizontal-ish sideways of the frond
      if (sideV.lengthSq() < 1e-4) sideV.copy(Sd);
      for (const sd of [-1, 1]) {
        const torn = r() < (dry ? 0.35 : 0.06);
        const L = baseLen * (torn ? 0.35 + r() * 0.3 : 0.88 + r() * 0.24);
        const fwd = 0.5 + 0.15 * (r() - 0.5), vee = 0.18 + 0.1 * r();
        const dir = new THREE.Vector3().addScaledVector(sideV, sd * 0.85).addScaledVector(T, fwd).addScaledVector(up, vee).normalize();
        const sag = (dry ? 1.15 : 0.5 + 0.35 * ageK) * (0.8 + r() * 0.4);
        const width = (dry ? 0.045 : 0.062) * (0.85 + r() * 0.3);
        const lt = dry ? DRYS[Math.floor(r() * 4)] : tmpC.copy(frondTint).lerp(GREENS[Math.floor(r() * GREENS.length)], 0.35);
        const base = fp.length / 3, SEG = 3;
        for (let k = 0; k <= SEG; k++) {
          const t = k / SEG, pk = P.clone().addScaledVector(dir, L * t).addScaledVector(up, -sag * L * t * t);
          const tang = dir.clone().multiplyScalar(1).addScaledVector(up, -2 * sag * t).normalize();
          const wk = width * (k === SEG ? 0.05 : Math.pow(1 - t, 0.55) * (0.6 + 0.4 * Math.min(1, t * 6)));
          const wv = T.clone().addScaledVector(tang, -T.dot(tang)).normalize().multiplyScalar(wk);
          const nrm = new THREE.Vector3().crossVectors(tang, wv).normalize(); if (nrm.y < 0) nrm.negate();
          nrm.multiplyScalar(0.55).addScaledVector(up, 0.55).normalize();   // lean the normal skyward: a rounder, softer canopy shading
          const cm = new THREE.Color().copy(lt);
          if (brownTip && t > 0.62) cm.lerp(BROWN, Math.min(1, (t - 0.62) / 0.3));
          const lum = 0.9 + 0.2 * (1 - t) + (r() - 0.5) * 0.04;
          pushV(pk.clone().sub(wv), nrm, 0, t, cm, lum); pushV(pk.clone().add(wv), nrm, 1, t, cm, lum);
        }
        for (let k = 0; k < SEG; k++) { const a = base + k * 2; fi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
  }
  const fr = new THREE.BufferGeometry();
  fr.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3)); fr.setAttribute("normal", new THREE.Float32BufferAttribute(fn, 3));
  fr.setAttribute("uv", new THREE.Float32BufferAttribute(fu, 2)); fr.setAttribute("color", new THREE.Float32BufferAttribute(fc, 3)); fr.setIndex(fi);
  return { trunk, fronds: fr, nuts: nutGeo };
}
function mergeSimple(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  for (const g of gs) {
    const b = pos.length / 3, p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c.getX(i), c.getY(i), c.getZ(i)); }
    const ix = g.index!; for (let i = 0; i < ix.count; i++) idx.push(b + ix.getX(i));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); o.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); o.setIndex(idx);
  return o;
}

/** push the nearest coast's outward direction: palms lean towards the sea */
function seaward(x: number, z: number): number {
  const e = 1.5, gx = coastSD(x + e, z) - coastSD(x - e, z), gz = coastSD(x, z + e) - coastSD(x, z - e);
  return -Math.atan2(gz, gx);   // rotation.y that sends local +x (the lean) along the gradient
}

function PalmInst({ geo, mat, items, cast = true }: { geo: THREE.BufferGeometry; mat: THREE.Material; items: Pt[]; cast?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const camera = useThree((s) => s.camera);
  const cd = useMemo(() => makeCull(items, terrainH, 9), [items]);
  useEffect(() => { const m = ref.current; if (m) cullInstances(m, camera, cd, 240, 16); }, [cd, camera]);
  const fr = useRef(0);
  useFrame(() => { const m = ref.current; if (m && (fr.current++ & 7) === 0) cullInstances(m, camera, cd, 240, 16); });
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow={cast} receiveShadow frustumCulled={false} />;
}

export function Palms({ items, q }: { items: Pt[]; q: "low" | "medium" | "high" }) {
  const camera = useThree((s) => s.camera);
  const sv = useMemo(() => ({ value: new THREE.Vector3(0, 1, 0) }), []);
  useEffect(() => { (window as unknown as Record<string, unknown>).__palms = items; }, [items]);
  const dens = q === "low" ? 0.5 : q === "high" ? 1.15 : 0.85;
  const { variants, trunkMat, frondMat, nutMat } = useMemo(() => {
    const variants = PALM_SPECS.map((s) => palmGeometry(s, dens));
    const tt = tex("palm_tree_bark", "c"); tt.wrapT = THREE.MirroredRepeatWrapping;
    const tn = tex("palm_tree_bark", "n"); tn.wrapT = THREE.MirroredRepeatWrapping;
    const trunkMat = new THREE.MeshStandardMaterial({ map: tt, normalMap: tn, vertexColors: true, roughness: 0.92, envMapIntensity: 0.9 });
    trunkMat.normalScale.set(1.3, 1.3);
    const lt = leafTexture();
    const frondMat = new THREE.MeshStandardMaterial({ map: lt, side: THREE.DoubleSide, roughness: 0.5, vertexColors: true, envMapIntensity: 1.0 });
    sway(trunkMat, 0.12, 9);
    sway(frondMat, 0.32, 10, 1.7);
    const prev = frondMat.onBeforeCompile as (s: never, r: never) => void;
    frondMat.onBeforeCompile = (sh, rd) => {
      prev(sh as never, rd as never);
      sh.uniforms.uSunV = sv; sh.uniforms.uSunK = sunU.k;
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSunV; uniform float uSunK;")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ vec3 e = normalize(vViewPosition);   // fragment to eye
  float back = pow(clamp(dot(-e, uSunV), 0.0, 1.0), 2.5);   // looking towards the sun: the blades glow
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.95, 1.0, 0.45) * (0.045 + back * 0.5) * (0.35 + uSunK * 0.65); }`);
    };
    const nutMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    return { variants, trunkMat, frondMat, nutMat };
  }, [dens, sv]);
  useFrame(() => { sv.value.copy(sunU.dir).transformDirection(camera.matrixWorldInverse); });
  const groups = useMemo(() => {
    const gs: Pt[][] = variants.map(() => []);
    items.forEach((it, i) => { const v = i % variants.length, j = ((i * 7919) % 13) / 13 - 0.5; const sc = PALM_SPECS[v].lean < 0 ? -1 : 1; gs[v].push({ ...it, ry: seaward(it.x, it.z) + (sc < 0 ? Math.PI : 0) + j * 0.9 }); });
    return gs;
  }, [variants, items]);
  return <>{variants.map((v, i) => (
    <group key={i}>
      <PalmInst geo={v.trunk} mat={trunkMat} items={groups[i]} />
      <PalmInst geo={v.fronds} mat={frondMat} items={groups[i]} />
      <PalmInst geo={v.nuts} mat={nutMat} items={groups[i]} cast={false} />
    </group>
  ))}</>;
}
