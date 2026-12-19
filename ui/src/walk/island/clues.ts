import { coastSD, roadDist, JETTY_RECT, JETTY_ARM } from "./layout";
import { standY, groundY } from "../world";

/* The clue boards: shared data between Clues.tsx (which draws them) and Walk.tsx (E to read, step sounds). Contract: notes/phase4-contract.md section 3. */
export type ClueKind = "board" | "note" | "carving" | "sticky" | "chalk" | "rocks" | "chart" | "scratch" | "number" | "word" | "sequence" | "cipher";
export interface ClueDef { id: string; key: string | number; place: string; kind: ClueKind; title: string; text: string; offset?: [number, number]; at?: [number, number] | null }
/** used until /api/game/content answers (and whenever it has none): phase 5 texts, same ids as notes/phase5-requests.md */
export const FALLBACK_CLUES: ClueDef[] = [
  { id: "board_library", key: 1, place: "library", kind: "board", title: "Library shelf list", text: "Shelf 1: The Salt Road\nShelf 2: Tide Tables of the South Sea\nShelf 3: A Cook's Year\nShelf 4: Knots and Splices\nShelf 5: The Keeper's Light - OUT\nShelf 6: Birds of the Reef\nShelf 7: Old Maps of the Island\nShelf 8: The Baker's Daughter\nShelf 9: Stars Over Water\nShelf 10: Letters from the Ferry" },
  { id: "board_bank", key: 2, place: "bank", kind: "board", title: "Ferry fund 1987", text: "3 Mar   paid in   1,400\n9 Jun   paid in   1,400\n21 Sep  paid in   ?,???\nTotal paid to the ferry: ?,???\nPaid by: M. A?????" },
  { id: "board_office", key: 3, place: "office", kind: "board", title: "Tech office printer", text: "UNITS ERROR\nFile units: INCHES\nThis printer reads: ??\nJob: engine key file\nStatus: waiting" },
  { id: "board_hospital", key: 4, place: "hospital", kind: "board", title: "Hospital notice", text: "George Allen sits on the garden bench.\nHe loves tea.\nSpeak softly." },
  { id: "board_police", key: 5, place: "police", kind: "board", title: "Open cases 1987", text: "87-A: a stolen net\n87-B: a broken window\n87-C: the harbour lamp left burning all night\n87-D: a missing dog\n87-E: a lost boat ticket" },
  { id: "note_library", key: 1, place: "library", kind: "note", title: "Note on the road", text: "Returned the lighthouse book.\nSorry about the cover! - T." },
  { id: "carving_palm", key: 2, place: "green", kind: "carving", title: "Carved into the palm", text: "M.A.\n1,400" },
  { id: "carving_crate", key: 2, place: "harbour", kind: "carving", title: "Stencil on the crate", text: "FERRY FUND\n3 PAYMENTS\nSAME AMOUNT" },
  { id: "sticky_office", key: 3, place: "office", kind: "sticky", title: "Sticky note on the door", text: "Printer is from Europe!" },
  { id: "chalk_school", key: 3, place: "school", kind: "chalk", title: "Chalk sign", text: "Europe measures in millimetres, not inches." },
  { id: "rocks_beach", key: 4, place: "harbour", kind: "rocks", title: "Painted rocks", text: "Three painted rocks:\nred, white, red." },
  { id: "chart_harbour", key: 4, place: "harbour", kind: "chart", title: "Faded harbour chart", text: "out = left of the red buoy" },
  { id: "scratch_lighthouse", key: 5, place: "lighthouse", kind: "scratch", title: "Scratched on the door", text: "the lamp never went out" },
  { id: "note_police", key: 5, place: "police", kind: "note", title: "Pinned note", text: "NBSHVFSJUF BMEFS\nShift each letter back by one." },
];
/** where each scattered clue stands when the content gives no `at`: [x, z, facing (radians, the way the readable face looks)]. Key: "kind:place", then "kind" */
export const DEFAULT_AT: Record<string, [number, number, number]> = {
  "note:library": [22.4, -0.8, 0.35],
  "carving:green": [14.2, 11.6, Math.PI],
  "carving:harbour": [-11.6, 40.8, Math.PI / 2],
  "sticky:office": [46.3, -6.31, 0],
  "chalk:school": [13.2, -24.8, 0.12],
  "rocks:harbour": [-14.3, 49.3, Math.PI],
  "chart:harbour": [-14.78, 36.9, Math.PI / 2],
  "scratch:lighthouse": [67.0, -24.8, 0],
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
if (typeof window !== "undefined") (window as unknown as Record<string, unknown>).__clueSpots = () => CLUE_SPOTS.map((c) => ({ id: c.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2) }));   // test hook: where each clue is read from
