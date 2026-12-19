import { coastSD, roadDist, JETTY_RECT, JETTY_ARM } from "./layout";
import { standY, groundY } from "../world";

/* The clue boards: shared data between Clues.tsx (which draws them) and Walk.tsx (E to read, step sounds). Contract: notes/phase4-contract.md section 3. */
export interface ClueDef { id: string; key: string | number; place: string; kind: "number" | "word" | "sequence" | "cipher"; title: string; text: string; offset?: [number, number] }
export const FALLBACK_CLUES: ClueDef[] = [
  { id: "clue_reg", key: "reel", place: "library", kind: "number", title: "Last ferry notice", text: "Last ferry: Reg. R-87-14.\nYear 87, sailed 14 June." },
  { id: "clue_ledger", key: "deposit", place: "bank", kind: "number", title: "Ferry fund ledger", text: "Ferry fund 1987:\n3 payments of 1,400 to M. Alder." },
  { id: "clue_units", key: "printed", place: "office", kind: "word", title: "Note on the printer", text: "The file is in inches.\nHighlighted letters:\n[M] [I] [L] [L] [I] [M] [E] [T] [R] [E] [S]" },
  { id: "clue_buoys", key: "witness", place: "hospital", kind: "sequence", title: "Hospital notice board", text: "George Allen: garden bench by the Hospital. Loves tea. Speak softly.\nThe buoys: red, white, red." },
  { id: "clue_cipher", key: "confession", place: "police", kind: "cipher", title: "Pinned note", text: "NBSHVFSJUF BMEFS\nShift each letter back by one." },
];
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
