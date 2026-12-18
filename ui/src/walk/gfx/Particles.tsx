import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { glow } from "../textures";
import { PARK } from "../world";
import { PRESETS, reducedMotion, useQuality } from "../quality";
import { nearestHeads } from "./Lamps";

const rnd = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

/** dust motes and a few leaves drifting by day (wrapped around the camera), moths round the nearest lamps and fireflies in the park at night. All GPU-animated points. */
export function Atmosphere({ night }: { night: number }) {
  const q = useQuality();
  const N = PRESETS[q].particles;
  const { camera } = useThree();
  const tex = useMemo(() => glow(), []);
  const dust = useMemo(() => {
    const r = rnd(11), g = new THREE.BufferGeometry(), a = new Float32Array(N * 4), c = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      a.set([r(), r(), r(), r()], i * 4);
      const leaf = i % 5 === 0, col = leaf ? [["#c9772e", "#d9a23a", "#a2562a", "#8fa23a"][i % 4]][0] : "#fff4d6";
      new THREE.Color(col).toArray(c, i * 3);
      a[i * 4 + 3] = leaf ? 1 + a[i * 4 + 3] : a[i * 4 + 3] * 0.99;   // >= 1 marks a leaf
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute("aS", new THREE.BufferAttribute(a, 4)); g.setAttribute("aC", new THREE.BufferAttribute(c, 3));
    return g;
  }, [N]);
  const moths = useMemo(() => {
    const r = rnd(5), M = 36, g = new THREE.BufferGeometry(), a = new Float32Array(M * 4);
    for (let i = 0; i < M; i++) a.set([r(), r(), r(), r()], i * 4);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(M * 3), 3)); g.setAttribute("aS", new THREE.BufferAttribute(a, 4));
    return g;
  }, []);
  const flies = useMemo(() => {
    const r = rnd(9), M = 40, g = new THREE.BufferGeometry(), a = new Float32Array(M * 4), p = new Float32Array(M * 3);
    for (let i = 0; i < M; i++) { a.set([r(), r(), r(), r()], i * 4); p.set([PARK.x + (r() * 2 - 1) * PARK.hw, 0.5 + r() * 2, PARK.z + (r() * 2 - 1) * PARK.hd], i * 3); }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("aS", new THREE.BufferAttribute(a, 4));
    return g;
  }, []);
  const U = useMemo(() => ({
    dust: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uA: { value: 0 }, uMap: { value: tex } },
    moth: { uT: { value: 0 }, uA: { value: 0 }, uL: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, uMap: { value: tex } },
    fly: { uT: { value: 0 }, uA: { value: 0 }, uMap: { value: tex } },
  }), [tex]);
  useFrame(({ clock }) => {
    const t = reducedMotion ? 0 : clock.elapsedTime;
    U.dust.uT.value = U.moth.uT.value = U.fly.uT.value = t;
    U.dust.uC.value.copy(camera.position);
    U.dust.uA.value = (1 - night) * 0.55; U.moth.uA.value = night; U.fly.uA.value = night;
    if (night > 0.1) nearestHeads(camera.position.x, camera.position.z, 4).forEach((h, i) => U.moth.uL.value[i].set(...h));
  });
  const common = { transparent: true, depthWrite: false } as const;
  return (
    <>
      {N > 0 && night < 0.9 && (
        <points geometry={dust} frustumCulled={false}>
          <shaderMaterial {...common} uniforms={U.dust}
            vertexShader={`attribute vec4 aS; attribute vec3 aC; uniform float uT; uniform vec3 uC; varying vec3 vC; varying float vA;
              void main(){
                bool leaf = aS.w >= 1.0; float k = leaf ? aS.w - 1.0 : aS.w;
                vec3 p = vec3(aS.x * 44.0, aS.y * 9.0, aS.z * 44.0);
                p.x += uT * (0.5 + k * 0.7) + sin(uT * 0.7 + k * 20.0) * 1.2;
                p.z += uT * 0.25 + cos(uT * 0.5 + k * 11.0) * 1.0;
                p.y -= uT * (leaf ? 0.35 : 0.04) + sin(uT * 1.3 + k * 9.0) * (leaf ? 0.4 : 0.15);
                p.y = mod(p.y, 9.0) + 0.2;
                vec3 w = vec3(uC.x + mod(p.x - uC.x + 22.0, 44.0) - 22.0, p.y, uC.z + mod(p.z - uC.z + 22.0, 44.0) - 22.0);
                vec4 mv = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv;
                gl_PointSize = clamp((leaf ? 0.2 : 0.09) * 520.0 / -mv.z, 1.0, leaf ? 9.0 : 5.0);
                vC = aC; vA = smoothstep(2.0, 6.0, -mv.z) * (1.0 - smoothstep(14.0, 22.0, -mv.z)) * (leaf ? 0.9 : 0.6);
              }`}
            fragmentShader={`uniform float uA; varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.15, length(d)); gl_FragColor = vec4(vC, a * vA * uA); }`} />
        </points>
      )}
      {night > 0.15 && (
        <>
          <points geometry={moths} frustumCulled={false}>
            <shaderMaterial {...common} blending={THREE.AdditiveBlending} uniforms={U.moth}
              vertexShader={`attribute vec4 aS; uniform float uT; uniform vec3 uL[4]; varying float vA;
                void main(){
                  int idx = int(floor(aS.x * 3.999)); vec3 L = uL[0]; if (idx == 1) L = uL[1]; else if (idx == 2) L = uL[2]; else if (idx == 3) L = uL[3];
                  float a = uT * (1.2 + aS.w * 1.4) + aS.y * 6.28; float r = 0.45 + aS.z * 1.1;
                  vec3 p = L + vec3(cos(a) * r + sin(uT * 4.1 + aS.y * 9.0) * 0.15, sin(uT * 1.7 + aS.w * 8.0) * 0.55 - 0.1, sin(a) * r * 0.8 + cos(uT * 3.3 + aS.z * 7.0) * 0.15);
                  vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
                  gl_PointSize = clamp(0.1 * 520.0 / -mv.z, 1.0, 6.0); vA = 0.6 + 0.4 * sin(uT * 11.0 + aS.w * 30.0);
                }`}
              fragmentShader={`uniform float uA; varying float vA; void main(){ float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vec3(1.0, 0.92, 0.7) * 1.6, a * vA * uA); }`} />
          </points>
          <points geometry={flies} frustumCulled={false}>
            <shaderMaterial {...common} blending={THREE.AdditiveBlending} uniforms={U.fly}
              vertexShader={`attribute vec4 aS; uniform float uT; varying float vA;
                void main(){
                  vec3 p = position + vec3(sin(uT * 0.4 + aS.x * 30.0) * 1.5, sin(uT * 0.6 + aS.y * 20.0) * 0.5, cos(uT * 0.35 + aS.z * 25.0) * 1.5);
                  vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
                  gl_PointSize = clamp(0.16 * 520.0 / -mv.z, 1.0, 8.0);
                  vA = smoothstep(0.55, 0.95, 0.5 + 0.5 * sin(uT * (0.8 + aS.w) + aS.x * 40.0)) * (1.0 - smoothstep(25.0, 45.0, -mv.z));
                }`}
              fragmentShader={`uniform float uA; varying float vA; void main(){ float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(0.75, 1.0, 0.35, 1.0) * a * vA * uA * 1.8; }`} />
          </points>
        </>
      )}
    </>
  );
}
