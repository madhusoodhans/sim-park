/** Clues: the big readable card (event `game-clue` {id}) and the Clues notebook in the pause menu. */
import { useMemo, useState } from "react";
import { placeName } from "../names";
import type { J } from "../api";
import { Btn, Modal } from "./ui/kit";
import { useGame } from "./state";
import { hasInspect } from "../walk/island/inspect";

export interface Clue { id: string; key?: string; place: string; at?: [number, number] | null; offset?: [number, number]; kind: string; title: string; text?: string; hint?: string; found?: boolean }
const KIND: Record<string, string> = { number: "Number clue", word: "Word clue", sequence: "Sequence clue", cipher: "Cipher clue", board: "Board", note: "Note", carving: "Carving", sticky: "Sticky note", chalk: "Chalk sign", rocks: "Painted rocks", chart: "Chart", scratch: "Scratched message" };
const KEY_IDS = ["reel", "deposit", "printed", "witness", "confession"];
/** the key number (1 to 5) a clue belongs to; `key` is an id like "reel" or a number */
export const clueKeyN = (c: { key?: string | number }, keys?: J[]): number => {
  const k = String(c.key), f = keys?.find((x) => x.id === k || String(x.n) === k);
  if (f) return f.n;
  const i = KEY_IDS.indexOf(k); return i >= 0 ? i + 1 : Number(k) || 0;
};
/** every clue object on this player's island. One not found yet has no text, hint, note or key: the server sends those when it is read. */
export function useClues(): Clue[] {
  const { game } = useGame();
  return useMemo(() => ((game?.clues_all ?? []) as J[]).filter((c) => c?.id).map((c) => ({ ...c, hint: c.solution_hint } as Clue)), [game]);
}

function Body({ c }: { c: Clue }) {
  const [hint, setHint] = useState(false);
  return (
    <>
      <span className="g-label">{KIND[c.kind] ?? "Clue"}</span>
      <h2 className="g-clue-title g-display">{c.title}</h2>
      <p className={`g-clue-text ${c.kind}`}>{c.text}</p>
      {c.hint && (hint ? <p className="g-clue-hint"><b>Nudge:</b> {c.hint}</p> : <Btn size="sm" variant="ghost" onClick={() => setHint(true)}>Need a nudge?</Btn>)}
    </>
  );
}

/** the text view of a clue: used by the notebook, and as the fallback when a clue object has no inspect pose (E normally flies the camera in: game/Inspect.tsx) */
export function ClueCard() {
  const { clueCard, openClue } = useGame();
  const clues = useClues();
  const c = clues.find((x) => x.id === clueCard);
  if (!clueCard || hasInspect(clueCard)) return null;
  const close = () => openClue(null);
  return (
    <Modal wide label="Clue" className="g-clue" onClose={close}>
      {c?.found ? <Body c={c} /> : <p>Reading it…</p>}
      <p className="g-note">Saved in your notebook: pause menu, Clues.</p>
      <div className="g-actions"><Btn variant="gold" onClick={close}>Got it</Btn></div>
    </Modal>
  );
}

export function Notebook({ onBack }: { onBack: () => void }) {
  const { seenClues, game } = useGame();
  const clues = useClues();
  const [open, setOpen] = useState<string | null>(null);
  const cur = clues.find((c) => c.id === open);
  const keys: J[] = game?.keys ?? [];
  const groups = [1, 2, 3, 4, 5].map((n) => {
    const k = keys.find((x) => x.n === n);
    const list = clues.filter((c) => c.found && clueKeyN(c, keys) === n).sort((a, b) => (a.kind === "board" ? -1 : 0) - (b.kind === "board" ? -1 : 0));
    return { n, k, list, total: (k?.clue_total ?? 0) as number };
  }).filter((g) => g.total);
  const anyRead = clues.some((c) => seenClues.includes(c.id));
  return (
    <Modal wide label="Clues" title="Clues" className="g-clue" onClose={cur ? () => setOpen(null) : onBack}>
      <div className="g-notebook">
        {cur ? <Body c={cur} /> : (
          <>
            {!anyRead && <p className="g-note">No clues yet. Look for a glowing <b>!</b> on a board, a note, a sign or a tree, and press E next to it. Your notebook keeps every clue, even after the island forgets.</p>}
            {groups.map(({ n, k, list, total }) => {
              const board = k?.clue && !list.some((c) => c.id === k.clue);   // the place's board is still to be read
              return (
                <section key={n} className="g-nb-group" aria-label={`Key ${n}`}>
                  <h3 className="g-nb-h"><span className="g-display">Key {n}</span>{k && k.status !== "locked" ? <small>{k.holder_name ? `${String(k.holder_name).split(" ")[0]}, ` : ""}{k.place_name}</small> : <small>not met yet</small>}<em>{list.length} of {total} found</em></h3>
                  <div className="g-nb-list">
                    {list.map((c) => <Btn key={c.id} size="sm" className="g-nb-read" onClick={() => setOpen(c.id)}><i aria-hidden="true">✓</i>{c.title}<small>{KIND[c.kind] ?? "Clue"}</small></Btn>)}
                    {Array.from({ length: Math.max(0, total - list.length) }, (_, i) => <span key={i} className="g-nb-unread" title="You have not found this one yet"><i aria-hidden="true">?</i>{board && i === 0 ? `Board at the ${placeName(k.place)}` : "Not found yet"}</span>)}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </div>
      <div className="g-actions"><Btn onClick={cur ? () => setOpen(null) : onBack}>Back</Btn></div>
    </Modal>
  );
}
