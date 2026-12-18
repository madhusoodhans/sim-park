import { Ear } from "lucide-react";
import type { OverLine } from "./useTalk";
import "./talk.css";

/** Last few lines the player overheard (NPCs talking to each other nearby, plus ambient scenes). */
export function Overheard({ lines }: { lines: OverLine[] }) {
  return (
    <div className="w3-card w3-overheard" aria-label="Overheard">
      <b className="small"><Ear size={14} strokeWidth={1.75} aria-hidden="true" /> Overheard</b>
      {lines.length === 0 && <span className="muted small">Stand near people to catch what they say to each other.</span>}
      <ul aria-live="polite">
        {lines.slice().reverse().map((l) => <li key={l.key} className="small"><b>{l.who.split(" ")[0]}:</b> {l.text}</li>)}
      </ul>
    </div>
  );
}
