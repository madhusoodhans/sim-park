// writes public/assets/manifest.json: the byte size of every bundled model and texture, for the Walk loading screen
import fs from "fs"; import path from "path";
const root = "public/assets", out = {};
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(glb|gltf|bin|png)$/.test(f)) out[path.relative(root, p)] = fs.statSync(p).size; } };
walk(root);
fs.writeFileSync(path.join(root, "manifest.json"), JSON.stringify(out));
console.log("manifest:", Object.keys(out).length, "files,", (Object.values(out).reduce((a, b) => a + b, 0) / 1048576).toFixed(1), "MB");
