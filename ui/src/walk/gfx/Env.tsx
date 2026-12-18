import { useEffect } from "react";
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
export function EnvMap({ hour, cloud, q }: { hour: number; cloud: number; q: Quality }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const size = PRESETS[q].envSize;
  useEffect(() => {
    if (!size) { scene.environment = null; return; }
    const { hor, zen, s } = skyColors(hour, cloud);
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
