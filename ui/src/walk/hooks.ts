/* window.__* debug hooks (teleport, internal state, camera URL overrides) are for scripts/: a dev build, or `?hooks=1` on a built one.
   The game itself reaches the walk view through `rt`, never through window. */
export const HOOKS = import.meta.env.DEV || (typeof location !== "undefined" && new URLSearchParams(location.search).has("hooks"));
export function hook(name: string, value: unknown) { if (HOOKS && typeof window !== "undefined") (window as unknown as Record<string, unknown>)[name] = value; }
export const rt: {
  walk?: { player: { x: number; z: number; yaw: number } };
  teleport?: (x: number, z: number, yaw?: number) => void;
  focusOn?: (x: number, z: number, ms?: number) => void;
  spawn?: { x: number; z: number; yaw?: number };
} = {};
