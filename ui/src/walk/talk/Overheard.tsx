import type { OverLine } from "./useTalk";
import "./talk.css";

/** Last few lines the player overheard (people talking to each other nearby, plus ambient scenes). */
export function Overheard({ lines }: { lines: OverLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="g-root g-overheard g-panel" aria-label="Overheard">
      <span className="g-label">Overheard</span>
      <ul aria-live="polite">
        {lines.slice(-3).reverse().map((l) => <li key={l.key}><b>{l.who.split(" ")[0]}:</b> {l.text}</li>)}
      </ul>
    </div>
  );
}
