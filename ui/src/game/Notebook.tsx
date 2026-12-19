/** Your notebook (N): a paper notebook over the island, one single list of every note found, newest first. Text comes from each clue's `note` (fallback: its title). Opening it pauses the clock. */
import { useEffect, useMemo } from "react";
import type { J } from "../api";
import { useClues } from "./clues";
import { back as backSound } from "./audio";
import { useGame } from "./state";

/** one single list of notes, newest first (no pages, no per-key headers) */
export function NotebookView() {
  const { overlay, closeNotebook, seenClues } = useGame();
  const clues = useClues();
  const open = overlay === "notebook";
  const { lines, unread } = useMemo(() => {
    const found = clues.filter((c) => seenClues.includes(c.id)).sort((a, b) => seenClues.indexOf(b.id) - seenClues.indexOf(a.id));   // newest read first
    return { lines: found.map((c) => String((c as J).note || c.title)), unread: clues.length - found.length };
  }, [clues, seenClues]);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.code === "Escape" || e.code === "KeyN" || e.code === "KeyA") { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { backSound(); closeNotebook(); } }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  });
  if (!open) return null;
  return (
    <div className="g-nbv" role="dialog" aria-modal="true" aria-label="Your notebook" onClick={(e) => { if (e.target === e.currentTarget) { backSound(); closeNotebook(); } }}>
      <div className="g-nbv-book">
        <div className="g-nbv-spine" aria-hidden="true">{Array.from({ length: 7 }, (_, k) => <i key={k} />)}</div>
        <div className="g-nbv-paper">
          <h2>My notebook<small>{lines.length === 0 ? "nothing yet" : `${lines.length} found`}</small></h2>
          <ul className="g-nbv-list" aria-label="Notes">
            {lines.map((l, k) => <li key={k}>• {l}</li>)}
            {lines.length > 0 && unread > 0 && <li className="todo">{unread === 1 ? "• one more clue to find ?" : `• ${unread} more clues to find ? ?`}</li>}
            {lines.length === 0 && <li className="empty">Nothing yet. Look around the island for clues.</li>}
          </ul>
          <div className="g-nbv-foot">
            <span className="sp"><kbd>N</kbd> or <kbd>Esc</kbd> close</span>
            <button onClick={() => { backSound(); closeNotebook(); }}>close ✕</button>
          </div>
        </div>
      </div>
    </div>
  );
}
