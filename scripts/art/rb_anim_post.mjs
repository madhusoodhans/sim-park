// node rb_anim_post.mjs RAW_DIR OUT_DIR -- trim animation GLBs: drop scale tracks and bone translations (except Bip01 + Pelvis), resample, quantise, meshopt
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, resample, quantize, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import fs from "node:fs";
const [raw, out] = process.argv.slice(2);
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
fs.mkdirSync(out, { recursive: true });
const info = {};
for (const f of fs.readdirSync(raw).filter((x) => x.endsWith(".glb"))) {
  const name = f.slice(0, -4), doc = await io.read(`${raw}/${f}`);
  for (const anim of doc.getRoot().listAnimations()) {
    anim.setName(name);
    for (const ch of anim.listChannels()) {
      const p = ch.getTargetPath(), n = ch.getTargetNode()?.getName() ?? "";
      if (p === "scale" || (p === "translation" && n !== "Bip01" && n !== "Bip01_Pelvis")) { const s = ch.getSampler(); ch.dispose(); s?.dispose(); }
    }
    const a = anim.listChannels().find((c) => c.getTargetNode()?.getName() === "Bip01" && c.getTargetPath() === "translation");
    let dur = 0; for (const s of anim.listSamplers()) dur = Math.max(dur, s.getInput().getMax([0])[0]);
    info[name] = { dur: +dur.toFixed(3), tracks: anim.listChannels().length };
    if (a) { const v = a.getSampler().getOutput(); const n = v.getCount(); const f0 = v.getElement(0, []), f1 = v.getElement(n - 1, []); info[name].root = [f1[0] - f0[0], f1[1] - f0[1], f1[2] - f0[2]]; }
  }
  await doc.transform(resample({ tolerance: 0.0005 }), prune(), quantize(), meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await io.write(`${out}/${name}.glb`, doc);
  info[name].kb = Math.round(fs.statSync(`${out}/${name}.glb`).size / 1024);
}
fs.writeFileSync(`${out}/_info.json`, JSON.stringify(info, null, 1));
console.log(JSON.stringify(info));
