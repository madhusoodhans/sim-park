import { setWorld } from "./names";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { T, W, getJSON, median, pctile, postJSON, usePoll, useSSE } from "./api";
import { idle } from "./idle";
import type { J, Poll } from "./api";

export interface HistPoint { t: number; awake: number; gen: number | null; decode: number | null; ttft: number | null; gpu: number | null; generating: number | null }
export type Role = "owner" | "player";
export interface Store {
  /** who is signed in (GET /w/api/access); null = nobody, and nothing is polled */
  role: Role | null;
  /** the shell says: signed in (read the role) or not */
  setSignedIn: (y: boolean) => void;
  /** "Behind the scenes" is on screen. Telemetry is read only then */
  setHoodOpen: (y: boolean) => void;
  overview: J | null;
  overviewAt: number;
  tUp: boolean;
  wUp: boolean;
  world: Poll<J>;
  npcs: Poll<J[]>;
  agents: Poll<J>;
  routing: Poll<J>;
  routerConfig: Poll<J>;
  capacity: Poll<J>;
  threads: Poll<J[]>;
  reqs: J[];
  decs: J[];
  events: J[];
  /** wall-clock ms at which each event id was received live (for speech bubbles) */
  seenAt: Map<number, number>;
  now: number;
  kpi: { decodeMed: number | null; ttftP95: number | null; sampleN: number; fromRequests: boolean };
  refreshWorld: () => void;
  hist: HistPoint[];
  scaleMarks: { ts: number; n: number }[];
  setScale: (n: number) => Promise<void>;
  selected: string | null;
  select: (id: string | null) => void;
}

const Ctx = createContext<Store | null>(null);
export const useStore = (): Store => {
  const s = useContext(Ctx);
  if (!s) throw new Error("no store");
  return s;
};

const REQ_KEEP = 4000, DEC_KEEP = 400, EV_KEEP = 800;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [overview, setOverview] = useState<J | null>(null);
  const [overviewAt, setOverviewAt] = useState(0);
  const [reqs, setReqs] = useState<J[]>([]);
  const [decs, setDecs] = useState<J[]>([]);
  const [events, setEvents] = useState<J[]>([]);
  const [now, setNow] = useState(Date.now());
  const [selected, select] = useState<string | null>(null);
  const [wTick, setWTick] = useState(0);
  const seenAt = useRef(new Map<number, number>());

  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  const [signedIn, setSignedIn] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [hood, setHoodOpen] = useState(false);
  useEffect(() => {
    if (!signedIn) { setRole(null); return; }
    let stop = false, timer: number | undefined;
    const go = async () => {
      try { const a = await getJSON<J>(`${W}/api/access`); if (!stop) setRole(a.ok ? (a.role === "owner" ? "owner" : "player") : null); }
      catch { if (!stop) timer = window.setTimeout(go, 3000); }
    };
    void go();
    return () => { stop = true; clearTimeout(timer); };
  }, [signedIn]);
  const owner = role === "owner";
  const tele = role !== null && hood;
  const game = (p: string) => (role ? W + p : null);          // the game needs these at all times
  const stats = (p: string) => (tele ? T + p : null);         // these only feed "Behind the scenes"

  const world = usePoll<J>(game("/api/world"), 3000, [wTick]);
  setWorld(world.data);
  const npcs = usePoll<J[]>(game("/api/npcs"), 3000);
  const agents = usePoll<J>(stats("/api/agents?window=60"), 3000);
  const routing = usePoll<J>(stats("/api/routing?window=5m"), 5000);
  const routerConfig = usePoll<J>(stats("/api/router_config"), 60000);
  const capacity = usePoll<J>(stats("/api/capacity"), 30000);
  const threads = usePoll<J[]>(owner && hood ? `${W}/api/threads` : null, 5000);
  const ovPoll = usePoll<J>(stats("/api/overview"), 5000);

  // seed history
  useEffect(() => {
    if (!role) return;
    getJSON<J[]>(`${W}/api/events?desc=1&limit=400`).then((d) => setEvents([...d].reverse())).catch(() => {});
  }, [role]);
  useEffect(() => {
    if (!owner || !hood) return;
    getJSON<J[]>(`${T}/api/decisions?limit=200`).then((d) => setDecs(d.slice(-DEC_KEEP))).catch(() => {});
  }, [owner, hood]);

  // the telemetry stream carries single requests and decisions: the host only. Players read the same totals from the polls above
  const sseUp = useSSE(owner && hood ? `${T}/api/stream` : null, {
    overview: (d) => { setOverview(d); setOverviewAt(Date.now()); },
    req: (d: J[]) => setReqs((p) => {
      const have = new Set(p.slice(-300).map((r) => r.id));
      const add = d.filter((r) => !have.has(r.id));
      return add.length ? [...p, ...add].slice(-REQ_KEEP) : p;
    }),
    dec: (d: J[]) => setDecs((p) => {
      const have = new Set(p.slice(-300).map((r) => r.id));
      const add = d.filter((r) => !have.has(r.id));
      return add.length ? [...p, ...add].slice(-DEC_KEEP) : p;
    }),
  });
  const wUp = useSSE(game("/api/stream"), {
    event: (e: J) => {
      seenAt.current.set(e.id, Date.now());
      setEvents((p) => (p.length && p[p.length - 1].id >= e.id ? p : [...p, e].slice(-EV_KEEP)));
    },
  });

  // fall back to polled overview when SSE is quiet
  const ov = !tele ? null : overview && Date.now() - overviewAt < 6000 ? overview : ovPoll.data ?? overview;
  const tUp = owner ? sseUp : tele && !!ovPoll.data && !ovPoll.error;
  const recent = routing.data?.recent;
  const shownReqs = useMemo<J[]>(() => (owner ? reqs : [...(recent ?? [])].reverse()), [owner, reqs, recent]);

  // pooled per-request stats over the last 60 s
  const kpi = useMemo(() => {
    // the telemetry's serving summary is the single source: one 60 s window, TPOT and TTFT as defined in docs/METRICS.md
    const sv = ov?.serving;
    if (sv) return { decodeMed: sv.speed_per_request_tps?.p50 ?? null, ttftP95: sv.ttft_s?.p95 ?? null, sampleN: sv.tpot_ms?.n ?? 0, fromRequests: true };
    const cut = now / 1000 - 60;
    const recent = reqs.filter((r) => r.ts >= cut && r.status === 200);
    const dec = recent.map((r) => r.decode_tps).filter((v: number | null) => v != null && v > 0);
    const tt = recent.map((r) => r.ttft_s).filter((v: number | null) => v != null);
    if (dec.length >= 8) return { decodeMed: median(dec), ttftP95: pctile(tt, 95), sampleN: dec.length, fromRequests: true };
    const a: J[] = agents.data?.agents ?? [];
    return {
      decodeMed: median(a.map((x) => x.decode_tps_p50).filter((v: number | null) => v != null)),
      ttftP95: pctile(a.map((x) => x.ttft_p95_s).filter((v: number | null) => v != null), 95),
      sampleN: a.length, fromRequests: false,
    };
  }, [reqs, agents.data, now, ov]);

  const refreshWorld = useCallback(() => setWTick((x) => x + 1), []);
  const [hist, setHist] = useState<HistPoint[]>([]);
  const [scaleMarks, setScaleMarks] = useState<{ ts: number; n: number }[]>([]);
  const latest = useRef<J>({});
  latest.current = { ov, kpi, world: world.data };
  useEffect(() => {
    const t = setInterval(() => {
      const { ov: o, kpi: k, world: w } = latest.current;
      if (!o || !w) return;
      setHist((h) => [...h, { t: Date.now() / 1000, awake: w.n_active, gen: o.serving?.output_tps ?? null, decode: k.decodeMed, ttft: k.ttftP95, gpu: o.gpu?.busy_pct_60s ?? o.gpu?.busy_pct ?? null, generating: o.live?.generating ?? null }].slice(-200));
    }, 3000);
    return () => clearInterval(t);
  }, []);
  const setScale = useCallback(async (n: number) => {
    setScaleMarks((m) => [...m, { ts: Date.now() / 1000, n }].slice(-20));
    try { await postJSON(`${W}/api/control`, { n_active: n }); } catch { /* the control panel shows errors */ }
    setWTick((x) => x + 1);
  }, []);
  // after ten minutes at 32 with nobody touching anything, go back to the default of 16
  const at32 = useRef(0);
  useEffect(() => {
    if (!owner) return;
    const t = setInterval(() => {
      const n = latest.current.world?.n_active;
      if (n == null) return;
      if (n < 32) { at32.current = 0; return; }
      if (!at32.current) at32.current = Date.now();
      if (Date.now() - at32.current > 600000 && Date.now() - idle.last > 600000) { at32.current = 0; void setScale(16); }
    }, 20000);
    return () => clearInterval(t);
  }, [setScale, owner]);

  const value: Store = {
    role, setSignedIn, setHoodOpen,
    overview: ov, overviewAt, tUp, wUp, world, npcs, agents, routing, routerConfig, capacity, threads,
    reqs: shownReqs, decs, events, seenAt: seenAt.current, now, kpi, refreshWorld, hist, scaleMarks, setScale, selected, select,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
