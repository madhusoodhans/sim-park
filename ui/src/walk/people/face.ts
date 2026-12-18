import * as THREE from "three";

/* Faces: a small curved decal on the head (eyes, brows, nose shadow, mouth). Textures are drawn once with a canvas per style and cached;
   the mouth has four shapes and the eyes blink, so a person's face material is swapped between a handful of shared materials. */
export interface FaceStyle { iris: string; brow: string; lip: string; lash: boolean }
export const MOUTHS = 4;   // 0 closed, 1 smile, 2 half open, 3 wide open
const W = 256, H = 192;
const texs = new Map<string, THREE.CanvasTexture>(), mats = new Map<string, THREE.MeshLambertMaterial>();

function draw(st: FaceStyle, mouth: number, blink: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!; g.lineCap = "round"; g.lineJoin = "round";
  const ey = 66, ex = 56;
  // soft nose shadow
  g.fillStyle = "rgba(90,45,30,0.16)"; g.beginPath(); g.ellipse(W / 2, 108, 11, 7, 0, 0, 7); g.fill();
  g.strokeStyle = "rgba(90,45,30,0.28)"; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2 - 8, 110); g.quadraticCurveTo(W / 2, 118, W / 2 + 8, 110); g.stroke();
  for (const sx of [-1, 1]) {
    const x = W / 2 + sx * ex;
    // brows
    g.strokeStyle = st.brow; g.lineWidth = 9; g.beginPath(); g.moveTo(x - sx * 24, ey - 25); g.quadraticCurveTo(x + sx * 2, ey - 36, x + sx * 26, ey - 25 + (mouth >= 2 ? -3 : 0)); g.stroke();
    if (blink) {
      g.strokeStyle = "#2a1a14"; g.lineWidth = 5; g.beginPath(); g.moveTo(x - 24, ey + 1); g.quadraticCurveTo(x, ey + 10, x + 24, ey + 1); g.stroke();
    } else {
      g.fillStyle = "#ffffff"; g.beginPath(); g.ellipse(x, ey, 25, 15, 0, 0, 7); g.fill();
      g.strokeStyle = "rgba(40,22,16,0.8)"; g.lineWidth = 3; g.stroke();
      g.fillStyle = st.iris; g.beginPath(); g.arc(x + sx * -1, ey + 1, 12.5, 0, 7); g.fill();
      g.fillStyle = "#0a0605"; g.beginPath(); g.arc(x + sx * -1, ey + 1, 6.5, 0, 7); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 3, ey - 3, 2.6, 0, 7); g.fill();
      g.strokeStyle = "#2a1a14"; g.lineWidth = 5; g.beginPath(); g.moveTo(x - 26, ey + 1); g.quadraticCurveTo(x, ey - 20, x + 26, ey + 1); g.stroke();
    }
    if (st.lash) { g.strokeStyle = "#1a100c"; g.lineWidth = 3.5; g.beginPath(); g.moveTo(x + sx * 22, ey - 1); g.lineTo(x + sx * 30, ey - 7); g.stroke(); }
  }
  // mouth
  const mx = W / 2, my = 152;
  g.strokeStyle = st.lip; g.fillStyle = st.lip;
  if (mouth === 0) { g.lineWidth = 7; g.beginPath(); g.moveTo(mx - 24, my); g.quadraticCurveTo(mx, my + 5, mx + 24, my); g.stroke(); }
  else if (mouth === 1) { g.lineWidth = 7; g.beginPath(); g.moveTo(mx - 30, my - 6); g.quadraticCurveTo(mx, my + 18, mx + 30, my - 6); g.stroke(); }
  else {
    const ry = mouth === 2 ? 8 : 15;
    g.fillStyle = "#4a1c1c"; g.beginPath(); g.ellipse(mx, my + 2, 20, ry, 0, 0, 7); g.fill();
    if (mouth === 3) { g.fillStyle = "#c4585a"; g.beginPath(); g.ellipse(mx, my + 10, 11, 6, 0, 0, 7); g.fill(); }
    g.fillStyle = "#f7f3ee"; g.fillRect(mx - 15, my + 2 - ry + 1, 30, 4);
    g.strokeStyle = st.lip; g.lineWidth = 6; g.beginPath(); g.ellipse(mx, my + 2, 20.5, ry + 0.5, 0, 0, 7); g.stroke();
  }
  return c;
}

export function faceMaterial(st: FaceStyle, mouth: number, blink: boolean): THREE.MeshLambertMaterial {
  const key = `${st.iris}|${st.brow}|${st.lip}|${st.lash ? 1 : 0}|${mouth}|${blink ? 1 : 0}`;
  let m = mats.get(key); if (m) return m;
  let t = texs.get(key);
  if (!t) { t = new THREE.CanvasTexture(draw(st, mouth, blink)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texs.set(key, t); }
  m = new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mats.set(key, m);
  return m;
}

/** curved decal geometry: width and height in natural metres, bent around a head of half width r */
export function faceGeometry(w: number, h: number, r: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 8, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, -(r - Math.sqrt(Math.max(0.0001, r * r - x * x))) * 0.9); }
  g.computeVertexNormals();
  return g;
}
