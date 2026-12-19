/** Your notebook (N): a paper notebook over the island, one page per key plus "Other notes". Text comes from each clue's `note` (fallback: its title). Opening it pauses the clock. */
import { useEffect, useMemo, useState } from "react";
import type { J } from "../api";
import { clueKeyN, useClues } from "./clues";
import { flip, back as backSound } from "./audio";
import { useGame } from "./state";

interface Page { id: string; title: string; sub: string; earned: boolean; lines: { text: string; read: boolean }[]; empty: string }

export function NotebookView() {
  const { overlay, closeNotebook, game, seenClues } = useGame();
  const clues = useClues();
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<"n" | "p">("n");
  const open = overlay === "notebook";
  const keys: J[] = game?.keys ?? [];
  const pages = useMemo<Page[]>(() => {
    const ps: Page[] = [1, 2, 3, 4, 5].map((n) => {
      const k = keys.find((x) => x.n === n), list = clues.filter((c) => clueKeyN(c, keys) === n);
      const met = k && k.status !== "locked";
      return {
        id: `k${n}`, title: `Key ${n}`, sub: met ? `${k.holder_name ? String(k.holder_name).split(" ")[0] + ", " : ""}${k.place_name ?? ""}` : "not met yet", earned: k?.status === "earned",
        lines: list.map((c) => ({ text: String((c as J).note || c.title), read: seenClues.includes(c.id) })).sort((a, b) => Number(b.read) - Number(a.read)),
        empty: "Nothing yet. Look around the island for clues.",
      };
    });
    const other = clues.filter((c) => { const n = clueKeyN(c, keys); return n < 1 || n > 5; });
    ps.push({ id: "other", title: "Other notes", sub: "things I found that may not matter", earned: false, lines: other.map((c) => ({ text: String((c as J).note || c.title), read: seenClues.includes(c.id) })).sort((a, b) => Number(b.read) - Number(a.read)), empty: "Nothing here yet." });
    return ps;
  }, [clues, keys, seenClues]);   // eslint-disable-line react-hooks/exhaustive-deps
  const n = pages.length;
  const go = (d: number) => { const j = Math.min(n - 1, Math.max(0, i + d)); if (j === i) return; setDir(d > 0 ? "n" : "p"); setI(j); flip(); };
  const goRef = { go, i };
  useEffect(() => { if (open) setI(0); }, [open]);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.code === "Escape" || e.code === "KeyN") { eat(); if (!e.repeat) { backSound(); closeNotebook(); } }
      else if (e.code === "ArrowRight" || e.code === "KeyD") { eat(); if (!e.repeat) goRef.go(1); }
      else if (e.code === "ArrowLeft") { eat(); if (!e.repeat) goRef.go(-1); }
      else if (e.code === "KeyA") { eat(); if (!e.repeat) { if (goRef.i > 0) goRef.go(-1); else { backSound(); closeNotebook(); } } }   // A is "back": the page before, and out of the notebook from the first page
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  });
  if (!open) return null;
  const p = pages[i], unread = p.lines.filter((l) => !l.read).length;
  return (
    <div className="g-nbv" role="dialog" aria-modal="true" aria-label="Your notebook" onClick={(e) => { if (e.target === e.currentTarget) { backSound(); closeNotebook(); } }}>
      <div className="g-nbv-book">
        <div className="g-nbv-spine" aria-hidden="true">{Array.from({ length: 7 }, (_, k) => <i key={k} />)}</div>
        <div className={`g-nbv-paper turn-${dir}`} key={p.id}>
          <h2>{p.title}<small>{p.sub}</small>{p.earned && <span className="g-nbv-stamp">KEY EARNED</span>}</h2>
          <ul className="g-nbv-list" aria-label={`${p.title} notes`}>
            {p.lines.filter((l) => l.read).map((l, k) => <li key={k}>• {l.text}</li>)}
            {unread > 0 && <li className="todo">{unread === 1 ? "• one more clue to find ?" : `• ${unread} more clues to find ? ?`}</li>}
            {!p.lines.some((l) => l.read) && unread === 0 && <li className="empty">{p.empty}</li>}
          </ul>
          <div className="g-nbv-foot">
            <button onClick={() => go(-1)} disabled={i === 0} aria-label="Previous page">← back</button>
            <span className="sp">page {i + 1} of {n} · <kbd>←</kbd> <kbd>→</kbd> flip · <kbd>N</kbd> or <kbd>Esc</kbd> close</span>
            <button onClick={() => go(1)} disabled={i === n - 1} aria-label="Next page">next →</button>
          </div>
        </div>
      </div>
    </div>
  );
}
