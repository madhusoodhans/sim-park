import * as THREE from "three";

/* procedural canvas textures, generated once on the client, no downloads */
const cache = new Map<string, THREE.CanvasTexture>();
function make(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat = true): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}
function rnd(seed: number) { let a = seed; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

export const cobble = () => make("cobble", 512, 512, (g, w, h) => {
  const r = rnd(7); g.fillStyle = "#9d9078"; g.fillRect(0, 0, w, h);
  const rows = 8, sh = h / rows;
  for (let y = 0; y < rows; y++) {
    const n = 7 + (y % 2), sw = w / n;
    for (let x = -1; x < n; x++) {
      const ox = (y % 2) * (sw / 2), v = 150 + r() * 60, tint = r() * 18;
      g.fillStyle = `rgb(${v + tint}, ${v - 8 + tint / 2}, ${v - 40})`;
      g.beginPath(); g.roundRect(x * sw + ox + 3, y * sh + 3, sw - 6, sh - 6, 10); g.fill();
      g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(x * sw + ox + 8, y * sh + 6, sw - 22, 4);
    }
  }
});
export const grass = () => make("grass", 256, 256, (g, w, h) => {
  const r = rnd(11); g.fillStyle = "#9cc77a"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 14; i++) { const x = r() * w, y = r() * h, rr = 30 + r() * 50, gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, r() < 0.5 ? "rgba(60,120,40,.28)" : "rgba(225,225,130,.22)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
  for (let i = 0; i < 3200; i++) { const v = r(); g.fillStyle = v < 0.5 ? "rgba(70,130,50,.35)" : "rgba(210,230,140,.30)"; g.fillRect(r() * w, r() * h, 2 + r() * 3, 3 + r() * 5); }
});
export const planks = () => make("planks", 256, 256, (g, w, h) => {
  const r = rnd(3); const n = 8, ph = h / n;
  for (let i = 0; i < n; i++) { const v = 130 + r() * 35; g.fillStyle = `rgb(${v + 30},${v},${v - 40})`; g.fillRect(0, i * ph, w, ph - 2); g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(0, i * ph + ph - 3, w, 3); for (let k = 0; k < 6; k++) { g.fillStyle = "rgba(60,35,15,.12)"; g.fillRect(r() * w, i * ph + r() * ph, 30 + r() * 60, 1.5); } }
});
export const plaster = () => make("plaster", 256, 256, (g, w, h) => {
  const r = rnd(21); g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 3500; i++) { const v = 215 + r() * 40; g.fillStyle = `rgba(${v},${v - 6},${v - 18},.35)`; g.fillRect(r() * w, r() * h, 2 + r() * 4, 2 + r() * 4); }
  for (let i = 0; i < 250; i++) { g.fillStyle = "rgba(90,70,50,.07)"; g.fillRect(r() * w, r() * h, 20 + r() * 40, 2); }
});
export const roofTiles = () => make("roof", 256, 256, (g, w, h) => {
  const r = rnd(5); const rows = 10, th = h / rows;
  for (let y = 0; y < rows; y++) for (let x = -1; x < 10; x++) { const ox = (y % 2) * 13; const v = 190 + r() * 55; g.fillStyle = `rgb(${v},${v - 20},${v - 30})`; g.beginPath(); g.roundRect(x * 26 + ox, y * th, 24, th - 1, [0, 0, 9, 9]); g.fill(); g.fillStyle = "rgba(0,0,0,.2)"; g.fillRect(x * 26 + ox, y * th + th - 3, 24, 2); }
});
export const sand = () => make("sand", 256, 256, (g, w, h) => {
  const r = rnd(31); g.fillStyle = "#f2e5bb"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2200; i++) { g.fillStyle = r() < 0.5 ? "rgba(190,160,100,.25)" : "rgba(255,255,255,.3)"; g.fillRect(r() * w, r() * h, 2, 2); }
});
export const crop = () => make("crop", 64, 64, (g, w, h) => { g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.fillStyle = "rgba(0,0,0,.1)"; for (let i = 0; i < 8; i++) g.fillRect(i * 8, 0, 3, h); });

export function sign(text: string, bg = "#6b4a2f", fg = "#f6e7c0"): THREE.CanvasTexture {
  return make("sign:" + text + bg, 512, 160, (g, w, h) => {
    g.fillStyle = bg; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 22); g.fill();
    g.strokeStyle = "rgba(255,230,170,.7)"; g.lineWidth = 6; g.beginPath(); g.roundRect(16, 16, w - 32, h - 32, 14); g.stroke();
    g.fillStyle = fg; g.font = "600 66px Inter, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h / 2 + 4);
  }, false);
}
export const glow = () => make("glow", 128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, "rgba(255,214,120,.95)"); gr.addColorStop(0.35, "rgba(255,190,90,.45)"); gr.addColorStop(1, "rgba(255,170,60,0)");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}, false);

const repCache = new Map<string, THREE.Texture>();
export function repeated(t: THREE.Texture, rx: number, ry: number): THREE.Texture {
  const key = `${t.uuid}:${rx.toFixed(2)}:${ry.toFixed(2)}`;
  let c = repCache.get(key);
  if (!c) { c = t.clone(); c.needsUpdate = true; c.repeat.set(rx, ry); repCache.set(key, c); }
  return c;
}

export const slabs = () => make("slabs", 256, 256, (g, w, h) => {
  const r = rnd(41); g.fillStyle = "#9d978a"; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = 195 + r() * 40, k = r(); g.fillStyle = `rgb(${v},${v - 4},${v - 14})`; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "90,86,76" : "255,252,240"},${0.05 + r() * 0.07})`; g.fillRect(x * 64 + 2 + r() * 58, y * 64 + 2 + r() * 58, 1 + r() * 3, 1 + r() * 3); }   // grain
    if (k < 0.12) { g.strokeStyle = "rgba(60,56,48,.45)"; g.lineWidth = 1; g.beginPath(); let cx = x * 64 + 6 + r() * 50, cy = y * 64 + 4; g.moveTo(cx, cy); for (let i = 0; i < 6; i++) { cx += (r() - 0.5) * 10; cy += 9; g.lineTo(cx, Math.min(cy, y * 64 + 62)); } g.stroke(); }   // cracked slab
    else if (k < 0.2) { g.fillStyle = "rgba(70,64,52,.16)"; g.beginPath(); g.ellipse(x * 64 + 20 + r() * 24, y * 64 + 20 + r() * 24, 6 + r() * 10, 5 + r() * 7, r() * 3, 0, 7); g.fill(); }   // stain
    else if (k < 0.24) { g.fillStyle = "rgba(235,232,222,.5)"; g.beginPath(); g.arc(x * 64 + 10 + r() * 44, y * 64 + 10 + r() * 44, 1.6, 0, 7); g.fill(); }   // old gum
  }
});

export const asphalt = () => make("asphalt", 256, 256, (g, w, h) => {
  const r = rnd(5); g.fillStyle = "#454950"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2200; i++) { const v = 55 + r() * 55; g.fillStyle = `rgba(${v},${v},${v + 4},.45)`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }   // aggregate
  for (let i = 0; i < 7; i++) { const x = r() * w, y = r() * h, rx = 14 + r() * 30, ry = 8 + r() * 22, gr = g.createRadialGradient(x, y, 0, x, y, rx); gr.addColorStop(0, `rgba(${r() < 0.5 ? "20,22,26" : "100,104,110"},${0.12 + r() * 0.14})`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y); g.fillStyle = gr; g.fillRect(x - rx, y - rx, rx * 2, rx * 2); g.restore(); }   // wear, oil and patches of newer tar
  for (let i = 0; i < 3; i++) { g.fillStyle = "rgba(30,32,36,.1)"; g.fillRect(r() * w * 0.7, r() * h * 0.7, 20 + r() * 30, 12 + r() * 20); }   // repair patches
  g.strokeStyle = "rgba(18,20,22,.55)"; g.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) { g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (r() - 0.4) * 16; y += (r() - 0.5) * 12; g.lineTo(x, y); } g.stroke(); }   // cracks
});
export const crosswalk = () => make("crosswalk", 128, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.fillStyle = "rgba(244,239,225,.95)";
  for (let i = 0; i < 6; i++) g.fillRect(8 + i * 20, 0, 12, h);
}, false);
