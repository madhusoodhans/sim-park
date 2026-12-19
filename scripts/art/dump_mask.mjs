import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const names = process.argv.slice(2); const tiles = [];
for (const n of names) { const d = await io.read(`/home/madhu/escape-sim-park/ui/public/assets/characters/avatars/${n}.glb`);
  const body = d.getRoot().listMaterials().find((m) => m.getName().includes("body"));
  tiles.push(await sharp(Buffer.from(body.getBaseColorTexture().getImage())).resize(384,384).png().toBuffer());
  tiles.push(await sharp(Buffer.from(body.getOcclusionTexture().getImage())).resize(384,384).png().toBuffer()); }
await sharp({ create: { width: 384 * 2 * names.length, height: 384, channels: 3, background: "#fff" } }).composite(tiles.map((t, i) => ({ input: t, left: i * 384, top: 0 }))).png().toFile("/tmp/claude-1001/s/815554959552/scratchpad/mask.png");
