/* Shared handles between the island scene and the Finale. See notes/phase3-contract.md, "Finale wiring". */
import type { Group } from "three";
export const finaleRefs: { boat: Group | null; spray: ((on: boolean) => void) | null } = { boat: null, spray: null };
/** the finale drives these; Walk's Player reads `pose` / `x,z,yaw,walking` while `active` is true */
export const finaleState = { active: false, x: 0, z: 0, yaw: 0, walking: false, pose: "" as "" | "sit", camera: null as null | { px: number; py: number; pz: number; tx: number; ty: number; tz: number }, t: 0,
  /** arrival cutscene: W drives the player pose directly (no walking integration), y = feet height, speed = animation speed in m/s */ ctl: false, y: null as number | null, speed: 0 };
