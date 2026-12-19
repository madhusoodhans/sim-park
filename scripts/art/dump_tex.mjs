// node dump_tex.mjs OUT.png NAME... : side-by-side head and hair textures of avatars (debug)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const [out, ...names] = process.argv.slice(2); const tiles = [];
for (const n of names) { const d = await io.read(`../ui/public/assets/characters/avatars/${n}.glb`);
  for (const k of ["head", "opacity"]) { const m = d.getRoot().listMaterials().find((x) => x.getName().includes(k)); if (!m) { tiles.push(await sharp({ create: { width: 256, height: 256, channels: 3, background: "#888" } }).png().toBuffer()); continue; }
    tiles.push(await sharp(Buffer.from(m.getBaseColorTexture().getImage())).flatten({ background: "#8a8" }).resize(256, 256, { fit: "fill" }).png().toBuffer()); } }
await sharp({ create: { width: 256 * 2 * names.length, height: 256, channels: 3, background: "#fff" } }).composite(tiles.map((t, i) => ({ input: t, left: i * 256, top: 0 }))).png().toFile(out);
