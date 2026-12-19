/**
 * Procedural sound (WebAudio, no sample files): UI clicks, footsteps per surface, ambient sea / gulls / tropical birds / palm wind,
 * key chime, boat engine. Starts on the first user gesture; mute + volume persist in localStorage. See ui/public/assets/audio/CREDITS.md.
 */
import { useSyncExternalStore } from "react";
import { EV, on } from "./bus";

interface Snd { muted: boolean; vol: number; music: boolean }
const KEY = "escape.sound";
let cur: Snd = { muted: false, vol: 0.6, music: true };
try { cur = { ...cur, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* storage blocked */ }
const subs = new Set<() => void>();
export const getSound = () => cur;
export function setSound(p: Partial<Snd>) {
  cur = { ...cur, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignore */ }
  applyMaster(); syncMusic(); subs.forEach((f) => f());
}
export const useSound = (): Snd => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);

let ctx: AudioContext | null = null;
let master: GainNode | null = null, sfx: GainNode | null = null, amb: GainNode | null = null, mus: GainNode | null = null;
let noise: AudioBuffer | null = null;
let engine: { g: GainNode; stop: () => void } | null = null;
let ambOn = false;
const applyMaster = () => { if (master && ctx) master.gain.setTargetAtTime(cur.muted ? 0 : cur.vol * cur.vol, ctx.currentTime, 0.04); };

function init(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try { ctx = new AC(); } catch { return null; }
  master = ctx.createGain(); sfx = ctx.createGain(); amb = ctx.createGain(); mus = ctx.createGain(); mus.gain.value = 0.0001; mus.connect(master);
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
/** menu focus moved (arrow keys): a soft tick */
export const tick = () => { const c = init(); if (c && c.state !== "running") void c.resume(); tone(1150, 0.03, { vol: 0.06, to: 1000 }); };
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

/* ---------- menu music: a slow island guitar + marimba loop (72 bpm, 4 bars, C major 7 / A minor 7 / F major 7 / G6) ----------
 * Notes are scheduled ahead on the audio clock, so the loop is seamless. Plays on the title, onboarding, intro slides and the pause menu only. */
const BPM = 72, BEAT = 60 / BPM, BAR = 4 * BEAT;
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
// chord roots (bass), chord tones for pad/arpeggio per bar
const PROG: { bass: number; tones: number[] }[] = [
  { bass: 36, tones: [60, 64, 67, 71] },   // Cmaj7
  { bass: 33, tones: [57, 60, 64, 67] },   // Am7
  { bass: 41, tones: [57, 60, 65, 69] },   // Fmaj7
  { bass: 31, tones: [55, 59, 62, 64] },   // G6
];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];       // eighth notes across a bar
const MUSIC_GAIN = 0.2;                      // about -14 dB on the music bus; voices are quiet on top of this
let musOn = false, musTimer: number | undefined, musNext = 0, musBar = 0;
function mnote(freq: number, at: number, dur: number, o: { type?: OscillatorType; vol: number; harm?: number; lp?: number; attack?: number }) {
  const c = ctx!, osc = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
  osc.type = o.type ?? "sine"; osc.frequency.value = freq; fl.type = "lowpass"; fl.frequency.value = o.lp ?? 2400;
  const a = o.attack ?? 0.006;
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(o.vol, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(fl); fl.connect(g); g.connect(mus!); osc.start(at); osc.stop(at + dur + 0.05);
  if (o.harm) { const h = c.createOscillator(), hg = c.createGain(); h.type = "sine"; h.frequency.value = freq * o.harm; hg.gain.setValueAtTime(0.0001, at); hg.gain.exponentialRampToValueAtTime(o.vol * 0.35, at + 0.004); hg.gain.exponentialRampToValueAtTime(0.0001, at + dur * 0.25); h.connect(hg); hg.connect(mus!); h.start(at); h.stop(at + dur * 0.3); }
}
function scheduleBar(t0: number, n: number) {
  const ch = PROG[n % PROG.length];
  // pad: two soft triangles per tone, slow swell
  for (const m of ch.tones.slice(0, 3)) { mnote(mtof(m - 12), t0, BAR * 1.05, { type: "triangle", vol: 0.03, lp: 900, attack: 0.9 }); mnote(mtof(m - 12) * 1.004, t0, BAR * 1.05, { type: "triangle", vol: 0.02, lp: 900, attack: 1.1 }); }
  // guitar-like bass pluck on beats 1 and 3
  for (const b of [0, 2]) mnote(mtof(ch.bass + (b ? 7 : 0)), t0 + b * BEAT, BEAT * 1.9, { type: "triangle", vol: 0.09, lp: 700 });
  // marimba arpeggio, eighth notes, soft; every other bar leaves a rest for air
  ARP.forEach((idx, i) => { if (n % 2 === 1 && i % 4 === 3) return; mnote(mtof(ch.tones[idx] + (i === 7 && n % 4 === 3 ? 12 : 0)), t0 + i * BEAT / 2, BEAT * 1.1, { vol: 0.07, harm: 4, lp: 3200 }); });
  // a lazy upbeat strum on bar ends
  if (n % 4 === 3) ch.tones.forEach((m, i) => mnote(mtof(m), t0 + 3.5 * BEAT + i * 0.03, BEAT * 1.2, { type: "triangle", vol: 0.035, lp: 1800 }));
}
function musicTick() {
  if (!ctx || !musOn) return;
  while (musNext < ctx.currentTime + 1.2) { scheduleBar(musNext, musBar++); musNext += BAR; }
}
/** the screen asks for music (title, onboarding, intro, pause menu); the player's Music / Sound switches can still say no */
let musWanted = false;
export function setMusicWanted(w: boolean) { musWanted = w; syncMusic(); }
export function syncMusic() {
  const want = musWanted && cur.music && !cur.muted;
  if (!ctx || !mus) return;                       // the audio context wakes on the first click or key; wake() calls this again
  if (want && ctx.state === "running") {
    if (!musOn) { musOn = true; musNext = ctx.currentTime + 0.15; musBar = 0; musTimer = window.setInterval(musicTick, 250); musicTick(); }
    mus.gain.cancelScheduledValues(ctx.currentTime); mus.gain.setTargetAtTime(MUSIC_GAIN, ctx.currentTime, 1.2);   // fade in
  } else if (musOn) {
    mus.gain.cancelScheduledValues(ctx.currentTime); mus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.6);        // fade out
    const stopAt = window.setTimeout(() => { if (!(musWanted && cur.music && !cur.muted) && musOn) { musOn = false; window.clearInterval(musTimer); } }, 3500);
    void stopAt;
  }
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
  const wake = () => { const c = init(); if (c && c.state !== "running") void c.resume().then(() => { startAmbient(); syncMusic(); }); else if (c) { startAmbient(); syncMusic(); } };
  ["pointerdown", "keydown", "touchstart"].forEach((e) => window.addEventListener(e, wake, { passive: true, capture: true }));   // capture: menu key handlers stop propagation
  window.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("button, .g-btn, .g-chip, .g-tab, [role=radio], [role=tab], summary")) { init(); setTimeout(click, 0); }
  }, true);
  on("game-step", (d) => step(String(d?.surface ?? "sand"), !!d?.run));
  on(EV.finale, engineStart); on(EV.finaleDone, engineStop);
  on("game-arrival", engineStart); on("game-arrival-done", engineStop);
  on("game-boat-engine", (d) => (d?.on === false ? engineStop() : engineStart()));
}

/** notebook page turn: a short paper swish (filtered noise sweep) and a soft thump */
export const flip = () => {
  const c = init(); if (c && c.state !== "running") void c.resume();
  burst(0.16, { type: "bandpass", f: 3200, q: 0.9, vol: 0.13 }); burst(0.1, { type: "highpass", f: 5500, q: 0.5, vol: 0.05, at: 0.07 });
  tone(180, 0.07, { vol: 0.05, to: 120, at: 0.12 });
};
