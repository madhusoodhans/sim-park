/** The inspect view of a clue: Walk.tsx flies the camera to the object; this keeps the one-line hint and the exit keys (A, Esc, E, Space, a click). */
import { useEffect } from "react";
import { useGame } from "./state";
import { hasInspect, inspectState, INSPECT_POSES } from "../walk/island/inspect";
import { back as backSound } from "./audio";

export function Inspect() {
  const { clueCard, openClue } = useGame();
  const on = !!clueCard && hasInspect(clueCard);
  useEffect(() => {
    inspectState.id = on ? clueCard : null;
    if (on) document.documentElement.dataset.inspect = "1"; else delete document.documentElement.dataset.inspect;
    if (on) inspectState.last = INSPECT_POSES.get(clueCard!) ?? null;
    return () => { if (inspectState.id === clueCard) inspectState.id = null; delete document.documentElement.dataset.inspect; };
  }, [on, clueCard]);
  useEffect(() => {
    if (!on) return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Escape" || e.code === "KeyA" || e.code === "KeyE" || e.code === "Space") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) { backSound(); openClue(null); }
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [on, openClue]);
  if (!on) return null;
  return (
    <div className="g-inspect" onClick={() => { backSound(); openClue(null); }} role="presentation">
      <p className="g-inspect-hint" role="status"><kbd>A</kbd> / <kbd>Esc</kbd> back</p>
    </div>
  );
}
