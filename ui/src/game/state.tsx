/** Game shell state: polls GET /w/api/game, interpolates the loop clock, owns menus and toasts. Contract: notes/phase1-contract.md */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { getJSON, postJSON } from "../api";
import type { J } from "../api";
import { EV, G, emit, on } from "./bus";
import * as snd from "./audio";
import { setPlayerName } from "../names";
import { respawn } from "./island";
import { earnedCount } from "./keys";
import type { GameStatus } from "./bus";

export type Menu = null | "pause" | "settings" | "howto";
export type Overlay = null | "map" | "clues" | "notebook";
export type Access = "checking" | "need" | "ok";
export interface Toast { id: number; text: string; tone: "good" | "bad" | "info"; title?: string }
/** the big "key earned" moment */
export interface Moment { id: number; n: number; name: string; total: number; next?: number }
export type FinalePhase = "none" | "running" | "done";

export const FALLBACK_CONTENT: J = {
  title: "Questopia", tagline: "One day. Five keys. No way out.", intro: [],
  controls: [["Arrow keys or WASD", "walk"], ["Space", "talk"], ["M", "map"], ["Esc", "pause menu"], ["Enter", "send your message"]],
  difficulties: [{ id: "easy", name: "Easy", available: true }, { id: "medium", name: "Medium", available: false }, { id: "hard", name: "Hard", available: false }],
};

interface Ctx {
  game: J | null;
  /** engine has no game API yet (404) or is unreachable */
  starting: boolean;
  content: J;
  status: GameStatus;
  menu: Menu;
  setMenu: (m: Menu) => void;
  hood: string | null;
  openHood: (tab?: string) => void;
  closeHood: () => void;
  toasts: Toast[];
  toast: (text: string, tone?: Toast["tone"], title?: string) => void;
  moment: Moment | null;
  dismissMoment: () => void;
  finale: FinalePhase;
  dismissToast: (id: number) => void;
  act: (path: string, body?: J) => Promise<J | null>;
  openPause: () => void;
  closePause: () => void;
  clock: () => { hour: number; text: string; remaining: number; elapsed: number };
  tick: number;
  busy: boolean;
  /** onboarding gate: "need" = the server wants a name, email and access key */
  access: Access; accessInfo: { reason?: string };
  recheck: () => void;
  /** the player's name ("You" until the server knows it) */
  name: string;
  overlay: Overlay; setOverlay: (o: Overlay) => void;
  /** your notebook (N): pauses the clock like the pause menu */
  openNotebook: () => void; closeNotebook: () => void;
  clueCard: string | null; openClue: (id: string | null) => void;
  seenClues: string[];
  /** true from game-arrival until game-arrival-done: the HUD stays hidden */
  arriving: boolean;
  /** "The sun sets..." card after loop_reset */
  resetCard: { keys: number } | null;
  dismissReset: () => void;
  /** day_warning (16:00) has fired */
  warned: boolean;
  /** guided first key */
  guide: { on: boolean; start: () => void; skip: () => void; step: number; setStep: (n: number) => void };
}
const C = createContext<Ctx>(null as unknown as Ctx);
export const useGame = () => useContext(C);

const playerNameFallback = () => { try { return localStorage.getItem("escape.name") || "You"; } catch { return "You"; } };
/** the server's own sentence when postJSON carries one; not a bare status code or a network error */
const said = (e: unknown, fallback: string) => (e instanceof Error && e.name === "Error" && !/^\d*$/.test(e.message) ? e.message : fallback);
const hhmm = (hour: number) => {
  const m = Math.floor(((hour % 24) + 24) % 24 * 60 + 1e-6);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function GameProvider({ children }: { children: ReactNode }) {
  const [game, setGame] = useState<J | null>(null);
  const [starting, setStarting] = useState(true);
  const [content, setContent] = useState<J>(FALLBACK_CONTENT);
  const [menu, setMenuS] = useState<Menu>(null);
  const [hood, setHood] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [moment, setMoment] = useState<Moment | null>(null);
  const [finale, setFinale] = useState<FinalePhase>("none");
  const [access, setAccess] = useState<Access>("checking");
  const [accessInfo, setAccessInfo] = useState<{ reason?: string }>({});
  const [overlay, setOverlayS] = useState<Overlay>(null);
  const [clueCard, setClueCard] = useState<string | null>(null);
  const [arriving, setArriving] = useState(false);
  const [resetCard, setResetCard] = useState<{ keys: number } | null>(null);
  const nameFetched = useRef(false);
  const [warned, setWarned] = useState(false);
  const [tutOn, setTutOn] = useState(false);
  const [tutStep, setTutStepS] = useState(0);
  const warnedRef = useRef(false);
  const seenKey = ((game?.clues_seen ?? []) as string[]).join("|");
  const seenClues = useMemo(() => (seenKey ? seenKey.split("|") : []), [seenKey]);   // ids the server has marked found
  const overlayRef = useRef<Overlay>(null);
  const tutDone = useRef<boolean>(localStorage.getItem("escape.tutorial") === "done");
  const tutForced = useRef(false);
  const finaleT = useRef<number | undefined>(undefined);
  const at = useRef(0);               // performance.now() when `game` was received
  const gameRef = useRef<J | null>(null);
  const seen = useRef<Set<number> | null>(null);
  const toastId = useRef(1);
  const first = useRef(true);
  const menuRef = useRef<Menu>(null);
  const kick = useRef<() => void>(() => {});
  const openClueRef = useRef<(id: string | null) => void>(() => {});
  const arriveT = useRef<number | undefined>(undefined);
  const resetT = useRef<number | undefined>(undefined);
  const doReset = useCallback((keys = 0) => {
    warnedRef.current = false; setWarned(false); setResetCard({ keys });
    window.clearTimeout(resetT.current);
    emit("game-forget");   // the island forgets every conversation: Chat clears its logs
    respawn();
  }, []);
  menuRef.current = menu; overlayRef.current = overlay;

  const toast = useCallback((text: string, tone: Toast["tone"] = "info", title?: string) => {
    const id = toastId.current++;
    setToasts((t) => [...t.slice(-3), { id, text, tone, title }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 9000);
  }, []);
  const dismissReset = useCallback(() => setResetCard(null), []);
  const dismissMoment = useCallback(() => setMoment(null), []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const apply = useCallback((g: J) => {
    if (!g || typeof g !== "object" || !g.status) return;
    const prev = gameRef.current;
    gameRef.current = g; at.current = performance.now();
    setGame(g); setStarting(false); setAccess("ok");
    if (g.name) setPlayerName(String(g.name));
    else if (!nameFetched.current) { nameFetched.current = true; void fetch("/w/api/access/me").then((r) => r.json()).then((j) => { if (j?.name) setPlayerName(String(j.name)); }).catch(() => undefined); }
    // an elapsed time that jumps back while playing is a day reset even if the event was missed
    const jumped = !!prev && prev.status === "playing" && g.status === "playing" && (prev.elapsed_s ?? 0) > 30 && (g.elapsed_s ?? 0) < (prev.elapsed_s ?? 0) - 20;
    // toasts for events not seen yet (the first read only records what exists)
    const evs: J[] = Array.isArray(g.events) ? g.events : [];
    const maxId = evs.reduce((m, e) => Math.max(m, e.id ?? 0), 0);
    if (seen.current && maxId < Math.max(0, ...seen.current)) seen.current = new Set(evs.map((e) => e.id));   // ids restarted (new game)
    if (!seen.current) seen.current = new Set(evs.map((e) => e.id));
    else for (const e of evs) {
      if (seen.current.has(e.id)) continue;
      seen.current.add(e.id);
      if (e.kind === "key_earned") {
        const n = earnedCount(g);
        const had = (x: J) => ((prev?.keys as J[] | undefined) ?? []).some((y) => y.id === x.id && y.status === "earned");
        const k = (g.keys as J[] | undefined)?.find((x) => x.status === "earned" && !had(x));
        setMoment({ id: e.id, n: Math.max(1, n), name: k?.name ?? "A key", total: 5 });
        if (e.text) toast(e.text, "good", `Key ${Math.max(1, n)} of 5`);
        snd.chime();
      } else if (e.kind === "key_started") { if (e.text) toast(e.text, "info", "New lead"); }
      else if (e.kind === "day_warning") { warnedRef.current = true; setWarned(true); snd.warn(); toast(e.text || "The sun is getting low. At sunset everyone forgets your conversations.", "bad", "Sunset soon"); }
      else if (e.kind === "loop_reset") doReset(earnedCount(prev));
      else if (e.kind === "clue_seen") { /* the card already opened locally */ }
      else if (e.kind === "won") { /* the finale and the win screen say it */ }
      else if (e.text) toast(e.text, "info");
    }
    if (jumped && !evs.some((e) => e.kind === "loop_reset" && !seen.current?.has(e.id))) doReset(earnedCount(prev));
    if (prev && prev.status === "intro" && g.status === "playing") { setArriving(true); emit("game-arrival"); window.clearTimeout(arriveT.current); arriveT.current = window.setTimeout(() => setArriving(false), 16000); }
    if (g.status === "won" && prev && prev.status !== "won") {   // won in this session: play the finale first, then the win screen
      setFinale("running"); emit(EV.finale);
      window.clearTimeout(finaleT.current); finaleT.current = window.setTimeout(() => setFinale("done"), 45000);   // fallback only: the finale itself emits finaleDone (slow GPUs take longer than its 16.5 s)
    } else if (g.status !== "won") { setFinale("none"); window.clearTimeout(finaleT.current); }
    if (first.current) { first.current = false; if (g.status === "paused") setMenuS("pause"); }
    else if (g.status === "paused" && prev?.status === "playing" && menuRef.current === null && overlayRef.current !== "notebook") setMenuS("pause");   // the server paused it (idle): show the menu
    if (g.status !== "paused" && g.status !== "playing" && menuRef.current === "pause") setMenuS(null);
    if (!prev || prev.status !== g.status || prev.keys_earned !== g.keys_earned || JSON.stringify((prev.keys ?? []).map((k: J) => k.status)) !== JSON.stringify((g.keys ?? []).map((k: J) => k.status)) || prev.resets !== g.resets || prev.objective !== g.objective) emit(EV.state);
  }, [toast]);

  // polling: one request at a time. A refresh during a poll is remembered and runs right after it (it must not start a second timer chain).
  useEffect(() => {
    let stop = false, timer: number | undefined, running = false, again = false;
    const loop = async () => {
      if (running) { again = true; return; }
      running = true; window.clearTimeout(timer);
      try {
        const r = await fetch("/w/api/game", { cache: "no-store", signal: AbortSignal.timeout(15000) });   // a hung request must not stop the polling
        if (r.status === 401 || r.status === 403) {
          let b: J = {}; try { b = await r.json(); } catch { /* ignore */ }
          setAccessInfo({ reason: b.reason }); setAccess("need"); setStarting(false);
        } else if (r.ok) apply(await r.json());
        else if (!gameRef.current) setStarting(true);
      } catch { if (!gameRef.current) setStarting(true); }
      running = false;
      if (stop) return;
      if (again) { again = false; void loop(); return; }
      timer = window.setTimeout(loop, gameRef.current?.status === "playing" ? 1000 : gameRef.current ? 5000 : 3000);
    };
    kick.current = () => void loop();
    void loop();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [apply]);

  useEffect(() => {
    let stop = false;
    const go = async () => { try { const c = await getJSON("/w/api/game/content"); if (!stop && c) setContent({ ...FALLBACK_CONTENT, ...c }); } catch { if (!stop) window.setTimeout(go, 4000); } };
    void go();
    return () => { stop = true; };
  }, []);

  const act = useCallback(async (path: string, body: J = {}) => {
    setBusy(true);
    try {
      const r = await postJSON(`/w/api/game/${path}`, body);
      if (r?.ok === false) { if (r.game) apply(r.game); if (r.message || (!r.game && r.error)) toast(String(r.message || r.error), "bad"); return r; }
      apply(r); return r;
    } catch (e) { toast(said(e, "The game server did not answer. Try again."), "bad"); return null; }
    finally { setBusy(false); }
  }, [apply, toast]);

  const status: GameStatus = game?.status ?? "title";

  const openClue = useCallback((id: string | null) => {
    setClueCard(id);
    if (!id || (gameRef.current?.clues_all as J[] | undefined)?.some((c) => c.id === id && c.found)) return;
    // the clue's text arrives only now: the server marks it found and answers with the new game view (no model call)
    void postJSON("/w/api/game/clue", { id }).then((r) => { if (r?.ok) apply(r.game); }).catch((e) => toast(said(e, "Could not read that. Try again."), "bad"));
  }, [apply, toast]);
  openClueRef.current = openClue;
  const setOverlay = useCallback((o: Overlay) => {
    if (o && gameRef.current?.status !== "playing" && gameRef.current?.status !== "paused") return;
    setOverlayS(o);
  }, []);

  const openNotebook = useCallback(() => {
    const s = gameRef.current?.status;
    if (s !== "playing" && s !== "paused") return;
    setOverlayS("notebook");
    if (s === "playing") void act("pause");
  }, [act]);
  const closeNotebook = useCallback(() => {
    setOverlayS(null);
    if (gameRef.current?.status === "paused" && menuRef.current === null) void act("resume");
  }, [act]);

  // guided first key: on for a first-time player (server says tutorial not done) until Key 1 is earned, or on request ("Show me how")
  const g0 = game as J | null;
  const tutServerDone = g0?.tutorial ? !!g0.tutorial.done : tutDone.current;
  useEffect(() => {
    if (!g0 || status !== "playing") return;
    if (!tutForced.current && !tutOn && !tutServerDone && !arriving && earnedCount(g0) === 0) { setTutOn(true); setTutStepS(Math.max(0, Math.min(5, g0.tutorial?.step ?? 0))); }
  }, [g0, status, tutOn, tutServerDone, arriving]);
  const guide = useMemo(() => ({
    on: tutOn && !arriving,
    start: () => { tutForced.current = true; setTutStepS(0); setTutOn(true); },
    skip: () => { tutForced.current = false; setTutOn(false); tutDone.current = true; try { localStorage.setItem("escape.tutorial", "done"); } catch { /* ignore */ } void postJSON("/w/api/game/tutorial", { done: true }).catch(() => undefined); },
    step: tutStep,
    setStep: (n: number) => { setTutStepS(n); void postJSON("/w/api/game/tutorial", { step: n }).catch(() => undefined); },
  }), [tutOn, tutStep, arriving]);

  // N opens the notebook (closing is handled inside the notebook itself)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.code !== "KeyN" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (gameRef.current?.status === "playing" && menuRef.current === null && overlayRef.current === null && !document.querySelector(".g-chat") && !document.documentElement.dataset.inspect && !document.querySelector(".g-moment, .g-reset")) { e.preventDefault(); openNotebook(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [openNotebook]);

  // M opens and closes the big map
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.code !== "KeyM" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const s = gameRef.current?.status;
      if (overlayRef.current === "map") { e.preventDefault(); setOverlayS(null); }
      else if (s === "playing" && menuRef.current === null && !document.querySelector(".g-chat")) { e.preventDefault(); setOverlayS("map"); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // pause flow
  const openPause = useCallback(() => {
    if (gameRef.current?.status !== "playing") return;
    setMenuS("pause"); void act("pause");
  }, [act]);
  const closePause = useCallback(() => {
    setMenuS(null);
    if (gameRef.current?.status === "paused") void act("resume");
  }, [act]);

  // bus: G and game-pause
  const overlayUp = status !== "playing" || menu !== null || hood !== null || overlay !== null || clueCard !== null || arriving || moment !== null || resetCard !== null;
  useEffect(() => {
    G.status = status; G.game = game; G.paused = overlayUp; G.clueSeen = new Set(seenClues);
    G.hour = game && (status === "playing" || status === "paused") ? (game.clock?.hour ?? null) : status === "title" || status === "intro" ? 8.5 : status === "won" ? 18.3 : null;   // won: late sun over the sea for the boat finale   // title and cold open: a bright morning
    document.documentElement.dataset.gstatus = status;
    emit(EV.state);
  }, [status, game, overlayUp, seenClues]);
  useEffect(() => { if (status !== "playing" && status !== "paused") { setOverlayS(null); setClueCard(null); } }, [status]);
  useEffect(() => { emit(EV.pause, { paused: overlayUp }); }, [overlayUp]);

  // clock interpolation (client side between polls)
  const clock = useCallback(() => {
    const g = gameRef.current;
    if (!g) return { hour: 6, text: "06:00", remaining: 0, elapsed: 0 };
    const len = g.loop_seconds || 300;
    const dt = g.status === "playing" ? (performance.now() - at.current) / 1000 : 0;
    const elapsed = Math.min(len, (g.elapsed_s ?? 0) + dt);
    const hour = 6 + 12 * (elapsed / len);
    return { hour, text: hhmm(hour), remaining: Math.max(0, len - elapsed), elapsed };
  }, []);
  useEffect(() => {
    if (status !== "playing") { setTick((t) => t + 1); return; }
    const id = window.setInterval(() => {
      const c = clock(); G.hour = c.hour; setTick((t) => t + 1);
      if (c.hour >= 16 && c.hour < 18 && !warnedRef.current) { warnedRef.current = true; setWarned(true); snd.warn(); toast("The sun is getting low. At sunset everyone forgets your conversations.", "bad", "Sunset soon"); }   // the server event does the same; whichever comes first
      else if (c.hour < 15.9 && warnedRef.current) { warnedRef.current = false; setWarned(false); }
    }, 250);
    return () => window.clearInterval(id);
  }, [status, clock, toast]);

  // events from the walk view
  useEffect(() => {
    const offs = [
      on(EV.toast, (d) => d?.text && toast(String(d.text), d.tone ?? "info")),
      on(EV.refresh, () => kick.current()),
      on("game-arrival-done", () => { window.clearTimeout(arriveT.current); setArriving(false); }),
      on("game-clue", (d) => { if (d?.id && gameRef.current?.status === "playing") openClueRef.current(String(d.id)); }),
      on(EV.edge, () => toast("The sea brings you back to the jetty.", "info")),
      on(EV.finaleDone, () => { window.clearTimeout(finaleT.current); setFinale((f) => (f === "running" ? "done" : f)); }),
      on(EV.projector, async () => {
        if (gameRef.current?.status !== "playing") return;
        try {
          const r = await postJSON("/w/api/game/boat", {});
          if (r?.ok === false) {
            if (r.game) apply(r.game);
            toast(r.text || r.error || "The boat needs all five keys.", "bad", "Not yet");
          } else apply(r);
        } catch { toast("The boat did not respond. Try again.", "bad"); }
      }),
    ];
    return () => offs.forEach((f) => f());
  }, [apply, toast]);

  // deep links open Under the hood on that tab
  useEffect(() => {
    const q = new URLSearchParams(location.search).get("view") || location.hash.slice(1);
    if (q && q !== "walk") setHood(q);
    const h = () => { const v = location.hash.slice(1); if (v && v !== "walk") setHood(v); };
    const g = (e: Event) => setHood((e as CustomEvent<string>).detail);
    window.addEventListener("hashchange", h); window.addEventListener("go-tab", g);
    return () => { window.removeEventListener("hashchange", h); window.removeEventListener("go-tab", g); };
  }, []);

  // leaving the tab or window pauses the game (the loop clock only runs while the player is in it); the pause menu is waiting on return
  useEffect(() => {
    const away = () => { if (gameRef.current?.status === "playing") openPause(); };
    const vis = () => { if (document.hidden) away(); };
    document.addEventListener("visibilitychange", vis); window.addEventListener("blur", away); window.addEventListener("pagehide", away);
    return () => { document.removeEventListener("visibilitychange", vis); window.removeEventListener("blur", away); window.removeEventListener("pagehide", away); };
  }, [openPause]);

  // away from the keyboard: 3 minutes with no key, mouse or touch input pauses the game, so a forgotten window does not roll days
  useEffect(() => {
    let last = Date.now();
    const poke = () => { last = Date.now(); };
    const evs = ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, poke, { passive: true }));
    const t = window.setInterval(() => { if (Date.now() - last > 180000 && gameRef.current?.status === "playing") { poke(); openPause(); } }, 5000);
    return () => { evs.forEach((e) => window.removeEventListener(e, poke)); window.clearInterval(t); };
  }, [openPause]);

  // Esc: toggles the pause menu unless a text field is focused
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (hood) { setHood(null); return; }
      if (menuRef.current === "settings" || menuRef.current === "howto") { setMenuS(gameRef.current?.status === "paused" ? "pause" : null); return; }
      const s = gameRef.current?.status;
      if (s === "playing") openPause();
      else if (s === "paused") closePause();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [hood, openPause, closePause]);

  const v: Ctx = useMemo(() => ({
    game, starting, content, status, menu, setMenu: setMenuS, hood,
    openHood: (tab = "town") => { setHood(tab); history.replaceState(null, "", `#${tab}`); },
    closeHood: () => { setHood(null); history.replaceState(null, "", location.pathname + location.search); },
    toasts, toast, dismissToast, moment, dismissMoment, finale, act, openPause, closePause, clock, tick, busy,
    access, accessInfo, recheck: () => kick.current(), name: (game as J | null)?.name || playerNameFallback(), overlay, setOverlay, openNotebook, closeNotebook, clueCard, openClue, seenClues, arriving, resetCard, dismissReset, warned, guide,
  }), [access, accessInfo, overlay, setOverlay, openNotebook, closeNotebook, clueCard, openClue, seenClues, arriving, resetCard, warned, guide, game, starting, content, status, menu, hood, toasts, toast, dismissToast, moment, finale, act, openPause, closePause, clock, tick, busy]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
