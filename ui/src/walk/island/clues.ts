import { coastSD, roadDist, JETTY_RECT, JETTY_ARM } from "./layout";
import { standY, groundY } from "../world";
import { hook } from "../hooks";

/* The clue boards: shared data between Clues.tsx (which draws them) and Walk.tsx (E to read, step sounds). Contract: notes/phase4-contract.md section 3. */
export type ClueKind = "board" | "note" | "carving" | "sticky" | "chalk" | "rocks" | "chart" | "scratch" | "number" | "word" | "sequence" | "cipher";
/** from GET /api/game `clues_all`. Until `found`, the server sends no text and no key: the object shows scrawls. */
export interface ClueDef { id: string; key?: string | number; place: string; kind: ClueKind; title: string; text: string; offset?: [number, number]; at?: [number, number] | null; found?: boolean }
/** where each scattered clue stands when the content gives no `at`: [x, z, facing (radians, the way the readable face looks)]. Key: "kind:place", then "kind" */
export const DEFAULT_AT: Record<string, [number, number, number]> = {   // fallback only: content/escape.json `at` wins (same numbers)
  "note:library": [73, -14, Math.PI],
  "carving:green": [-64, 11, Math.PI / 2],
  "carving:harbour": [-9.15, 59.8, Math.PI / 2],
  "sticky:office": [-48, -30, 0],
  "chalk:school": [-6, -37, 0],
  "rocks:harbour": [22, 48, Math.PI],
  "chart:harbour": [-45, 42, 0.8],
  "scratch:lighthouse": [60, -29.5, Math.PI / 2],
};
/** where the boards stand (filled by Clues.tsx): the point in front of each board */
export const CLUE_SPOTS: { id: string; x: number; z: number; title: string }[] = [];
export function clueNearest(x: number, z: number): { id: string; title: string; d: number } | null {
  let best: { id: string; title: string; d: number } | null = null;
  for (const c of CLUE_SPOTS) { const d = Math.hypot(c.x - x, c.z - z); if (d < 3.2 && (!best || d < best.d)) best = { id: c.id, title: c.title, d }; }
  return best;
}
export type Surface = "sand" | "wood" | "stone" | "grass";
export function surfaceAt(x: number, z: number): Surface {
  const J = JETTY_RECT, A = JETTY_ARM;
  if ((Math.abs(x - J.x) < J.w / 2 + 0.1 && z > J.z0 + 2 && z < J.z1) || (x > A.x0 && x < J.x && Math.abs(z - A.z) < A.w / 2 + 0.1)) return "wood";
  if (standY(x, z) > groundY(x, z) + 0.05) return "wood";   // verandas and decks
  if (roadDist(x, z) < 0.2) return "stone";
  if (coastSD(x, z) > -7) return "sand";
  return "grass";
}
hook("__clueSpots", () => CLUE_SPOTS.map((c) => ({ id: c.id, title: c.title, x: +c.x.toFixed(2), z: +c.z.toFixed(2) })));   // test hook: where each clue is read from
