// One-off: the Quaternius glTFs have ~150 primitives per character sharing one vertex buffer (one per sub-mesh).
// Merge their index lists per material: 6 draw calls per person instead of 150.
// usage: node prep_characters.mjs IN_DIR OUT_DIR   (needs @gltf-transform/core@3 + extensions@3 + functions@3 reachable)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, dedup } from "@gltf-transform/functions";
import fs from "node:fs";
const [inDir, outDir] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(inDir).filter((x) => x.endsWith(".glb"))) {
  const d = await io.read(`${inDir}/${f}`);
  const buf = d.getRoot().listBuffers()[0];
  for (const mesh of d.getRoot().listMeshes()) {
    const by = new Map();
    for (const p of mesh.listPrimitives()) { const k = p.getMaterial(); if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
    for (const p of mesh.listPrimitives()) mesh.removePrimitive(p);
    for (const [mat, ps] of by) {
      const idx = []; for (const p of ps) idx.push(...p.getIndices().getArray());
      const arr = new Uint32Array(idx);
      const acc = d.createAccessor().setType("SCALAR").setArray(arr).setBuffer(buf);
      const np = d.createPrimitive().setMaterial(mat).setIndices(acc);
      for (const s of ps[0].listSemantics()) np.setAttribute(s, ps[0].getAttribute(s));
      mesh.addPrimitive(np);
    }
    console.log(f, mesh.listPrimitives().length);
  }
  await d.transform(dedup(), prune());
  await io.write(`${outDir}/${f}`, d);
}
