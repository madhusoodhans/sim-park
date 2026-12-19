import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { reducedMotion } from "./quality";

export interface SunState { elev: number; dir: THREE.Vector3; day: number; golden: number; night: number }
/** sun position from the town clock: rises at 5:30, sets at 19:30, golden light near both ends */
export function sunAt(hour: number): SunState {
  const t = (hour - 5.5) / 14;
  const a = t * Math.PI;
  const elev = Math.sin(a);
  const dir = new THREE.Vector3(Math.cos(a) * 0.9, Math.max(-0.4, elev), 0.5 - 0.1 * Math.cos(a)).normalize();   // the sun arcs through the southern sky: it rises in the east and sets over the sea in the south-west
  const day = THREE.MathUtils.smoothstep(elev, 0.02, 0.4);
  const evening = THREE.MathUtils.smoothstep(hour, 15.6, 18.9) * (hour > 12 ? 1 : 0);   // the long warm afternoon: the finale (game hour 18.3) already glows
  const golden = Math.max(THREE.MathUtils.clamp(1 - Math.abs(elev - 0.12) / 0.28, 0, 1), evening * THREE.MathUtils.smoothstep(elev, -0.05, 0.1)) * (elev > -0.05 ? 1 : 0);
  const night = 1 - THREE.MathUtils.smoothstep(elev, -0.12, 0.08);
  return { elev, dir, day, golden, night };
}

const VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
const FRAG = `
varying vec3 vDir; uniform vec3 uSun; uniform vec3 uZenith; uniform vec3 uHorizon; uniform float uNight; uniform float uTime; uniform float uCloud; uniform vec3 uSunCol; uniform vec3 uMoon; uniform vec3 uMid; uniform float uGolden;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*n2(p); p*=2.03; a*=.5; } return v; }
void main(){
  vec3 d = normalize(vDir); float e = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(e, 0.45));
  if (uGolden > 0.01) {   // three stops so orange never meets blue head-on (that mix is grey-lilac): gold -> pale cyan-blue -> clear blue
    vec3 tri = mix(uHorizon, vec3(1.0, 0.86, 0.66), smoothstep(0.0, 0.1, e));      // gold -> warm cream -> clear blue: no pink/lilac in between
    tri = mix(tri, uMid, smoothstep(0.08, 0.34, e));
    tri = mix(tri, uZenith, smoothstep(0.25, 0.8, e));
    col = mix(col, tri, uGolden);
  }
  if (d.y < 0.0) col = uHorizon;
  vec3 sdir = normalize(uSun);
  float sd = max(dot(d, sdir), 0.0);
  float sunUp = smoothstep(-0.08, 0.05, sdir.y);
  col += uSunCol * (pow(sd, 6.0) * (0.12 + 0.04 * uGolden) + pow(sd, 48.0) * (0.35 + 0.25 * uGolden) + pow(sd, 700.0) * 1.2) * sunUp;
  float disc = smoothstep(0.99955, 0.99975, sd);
  col = mix(col, uSunCol * 9.0, disc * sunUp);
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.18) * 1.1 + vec2(uTime * 0.01, 0.0);
    float c = smoothstep(0.58 - uCloud * 0.25, 0.9, fbm(uv));
    vec3 cc = mix(vec3(1.0), uSunCol * 0.9 + 0.25, 0.3) * (1.0 - uNight * 0.85) + uNight * vec3(0.06, 0.08, 0.16);
    float shade = 0.82 + 0.18 * fbm(uv * 2.7 + 3.1);
    col = mix(col, cc * shade, c * smoothstep(0.0, 0.2, d.y) * (0.8 + uCloud * 0.2));
  }
  if (uNight > 0.01) {
    float md = dot(d, normalize(uMoon));
    col = mix(col, vec3(0.92, 0.95, 1.0) * 3.0, smoothstep(0.9993, 0.9996, md) * uNight);
    col += vec3(0.5, 0.6, 0.9) * pow(max(md, 0.0), 60.0) * 0.18 * uNight;
    if (d.y > 0.0) { float st = step(0.9965, h21(floor(d.xz / (d.y + 0.2) * 220.0))); col += st * uNight * 0.9 * (1.0 - 0.5 * fbm(d.xz*8.0)); }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const FRAG_SIMPLE = `varying vec3 vDir; uniform vec3 uSun; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunCol; uniform float uNight; void main(){ vec3 d = normalize(vDir); float e = clamp(d.y, 0.0, 1.0); vec3 col = mix(uHorizon, uZenith, sqrt(e)); float sd = max(dot(d, normalize(uSun)), 0.0); col += uSunCol * (pow(sd, 300.0) * 1.8 + pow(sd, 8.0) * 0.22); gl_FragColor = vec4(col, 1.0); }`;

export function SkyDome({ hour, cloud, simple = false }: { hour: number; cloud: number; simple?: boolean }) {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const s = useMemo(() => sunAt(hour), [hour]);
  const uniforms = useMemo(() => ({ uSun: { value: new THREE.Vector3() }, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uNight: { value: 0 }, uTime: { value: 0 }, uCloud: { value: 0 }, uSunCol: { value: new THREE.Color() }, uMoon: { value: new THREE.Vector3(-0.45, 0.62, -0.64) }, uMid: { value: new THREE.Color() }, uGolden: { value: 0 } }), []);
  const gc = THREE.MathUtils.smoothstep(s.golden, 0, 0.5);   // the colours commit to "sunset" early; lighting keeps the gradual value
  const zen = new THREE.Color("#1f62d2").lerp(new THREE.Color("#1c5fd6"), gc).lerp(new THREE.Color("#050a22"), s.night);
  const hor = new THREE.Color("#a9d4f4").lerp(new THREE.Color("#ffbe74"), gc).lerp(new THREE.Color("#1b2a55"), s.night);
  const sunCol = new THREE.Color("#fff2d8").lerp(new THREE.Color("#ff9a48"), s.golden).lerp(new THREE.Color("#8fa8ff"), s.night * 0.7);
  zen.lerp(new THREE.Color("#6f7d90"), cloud * 0.35 * (1 - s.night) * (1 - s.golden * 0.85)); hor.lerp(new THREE.Color("#a9b2bd"), cloud * 0.4 * (1 - s.night) * (1 - s.golden * 0.85));
  uniforms.uMid.value.set("#4f9ae6").lerp(new THREE.Color("#3a64a8"), s.night); uniforms.uGolden.value = gc * (1 - s.night);
  uniforms.uSun.value.copy(s.dir); uniforms.uZenith.value.copy(zen); uniforms.uHorizon.value.copy(hor); uniforms.uNight.value = s.night; uniforms.uCloud.value = cloud; uniforms.uSunCol.value.copy(sunCol);
  useFrame(({ clock }) => { if (mat.current && !reducedMotion) mat.current.uniforms.uTime.value = clock.elapsedTime; });
  const { camera } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(() => { mesh.current?.position.copy(camera.position); });
  return (
    <mesh ref={mesh} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[300, simple ? 16 : 32, simple ? 8 : 16]} />
      <shaderMaterial key={simple ? "s" : "f"} ref={mat} args={[{ uniforms, vertexShader: VERT, fragmentShader: simple ? FRAG_SIMPLE : FRAG, side: THREE.BackSide, depthWrite: false, fog: false }]} />
    </mesh>
  );
}
export function skyColors(hour: number, cloud: number) {
  const s = sunAt(hour);
  const gc = THREE.MathUtils.smoothstep(s.golden, 0, 0.5);
  const hor = new THREE.Color("#a9d4f4").lerp(new THREE.Color("#ffbe74"), gc).lerp(new THREE.Color("#1b2a55"), s.night).lerp(new THREE.Color("#a9b2bd"), cloud * 0.4 * (1 - s.night) * (1 - s.golden * 0.85));
  const zen = new THREE.Color("#1f62d2").lerp(new THREE.Color("#1c5fd6"), gc).lerp(new THREE.Color("#050a22"), s.night);
  return { hor, zen, s };
}

/** gentle sea: displaced plane with a glossy material so the sun and sky glint on it */
export function Sea({ night, seg = 100 }: { night: number; seg?: number }) {
  const uni = useRef({ value: 0 });
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color("#3a9fc4"), roughness: 0.22, metalness: 0.2, emissive: new THREE.Color("#0b4a6a"), emissiveIntensity: 0.5 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = uni.current;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uT;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvec2 q = position.xy; transformed.z += sin(q.x*0.35+uT*1.1)*0.18 + sin(q.y*0.5+uT*0.8)*0.14 + sin((q.x+q.y)*0.9+uT*1.7)*0.06;");
    };
    return m;
  }, []);
  mat.color.set(night > 0.5 ? "#18507a" : "#3a9fc4"); mat.emissiveIntensity = night > 0.5 ? 0.15 : 0.5;
  useFrame(({ clock }) => { if (!reducedMotion) uni.current.value = clock.elapsedTime; });
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.25, 0]} material={mat} receiveShadow><planeGeometry args={[500, 500, seg, seg]} /></mesh>;
}

/** light rain falling around the player */
export function Rain({ on }: { on: boolean }) {
  const { camera } = useThree();
  const N = 900;
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(N * 6), seed = new Float32Array(N * 2), end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const x = Math.random() * 40 - 20, y = Math.random() * 25, z = Math.random() * 40 - 20; for (let k = 0; k < 2; k++) { pos.set([x, y, z], i * 6 + k * 3); seed[i * 2 + k] = Math.random(); end[i * 2 + k] = k; } }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("end", new THREE.BufferAttribute(end, 1));
    return g;
  }, []);
  const uni = useMemo(() => ({ uT: { value: 0 }, uC: { value: new THREE.Vector3() } }), []);
  useFrame(({ clock }) => { uni.uT.value = reducedMotion ? 0 : clock.elapsedTime; uni.uC.value.copy(camera.position); });
  if (!on) return null;
  return (
    <lineSegments geometry={geo} frustumCulled={false}>
      <shaderMaterial transparent depthWrite={false} args={[{ uniforms: uni,
        vertexShader: `attribute float end; uniform float uT; uniform vec3 uC; void main(){ vec3 p = position; p.y = mod(p.y - uT*22.0, 25.0); vec3 w = p + vec3(floor((uC.x - p.x)/40.0 + 0.5)*40.0, 0.0, floor((uC.z - p.z)/40.0 + 0.5)*40.0); w.y += end * 0.7; w.x += end * 0.12; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
        fragmentShader: `void main(){ gl_FragColor = vec4(0.75, 0.85, 0.95, 0.35); }` }]} />
    </lineSegments>
  );
}
