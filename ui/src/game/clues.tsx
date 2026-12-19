/** Clues: the big readable card (event `game-clue` {id}) and the Clues notebook in the pause menu. */
import { useMemo, useState } from "react";
import { placeName } from "../names";
import type { J } from "../api";
import { Btn, Modal } from "./ui/kit";
import { useGame } from "./state";
import { hasInspect } from "../walk/island/inspect";

export interface Clue { id: string; key: string; place: string; at?: [number, number] | null; offset?: [number, number]; kind: string; title: string; text: string; hint?: string }
const KIND: Record<string, string> = { number: "Number clue", word: "Word clue", sequence: "Sequence clue", cipher: "Cipher clue", board: "Board", note: "Note", carving: "Carving", sticky: "Sticky note", chalk: "Chalk sign", rocks: "Painted rocks", chart: "Chart", scratch: "Scratched message" };
const KEY_IDS = ["reel", "deposit", "printed", "witness", "confession"];
/** the key number (1 to 5) a clue belongs to; `key` is an id like "reel" or a number */
export const clueKeyN = (c: { key: string | number }, keys?: J[]): number => {
  const k = String(c.key), f = keys?.find((x) => x.id === k || String(x.n) === k);
  if (f) return f.n;
  const i = KEY_IDS.indexOf(k); return i >= 0 ? i + 1 : Number(k) || 0;
};
/** shown only until the server's content/escape.json clues arrive */
export const FALLBACK_CLUES: Clue[] = [
  { id: "clue_reg", key: "reel", place: "library", kind: "number", title: "The ferry notice", text: "Last ferry: Reg. R-87-14\nYear 87, sailed 14 June.", hint: "That code is the registration number Grace is waiting for." },
  { id: "clue_ledger", key: "deposit", place: "bank", kind: "number", title: "The 1987 ledger page", text: "Ferry fund 1987\n3 payments of 1,400 to M. Alder", hint: "Add the three payments together." },
  { id: "clue_units", key: "printed", place: "office", kind: "word", title: "Note on the printer", text: "Some letters are highlighted. Read them in order.\n\nM I L L I M E T R E S\n\n\"the file is in inches\"", hint: "The highlighted letters spell the unit the printer needs." },
  { id: "clue_buoys", key: "witness", place: "hospital", kind: "sequence", title: "The notice board", text: "George Allen: garden bench by the Hospital.\nLoves tea. Speak softly.\n\nBuoys: RED · WHITE · RED", hint: "Go and find George. Mention the red buoy." },
  { id: "clue_cipher", key: "confession", place: "police", kind: "cipher", title: "The pinned note", text: "NBSHVFSJUF BMEFS\n\nDecoder: shift each letter back by one.", hint: "N becomes M, B becomes A..." },
];
export const CLUE_BY_KEY: Record<string, string> = { reel: "clue_reg", deposit: "clue_ledger", printed: "clue_units", witness: "clue_buoys", confession: "clue_cipher" };

export function useClues(): Clue[] {
  const { content, game } = useGame();
  return useMemo(() => {
    const srv: J[] = (Array.isArray(game?.clues_all) && game!.clues_all.length && game!.clues_all) || (Array.isArray(game?.clue_defs) && game!.clue_defs) || (Array.isArray(content.clues) && content.clues) || [];
    const old = new Map<string, Clue>(FALLBACK_CLUES.map((c) => [c.id, c]));
    if (!srv.length) return [...old.values()];
    // the server's list is the truth (phase 5 has boards and scattered clues); the built-in ones only fill in a missing hint
    return srv.filter((c) => c?.id).map((c) => ({ ...old.get(c.id), ...c, hint: c.solution_hint ?? c.hint ?? old.get(c.id)?.hint } as Clue));
  }, [content, game]);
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
      {c ? <Body c={c} /> : <p>You found something, but it is too faded to read.</p>}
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
    const list = clues.filter((c) => clueKeyN(c, keys) === n).sort((a, b) => (a.kind === "board" ? -1 : 0) - (b.kind === "board" ? -1 : 0));
    return { n, k, list };
  }).filter((g) => g.list.length);
  const anyRead = clues.some((c) => seenClues.includes(c.id));
  return (
    <Modal wide label="Clues" title="Clues" className="g-clue" onClose={cur ? () => setOpen(null) : onBack}>
      <div className="g-notebook">
        {cur ? <Body c={cur} /> : (
          <>
            {!anyRead && <p className="g-note">No clues yet. Look for a glowing <b>!</b> on a board, a note, a sign or a tree, and press E next to it. Your notebook keeps every clue, even after the island forgets.</p>}
            {groups.map(({ n, k, list }) => {
              const read = list.filter((c) => seenClues.includes(c.id)).length;
              return (
                <section key={n} className="g-nb-group" aria-label={`Key ${n}`}>
                  <h3 className="g-nb-h"><span className="g-display">Key {n}</span>{k && k.status !== "locked" ? <small>{k.holder_name ? `${String(k.holder_name).split(" ")[0]}, ` : ""}{k.place_name}</small> : <small>not met yet</small>}<em>{read} of {list.length} found</em></h3>
                  <div className="g-nb-list">
                    {list.map((c) => seenClues.includes(c.id)
                      ? <Btn key={c.id} size="sm" className="g-nb-read" onClick={() => setOpen(c.id)}><i aria-hidden="true">✓</i>{c.title}<small>{KIND[c.kind] ?? "Clue"}</small></Btn>
                      : <span key={c.id} className="g-nb-unread" title="You have not found this one yet"><i aria-hidden="true">?</i>{c.kind === "board" ? `Board at the ${placeName(c.place)}` : "Not found yet"}</span>)}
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
