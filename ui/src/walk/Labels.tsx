import { useRef } from "react";
import type { ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { G } from "../game/bus";
import { playerName } from "../names";

export type LabelKind = "you" | "yousay" | "conv" | "target" | "bubble" | "keeper" | "xray" | "tag" | "place";
export interface LabelSpec { key: string; kind: LabelKind; prio: number; npc?: string; pos?: [number, number, number]; dy?: number; node: ReactNode }

/** shared between React (what labels exist) and the per-frame projector (where they go on screen) */
export const L = {
  specs: new Map<string, LabelSpec>(),
  els: new Map<string, HTMLElement>(),
  npc: new Map<string, { x: number; z: number }>(),
  player: { x: -54, z: 0, yaw: Math.PI / 2 },
};
(window as unknown as { __L?: unknown }).__L = L;   // dev hook for scripts/ui_flow.py (NPC positions)

/** the golden light pillar + bouncing marker over the person who holds the current key */
function beaconSpec(): LabelSpec | null {
  const g = G.game, keys: { status: string; holder?: string }[] = g?.keys ?? [];
  if (G.status !== "playing" && G.status !== "paused") return null;
  const k = keys.find((q) => q.status === "current") ?? keys.find((q) => q.status === "in_progress") ?? keys.find((q) => q.status !== "earned");
  if (!k?.holder || (g?.keys_earned ?? 0) >= 5) return null;
  return { key: "beacon", kind: "target", prio: 99, npc: k.holder, dy: 2.55, node: <div className="g-beacon" aria-hidden="true"><div className="g-beacon-beam" /><div className="g-beacon-pin">▼</div></div> };
}

export function LabelLayer({ labels: given }: { labels: LabelSpec[] }) {
  const bs = beaconSpec();
  const me = playerName();
  const labels = [...given.map((l) => (l.kind === "you" ? { ...l, node: <div className="w3-tag you">{me}</div> } : l)), ...(bs ? [bs] : [])];
  L.specs = new Map(labels.map((l) => [l.key, l]));
  return (
    <div className="w3-lbl-layer" aria-hidden="true">
      {labels.map((l) => (
        <div key={l.key} className={`w3-lbl ${l.kind}`} ref={(el) => { if (el) L.els.set(l.key, el); else L.els.delete(l.key); }}>{l.node}</div>
      ))}
    </div>
  );
}

interface R { x: number; y: number; w: number; h: number }
const hit = (a: R, b: R, pad = 4) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/** Projects every label to the screen each frame and hides the lower-priority one wherever two overlap. */
export function LabelProjector({ root }: { root: React.RefObject<HTMLDivElement | null> }) {
  const st = useRef({ frame: 0, sizes: new Map<string, [number, number]>(), forbid: [] as R[], vis: new Map<string, { x: number; y: number; show: boolean }>() });
  const v = useRef(new THREE.Vector3());
  useFrame((state) => {
    const s = st.current;
    s.frame++;
    const cont = root.current;
    if (!cont) return;
    if (s.frame % 20 === 1) {
      const cr = cont.getBoundingClientRect();
      s.forbid = [];
      cont.querySelectorAll<HTMLElement>(".g-chat, .g-prompt").forEach((e) => { const r = e.getBoundingClientRect(); if (r.width) s.forbid.push({ x: r.x - cr.x, y: r.y - cr.y, w: r.width, h: r.height }); });
      // the game shell's top bar lives outside the walk container: keep labels out from under it too
      document.querySelectorAll<HTMLElement>(".g-hud-l, .g-hud-keys, .g-obj, .g-minimap").forEach((e) => { const r = e.getBoundingClientRect(); if (r.width) s.forbid.push({ x: r.x - cr.x - 8, y: r.y - cr.y, w: r.width + 16, h: r.height + 8 }); });
      s.sizes.clear();
    }
    const W = state.size.width, H = state.size.height;
    const items: { key: string; spec: LabelSpec; sx: number; sy: number; ok: boolean }[] = [];
    for (const [key, spec] of L.specs) {
      let x: number, y: number, z: number;
      if (spec.kind === "you" || spec.kind === "yousay") { x = L.player.x; z = L.player.z; y = spec.dy ?? 2.7; }
      else if (spec.npc) { const q = L.npc.get(spec.npc); if (!q) { items.push({ key, spec, sx: 0, sy: 0, ok: false }); continue; } x = q.x; z = q.z; y = spec.dy ?? 2.5; }
      else if (spec.pos) [x, y, z] = spec.pos; else continue;
      v.current.set(x, y, z).project(state.camera);
      items.push({ key, spec, sx: (v.current.x * 0.5 + 0.5) * W, sy: (-v.current.y * 0.5 + 0.5) * H, ok: v.current.z < 1 && Math.abs(v.current.x) < 1.15 && Math.abs(v.current.y) < 1.15 });
    }
    if (s.frame % 2 === 0 || s.vis.size !== items.length) {
      items.sort((a, b) => b.spec.prio - a.spec.prio);
      const placed: R[] = [];
      s.vis.clear();
      for (const it of items) {
        const el = L.els.get(it.key);
        if (!el) continue;
        let sz = s.sizes.get(it.key);
        if (!sz) { sz = [el.offsetWidth, el.offsetHeight]; s.sizes.set(it.key, sz); }
        const r: R = { x: it.sx - sz[0] / 2, y: it.sy - sz[1] - 2, w: sz[0], h: sz[1] };
        let show = it.ok;
        if (show) {
          for (const f of s.forbid) {
            if (!hit(r, f, 2)) continue;
            if ((it.spec.kind === "bubble" || it.spec.kind === "target" || it.spec.kind === "conv" || it.spec.kind === "yousay") && f.x > W * 0.5) { r.x = Math.min(r.x, f.x - r.w - 10); if (r.x < 6) show = false; }
            else if ((it.spec.kind === "conv" || it.spec.kind === "yousay") && f.x < W * 0.5) { r.x = Math.max(r.x, f.x + f.w + 10); }
            else show = false;
          }
        }
        if (it.spec.kind === "yousay") for (const pr of placed) if (hit(r, pr, 6)) { r.x = pr.x - r.w - 10; if (r.x < 6) r.x = pr.x + pr.w + 10; }
        if ((it.spec.kind === "conv" || it.spec.kind === "yousay") && r.y < 6) r.y = 6;
        if (show && !["target", "you", "conv", "yousay"].includes(it.spec.kind)) for (const p of placed) if (hit(r, p)) { show = false; break; }
        if (show && (it.spec.kind === "target" || it.spec.kind === "you")) { /* always wins */ }
        if (show) placed.push(r);
        s.vis.set(it.key, { x: r.x, y: r.y, show });
      }
    }
    for (const [key, el] of L.els) {
      const vis = s.vis.get(key);
      if (!vis) { el.style.opacity = "0"; continue; }
      el.style.transform = `translate3d(${Math.round(vis.x)}px, ${Math.round(vis.y)}px, 0)`;
      el.style.opacity = vis.show ? "1" : "0";
    }
  });
  return null;
}
