/** time of the last keyboard, mouse or touch input anywhere on the page (booth tour and auto scale-down use it) */
export const idle = { last: Date.now() };
if (typeof window !== "undefined") {
  const bump = () => { idle.last = Date.now(); };
  for (const e of ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"]) window.addEventListener(e, bump, { passive: true, capture: true });
}
