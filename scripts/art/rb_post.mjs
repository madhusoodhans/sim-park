// node rb_post.mjs RAW_DIR OUT_DIR [NAME ...]  -- re-encode textures to WebP, quantise + meshopt, write OUT_DIR/NAME.glb and OUT_DIR/_sizes.json
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";
import { prune, dedup, quantize, meshopt, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";
const [raw, out, ...only] = process.argv.slice(2);
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
fs.mkdirSync(out, { recursive: true });
const PX = { body: 1024, head: 1024, opacity: 1024, equipment: 512, pistol: 256, glasses: 256 };   // max width/height in px
const Q = { body: 78, head: 86, opacity: 85, equipment: 72, pistol: 70 };   // WebP quality by material part
const sizes = fs.existsSync(`${out}/_sizes.json`) ? JSON.parse(fs.readFileSync(`${out}/_sizes.json`)) : {};
const tinted = new Set(fs.existsSync("rocketbox/tinted.json") ? JSON.parse(fs.readFileSync("rocketbox/tinted.json")) : []);   // avatars that get a clothes-tint mask (occlusion slot, R = 1 on non-skin texels of the body atlas)
const names = only.length ? only : fs.readdirSync(raw).filter((f) => f.endsWith(".glb")).map((f) => f.slice(0, -4));
const lin = (v) => Math.pow(v / 255, 2.2), Y = (r, g, b) => 0.299 * lin(r) + 0.587 * lin(g) + 0.114 * lin(b);
/** Masks for per-person tinting (R channel, 512 px WebP, stored in the occlusion slot) plus mean linear luminance of the masked texels:
 *  body: 255 where the atlas is clothing (colour distance to the skin tone sampled from the head atlas), 0 on skin;
 *  head: 255 on baked scalp hair (non-skin texels outside the face ellipse and the eyeball area), 0 elsewhere. */
async function tintMasks(bodyImg, headImg, hairImg) {
  const N = 512, H = await sharp(Buffer.from(headImg)).resize(N, N, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const sk = [];
  for (let i = 0; i < H.length; i += 3 * 7) { const r = H[i], g = H[i + 1], b = H[i + 2], sm = r + g + b; if (r > g && g > b && sm > 200 && (r - b) / (r + 1) > 0.18 && (r - b) / (r + 1) < 0.6) sk.push([r, g, b]); }
  const med = (k) => { const a = sk.map((x) => x[k]).sort((x, y) => x - y); return a[a.length >> 1] ?? 200; };
  const ref = [med(0), med(1), med(2)], rs = ref[0] + ref[1] + ref[2], rl = rs / 3;
  const isSkin = (r, g, b) => { const s2 = r + g + b + 1, d = Math.hypot(r / s2 - ref[0] / rs, g / s2 - ref[1] / rs, b / s2 - ref[2] / rs), lr = s2 / 3 / rl; return d < 0.045 && lr > 0.45 && lr < 1.7 ? 1 : d < 0.07 && lr > 0.5 && lr < 1.5 ? 0.5 : 0; };
  const B = await sharp(Buffer.from(bodyImg)).resize(N, N, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const bm = Buffer.alloc(N * N); let cs = 0, cn = 0;
  for (let i = 0; i < bm.length; i++) { const r = B[i * 3], g = B[i * 3 + 1], b = B[i * 3 + 2], m = 1 - isSkin(r, g, b); bm[i] = Math.round(255 * m); if (m > 0.9 && r + g + b > 30) { cs += Y(r, g, b); cn++; } }
  const hm = Buffer.alloc(N * N); let hs = 0, hn = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x, r = H[i * 3], g = H[i * 3 + 1], b = H[i * 3 + 2];
    const face = ((u - 0.5) / 0.19) ** 2 + ((v - 0.34) / 0.19) ** 2 < 1, eyes = u < 0.3 && v > 0.6;
    const hair = !face && !eyes && r + g + b > 12 && (isSkin(r, g, b) < 0.5);
    hm[i] = hair ? 255 : 0; if (hair) { hs += Y(r, g, b); hn++; }
  }
  const hairStrand = await sharp(Buffer.from(hairImg)).resize(128, 128, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  for (let i = 0; i < hairStrand.length; i += 4) if (hairStrand[i + 3] > 128) { hs += Y(hairStrand[i], hairStrand[i + 1], hairStrand[i + 2]) * 4; hn += 4; }
  const enc = (m) => sharp(m, { raw: { width: N, height: N, channels: 1 } }).blur(1.0).webp({ quality: 80 }).toBuffer();
  return { body: await enc(bm), head: await enc(hm), clothL: cn ? cs / cn : 0.1, hairL: hn ? hs / hn : 0.05 };
}
const TRY = [{ op: 1024, k: 1 }, { op: 768, k: 0.9 }, { op: 512, k: 0.85 }, { op: 512, k: 0.7 }];   // shrink the hair/body textures until the file is <= 680 KB
async function build(name, cfg) {
  const doc = await io.read(`${raw}/${name}.glb`);
  const root = doc.getRoot();
  for (const mat of root.listMaterials()) {
    const tok = mat.getName().toLowerCase().split("_");
    const part = tok.includes("opacity") ? (tok.includes("glasses") ? "glasses" : "opacity") : tok.includes("body") ? "body" : tok.includes("head") ? "head" : tok.includes("pistol") ? "pistol" : tok.some((t) => t.startsWith("equ")) ? "equipment" : "other";
    mat.setRoughnessFactor(mat.getRoughnessFactor()); mat.setMetallicFactor(0);
    if (part === "opacity" || part === "glasses") { mat.setAlphaMode("MASK").setAlphaCutoff(0.5).setDoubleSided(true); }
    const tex = mat.getBaseColorTexture(); if (!tex) continue;
    const img = tex.getImage();
    const buf = await sharp(Buffer.from(img)).resize({ width: (part === "opacity" ? Math.min(PX.opacity, cfg.op) : PX[part] ?? 512), height: (part === "opacity" ? Math.min(PX.opacity, cfg.op) : PX[part] ?? 512), fit: "inside", withoutEnlargement: true, kernel: "lanczos3" }).webp({ quality: Math.round((Q[part] ?? 72) * (part === "head" ? 1 : cfg.k)), effort: 6, alphaQuality: 75, smartSubsample: true }).toBuffer();
    tex.setImage(new Uint8Array(buf)).setMimeType("image/webp");
  }
  if (tinted.has(name)) {
    const ms = root.listMaterials(), find = (k, nk) => ms.find((m) => m.getName().toLowerCase().includes(k) && !(nk && m.getName().includes(nk)));
    const body = find("body"), head = find("head"), hair = ms.find((m) => m.getName().includes("opacity") && !m.getName().includes("glasses"));
    if (body && head && body.getBaseColorTexture() && head.getBaseColorTexture() && hair) {
      const M = await tintMasks(body.getBaseColorTexture().getImage(), head.getBaseColorTexture().getImage(), hair.getBaseColorTexture().getImage());
      const mk = (b) => doc.createTexture("tintmask").setImage(new Uint8Array(b)).setMimeType("image/webp");
      body.setOcclusionTexture(mk(M.body)).setOcclusionStrength(1).setExtras({ ref: M.clothL });
      head.setOcclusionTexture(mk(M.head)).setOcclusionStrength(1).setExtras({ ref: M.hairL });
      hair.setExtras({ ref: M.hairL });
    }
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(prune(), dedup(), weld({ tolerance: 0.0001 }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14, quantizeColor: 8, quantizeWeight: 8, quantizeGeneric: 12 }), meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await io.write(`${out}/${name}.glb`, doc);
  return fs.statSync(`${out}/${name}.glb`).size;
}
for (const name of names) {
  let n = 0, sz;
  do { sz = await build(name, TRY[n]); n++; } while (sz > 680 * 1024 && n < TRY.length);
  sizes[name] = sz; console.log(name, Math.round(sz / 1024), "KB", n > 1 ? `(try ${n})` : "");
}
fs.writeFileSync(`${out}/_sizes.json`, JSON.stringify(sizes, null, 1));
