/** Keyboard navigation for menus and overlays: arrows move focus (wrap), S or Enter select, A or Esc go back. The top-most registered menu wins. */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { back as backSound, click, tick } from "./audio";

const stack: symbol[] = [];
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select, textarea, [role=radio], [tabindex]:not([tabindex="-1"])';
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.tagName === "TEXTAREA" || e.isContentEditable || (e.tagName === "INPUT" && !["range", "checkbox", "radio", "button"].includes((e as HTMLInputElement).type))); };

export function useMenuNav(root: RefObject<HTMLElement | null>, onBack?: () => void, enabled = true) {
  const back = useRef(onBack); back.current = onBack;
  useEffect(() => {
    if (!enabled) return;
    const id = Symbol("menu"); stack.push(id);
    const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((x) => x.offsetParent !== null || x === document.activeElement);
    const h = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = root.current; if (!el) return;
      const t = e.target as HTMLElement, isTyping = typing(t);
      const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.key === "Escape") { if (isTyping) { t.blur(); eat(); return; } if (back.current) { eat(); backSound(); back.current(); } return; }
      if (isTyping) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { /* fall through: move between fields */ } else return; }
      const k = e.key.toLowerCase();
      if (k === "a" && !e.shiftKey) { if (back.current) { eat(); backSound(); back.current(); } return; }
      const list = items(); if (!list.length) return;
      const i = list.indexOf(document.activeElement as HTMLElement);
      const go = (n: number) => { eat(); list[(n + list.length) % list.length].focus(); tick(); };
      const onRange = t instanceof HTMLInputElement && t.type === "range";
      const inSeg = !!t.closest?.(".g-seg");
      if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i - 1);
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (onRange) return;                                   // sliders keep left/right for their value
        const d = e.key === "ArrowRight" ? 1 : -1;
        if (inSeg) { const seg = Array.from(t.closest(".g-seg")!.querySelectorAll<HTMLElement>("button")); const j = seg.indexOf(t); eat(); seg[(j + d + seg.length) % seg.length].focus(); tick(); }
        else go(i + d);
      } else if (k === "s" || e.key === "Enter") {
        if (t instanceof HTMLButtonElement || t.getAttribute("role") === "radio" || t instanceof HTMLAnchorElement || t.tagName === "SUMMARY") { eat(); click(); t.click(); }
        else if (!isTyping && k === "s" && i < 0) { eat(); list[0].focus(); }
      }
    };
    window.addEventListener("keydown", h, true);
    return () => { window.removeEventListener("keydown", h, true); const j = stack.indexOf(id); if (j >= 0) stack.splice(j, 1); };
  }, [root, enabled]);
}
export const NavLegend = () => <p className="g-legend" aria-hidden="true">↑↓ move · S select · A back</p>;
