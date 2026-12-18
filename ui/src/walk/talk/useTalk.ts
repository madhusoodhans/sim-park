import { useEffect, useRef, useState } from "react";
import { W, postJSON } from "../../api";
import type { J } from "../../api";
import { G } from "../../game/bus";
import { seedThread } from "../Chat";
import { resolve } from "../world";

/** What the walk view lends the talk hook (read-only, per frame data lives in Walk.tsx). */
export interface TalkEnv {
  player: () => { x: number; z: number };
  npcPos: () => Map<string, { x: number; z: number }>;
  paused: () => boolean;
  chatId: string | null;
  nameOf: (id: string) => string;
  events: J[];
  seenAt: Map<number, number>;
  onApproach: (name: string, line: string) => void;
}
export interface OverLine { key: string; who: string; text: string; ts: number; scene?: boolean }
export interface Spot { x: number; z: number; fx: number; fz: number }
interface Appr { id: string; npc: string; name: string; line: string; stay: number; phase: "coming" | "here" | "leaving"; t0: number; t1: number; spot: Spot | null }

const POLL_MS = 4000, OVER_RANGE = 20, SCENE_RANGE = 26, LINE_GAP = 450;
const lineMs = (t: string) => 2800 + t.length * 55;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Ambient talk (Phase 2 G): overheard NPC lines (shared "say" events) + per-player scenes and approaches from POST /api/player/near.
 * Returns the speech bubbles to show, the "Overheard" list and the walk target of an NPC who comes up to the player.
 */
export function useTalk(env: TalkEnv) {
  const e = useRef(env); e.current = env;
  const [bubble, setBubble] = useState<{ key: string; npc: string; text: string; ms: number } | null>(null);
  const [over, setOver] = useState<OverLine[]>([]);
  const [appr, setAppr] = useState<Appr | null>(null);
  const [apprBubble, setApprBubble] = useState(false);
  const overRef = useRef<OverLine[]>([]);
  const seen = useRef(new Set<string>());
  const queue = useRef<{ npc: string; text: string; name: string }[]>([]);
  const playing = useRef(false);
  const apprRef = useRef<Appr | null>(null);
  const setA = (a: Appr | null) => { apprRef.current = a; setAppr(a); };

  const push = (l: OverLine) => { overRef.current = [...overRef.current.filter((x) => x.key !== l.key), l].sort((a, b) => a.ts - b.ts).slice(-6); setOver(overRef.current); };

  // ---- play a scene: one line at a time as a bubble above the speaker
  const playNext = useRef<() => void>(() => {});
  playNext.current = () => {
    const ln = queue.current.shift();
    if (!ln) { playing.current = false; setBubble(null); return; }
    const pos = e.current.npcPos(), pl = e.current.player();
    const p = pos.get(ln.npc);
    if (!p || dist(p, pl) > SCENE_RANGE) { queue.current = []; playing.current = false; setBubble(null); return; }   // the player walked away: the scene ends
    const ms = lineMs(ln.text);
    setBubble({ key: `${Date.now()}`, npc: ln.npc, text: ln.text, ms });
    push({ key: `scene-${Date.now()}-${ln.npc}`, who: ln.name, text: ln.text, ts: Date.now() / 1000, scene: true });
    setTimeout(() => { setBubble(null); setTimeout(() => playNext.current(), LINE_GAP); }, ms);
  };
  const startScene = (lines: { npc: string; name: string; text: string }[]) => {
    const pos = e.current.npcPos(), pl = e.current.player();
    const here = new Set(lines.map((l) => l.npc).filter((id) => { const p = pos.get(id); return p && dist(p, pl) <= SCENE_RANGE; }));
    if (here.size < 2) return;
    queue.current = lines.filter((l) => here.has(l.npc));
    if (!playing.current) { playing.current = true; playNext.current(); }
  };

  // ---- poll the engine (cheap unless a scene or an approach is due; the server rate limits)
  useEffect(() => {
    let stop = false, busy = false;
    const tick = async () => {
      if (stop || busy || document.hidden || G.status !== "playing" || e.current.paused() || e.current.chatId || apprRef.current) return;
      const pl = e.current.player(), npcs: { id: string; d: number }[] = [];
      for (const [id, p] of e.current.npcPos()) { const d = dist(p, pl); if (d < 50) npcs.push({ id, d: Math.round(d * 10) / 10 }); }
      busy = true;
      try {
        const r = await postJSON<J>(`${W}/api/player/near`, { npcs });
        if (stop) return;
        if (r.scene?.lines?.length) startScene(r.scene.lines);
        if (r.approach?.npc && !e.current.chatId) {
          const a = r.approach as J;
          setA({ id: a.id, npc: a.npc, name: a.name, line: a.line, stay: (a.stay_s ?? 20) * 1000, phase: "coming", t0: Date.now(), t1: 0, spot: null });
        }
      } catch { /* engine busy: next poll */ } finally { busy = false; }
    };
    const t = setInterval(tick, POLL_MS);
    const first = setTimeout(tick, 2500);
    return () => { stop = true; clearInterval(t); clearTimeout(first); };
  }, []);

  // ---- 2 Hz: approach state machine + overheard list from shared say events
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now(), cur = e.current, pos = cur.npcPos(), pl = cur.player();
      // overheard: NPC to NPC "say" events, kept when the speaker was within range the moment we saw it
      for (let i = cur.events.length - 1, n = 0; i >= 0 && n < 60; i--, n++) {
        const ev = cur.events[i];
        if (ev.kind !== "say" || !ev.target || ev.target === "player" || seen.current.has(String(ev.id))) continue;
        seen.current.add(String(ev.id));
        const sa = cur.seenAt.get(ev.id), p = pos.get(ev.npc);
        if (!sa || now - sa > 30000 || !p || dist(p, pl) > OVER_RANGE) continue;
        push({ key: `ev-${ev.id}`, who: cur.nameOf(ev.npc), text: String(ev.text ?? ""), ts: sa / 1000 });
      }
      const a = apprRef.current;
      if (!a) return;
      const p = pos.get(a.npc);
      if (!p) { setA(null); return; }
      const d = dist(p, pl);
      if (a.phase === "coming") {
        // stand about 2.4 m from the player, on the side the NPC comes from; follow if the player moves on
        if (!a.spot || dist({ x: a.spot.fx, z: a.spot.fz }, pl) > 3.5) {
          const dx = p.x - pl.x, dz = p.z - pl.z, l = Math.hypot(dx, dz) || 1;
          const s = resolve(pl.x, pl.z, pl.x + (dx / l) * 2.4, pl.z + (dz / l) * 2.4);   // not inside a building
          setA({ ...a, spot: { x: s.x, z: s.z, fx: pl.x, fz: pl.z } });
        } else if (d < 4.6) {
          setA({ ...a, phase: "here", t1: now });
          seedThread(a.npc, a.line);
          setApprBubble(true);
          push({ key: `appr-${a.id}`, who: a.name, text: a.line, ts: now / 1000, scene: true });
          cur.onApproach(a.name, a.line);
          setTimeout(() => setApprBubble(false), 14000);
        } else if (now - a.t0 > 60000) setA(null);
      } else if (a.phase === "here") {
        if (cur.chatId === a.npc) { if (now - a.t1 > 1000) setA({ ...a, t1: now }); }
        else if (now - a.t1 > a.stay) { setA({ ...a, phase: "leaving", t1: now, spot: null }); setApprBubble(false); }
      } else if (now - a.t1 > 9000) setA(null);
    }, 500);
    return () => clearInterval(t);
  }, []);

  const bubbles = new Map<string, { text: string; key: string; ms: number }>();
  if (bubble) bubbles.set(bubble.npc, { text: bubble.text, key: bubble.key, ms: bubble.ms });
  if (appr && appr.phase === "here" && apprBubble && e.current.chatId !== appr.npc) bubbles.set(appr.npc, { text: appr.line, key: appr.id, ms: 14000 });
  // the NPC keeps its spot while it waits for an answer too ("here"); only "leaving" sends it home
  const spot: (Spot & { id: string }) | null = appr && (appr.phase === "coming" || appr.phase === "here") && appr.spot ? { id: appr.npc, ...appr.spot } : null;
  const sig = Array.from(bubbles.entries()).map(([k, b]) => k + b.key).join("|");
  return { bubbles, sig, over, spot, approaching: appr && appr.phase !== "leaving" ? appr.npc : null };
}
