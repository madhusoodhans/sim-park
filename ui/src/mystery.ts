import { useSyncExternalStore } from "react";
import { W, getJSON, postJSON } from "./api";
import type { J } from "./api";

export interface Visit { npc: string; name: string; place: string; place_name: string }
export interface Clue extends Visit { id: string; note: string; found_ts?: number }
export interface Reveal { culprit: string; where: string; why: string }
export interface MView { active: boolean; status: "none" | "active" | "solved" | "abandoned"; id?: string; title?: string; intro?: string; elapsed_s?: number; attempts?: number; n_found?: number; n_clues?: number; clues_found?: Clue[]; visit?: Visit[]; reveal?: Reveal; cases?: { id: string; title: string }[] }
export interface SolveResult { result: "correct" | "partly" | "wrong"; who_ok: boolean | null; where_ok: boolean | null; why_ok: boolean | null; hint?: string; attempts: number; elapsed_s: number; status: string; reveal?: Reveal }

interface State { data: MView | null; ids: string[]; toast: string | null; ended: "solved" | "abandoned" | null; visited: Set<string>; lastResult: SolveResult | null; busy: boolean; guide: string | null }
let st: State = { data: null, ids: [], toast: null, ended: null, visited: new Set(), lastResult: null, busy: false, guide: null };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
(globalThis as unknown as { __myst: unknown }).__myst = () => st;
export const useMystery = (): State => useSyncExternalStore(subscribe, () => st);

export async function refresh() {
  try {
    const d = await getJSON<MView>(`${W}/api/mystery`);
    if (d.status === "none" && d.cases) set({ data: d, ids: d.cases.map((c) => c.id) });
    else set({ data: d });
  } catch { /* endpoint not available */ }
}
/** the case ids are only listed while no case exists, so an unknown id (a 404 that lists them) is a cheap way to get them any time */
export async function loadIds() {
  if (st.ids.length) return;
  try { const r = await fetch(`${W}/api/mystery/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "?" }) }); const j = await r.json(); if (Array.isArray(j.ids)) set({ ids: j.ids }); } catch { /* ignore */ }
}
export async function startCase(id?: string) {
  set({ busy: true, ended: null, visited: new Set(), lastResult: null, guide: null });
  try { await postJSON(`${W}/api/mystery/start`, id ? { id } : {}); } catch { /* ignore */ }
  await refresh(); set({ busy: false });
}
export async function solveCase(a: { who: string; where: string; why: string }): Promise<SolveResult | null> {
  set({ busy: true });
  try {
    const r = await postJSON<SolveResult>(`${W}/api/mystery/solve`, a);
    set({ lastResult: r, ended: r.result === "correct" ? "solved" : st.ended });
    await refresh(); set({ busy: false });
    return r;
  } catch { set({ busy: false }); return null; }
}
export async function abandonCase() {
  set({ busy: true });
  try { await postJSON(`${W}/api/mystery/abandon`, {}); set({ ended: "abandoned" }); } catch { /* ignore */ }
  await refresh(); set({ busy: false });
}
export const dismissEnd = () => set({ ended: null });
export const markVisited = (npc: string) => { if (st.data?.active && !st.visited.has(npc)) set({ visited: new Set([...st.visited, npc]) }); };
/** the final `done` event of a chat reply may carry meta.mystery with a new clue */
export function applyMeta(meta: J | undefined, npc: string) {
  markVisited(npc);
  const m = meta?.mystery;
  if (!m?.clue_found || !st.data) return;
  const cf = m.clue_found as Clue & { n_found: number; n_clues: number };
  const clues = (m.clues_found as Clue[] | undefined) ?? [...(st.data.clues_found ?? []).filter((c) => c.id !== cf.id), cf];
  set({ data: { ...st.data, clues_found: clues, n_found: cf.n_found, n_clues: cf.n_clues }, toast: `Clue found! ${cf.name ?? ""}`.trim() });
  setTimeout(() => set({ toast: null }), 6000);
}
/** people worth asking: the six keepers of the active case, minus the ones already found or visited */
export function worthIds(s: State): Set<string> {
  const d = s.data;
  if (!d?.active) return new Set();
  const found = new Set((d.clues_found ?? []).map((c) => c.npc));
  return new Set((d.visit ?? []).map((v) => v.npc).filter((id) => !found.has(id) && !s.visited.has(id)));
}

/** show one person on the maps and in the radar */
export const setGuide = (npc: string | null) => set({ guide: st.guide === npc ? null : npc });
/** pretty name for a case id when the API gives no title */
export const caseTitle = (id: string, cases?: { id: string; title: string }[]) => cases?.find((c) => c.id === id)?.title ?? id.replace(/[_-]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
/** short questions that suit the active case, for the chat chips */
export const askChips = (title?: string): string[] => [title ? `Do you know anything about "${title}"?` : "Have you noticed anything unusual?", "What did you see or hear?", "Who do you think is involved?"];
