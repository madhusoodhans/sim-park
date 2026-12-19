import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { coastSD, SEA_LEVEL } from "./layout";
import { skyColors, sunAt } from "../Sky";
import { reducedMotion } from "../quality";

const SB = { x0: -170, z0: -140, w: 340, h: 300, res: 1 };
let shoreTex: THREE.DataTexture | null = null;
function makeShore(): THREE.DataTexture {
  if (shoreTex) return shoreTex;
  const W = SB.w / SB.res, H = SB.h / SB.res, d = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const sd = coastSD(SB.x0 + (i + 0.5) * SB.res, SB.z0 + (j + 0.5) * SB.res);
    const v = Math.max(0, Math.min(1, (sd + 20) / 120));
    const o = (j * W + i) * 4; d[o] = Math.round(v * 255); d[o + 3] = 255;
  }
  shoreTex = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); shoreTex.magFilter = shoreTex.minFilter = THREE.LinearFilter; shoreTex.wrapS = shoreTex.wrapT = THREE.ClampToEdgeWrapping; shoreTex.needsUpdate = true;
  return shoreTex;
}

const VERT = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = `
varying vec3 vW; uniform sampler2D tShore; uniform vec4 uSB; uniform float uT; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uHor; uniform vec3 uZen; uniform float uNight; uniform float uLevel; uniform vec3 uMoon; uniform float uCloud;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
vec3 skyCol(vec3 d){ float e = clamp(d.y,0.0,1.0); vec3 c = mix(uHor, uZen, pow(e,0.5)); float sd = max(dot(d, normalize(uSun)),0.0); c += uSunCol*(pow(sd,8.0)*0.25); return c; }
float wave(vec2 p, vec2 dir, float freq, float spd, float amp){ return sin(dot(p,dir)*freq + uT*spd)*amp; }
void main(){
  vec3 P = vW; vec2 p = P.xz;
  float sd = texture2D(tShore, (p - uSB.xy)*uSB.zw).r*120.0 - 20.0;
  float depthK = smoothstep(3.0, 40.0, sd);
  // slopes from a few travelling sines plus fine ripples; waves are calmer and shorter near the beach
  float calm = mix(0.45, 1.0, smoothstep(2.0, 25.0, sd));
  vec2 g = vec2(0.0);
  vec2 dirs[4]; dirs[0]=normalize(vec2(1.0,0.35)); dirs[1]=normalize(vec2(-0.4,1.0)); dirs[2]=normalize(vec2(0.8,-0.6)); dirs[3]=normalize(vec2(-1.0,-0.2));
  float fr[4]; fr[0]=0.35; fr[1]=0.6; fr[2]=1.1; fr[3]=2.3; float am[4]; am[0]=0.1; am[1]=0.06; am[2]=0.035; am[3]=0.02; float sp[4]; sp[0]=0.9; sp[1]=1.2; sp[2]=1.8; sp[3]=2.6;
  for(int i=0;i<4;i++){ float ph = dot(p,dirs[i])*fr[i] + uT*sp[i]; g += dirs[i]*cos(ph)*fr[i]*am[i]*calm*(i==3 ? 1.0/(1.0+length(cameraPosition - P)/40.0) : 1.0); }
  float r1 = vn(p*1.7 + vec2(uT*0.4, uT*0.25)), r2 = vn(p*3.9 - vec2(uT*0.3, uT*0.5));
  g += (vec2(r1, r2) - 0.5) * 0.11 / (1.0 + length(cameraPosition - P) / 45.0);
  g *= 1.0 / (1.0 + length(cameraPosition - P) / 160.0);
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - P);
  float ndv = max(dot(N,V),0.0);
  float F = 0.03 + 0.97*pow(1.0-ndv, 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y);
  vec3 refl = skyCol(R);
  // water body colour: turquoise over the sand in the shallows, deep blue offshore
  vec3 deep = mix(vec3(0.02,0.18,0.36), vec3(0.01,0.06,0.16), uNight);
  vec3 shallow = mix(vec3(0.12,0.62,0.62), vec3(0.03,0.12,0.18), uNight);
  vec3 body = mix(shallow, deep, smoothstep(2.0, 26.0, sd));
  body *= (0.55 + 0.45*clamp(uSun.y,0.0,1.0)*(1.0-uNight)) + uNight*0.25;
  vec3 col = mix(body, refl, clamp(F*1.1,0.0,1.0));
  // glints
  vec3 Hs = normalize(normalize(uSun)+V); float spec = pow(max(dot(N,Hs),0.0), 900.0)*14.0 + pow(max(dot(N,Hs),0.0), 90.0)*0.5;
  col += uSunCol * spec * (1.0-uNight) * (1.0-uCloud*0.6);
  vec3 Hm = normalize(normalize(uMoon)+V); col += vec3(0.55,0.65,0.9) * pow(max(dot(N,Hm),0.0), 700.0) * 5.0 * uNight;
  // foam where the swell meets the beach
  float line = sd - 3.55;
  float swash = 0.5 + 0.5*sin(uT*0.9 + sd*0.5 + vn(p*0.4)*3.0);
  float foamBand = smoothstep(0.0, 0.25, line) * (1.0 - smoothstep(0.2 + swash*1.6, 0.6 + swash*1.8, line));
  float lace = smoothstep(0.35, 0.7, vn(p*2.6 + uT*0.2)*0.6 + vn(p*7.0)*0.4);
  float foam = clamp(foamBand * (0.55 + 0.6*lace) + smoothstep(0.55,0.0,line)*0.5, 0.0, 1.0);
  // faint white caps far out
  float cap = smoothstep(0.78, 0.95, vn(p*0.9 + uT*0.15)*0.6 + g.x*1.5) * depthK * 0.3;
  vec3 foamCol = mix(vec3(0.95,0.97,0.98), vec3(0.2,0.24,0.3), uNight);
  col = mix(col, foamCol, max(foam, cap));
  float alpha = smoothstep(3.55, 6.5, sd) * 0.9 + 0.1*smoothstep(3.4,3.6,sd);
  alpha = max(alpha, foam*0.9);
  alpha = mix(alpha, 1.0, smoothstep(10.0, 24.0, sd));
  // aerial perspective into the horizon colour
  float dist = length(cameraPosition - P);
  float fogK = 1.0 - exp(-pow(dist/420.0, 1.6));
  col = mix(col, uHor, clamp(fogK,0.0,1.0));
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

export function Sea({ hour, cloud }: { hour: number; cloud: number }) {
  const mesh = useRef<THREE.Mesh>(null);
  const { camera } = useThree();
  const U = useMemo(() => ({ tShore: { value: makeShore() }, uSB: { value: new THREE.Vector4(SB.x0, SB.z0, 1 / SB.w, 1 / SB.h) }, uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uNight: { value: 0 }, uLevel: { value: SEA_LEVEL }, uMoon: { value: new THREE.Vector3(-0.5, 0.6, -0.6) }, uCloud: { value: 0 } }), []);
  const { hor, zen, s } = skyColors(hour, cloud);
  const sunCol = new THREE.Color("#fff2d8").lerp(new THREE.Color("#ff9a48"), s.golden);
  U.uSun.value.copy(sunAt(hour).dir); U.uSunCol.value.copy(sunCol); U.uHor.value.copy(hor); U.uZen.value.copy(zen); U.uNight.value = s.night; U.uCloud.value = cloud;
  useFrame(({ clock }) => {
    if (!reducedMotion) U.uT.value = clock.elapsedTime;
    if (mesh.current) mesh.current.position.set(camera.position.x, SEA_LEVEL, camera.position.z);
  });
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={2} userData={{ noLow: true }}>
      <planeGeometry args={[2400, 2400, 1, 1]} />
      <shaderMaterial args={[{ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false }]} />
    </mesh>
  );
}
