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

function Kpi({ label, value, unit, state, sub, info }: { label: string; value: string; unit?: string; state?: "ok" | "bad"; sub?: string; info?: React.ReactNode }) {
  return (
    <div className="kpi">
      <span className="muted small kpi-l">{label}{info && <Info label={`About ${label}`}>{info}</Info>}</span>
      <b className={`num ${state ?? ""}`}>{value}{unit && <small>{unit}</small>}</b>
      <span className="muted small">{sub ?? " "}</span>
    </div>
  );
}

function Header() {
  const { overview: o, world, kpi, tUp, wUp } = useStore();
  const q = o?.servers?.qwen4;
  const tk = o?.totals?.tokens;
  const w = world.data;
  const dec = kpi.decodeMed, tt = kpi.ttftP95;
  const awake = w?.n_active ?? 0;
  const gen: number | null = o?.live?.generating ?? (q ? Math.round(q.running) : null);
  const genTps = tk?.gen_tps ?? q?.gen_tps;
  const cachedPct = tk?.prompt_cached_pct ?? q?.prefix_hit_pct;
  const promptTps = tk?.prompt_tps ?? q?.prompt_tps;
  return (
    <header className="hdr">
      <div className="kpis">
        <Kpi label="Generating now" value={gen == null ? "-" : String(gen)} unit={` of ${awake || 16}`} sub={`${awake} awake, others between steps`}
          info={<>Each NPC is an agent loop: look around, think, call a tool (move, say, trade), wait for the result, repeat. At any instant only some of them are generating tokens on the GPU. The rest are waiting on tools or pausing.</>} />
        <Kpi label="Output tokens" value={fmt(genTps, 0)} unit=" tok/s" sub="all agents combined"
          info={<>{gen ?? "?"} NPCs generating × {fmt(dec, 0)} tok/s each ≈ {fmt((gen ?? 0) * (dec ?? 0), 0)} tok/s. The other NPCs are between steps, so they add nothing at this moment.</>} />
        <Kpi label="Decode per NPC" value={fmt(dec, 0)} unit=" tok/s" state={dec == null ? undefined : dec >= 50 ? "ok" : "bad"} sub="median, goal 50 or more" />
        <Kpi label="First token p95" value={fmt(tt, 2)} unit=" s" state={tt == null ? undefined : tt <= 3 ? "ok" : "bad"} sub="goal 3 s or less" />
        <Kpi label="GPU busy" value={fmt(o?.gpu?.busy_pct, 0)} unit="%" sub={o ? `${fmt(o.gpu?.power_w, 0)} W, ${fmt(o.gpu?.vram_used_gb, 0)} GB VRAM` : undefined} />
        <Kpi label="Context read" value={fmt((promptTps ?? 0) / 1000, 0)} unit="k tok/s" sub={cachedPct != null ? `${fmt(cachedPct, 0)}% served from cache` : undefined}
          info={<>Every turn re-sends the NPC's whole memory (about 20,000 tokens). The GPU reads that at {fmt((promptTps ?? 0) / 1000, 0)}k tok/s, but {fmt(cachedPct, 0)}% comes from the prefix cache, so only {fmt((tk?.prompt_computed_tps ?? 0) / 1000, 1)}k tok/s is actually computed.</>} />
      </div>
      <div className="hdr-r">
        <span className={`live ${tUp && wUp ? "up" : "down"}`} role="status"><i />{tUp && wUp ? "Live" : tUp || wUp ? "Partly live" : "Reconnecting"}</span>
      </div>
    </header>
  );
}

const HOOD_VIEWS = VIEWS.filter(([v]) => v !== "walk");

function Hood() {
  const { hood, openHood, closeHood, status } = useGame();
  const copy = useCopy();
  const view = HOOD_VIEWS.some(([v]) => v === hood) ? (hood as string) : "town";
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
        <Tabs value={view} tabs={HOOD_VIEWS as unknown as readonly (readonly [string, string])[]} onChange={(v) => openHood(v)} label="Behind the scenes views" />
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
