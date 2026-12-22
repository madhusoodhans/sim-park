import { useEffect } from "react";
import { HOOKS } from "../hooks";

/* Inspect view: pressing E at a clue flies the camera to a straight-on close framing of the object (Walk.tsx drives the camera, game/Inspect.tsx the hint and the exit keys).
   Each clue object registers a pose: the point to look at, the direction the camera sits in (from the point, unit-ish), and the size of the readable face, so the distance fits any screen. */
export interface InspectPose { tx: number; ty: number; tz: number; dx: number; dy: number; dz: number; w: number; h: number }
export const INSPECT_POSES = new Map<string, InspectPose>();
/** `id` = the clue being inspected (null = walking), `k` = 0..1 fly-in blend, `last` = the pose to fly back from */
export const inspectState: { id: string | null; k: number; last: InspectPose | null } = { id: null, k: 0, last: null };
export const hasInspect = (id: string | null | undefined): boolean => !!id && INSPECT_POSES.has(id);

/** the pose in world terms, from an object's origin and facing (ry: rotation about Y) and a local look point / camera direction */
export function poseOf(origin: [number, number, number], ry: number, lt: [number, number, number], ld: [number, number, number], w: number, h: number): InspectPose {
  const c = Math.cos(ry), s = Math.sin(ry), rot = (v: [number, number, number]): [number, number, number] => [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  const t = rot(lt), d = rot(ld), n = Math.hypot(...d) || 1;
  return { tx: origin[0] + t[0], ty: origin[1] + t[1], tz: origin[2] + t[2], dx: d[0] / n, dy: d[1] / n, dz: d[2] / n, w, h };
}
export function useInspectPose(id: string, pose: InspectPose) {
  const { tx, ty, tz, dx, dy, dz, w, h } = pose;
  useEffect(() => {
    INSPECT_POSES.set(id, { tx, ty, tz, dx, dy, dz, w, h });
    return () => { INSPECT_POSES.delete(id); };
  }, [id, tx, ty, tz, dx, dy, dz, w, h]);
}
/** camera distance from the target so a w x h face fills the view with a margin (fov in degrees, aspect = width / height) */
export function inspectDist(p: InspectPose, fov: number, aspect: number): number {
  const t = Math.tan((fov * Math.PI) / 360);
  return Math.max(0.45, Math.max(p.h / 2 / t, p.w / 2 / (t * Math.max(0.5, aspect))) * 1.12);
}
if (HOOKS && typeof window !== "undefined") {
  const w = window as unknown as Record<string, unknown>;
  Object.defineProperty(w, "__inspecting", { get: () => inspectState.id, configurable: true });   // test hook: the clue id while inspecting, else null
  w.__inspectK = () => inspectState.k;
}
