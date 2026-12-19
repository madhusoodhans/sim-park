import { useEffect } from "react";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { skyColors } from "../Sky";
import { PRESETS } from "../quality";
import type { Quality } from "../quality";

const VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `varying vec3 vDir; uniform vec3 uSun; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uGround; uniform vec3 uSunCol;
void main(){ vec3 d = normalize(vDir);
  vec3 sky = mix(uHor, uZen, pow(clamp(d.y, 0.0, 1.0), 0.5));
  vec3 col = d.y >= 0.0 ? sky : mix(uHor * 0.8, uGround, smoothstep(0.0, 0.35, -d.y));
  float sd = max(dot(d, normalize(uSun)), 0.0);
  col += uSunCol * (pow(sd, 6.0) * 0.5 + pow(sd, 120.0) * 4.0);
  gl_FragColor = vec4(col, 1.0); }`;

/** procedural environment light: the sky of the moment baked to a small PMREM cube, so every standard material picks up sky colour and soft reflections */
/* Poly Haven clear-sky HDRIs (CC0): day and golden hour. Baked once to PMREM; the azimuth of the sun in each is found and the environment is turned to match the game sun. */
const hdrCache = new Map<string, Promise<{ tex: THREE.Texture; az: number }>>();
function loadHdr(gl: THREE.WebGLRenderer, name: string) {
  let p = hdrCache.get(name);
  if (!p) {
    p = new Promise((res, rej) => {
      new RGBELoader().setDataType(THREE.FloatType).load(`${import.meta.env.BASE_URL}assets/world/hdri/${name}_1k.hdr`, (t) => {
        const d = t.image.data as unknown as Float32Array, w = t.image.width, h = t.image.height;
        let best = 0, bx = 0;
        for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4, l = d[i] + d[i + 1] + d[i + 2]; if (l > best) { best = l; bx = x; } }
        const az = (bx / w - 0.5) * Math.PI * 2;
        const pm = new THREE.PMREMGenerator(gl); t.mapping = THREE.EquirectangularReflectionMapping;
        const rt = pm.fromEquirectangular(t); t.dispose(); pm.dispose();
        res({ tex: rt.texture, az });
      }, undefined, rej);
    });
    hdrCache.set(name, p);
  }
  return p;
}

export function EnvMap({ hour, cloud, q }: { hour: number; cloud: number; q: Quality }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const size = PRESETS[q].envSize;
  useEffect(() => {
    if (!size) { scene.environment = null; return; }
    const { hor, zen, s } = skyColors(hour, cloud);
    if (s.night < 0.55) {
      let dead = false;
      loadHdr(gl, s.golden > 0.3 ? "golden" : "day").then(({ tex, az }) => {
        if (dead) return;
        scene.environment = tex;
        const target = Math.atan2(s.dir.z, s.dir.x);
        scene.environmentRotation.set(0, target - az, 0);
        scene.environmentIntensity = (1.4 + 0.25 * s.golden) * (1 - s.night) * (1 - cloud * 0.25) + s.night * 0.3;
      }).catch(() => {});
      return () => { dead = true; };
    }
    const sunCol = new THREE.Color("#fff2d8").lerp(new THREE.Color("#ff9a48"), s.golden).lerp(new THREE.Color("#8fa8ff"), s.night * 0.7);
    const ground = new THREE.Color("#7d8a6a").lerp(new THREE.Color("#3a2f28"), s.golden * 0.4).lerp(new THREE.Color("#0c1020"), s.night);
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, uniforms: {
      uSun: { value: s.dir.clone() }, uZen: { value: zen }, uHor: { value: hor }, uGround: { value: ground }, uSunCol: { value: sunCol.multiplyScalar(1 - s.night * 0.8) } } });
    const geo = new THREE.SphereGeometry(50, 24, 12);
    const sc = new THREE.Scene(); sc.add(new THREE.Mesh(geo, mat));
    const pm = new THREE.PMREMGenerator(gl);
    const rt = pm.fromScene(sc, 0.02);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.35 + 0.65 * (1 - s.night) * (1 - cloud * 0.2) + s.night * 0.35;
    pm.dispose(); geo.dispose(); mat.dispose();
    return () => { if (scene.environment === rt.texture) scene.environment = null; rt.dispose(); };
  }, [gl, scene, hour, cloud, size]);
  return null;
}
