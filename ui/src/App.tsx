import { lazy, Suspense } from "react";
import { useEffect, useRef } from "react";
import { CircleHelp, Moon, Sun } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/arc/tabs/tabs";
import { Button } from "@/components/arc/button/button";
import { fmt } from "./api";
import { town } from "./names";
import { StoreProvider, useStore } from "./store";
import { useTheme } from "./ui";
import { Town } from "./views/Town";
import { Npcs } from "./views/Npcs";
import { NpcPanel } from "./views/Person";
import { GameProvider, useGame } from "./game/state";
import { Intro, PauseMenu, Title, TopBar, Toasts, Won } from "./game/screens";

const Walk = lazy(() => import("./walk/Walk"));
const Machine = lazy(() => import("./views/Machine").then((m) => ({ default: m.Machine })));
const Routing = lazy(() => import("./views/Routing").then((m) => ({ default: m.Routing })));
const D3 = lazy(() => import("./views/D3").then((m) => ({ default: m.D3 })));
const Director = lazy(() => import("./views/Director").then((m) => ({ default: m.Director })));
const Models = lazy(() => import("./views/Models").then((m) => ({ default: m.Models })));
const Capacity = lazy(() => import("./views/Capacity").then((m) => ({ default: m.Capacity })));

const VIEWS = [
  ["walk", "Walk"], ["town", "Town"], ["npcs", "NPCs"], ["machine", "Machine"], ["routing", "Routing"],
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

function Header({ theme, toggle }: { theme: string; toggle: () => void }) {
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
      <div className="brand">
        <h1>{town.name}</h1>
        <span className="muted small">{awake || 16} AI agents, one AMD MI300X</span>
      </div>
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
        <Button variant="ghost" size="sm" onClick={toggle} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
          {theme === "dark" ? <Sun size={16} strokeWidth={1.75} aria-hidden="true" /> : <Moon size={16} strokeWidth={1.75} aria-hidden="true" />}
        </Button>
      </div>
    </header>
  );
}

const HOOD_VIEWS = VIEWS.filter(([v]) => v !== "walk");

function Hood({ theme, toggle }: { theme: string; toggle: () => void }) {
  const { hood, openHood, closeHood, status } = useGame();
  const view = HOOD_VIEWS.some(([v]) => v === hood) ? (hood as string) : "town";
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const prev = document.activeElement as HTMLElement | null; ref.current?.focus(); return () => prev?.focus?.(); }, []);
  return (
    <div className="hood app-hood" role="dialog" aria-modal="true" aria-label="Under the hood" ref={ref} tabIndex={-1}>
      <Header theme={theme} toggle={toggle} />
      <nav className="nav" aria-label="Views">
        <Tabs value={view} onValueChange={(v) => openHood(v)}>
          <TabsList>{HOOD_VIEWS.map(([v, l]) => <TabsTrigger key={v} value={v}>{l}</TabsTrigger>)}</TabsList>
        </Tabs>
        <Button variant="secondary" size="sm" onClick={closeHood}>{status === "playing" || status === "paused" ? "Back to the game" : "Back"}</Button>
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
  const [theme, toggle] = useTheme();
  const { status, menu, hood } = useGame();
  return (
    <div className="stage">
      <Suspense fallback={<div className="page note">Loading the town</div>}><Walk /></Suspense>
      {(status === "playing" || status === "paused") && <TopBar />}
      {status === "title" && <Title theme={theme} toggle={toggle} />}
      {status === "intro" && <Intro />}
      {status === "won" && <Won />}
      {menu !== null && (status === "playing" || status === "paused") && <PauseMenu theme={theme} toggle={toggle} />}
      {hood !== null && <Hood theme={theme} toggle={toggle} />}
      <Toasts />
    </div>
  );
}

export default function App() {
  return <StoreProvider><GameProvider><Shell /></GameProvider></StoreProvider>;
}
