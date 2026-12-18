import * as THREE from "three";
import type { Part, Rig } from "./rig";

/* Accessories: hats, hair extras, glasses, beards, bags, aprons, badges. Built from a few primitives in natural metres
   (x left+, y up, z forward, foot centre at the origin), then baked into the person's single skinned mesh (see rig.ts). */
export type Acc =
  | "beanie" | "cap" | "policecap" | "chefhat" | "rangerhat" | "flatcap" | "headset" | "hardhat" | "headband"
  | "glasses" | "sunglasses" | "squareglasses"
  | "bun" | "ponytail" | "longhair" | "afro" | "curls" | "beard" | "stubble" | "moustache" | "pen"
  | "apron" | "butcherapron" | "lanyard" | "stamp" | "badge" | "pearls" | "pin" | "scarf" | "stethoscope" | "whistle" | "torch" | "quilt" | "patches" | "vest"
  | "backpack" | "satchel" | "briefcase" | "tote" | "laptopbag" | "guitar" | "belt" | "radio" | "gown" | "slippers" | "trolley" | "clipboard" | "keys";

export interface GearCtx { rig: Rig; hair: string; accent?: string; skin: string; cloth: string }
type V3 = [number, number, number];

function col(g: THREE.BufferGeometry, hex: string) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
  return g;
}
const mk = (bone: string, geo: THREE.BufferGeometry, color: string, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): Part => {
  geo.scale(s[0], s[1], s[2]); geo.rotateX(r[0]); geo.rotateY(r[1]); geo.rotateZ(r[2]); geo.translate(p[0], p[1], p[2]);
  return { geo: col(geo, color), bone };
};
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const sph = (r: number, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const dome = (r: number, ws = 12) => new THREE.SphereGeometry(r, ws, 7, 0, Math.PI * 2, 0, Math.PI / 2);
const cyl = (rt: number, rb: number, h: number, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
const tor = (R: number, t: number, rs = 6, ts = 18) => new THREE.TorusGeometry(R, t, rs, ts);
const PI = Math.PI;

export function gear(acc: Acc[], c: GearCtx): Part[] {
  const out: Part[] = [];
  const { rig } = c, h = rig.head, hw = h.hw, B = rig.box;
  const tb = B.Torso ?? { minX: -0.17, maxX: 0.17, minY: 1.2, maxY: 1.48, minZ: -0.1, maxZ: 0.12 };
  const hb = B.Hips ?? { minX: -0.16, maxX: 0.16, minY: 0.8, maxY: 1.0, minZ: -0.1, maxZ: 0.12 };
  const ab = B.Abdomen ?? { minX: -0.15, maxX: 0.15, minY: 1.0, maxY: 1.2, minZ: -0.1, maxZ: 0.12 };
  const chestW = Math.max(0.17, (tb.maxX - tb.minX) / 2), chestF = tb.maxZ, chestB = tb.minZ, chestY = (tb.minY + tb.maxY) / 2;
  const waistY = (ab.minY + ab.maxY) / 2, hipY = (hb.minY + hb.maxY) / 2, hipF = hb.maxZ, hipB = hb.minZ;
  const neckY = h.bottom - 0.01;
  const eyeY = h.bottom + (h.top - h.bottom) * 0.5;
  const hx = h.cx, hz = h.cz, hair = c.hair, ac = c.accent ?? "#c9a43a";
  const palmR = B.PalmR ? { x: (B.PalmR.minX + B.PalmR.maxX) / 2, y: (B.PalmR.minY + B.PalmR.maxY) / 2, z: (B.PalmR.minZ + B.PalmR.maxZ) / 2 } : { x: -0.28, y: 0.78, z: 0 };
  const add = (...p: Part[]) => out.push(...p);
  for (const a of acc) {
    switch (a) {
      /* ---- hats ---- */
      case "beanie": add(
        mk("Head", dome(hw * 1.2), "#f2c21b", [hx, h.top - 0.075, hz - 0.005], [0, 0, 0], [1, 0.95, 1.08]),
        mk("Head", tor(hw * 1.18, 0.022, 6, 16), "#d9a50f", [hx, h.top - 0.075, hz - 0.005], [PI / 2, 0, 0], [1, 1.08, 1]),
        mk("Head", sph(0.028, 6, 5), "#f2c21b", [hx, h.top + 0.065, hz])); break;
      case "cap": add(
        mk("Head", dome(hw * 1.16), ac, [hx, h.top - 0.07, hz], [0, 0, 0], [1, 0.85, 1.1]),
        mk("Head", box(hw * 1.8, 0.012, 0.11), ac, [hx, h.top - 0.07, h.front + 0.045], [0.12, 0, 0])); break;
      case "policecap": add(
        mk("Head", cyl(hw * 1.1, hw * 1.15, 0.075, 16), "#1d2c4d", [hx, h.top - 0.02, hz]),
        mk("Head", cyl(hw * 1.28, hw * 1.2, 0.025, 16), "#1d2c4d", [hx, h.top + 0.025, hz + 0.01]),
        mk("Head", box(hw * 1.7, 0.01, 0.09), "#0e1626", [hx, h.top - 0.05, h.front + 0.045], [0.1, 0, 0]),
        mk("Head", box(0.04, 0.04, 0.01), "#e0b43e", [hx, h.top - 0.015, h.front + 0.012])); break;
      case "chefhat": add(
        mk("Head", cyl(hw * 1.05, hw * 1.05, 0.08, 14), "#f6f4ee", [hx, h.top - 0.01, hz]),
        mk("Head", sph(hw * 1.3, 12, 8), "#f6f4ee", [hx, h.top + 0.1, hz], [0, 0, 0], [1, 0.8, 1])); break;
      case "rangerhat": add(
        mk("Head", cyl(hw * 2.1, hw * 2.1, 0.012, 20), "#5a6b3a", [hx, h.top - 0.05, hz]),
        mk("Head", cyl(hw * 1.02, hw * 1.15, 0.085, 16), "#5a6b3a", [hx, h.top - 0.01, hz]),
        mk("Head", cyl(hw * 1.16, hw * 1.16, 0.016, 16), "#2c2418", [hx, h.top - 0.04, hz])); break;
      case "flatcap": add(
        mk("Head", sph(hw * 1.2, 12, 8), "#6b5a45", [hx, h.top - 0.055, hz - 0.01], [0, 0, 0], [1, 0.45, 1.15]),
        mk("Head", box(hw * 1.6, 0.01, 0.07), "#4a3d2e", [hx, h.top - 0.075, h.front + 0.025])); break;
      case "hardhat": add(
        mk("Head", dome(hw * 1.2), "#f2b01b", [hx, h.top - 0.07, hz], [0, 0, 0], [1, 0.95, 1.1]),
        mk("Head", box(hw * 1.9, 0.014, 0.1), "#f2b01b", [hx, h.top - 0.07, h.front + 0.04])); break;
      case "headband": add(mk("Head", tor(hw * 1.07, 0.014, 5, 16), ac, [hx, h.top - 0.07, hz], [PI / 2, 0, 0], [1, 1.1, 1])); break;
      case "headset": add(
        mk("Head", new THREE.TorusGeometry(hw * 1.1, 0.008, 5, 16, PI), "#202026", [hx, eyeY, hz]),
        mk("Head", box(0.03, 0.05, 0.03), "#202026", [hx + hw * 1.1, eyeY - 0.03, hz]), mk("Head", box(0.03, 0.05, 0.03), "#202026", [hx - hw * 1.1, eyeY - 0.03, hz]),
        mk("Head", box(0.01, 0.01, 0.07), "#202026", [hx - hw * 1.0, eyeY - 0.08, hz + 0.07])); break;
      /* ---- face wear ---- */
      case "glasses": case "squareglasses": {
        const sq = a === "squareglasses", z = h.front + 0.012, gx = hw * 0.42, fw = hw * 0.64, fh = hw * 0.46, t = 0.006;
        for (const sx of [-1, 1]) {
          if (sq) add(mk("Head", box(fw, t, t), "#23232b", [hx + sx * gx, eyeY + fh / 2, z]), mk("Head", box(fw, t, t), "#23232b", [hx + sx * gx, eyeY - fh / 2, z]), mk("Head", box(t, fh, t), "#23232b", [hx + sx * gx - fw / 2, eyeY, z]), mk("Head", box(t, fh, t), "#23232b", [hx + sx * gx + fw / 2, eyeY, z]));
          else add(mk("Head", tor(hw * 0.3, 0.006, 5, 14), "#23232b", [hx + sx * gx, eyeY, z]));
          add(mk("Head", box(t, t, h.front - h.back - 0.03), "#23232b", [hx + sx * hw * 0.98, eyeY + 0.005, (h.front + h.back) / 2]));
        }
        add(mk("Head", box(hw * 0.3, t, t), "#23232b", [hx, eyeY + 0.005, z])); break; }
      case "sunglasses": {
        const z = h.front + 0.012, gx = hw * 0.42;
        for (const sx of [-1, 1]) add(mk("Head", cyl(hw * 0.36, hw * 0.36, 0.006, 12), "#14141a", [hx + sx * gx, eyeY, z], [PI / 2, 0, 0], [1, 1, 0.8]));
        add(mk("Head", box(hw * 1.9, 0.008, 0.006), "#14141a", [hx, eyeY + 0.01, z - 0.004])); break; }
      /* ---- hair extras (hair colour) ---- */
      case "bun": add(mk("Head", sph(0.05, 10, 8), hair, [hx, h.top - 0.035, h.back + 0.025])); break;
      case "ponytail": add(
        mk("Head", sph(0.03, 8, 6), hair, [hx, h.top - 0.075, h.back + 0.0]),
        mk("Head", sph(0.034, 8, 6), hair, [hx, h.top - 0.12, h.back - 0.03], [0, 0, 0], [0.9, 1.9, 0.9])); break;
      case "longhair": add(
        mk("Head", sph(hw * 1.2, 12, 8), hair, [hx, h.top - 0.12, h.back + 0.04], [0, 0, 0], [1, 1.2, 0.75]),
        mk("Head", sph(hw * 1.15, 12, 8), hair, [hx, h.top - 0.26, h.back + 0.025], [0, 0, 0], [1, 1.35, 0.5])); break;
      case "afro": add(mk("Head", sph(hw * 1.5, 14, 10), hair, [hx, h.top - 0.06, hz - 0.01], [0, 0, 0], [1, 0.92, 1.0])); break;
      case "curls": for (let i = 0; i < 9; i++) { const an = i / 9 * PI * 2; add(mk("Head", sph(0.032, 6, 5), hair, [hx + Math.cos(an) * hw * 0.8, h.top - 0.025 - (i % 2) * 0.03, hz + Math.sin(an) * hw * 0.8])); } add(mk("Head", sph(hw * 0.9, 8, 6), hair, [hx, h.top - 0.02, hz])); break;
      case "beard": add(
        mk("Head", sph(hw * 0.95, 12, 8), hair, [hx, h.bottom + 0.045, h.front - 0.055], [0, 0, 0], [1, 0.62, 0.55]),
        mk("Head", box(hw * 1.9, 0.07, 0.07), hair, [hx, h.bottom + 0.09, hz - 0.015])); break;
      case "stubble": add(mk("Head", sph(hw * 0.97, 12, 8), "#3a332f", [hx, h.bottom + 0.05, h.front - 0.06], [0, 0, 0], [1, 0.58, 0.5])); break;
      case "moustache": add(mk("Head", box(hw * 0.75, 0.016, 0.02), hair, [hx, h.bottom + 0.085, h.front + 0.005])); break;
      case "pen": add(mk("Head", cyl(0.006, 0.006, 0.12, 6), "#2f8f5d", [hx - hw * 0.95, eyeY + 0.03, hz], [0, 0, 0.5])); break;
      /* ---- torso ---- */
      case "apron": add(
        mk("Torso", box(chestW * 1.35, 0.3, 0.012), ac, [0, chestY - 0.03, chestF + 0.02]),
        mk("Hips", box(chestW * 1.55, 0.5, 0.012), ac, [0, hipY - 0.2, hipF + 0.04]),
        mk("Torso", box(0.015, 0.14, 0.012), ac, [chestW * 0.55, chestY + 0.17, chestF + 0.01], [0, 0, -0.5]),
        mk("Torso", box(0.015, 0.14, 0.012), ac, [-chestW * 0.55, chestY + 0.17, chestF + 0.01], [0, 0, 0.5]),
        mk("Hips", box(0.14, 0.09, 0.014), "#2b2b2b", [0, hipY - 0.09, hipF + 0.05])); break;
      case "butcherapron": add(
        mk("Torso", box(chestW * 1.35, 0.3, 0.012), "#f1efe8", [0, chestY - 0.03, chestF + 0.02]),
        mk("Hips", box(chestW * 1.55, 0.55, 0.012), "#f1efe8", [0, hipY - 0.22, hipF + 0.04]),
        mk("Hips", box(chestW * 1.55, 0.05, 0.014), "#b3262b", [0, hipY - 0.45, hipF + 0.043])); break;
      case "lanyard": add(
        mk("Torso", box(0.012, 0.3, 0.006), ac, [0.05, chestY + 0.07, chestF + 0.012], [0, 0, 0.2]),
        mk("Torso", box(0.012, 0.3, 0.006), ac, [-0.05, chestY + 0.07, chestF + 0.012], [0, 0, -0.2]),
        mk("Torso", box(0.07, 0.09, 0.008), "#f4f4f0", [0, chestY - 0.1, chestF + 0.016]), mk("Torso", box(0.07, 0.02, 0.009), ac, [0, chestY - 0.07, chestF + 0.017])); break;
      case "stamp": add(
        mk("Torso", box(0.012, 0.3, 0.006), "#2a2a30", [0.05, chestY + 0.07, chestF + 0.012], [0, 0, 0.2]),
        mk("Torso", box(0.012, 0.3, 0.006), "#2a2a30", [-0.05, chestY + 0.07, chestF + 0.012], [0, 0, -0.2]),
        mk("Torso", box(0.055, 0.04, 0.05), "#6a3f22", [0, chestY - 0.1, chestF + 0.035]), mk("Torso", box(0.016, 0.06, 0.016), "#2a2a30", [0, chestY - 0.07, chestF + 0.035])); break;
      case "badge": add(mk("Torso", cyl(0.022, 0.022, 0.008, 10), "#e0b43e", [-chestW * 0.5, chestY + 0.05, chestF + 0.012], [PI / 2, 0, 0])); break;
      case "pearls": add(mk("Torso", tor(0.075, 0.009, 5, 16), "#f6f1e6", [0, neckY - 0.05, (chestF + chestB) / 2 + 0.02], [PI / 2 - 0.35, 0, 0])); break;
      case "pin": add(mk("Torso", sph(0.016, 8, 6), "#f6f1e6", [chestW * 0.55, chestY + 0.09, chestF + 0.014])); break;
      case "scarf": add(mk("Torso", tor(0.075, 0.03, 6, 14), ac, [0, neckY - 0.02, (chestF + chestB) / 2 + 0.03], [PI / 2, 0, 0]), mk("Torso", box(0.07, 0.22, 0.02), ac, [0.04, chestY + 0.06, chestF + 0.02])); break;
      case "stethoscope": add(mk("Torso", tor(0.085, 0.006, 5, 16), "#25252b", [0, neckY - 0.1, (chestF + chestB) / 2 + 0.03], [PI / 2 - 0.5, 0, 0], [1, 1, 1]), mk("Torso", cyl(0.02, 0.02, 0.01, 10), "#9a9aa4", [0.04, chestY - 0.05, chestF + 0.015], [PI / 2, 0, 0])); break;
      case "whistle": add(
        mk("Torso", box(0.008, 0.26, 0.005), "#c9c9d0", [0, chestY + 0.07, chestF + 0.012]),
        mk("Torso", cyl(0.012, 0.012, 0.05, 8), "#d9d9e0", [0, chestY - 0.07, chestF + 0.02], [0, 0, PI / 2])); break;
      case "torch": add(
        mk("Torso", box(0.008, 0.26, 0.005), "#9a5fc8", [0.04, chestY + 0.05, chestF + 0.012], [0, 0, 0.22]),
        mk("Torso", cyl(0.018, 0.018, 0.12, 8), "#2b2b30", [0.07, chestY - 0.13, chestF + 0.025]), mk("Torso", cyl(0.028, 0.018, 0.04, 8), "#9a9aa0", [0.07, chestY - 0.06, chestF + 0.025])); break;
      case "quilt": for (let i = 0; i < 5; i++) add(mk(i < 3 ? "Torso" : "Hips", tor(chestW * (i < 3 ? 1.05 : 1.12), 0.014, 5, 20), "#157a79", [0, chestY + 0.1 - i * 0.1, (chestF + chestB) / 2 + 0.005], [PI / 2, 0, 0], [1, 0.7, 1])); break;
      case "patches": add(
        mk("UpperLegL", box(0.07, 0.07, 0.01), "#b8523a", [0.1, 0.62, hipF * 0.55 + 0.045], [0, 0, 0.1]),
        mk("UpperLegR", box(0.06, 0.08, 0.01), "#6a8f4a", [-0.1, 0.45, hipF * 0.5 + 0.04], [0, 0, -0.15]),
        mk("Torso", box(0.07, 0.06, 0.008), "#c9a43a", [chestW * 0.5, chestY - 0.1, chestF + 0.014]),
        mk("LowerLegL", box(0.06, 0.06, 0.01), "#d8b15a", [0.1, 0.28, 0.07], [0, 0, 0.1])); break;
      case "vest": add(
        mk("Torso", box(chestW * 2.05, 0.34, 0.01), "#e6d12b", [0, chestY - 0.02, chestF + 0.012]), mk("Torso", box(chestW * 2.05, 0.34, 0.01), "#e6d12b", [0, chestY - 0.02, chestB - 0.01]),
        mk("Torso", box(chestW * 2.06, 0.03, 0.012), "#dfe4e8", [0, chestY - 0.06, chestF + 0.014]), mk("Torso", box(chestW * 2.06, 0.03, 0.012), "#dfe4e8", [0, chestY - 0.06, chestB - 0.012])); break;
      case "backpack": add(
        mk("Torso", box(0.27, 0.34, 0.12), ac, [0, chestY - 0.02, chestB - 0.07]),
        mk("Torso", box(0.2, 0.12, 0.04), "#2b2b30", [0, chestY - 0.1, chestB - 0.14]),
        mk("Torso", box(0.03, 0.3, 0.012), "#2b2b30", [0.1, chestY + 0.02, chestF + 0.008]), mk("Torso", box(0.03, 0.3, 0.012), "#2b2b30", [-0.1, chestY + 0.02, chestF + 0.008])); break;
      case "satchel": add(
        mk("Torso", box(0.022, 0.62, 0.006), "#5a3d22", [0, chestY - 0.1, (chestF + chestB) / 2 + 0.07], [0, 0, 0.7]),
        mk("Torso", box(0.2, 0.15, 0.07), "#7a5230", [-chestW * 1.05, hipY + 0.04, 0.0])); break;
      case "briefcase": add(
        mk("PalmR", box(0.05, 0.3, 0.38), "#3a2a1f", [palmR.x - 0.025, palmR.y - 0.17, palmR.z]),
        mk("PalmR", box(0.02, 0.05, 0.12), "#2a1f16", [palmR.x, palmR.y - 0.02, palmR.z])); break;
      case "tote": add(
        mk("PalmR", box(0.1, 0.28, 0.34), ac, [palmR.x - 0.03, palmR.y - 0.2, palmR.z]),
        mk("PalmR", new THREE.TorusGeometry(0.1, 0.008, 4, 10, PI), "#f1efe8", [palmR.x, palmR.y - 0.05, palmR.z], [0, PI / 2, 0], [1, 1, 1])); break;
      case "laptopbag": add(
        mk("Torso", box(0.26, 0.04, 0.34), "#2b2b30", [-chestW * 1.1, hipY + 0.05, 0.02], [0, 0, 0]),
        mk("Torso", box(0.02, 0.5, 0.006), "#2b2b30", [0, chestY - 0.05, (chestF + chestB) / 2 + 0.08], [0, 0, -0.65])); break;
      case "guitar": add(
        mk("Torso", sph(0.14, 12, 8), "#a35a2b", [0, chestY - 0.12, chestB - 0.07], [0, 0, 0], [1, 1.2, 0.35]),
        mk("Torso", sph(0.1, 12, 8), "#a35a2b", [0.01, chestY + 0.08, chestB - 0.07], [0, 0, 0], [1, 1, 0.35]),
        mk("Torso", box(0.035, 0.45, 0.02), "#3a2616", [0.05, chestY + 0.3, chestB - 0.08], [0, 0, -0.25])); break;
      case "belt": add(mk("Hips", box(chestW * 2.08, 0.04, Math.max(0.18, hipF - hipB) + 0.04), "#1a1a1e", [0, hipY + 0.07, (hipF + hipB) / 2]), mk("Hips", box(0.035, 0.035, 0.012), "#c9c9d0", [0, hipY + 0.07, hipF + 0.022])); break;
      case "radio": add(mk("Torso", box(0.05, 0.1, 0.03), "#1a1a1e", [chestW * 0.7, chestY - 0.07, chestF + 0.02]), mk("Torso", cyl(0.004, 0.004, 0.08, 5), "#1a1a1e", [chestW * 0.7 + 0.02, chestY + 0.02, chestF + 0.02])); break;
      case "gown": add(
        mk("Hips", cyl(chestW * 1.12, chestW * 1.45, 0.62, 16), "#b7d3ea", [0, hipY - 0.17, (hipF + hipB) / 2]),
        mk("Torso", box(chestW * 1.1, 0.025, 0.02), "#7aa6cc", [0, chestY + 0.14, chestF + 0.018])); break;
      case "slippers": add(mk("FootL", box(0.1, 0.05, 0.22), "#d8d8dc", [0.09, 0.03, 0.04]), mk("FootR", box(0.1, 0.05, 0.22), "#d8d8dc", [-0.09, 0.03, 0.04])); break;
      case "clipboard": add(mk("PalmL", box(0.02, 0.3, 0.22), "#8a6a42", [(B.PalmL?.maxX ?? 0.28) + 0.01, (B.PalmL?.minY ?? 0.78) - 0.02, (B.PalmL?.maxZ ?? 0.04) + 0.04]), mk("PalmL", box(0.022, 0.26, 0.18), "#f1efe8", [(B.PalmL?.maxX ?? 0.28) + 0.012, (B.PalmL?.minY ?? 0.78) - 0.02, (B.PalmL?.maxZ ?? 0.04) + 0.04])); break;
      case "keys": add(mk("Hips", tor(0.022, 0.004, 4, 8), "#c9c9d0", [chestW * 0.9, hipY + 0.0, hipF * 0.4]), mk("Hips", box(0.012, 0.05, 0.004), "#c9c9d0", [chestW * 0.9, hipY - 0.04, hipF * 0.4])); break;
      case "trolley": break;   // drawn as separate meshes in Humanoid.tsx
    }
  }
  return out;
}
