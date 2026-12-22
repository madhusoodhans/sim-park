import { lazy, Suspense } from "react";
import { useEffect, useRef } from "react";
import { CircleHelp } from "lucide-react";
import { fmt } from "./api";
import { StoreProvider, useStore } from "./store";
import { Town } from "./views/Town";
import { Npcs } from "./views/Npcs";
import { NpcPanel } from "./views/Person";
import { GameProvider, useGame } from "./game/state";
import { HowTo, Intro, PauseMenu, Title, Won } from "./game/screens";
import { Hud, MapOverlay, Toasts } from "./game/Hud";
import { ClueCard } from "./game/clues";
import { Inspect } from "./game/Inspect";
import { Onboarding } from "./game/Onboarding";
import { Brand } from "./game/Brand";
import { NotebookView } from "./game/Notebook";
import { installAudio, setMusicWanted } from "./game/audio";
import { Btn, Tabs } from "./game/ui/kit";
import { useCopy } from "./game/copy";
import { useMenuNav } from "./game/nav";

installAudio();
const Walk = lazy(() => import("./walk/Walk"));
const Machine = lazy(() => import("./views/Machine").then((m) => ({ default: m.Machine })));
const Routing = lazy(() => import("./views/Routing").then((m) => ({ default: m.Routing })));
const D3 = lazy(() => import("./views/D3").then((m) => ({ default: m.D3 })));
const Director = lazy(() => import("./views/Director").then((m) => ({ default: m.Director })));
const Models = lazy(() => import("./views/Models").then((m) => ({ default: m.Models })));
const Capacity = lazy(() => import("./views/Capacity").then((m) => ({ default: m.Capacity })));

const VIEWS = [
  ["walk", "Walk"], ["town", "Town map"], ["npcs", "Characters"], ["machine", "Machine"], ["routing", "Routing"],
  ["d3", "D3 and Vela"], ["director", "Director"], ["capacity", "Capacity"], ["models", "Models and router"],
] as const;

function Info({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <span className="info">
      <button className="info-b" aria-label={label}><CircleHelp size={13} strokeWidth={1.75} aria-hidden="true" /></button>
      <span className="info-card small" role="tooltip">{children}</span>
    </span>
  );
}

function Kpi({ label, value, unit, state, sub, info, bar }: { label: string; value: string; unit?: string; state?: "ok" | "bad"; sub?: string; info?: React.ReactNode; bar?: number | null }) {
  return (
    <div className="kpi">
      <span className="muted small kpi-l">{label}{info && <Info label={`About ${label}`}>{info}</Info>}</span>
      <b className={`num ${state ?? ""}`}>{value}{unit && <small>{unit}</small>}</b>
      {bar != null && <span className="kpi-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bar)}><i style={{ width: `${Math.min(100, Math.max(bar > 0 ? 1 : 0, bar))}%` }} /></span>}
      <span className="muted small">{sub ?? " "}</span>
    </div>
  );
}

function Header() {
  const { overview: o, world, tUp, wUp } = useStore();
  const sv = o?.serving;   // this game's requests, one 60 s window (telemetry serving_summary; definitions in docs/METRICS.md)
  const srv = o?.servers?.qwen4?.w60;   // the whole vLLM server over the same 60 s (shared with every other client of the GPU)
  const pw = o?.player_wait, fw = pw?.first_word_s;   // from "send" to the first visible word, last hour (the engine writes one row per player line)
  const awake = world.data?.n_active ?? 0;
  const conc = sv?.concurrency_generating as number | undefined, spd = sv?.speed_per_user_tps as number | undefined;
  const tpot50 = sv?.tpot_ms?.p50 as number | undefined, ttft95 = sv?.ttft_s?.p95 as number | undefined;
  const W = `${fmt(sv?.window_s ?? 60, 0)} s`;
  const busyTps = sv?.busy_output_tps as number | undefined, busyPct = sv?.busy_pct as number | undefined;
  const cap = sv?.capacity as { output_tps: number; simultaneous: number; date?: string; decode_peak_tps?: number } | null | undefined;
  const loadPct = sv?.load_pct as number | null | undefined;
  return (
    <header className="hdr">
      <div className="kpis">
        <Kpi label="Output throughput" value={fmt(busyTps, 0)} unit=" tok/s" sub={busyTps == null ? `nothing generated in the last ${W}` : `while generating · busy ${fmt(busyPct, 0)}% of ${W} · now ${o?.live?.generating ?? 0} generating`}
          info={<>Output tokens per second of this game's requests, counted only over the seconds in the last {W} in which at least one request was generating (from its first token to its last). Quiet time between requests is left out. Requests overlap, so this can be higher than one request's speed. Something was generating in {fmt(busyPct, 0)}% of the window, with {fmt(conc, 2)} requests generating on average.</>} />
        <Kpi label="Load vs capacity" value={cap ? `${fmt(sv?.output_tps, 0)} / ${fmt(cap.output_tps, 0)}` : fmt(sv?.output_tps, 0)} unit=" tok/s" bar={loadPct}
          sub={cap ? `${fmt(loadPct, loadPct != null && loadPct < 10 ? 1 : 0)}% of capacity · ${W} · ${awake} villagers awake` : `no benchmark in results/bench · ${awake} villagers awake`}
          info={<>Left: output tokens of this game's requests that finished in the last {W}, divided by {W}. This one has to include quiet time, because it asks how much of the device's time and capacity was used. Right: what this MI300X served in the benchmark of {cap?.date ?? "-"} with requests shaped like the game, while every request still met both targets (first token within 3 s, at least 50 tok/s): {fmt(cap?.output_tps, 0)} tok/s at {cap?.simultaneous ?? "-"} requests at once. Without those targets it reaches more (decode alone peaked at {fmt(cap?.decode_peak_tps, 0)} tok/s), but replies get slow. Details in the Capacity tab. The whole shared GPU server put out {fmt(srv?.output_tps, 0)} tok/s over the same {W}.</>} />
        <Kpi label="Speed per request" value={fmt(sv?.speed_per_request_tps?.p50, 0)} unit=" tok/s" state={tpot50 == null ? undefined : tpot50 <= 20 ? "ok" : "bad"} sub={`1/TPOT median · TPOT p50 ${fmt(tpot50, 1)} ms · n ${sv?.tpot_ms?.n ?? 0}`}
          info={<>TPOT (time per output token) = (last token time − first token time) / (output tokens − 1), per streamed request (vLLM bench serve). Shown as 1/TPOT at the median request over {W}. Goal: TPOT ≤ 20 ms (50 tok/s). Qwen4 uses MTP speculative decoding, so each step can emit several tokens ({fmt(srv?.spec_acceptance_len, 2)} on average).</>} />
        <Kpi label="Model TTFT p95" value={fmt(ttft95, 2)} unit=" s" state={ttft95 == null ? undefined : ttft95 <= 3 ? "ok" : "bad"} sub={ttft95 == null && sv?.ttft_s ? `p50 ${fmt(sv.ttft_s.p50, 2)} s · p95 needs 20 requests, n ${sv.ttft_s.n}` : `p50 ${fmt(sv?.ttft_s?.p50, 2)} s · goal ≤ 3 s · n ${sv?.ttft_s?.n ?? 0}`}
          info={<>Time to first token: from the request leaving the metering proxy to the first streamed chunk that carries a generated token (content, reasoning or a tool call). Includes the router, queueing and prefill. It does not include the safety check or the agent, so a player waits longer: see Player wait. 95th percentile over the last {W}, shown from 20 requests on.</>} />
        <Kpi label="GPU use" value={fmt(o?.gpu?.busy_pct_60s ?? o?.gpu?.busy_pct, 0)} unit="%" sub={o ? `whole GPU, mean 60 s · ${fmt(o.gpu?.power_w_60s ?? o.gpu?.power_w, 0)} W · ${fmt(o.gpu?.vram_used_gb, 0)} GB` : undefined}
          info={<>rocm-smi "GPU use (%)", sampled every second and averaged over 60 s: the share of time the GPU was running any kernel, for every app on it. It is not a measure of how much of its compute is used.</>} />
        <Kpi label="Player wait, median" value={fmt(fw?.p50, 1)} unit={fw ? " s" : undefined} sub={!pw?.available ? "not recorded yet" : `p95 ${fw?.p95 != null ? `${fmt(fw.p95, 1)} s` : "needs 20"} · n ${fw?.n ?? 0} · last hour`}
          info={<>What a player really waits: from sending a line to the first visible word. It includes the safety check{pw?.guard_ms ? ` (median ${fmt(pw.guard_ms.p50, 0)} ms)` : ""}, waiting for the villager, the agent, the router and the model. Lines that the safety check stopped are not counted here. Player lines are rare, so the window is one hour.</>} />
      </div>
      <div className="hdr-r">
        <span className={`live ${tUp && wUp ? "up" : "down"}`} role="status"><i />{tUp && wUp ? "Live" : tUp || wUp ? "Partly live" : "Reconnecting"}</span>
      </div>
    </header>
  );
}

const HOOD_VIEWS = VIEWS.filter(([v]) => v !== "walk");
const OWNER_VIEWS = ["d3", "director"];   // guard and judge inputs, storylines: the server refuses them to players

function Hood() {
  const { hood, openHood, closeHood, status } = useGame();
  const copy = useCopy();
  const { role, setHoodOpen } = useStore();
  const views = role === "owner" ? HOOD_VIEWS : HOOD_VIEWS.filter(([v]) => !OWNER_VIEWS.includes(v));
  const view = views.some(([v]) => v === hood) ? (hood as string) : "town";
  useEffect(() => { setHoodOpen(true); return () => setHoodOpen(false); }, [setHoodOpen]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const prev = document.activeElement as HTMLElement | null; ref.current?.focus(); return () => prev?.focus?.(); }, []);
  useMenuNav(ref, closeHood);
  return (
    <div className="hood g-root app-hood" role="dialog" aria-modal="true" aria-label="Behind the scenes" ref={ref} tabIndex={-1}>
      <div className="g-hood-top">
        <div><h2 className="g-display">Behind the scenes</h2><p>{copy.pause.behind}</p></div>
        <Btn variant="gold" onClick={closeHood}>{status === "playing" || status === "paused" ? "Back to the game" : "Back"}</Btn>
      </div>
      <Header />
      <nav className="nav" aria-label="Views">
        <Tabs value={view} tabs={views as unknown as readonly (readonly [string, string])[]} onChange={(v) => openHood(v)} label="Behind the scenes views" />
      </nav>
      <main className="main">
        <Suspense fallback={<div className="page note">Loading view</div>}>
          {view === "town" && <Town />}
          {view === "npcs" && <Npcs />}
          {view === "machine" && <Machine />}
          {view === "routing" && <Routing />}
          {view === "d3" && <D3 />}
          {view === "director" && <Director />}
          {view === "capacity" && <Capacity />}
          {view === "models" && <Models />}
        </Suspense>
      </main>
      {view !== "town" && <NpcPanel />}
    </div>
  );
}

function Shell() {
  const { status, menu, setMenu, hood, finale, openHood, access } = useGame();
  const { setSignedIn } = useStore();
  useEffect(() => { setSignedIn(access === "ok"); }, [access, setSignedIn]);
  const playing = status === "playing" || status === "paused";
  // menu music: onboarding, title, intro slides and the pause menu only
  const wantMusic = access === "need" || status === "title" || status === "intro" || (playing && menu !== null) || status === "paused";
  useEffect(() => { setMusicWanted(wantMusic); }, [wantMusic]);
  if (access === "need") return <><Onboarding /><Brand /></>;
  return (
    <div className="stage">
      <Suspense fallback={<div className="page note">Loading the island</div>}><Walk /></Suspense>
      {playing && <Hud />}
      {status === "title" && <Title onBehind={() => openHood()} />}
      {status === "intro" && <Intro />}
      {status === "won" && finale !== "running" && <Won />}
      {menu !== null && playing && <PauseMenu onBehind={() => openHood()} />}
      {menu === "howto" && status === "title" && <HowTo onBack={() => setMenu(null)} />}
      {playing && <MapOverlay />}
      {playing && <ClueCard />}
      {playing && <Inspect />}
      {hood !== null && <Hood />}
      {playing && <NotebookView />}
      <Toasts />
      <Brand />
    </div>
  );
}

export default function App() {
  return <StoreProvider><GameProvider><Shell /></GameProvider></StoreProvider>;
}
