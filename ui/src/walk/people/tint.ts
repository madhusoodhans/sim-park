import * as THREE from "three";
import type { Cloth } from "./cast";

/* Per-person material variation without extra textures: clothes hue / saturation / multiply (limited to non-skin texels by the occlusion-slot mask that
   scripts/art/rb_post.mjs bakes into the body atlas) and hair re-colour (keeps the strand shading). Also a screen-door fade-in. All people share ONE program
   per variant (customProgramCacheKey); the values live in per-material uniforms. */
export interface Fade { value: number }
const _c = new THREE.Color();
export function personalise(src: THREE.Material, o: { cloth?: Cloth; hair?: string; fade: Fade }): THREE.Material {
  const m = src.clone() as THREE.MeshStandardMaterial;
  const name = (src.name || "").toLowerCase();
  const isStrand = name.includes("opacity") && !name.includes("glasses"), isHead = name.includes("head") && !!m.aoMap, isBody = name.includes("body") && !!m.aoMap;
  const cloth = isBody && o.cloth ? o.cloth : null, hair = (isStrand || isHead) && o.hair ? o.hair : null;
  const ref = Number((src.userData as { ref?: number }).ref ?? 0.08);
  m.aoMapIntensity = 0;   // the occlusion slot only carries the tint mask
  const uCloth = { value: new THREE.Vector4((((cloth?.hue ?? 0) % 360) * Math.PI) / 180, cloth?.sat ?? 1, cloth ? 1 : 0, cloth?.col ? 1 : 0) };
  const uMul = { value: new THREE.Vector3(...(_c.set(cloth?.col ?? cloth?.mul ?? "#ffffff").toArray())) };
  const uHair = { value: new THREE.Vector3(...(_c.set(hair ?? "#ffffff").toArray())) };
  const uRef = { value: ref };
  const uFade = o.fade;
  const defs: Record<string, string> = { ...(m.defines ?? {}) };
  if (cloth) defs.RB_CLOTH = "";
  if (hair) { defs.RB_HAIR = ""; if (isHead) defs.RB_HAIRMASK = ""; }
  m.defines = defs;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFade = uFade; sh.uniforms.uCloth = uCloth; sh.uniforms.uMul = uMul; sh.uniforms.uHair = uHair; sh.uniforms.uRef = uRef;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uFade, uRef; uniform vec4 uCloth; uniform vec3 uMul, uHair;")
      .replace("#include <map_fragment>", `#include <map_fragment>
      if (uFade < 1.0) { float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (n > uFade) discard; }
      #ifdef RB_CLOTH
        { float tm = texture2D(aoMap, vAoMapUv).r; vec3 c = diffuseColor.rgb; float y = dot(c, vec3(0.299, 0.587, 0.114));
          vec3 c2;
          if (uCloth.w > 0.5) c2 = uMul * clamp(0.5 + 0.5 * y / uRef, 0.3, 1.5);
          else {
            float i = dot(c, vec3(0.596, -0.274, -0.322)), q = dot(c, vec3(0.211, -0.523, 0.312));
            float cs = cos(uCloth.x), sn = sin(uCloth.x), i2 = (i * cs - q * sn) * uCloth.y, q2 = (i * sn + q * cs) * uCloth.y;
            c2 = clamp(vec3(y + 0.956 * i2 + 0.621 * q2, y - 0.272 * i2 - 0.647 * q2, y - 1.106 * i2 + 1.703 * q2) * uMul, 0.0, 1.0);
          }
          diffuseColor.rgb = mix(c, c2, smoothstep(0.0, 0.4, tm)); }
      #endif
      #ifdef RB_HAIR
        { float y = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          #ifdef RB_HAIRMASK
            float tm = smoothstep(0.1, 0.9, texture2D(aoMap, vAoMapUv).r);
          #else
            float tm = 1.0;
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb, uHair * clamp(0.5 + 0.5 * y / uRef, 0.3, 1.25), tm); }
      #endif`);
  };
  m.customProgramCacheKey = () => `rb${cloth ? "c" : ""}${hair ? (isHead ? "H" : "h") : ""}`;
  return m;
}
