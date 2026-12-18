import { BlendFunction, Effect } from "postprocessing";
import { Uniform, Vector3 } from "three";

/** light colour grade: tint, saturation, contrast and a small lift, set per time of day (works on linear HDR, before tone mapping) */
export class GradeEffect extends Effect {
  constructor() {
    super("Grade", `uniform vec3 uTint; uniform float uSat; uniform float uContrast; uniform float uLift;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb * uTint;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c = (c - 0.18) * uContrast + 0.18;
        outputColor = vec4(max(c + uLift, 0.0), inputColor.a);
      }`, { blendFunction: BlendFunction.SRC, uniforms: new Map<string, Uniform>([["uTint", new Uniform(new Vector3(1, 1, 1))], ["uSat", new Uniform(1)], ["uContrast", new Uniform(1)], ["uLift", new Uniform(0)]]) });
  }
  set(tint: [number, number, number], sat: number, contrast: number, lift: number) {
    (this.uniforms.get("uTint")!.value as Vector3).set(...tint);
    this.uniforms.get("uSat")!.value = sat; this.uniforms.get("uContrast")!.value = contrast; this.uniforms.get("uLift")!.value = lift;
  }
}
