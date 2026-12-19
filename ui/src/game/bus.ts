/**
 * Shared game state + events between the game shell (ui/src/game/*, App.tsx) and the 3D walk view (ui/src/walk/*).
 * Contract: notes/phase1-contract.md. The game shell WRITES `G` (from GET /w/api/game); the walk view only READS it.
 */
import type { J } from "../api";

export type GameStatus = "title" | "intro" | "playing" | "paused" | "won";

export const G: {
  status: GameStatus;
  /** loop clock as fractional in-game hour (6.0 .. 24.0), null when no game is running */
  hour: number | null;
  /** true while the player's game is paused (Esc menu open) */
  paused: boolean;
  /** latest GET /api/game body (keys, objective, ...) */
  game: J | null;
  /** ids of the clues the player has read (every clue object shows a "!" until then) */
  clueSeen: Set<string>;
} = { status: "title", hour: null, paused: false, game: null, clueSeen: new Set() };

/** Window CustomEvent names. */
export const EV = {
  /** shell -> walk. detail: { paused: boolean }. Walk freezes the player + NPC animation and drops held keys. */
  pause: "game-pause",
  /** walk -> shell. The player used the projector at the Theatre. detail: {} */
  projector: "game-projector",
  /** walk -> shell. The player walked off the map edge and was put back at the welcome sign. detail: {} */
  edge: "game-edge",
  /** walk -> shell: show a one-time tip. detail: { id: "near_person" | "chat_open" | "approach" | "boat_near" | ... } */
  tip: "game-tip",
  /** anyone -> shell. detail: { text: string, tone?: "good" | "bad" | "info" } */
  toast: "game-toast",
  /** anyone -> shell: re-read GET /api/game now (e.g. after a chat reply). detail: {} */
  refresh: "game-refresh",
  /** shell -> world. The boat is started and the game says "won" in this session: hide the HUD, play the finale. detail: {} */
  finale: "game-finale",
  /** world -> shell. The finale cutscene ended (or was skipped). The shell shows the win screen (after 20 s anyway). detail: {} */
  finaleDone: "game-finale-done",
  /** shell -> walk: G changed (status, hour, keys). detail: {} */
  state: "game-state",
} as const;

export function emit(name: string, detail: unknown = {}) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function on(name: string, fn: (detail: J) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent).detail);
  window.addEventListener(name, h);
  return () => window.removeEventListener(name, h);
}

/** the open chat, for the guided tutorial: who the player talks to and how many lines they have said to each person */
export const CH: { npc: string | null; said: Map<string, number> } = { npc: null, said: new Map() };
