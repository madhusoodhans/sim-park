/**
 * Procedural sound (WebAudio, no sample files): UI clicks, footsteps per surface, ambient sea / gulls / tropical birds / palm wind,
 * key chime, boat engine. Starts on the first user gesture; mute + volume persist in localStorage. See ui/public/assets/audio/CREDITS.md.
 */
import { useSyncExternalStore } from "react";
import { EV, on } from "./bus";

interface Snd { muted: boolean; vol: number }
const KEY = "escape.sound";
let cur: Snd = { muted: false, vol: 0.6 };
try { cur = { ...cur, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* storage blocked */ }
const subs = new Set<() => void>();
export const getSound = () => cur;
export function setSound(p: Partial<Snd>) {
  cur = { ...cur, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignore */ }
  applyMaster(); subs.forEach((f) => f());
}
export const useSound = (): Snd => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);

let ctx: AudioContext | null = null;
let master: GainNode | null = null, sfx: GainNode | null = null, amb: GainNode | null = null;
let noise: AudioBuffer | null = null;
let engine: { g: GainNode; stop: () => void } | null = null;
let ambOn = false;
const applyMaster = () => { if (master && ctx) master.gain.setTargetAtTime(cur.muted ? 0 : cur.vol * cur.vol, ctx.currentTime, 0.04); };

function init(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try { ctx = new AC(); } catch { return null; }
  master = ctx.createGain(); sfx = ctx.createGain(); amb = ctx.createGain();
  sfx.gain.value = 0.5; amb.gain.value = 0.5;
  sfx.connect(master); amb.connect(master); master.connect(ctx.destination);
  const n = ctx.sampleRate * 2; noise = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  applyMaster();
  return ctx;
}
const live = (): AudioContext | null => (ctx && ctx.state === "running" && !cur.muted ? ctx : null);

function tone(freq: number, dur: number, o: { type?: OscillatorType; vol?: number; to?: number; at?: number; bus?: GainNode } = {}) {
  const c = live(); if (!c) return;
  const t = c.currentTime + (o.at ?? 0), osc = c.createOscillator(), g = c.createGain();
  osc.type = o.type ?? "sine"; osc.frequency.setValueAtTime(freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol ?? 0.2, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(o.bus ?? sfx!); osc.start(t); osc.stop(t + dur + 0.05);
}
function burst(dur: number, o: { type: BiquadFilterType; f: number; q?: number; vol: number; at?: number; bus?: GainNode }) {
  const c = live(); if (!c || !noise) return;
  const t = c.currentTime + (o.at ?? 0), src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
  src.buffer = noise; fl.type = o.type; fl.frequency.value = o.f; fl.Q.value = o.q ?? 0.7;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(fl); fl.connect(g); g.connect(o.bus ?? sfx!); src.start(t, Math.random() * 1.5, dur + 0.05);
}

export const click = () => tone(1500, 0.045, { vol: 0.09, to: 900 });
export const confirm = () => { tone(660, 0.08, { vol: 0.12 }); tone(990, 0.12, { vol: 0.12, at: 0.07 }); };
export const back = () => tone(700, 0.07, { vol: 0.09, to: 450 });
export const warn = () => { tone(520, 0.35, { vol: 0.14, type: "triangle" }); tone(390, 0.5, { vol: 0.14, type: "triangle", at: 0.28 }); };
export const chime = () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.7, { vol: 0.16, type: "triangle", at: i * 0.11 }));
export function step(surface: string, run: boolean) {
  const v = run ? 1.5 : 1;
  switch (surface) {
    case "wood": case "boards": case "jetty": tone(150, 0.09, { vol: 0.18 * v, to: 90 }); burst(0.06, { type: "bandpass", f: 700, q: 1.2, vol: 0.12 * v }); break;
    case "stone": case "road": case "tile": case "concrete": burst(0.04, { type: "highpass", f: 1800, vol: 0.13 * v }); tone(260, 0.04, { vol: 0.05 * v }); break;
    case "grass": burst(0.11, { type: "lowpass", f: 2400, vol: 0.11 * v }); break;
    default: burst(0.1, { type: "lowpass", f: 1000, vol: 0.14 * v }); // sand
  }
}

/* ---------- ambient: waves + palm wind loops, gulls and birds at random ---------- */
function loop(f: number, type: BiquadFilterType, vol: number, lfoHz: number, lfoDepth: number) {
  const c = ctx!, src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), ld = c.createGain();
  src.buffer = noise; src.loop = true; fl.type = type; fl.frequency.value = f; g.gain.value = vol;
  lfo.frequency.value = lfoHz; ld.gain.value = lfoDepth; lfo.connect(ld); ld.connect(g.gain);
  src.connect(fl); fl.connect(g); g.connect(amb!); src.start(); lfo.start();
}
function gull() {
  const f = 1500 + Math.random() * 500, n = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < n; i++) { tone(f, 0.28, { vol: 0.05, to: f * 0.62, at: i * 0.34, type: "sawtooth", bus: amb! }); tone(f * 1.5, 0.28, { vol: 0.02, to: f * 0.9, at: i * 0.34, bus: amb! }); }
}
function bird() {
  const f = 2400 + Math.random() * 1400, n = 3 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) tone(f * (1 + (i % 2) * 0.18), 0.07, { vol: 0.035, to: f * 1.3, at: i * 0.1, bus: amb! });
}
function ambientTick() {
  if (!ambOn) return;
  if (live()) { if (Math.random() < 0.4) gull(); else bird(); }
  window.setTimeout(ambientTick, 6000 + Math.random() * 12000);
}
export function startAmbient() {
  if (ambOn || !init()) return;
  ambOn = true;
  loop(420, "lowpass", 0.22, 0.11, 0.14); loop(900, "lowpass", 0.08, 0.17, 0.06);   // waves in two layers
  loop(1100, "bandpass", 0.018, 0.07, 0.012);                                         // wind in the palms
  window.setTimeout(ambientTick, 3500);
}

/* ---------- boat engine ---------- */
export function engineStart() {
  if (!live() || engine) return;
  const c = ctx!, o = c.createOscillator(), o2 = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), ld = c.createGain();
  o.type = "sawtooth"; o.frequency.value = 48; o2.type = "square"; o2.frequency.value = 24;
  fl.type = "lowpass"; fl.frequency.value = 320; g.gain.value = 0.0001;
  lfo.frequency.value = 11; ld.gain.value = 0.03; lfo.connect(ld); ld.connect(g.gain);
  o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(sfx!);
  g.gain.setTargetAtTime(0.1, c.currentTime, 0.6);
  [o, o2, lfo].forEach((x) => x.start());
  engine = { g, stop: () => { g.gain.setTargetAtTime(0.0001, c.currentTime, 0.5); window.setTimeout(() => { [o, o2, lfo].forEach((x) => { try { x.stop(); } catch { /* ignore */ } }); }, 2500); } };
}
export function engineStop() { engine?.stop(); engine = null; }

/** wire it all up once: first gesture starts audio; clicks on buttons click; walk emits game-step; finale and arrival run the engine */
let installed = false;
export function installAudio() {
  if (installed) return; installed = true;
  const wake = () => { const c = init(); if (c && c.state !== "running") void c.resume().then(() => { startAmbient(); }); else if (c) startAmbient(); };
  ["pointerdown", "keydown", "touchstart"].forEach((e) => window.addEventListener(e, wake, { passive: true }));
  window.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("button, .g-btn, .g-chip, .g-tab, [role=radio], [role=tab], summary")) { init(); setTimeout(click, 0); }
  }, true);
  on("game-step", (d) => step(String(d?.surface ?? "sand"), !!d?.run));
  on(EV.finale, engineStart); on(EV.finaleDone, engineStop);
  on("game-arrival", engineStart); on("game-arrival-done", engineStop);
  on("game-boat-engine", (d) => (d?.on === false ? engineStop() : engineStart()));
}
