/** Clues: the big readable card (event `game-clue` {id}) and the Clues notebook in the pause menu. */
import { useMemo, useRef, useState } from "react";
import type { J } from "../api";
import { Btn, Modal } from "./ui/kit";
import { useGame } from "./state";

export interface Clue { id: string; key: string; place: string; offset?: [number, number]; kind: string; title: string; text: string; hint?: string }
const KIND: Record<string, string> = { number: "Number clue", word: "Word clue", sequence: "Sequence clue", cipher: "Cipher clue" };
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
    const srv: J[] = (Array.isArray(game?.clue_defs) && game!.clue_defs) || (Array.isArray(content.clues) && content.clues) || [];
    const by = new Map<string, Clue>(FALLBACK_CLUES.map((c) => [c.id, c]));
    for (const c of srv) if (c?.id) by.set(c.id, { ...by.get(c.id), ...c, hint: c.solution_hint ?? c.hint ?? by.get(c.id)?.hint } as Clue);
    return [...by.values()];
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

export function ClueCard() {
  const { clueCard, openClue } = useGame();
  const clues = useClues();
  const c = clues.find((x) => x.id === clueCard);
  if (!clueCard) return null;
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
  const { seenClues } = useGame();
  const clues = useClues();
  const have = clues.filter((c) => seenClues.includes(c.id));
  const [open, setOpen] = useState<string | null>(null);
  const cur = clues.find((c) => c.id === open);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <Modal wide label="Clues" title="Clues" className="g-clue" onClose={cur ? () => setOpen(null) : onBack}>
      <div ref={ref} className="g-notebook">
        {cur ? <Body c={cur} /> : have.length === 0
          ? <p className="g-note">No clues yet. Look for a glowing <b>!</b> on a wall, a board or a note, and press Space next to it.</p>
          : <div className="g-menu">{have.map((c) => <Btn key={c.id} onClick={() => setOpen(c.id)}>{c.title}</Btn>)}</div>}
      </div>
      <div className="g-actions"><Btn onClick={cur ? () => setOpen(null) : onBack}>Back</Btn></div>
    </Modal>
  );
}
