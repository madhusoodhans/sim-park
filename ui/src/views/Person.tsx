import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, BookOpenCheck, Brain, Code, Eye, Footprints, MessageCircle, Scale, Send, Sparkles, Wrench, ShieldAlert, Gavel, Megaphone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { Button } from "@/components/arc/button/button";
import { Drawer, DrawerContent } from "@/components/arc/drawer/drawer";
import { W, fmt, getJSON, postJSON, usePoll } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { Avatar } from "../avatar";
import { doingNow, first, placeName, plainPlaces } from "../names";
import { Bar, DECISION_COLOR, Empty } from "../ui";
import { RouteMix } from "./Npcs";

/* ---------- chat store (kept per NPC so threads survive closing the panel) ---------- */
interface Msg { id: number; from: "you" | "npc" | "guard"; text: string; verdict?: string }
const chats = new Map<string, Msg[]>();
const pending = new Map<string, number>();
const subs = new Set<() => void>();
let version = 0, mid = 0;
const bump = () => { version++; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const useChats = () => useSyncExternalStore(subscribe, () => version);

async function sendChat(npc: string, text: string) {
  chats.set(npc, [...(chats.get(npc) ?? []), { id: ++mid, from: "you", text }]);
  pending.set(npc, Date.now()); bump();
  try {
    const r = await postJSON(`${W}/api/player/say`, { npc, text });
    const add: Msg[] = [];
    if (r?.error) add.push({ id: ++mid, from: "guard", text: String(r.error) });
    else if (r?.blocked) add.push({ id: ++mid, from: "guard", text: r.reply ?? "Blocked.", verdict: r.verdict });
    else add.push({ id: ++mid, from: "npc", text: r?.reply ?? "No reply came back. They may be busy, try again in a moment." });
    chats.set(npc, [...(chats.get(npc) ?? []), ...add]);
  } catch (e) {
    chats.set(npc, [...(chats.get(npc) ?? []), { id: ++mid, from: "guard", text: /\s/.test((e as Error).message) ? (e as Error).message : `Could not send (${(e as Error).message}).` }]);
  }
  pending.delete(npc); bump();
}

/* ---------- inner life ---------- */
interface Item { id: number; ts: number; kind: string; text?: string; tool?: string; args?: J; k: string }
function useMind(id: string) {
  const [items, setItems] = useState<Item[]>([]);
  const [meta, setMeta] = useState<J | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let stop = false, timer: number | undefined, last = 0;
    setItems([]); setMeta(null); setErr(null); setLoading(true);
    const tick = async () => {
      try {
        const d = await getJSON<J>(`${W}/api/npc/${id}/mind?limit=${last ? 80 : 90}${last ? `&since=${Math.max(0, last - 1)}` : ""}`);
        if (stop) return;
        setMeta(d); setErr(null); setLoading(false);
        const fresh: Item[] = (d.items ?? []).map((x: J, i: number) => ({ ...x, k: `${x.id}:${x.kind}:${x.tool ?? ""}:${String(x.text ?? JSON.stringify(x.args ?? "")).slice(0, 40)}:${i}` }));
        if (fresh.length) {
          last = Math.max(last, ...fresh.map((f) => f.id));
          setItems((p) => {
            const have = new Set(p.map((x) => x.k.replace(/:\d+$/, "")));
            const add = fresh.filter((f) => !have.has(f.k.replace(/:\d+$/, "")));
            return add.length ? [...p, ...add].sort((a, b) => a.id - b.id).slice(-400) : p;
          });
        }
      } catch (e) { if (!stop) { setErr(String((e as Error).message)); setLoading(false); } }
      if (!stop) timer = window.setTimeout(tick, 3000);
    };
    tick();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [id]);
  return { items, meta, err, loading };
}

const TOOL: Record<string, { Icon: LucideIcon; label: (a: J, nm: (i: string) => string) => string }> = {
  say: { Icon: MessageCircle, label: (a, nm) => `Said to ${a.to === "all" ? "everyone" : nm(String(a.to ?? ""))}` },
  move_to: { Icon: Footprints, label: (a) => `Walked to the ${placeName(a.place).toLowerCase()}` },
  look_around: { Icon: Eye, label: () => "Looked around" },
  trade: { Icon: Scale, label: (a, nm) => `Traded with ${nm(String(a.who ?? ""))}` },
  read_book: { Icon: BookOpenCheck, label: (a) => `Read the ${String(a.book ?? "book")}` },
  read_ledger: { Icon: BookOpenCheck, label: (a) => `Checked the ledger${a.name ? ` for ${a.name}` : ""}` },
  run_python: { Icon: Code, label: () => "Ran some code" },
  submit_work: { Icon: Sparkles, label: (a) => `Handed in task ${a.task_id ?? ""}` },
  ask_judge: { Icon: Gavel, label: () => "Asked the judge model" },
  nudge: { Icon: Megaphone, label: (a, nm) => `Nudged ${nm(String(a.npc ?? ""))}` },
  inject_event: { Icon: Sparkles, label: () => "Started a town event" },
  close_thread: { Icon: Sparkles, label: () => "Closed a storyline" },
  list_threads: { Icon: Eye, label: () => "Reviewed the storylines" },
};
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

function Perceive({ text, npcs }: { text: string; npcs: Map<string, J> }) {
  const m = /^\[([^\]]+)\]\s*You are at (.+?) \((\w+)\)\.?\s*\n?(?:Here: (.*?)\.\s*\n)?([\s\S]*)$/.exec(text.trim());
  if (!m) return <p className="mind-p">{clip(text, 300)}</p>;
  const here = (m[4] ?? "").split(/\),\s*/).map((s) => /\((\w+)\)?$/.exec(s.trim())?.[1]).filter(Boolean) as string[];
  const rest = m[5].trim();
  return (
    <div className="seen">
      <div className="small muted">{m[1]}, at the {placeName(m[3]).toLowerCase()}</div>
      {here.length > 0 && (
        <div className="seen-av">
          {here.slice(0, 9).map((id) => <svg key={id} width="26" height="30" viewBox="-14 -44 28 48"><title>{npcs.get(id)?.name ?? id}</title><Avatar id={id} role={npcs.get(id)?.role ?? ""} director={npcs.get(id)?.tier === 0} /></svg>)}
          {here.length > 9 && <span className="small muted">+{here.length - 9}</span>}
        </div>
      )}
      {rest && <p className="mind-p">{clip(rest, 320)}</p>}
    </div>
  );
}

function Mind({ id, npcs, name }: { id: string; npcs: Map<string, J>; name: string }) {
  const { items: raw, err, loading, meta } = useMind(id);
  const { world } = useStore();
  const items = useMemo(() => raw.map((it) => (it.text ? { ...it, text: plainPlaces(it.text, world.data?.places) } : it)), [raw, world.data?.places]);
  const nm = (i: string) => (i === "all" ? "everyone" : first(npcs.get(i)?.name ?? i));
  const turns = useMemo(() => {
    const t: Item[][] = [];
    for (const it of items) { if (it.kind === "perceive" || t.length === 0) t.push([it]); else t[t.length - 1].push(it); }
    return t.reverse().slice(0, 30);
  }, [items]);
  if (loading) return <Empty>Opening {first(name)}'s notebook.</Empty>;
  if (err && !items.length) return <Empty>Could not read their mind ({err}). Retrying.</Empty>;
  if (!items.length) return <Empty>Nothing yet. They have not taken a turn in this run.</Empty>;
  return (
    <div className="mind">
      <p className="small muted mind-note">This is {first(name)}'s own agent session: what they perceive, think and do with tools. {meta?.session_tokens ? `Memory so far: ${fmt(meta.session_tokens / 1000, 0)}k tokens${meta.compressions ? `, summarised ${meta.compressions} times` : ""}.` : ""}</p>
      {turns.map((turn, ti) => (
        <section key={turn[0].k} className={`turn ${ti === 0 ? "newest" : ""}`}>
          {turn.map((it) => {
            if (it.kind === "perceive") return <div key={it.k} className="m-seen"><div className="m-h"><Eye size={14} strokeWidth={1.75} aria-hidden="true" /> What {first(name)} sees</div><Perceive text={it.text ?? ""} npcs={npcs} /></div>;
            if (it.kind === "think" || it.kind === "speak") return <div key={it.k} className="thought" title={it.kind === "think" ? "Reasoning" : "Their notes to themself"}><span className="tdots" aria-hidden="true"><i /><i /><i /></span><Brain size={14} strokeWidth={1.75} aria-hidden="true" /><p>{clip(String(it.text ?? ""), 360)}</p></div>;
            if (it.kind === "act") {
              const def = TOOL[it.tool ?? ""] ?? { Icon: Wrench, label: () => `Used ${String(it.tool ?? "a tool").replace(/_/g, " ")}` };
              const a = typeof it.args === "object" && it.args ? it.args : {};
              const quote = it.tool === "say" ? a.text : it.tool === "run_python" ? a.code : it.tool === "trade" ? `gave ${a.give}, got ${a.get}${a.price ? ` for ${a.price}` : ""}` : it.tool === "ask_judge" ? a.question : it.tool === "nudge" ? a.text : null;
              return (
                <div key={it.k} className="act">
                  <span className="chip-act"><def.Icon size={14} strokeWidth={1.75} aria-hidden="true" /> {def.label(a, nm)}</span>
                  {quote && (it.tool === "run_python" ? <pre className="code">{clip(String(quote), 220)}</pre> : <div className="said">{clip(String(quote), 260)}</div>)}
                </div>
              );
            }
            if (it.kind === "result") return <div key={it.k} className="res small muted">{clip(String(it.text ?? ""), 140)}</div>;
            return null;
          })}
        </section>
      ))}
    </div>
  );
}

/* ---------- messenger ---------- */
const SUGGEST = ["Good morning! What are you up to today?", "What's the latest news in town?", "Who do you trust most here?"];
function Talk({ id, n, npcs }: { id: string; n: J | undefined; npcs: Map<string, J> }) {
  useChats();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const msgs = chats.get(id) ?? [];
  const busy = pending.has(id);
  const nm = first(n?.name ?? id);
  const { overview } = useStore();
  const [, tick] = useState(0);
  useEffect(() => { if (!busy) return; const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, [busy]);
  const elapsed = busy ? Math.round((Date.now() - (pending.get(id) ?? Date.now())) / 1000) : 0;
  const liveA = overview?.live?.agents?.[id];
  const status = !busy ? "" : liveA ? (liveA.phase === "prefill" ? `${nm} is reading your message` : `${nm} is replying on the GPU`) : `${nm} is getting to your message`;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length, busy]);
  const send = (t: string) => { if (!t.trim() || busy) return; setText(""); void sendChat(id, t.trim()); };
  return (
    <div className="chat">
      <div className="chat-note small"><ShieldAlert size={14} strokeWidth={1.75} aria-hidden="true" /> You speak as a visitor. A guard model checks your message first, then {nm} answers in character. Replies can take up to a minute.</div>
      <div className="chat-log" aria-live="polite">
        {msgs.length === 0 && <div className="chat-empty muted small">Say hello to {nm}.</div>}
        {msgs.map((m) => (
          <div key={m.id} className={`msg ${m.from}`}>
            {m.from === "npc" && <svg className="msg-av" width="28" height="32" viewBox="-14 -44 28 48"><Avatar id={id} role={n?.role ?? ""} director={n?.tier === 0} /></svg>}
            <div className="msg-b">{m.from === "guard" && <b className="small">{m.verdict ? `Blocked by the guard (${m.verdict})` : "Guard"}</b>}<p>{m.text}</p></div>
          </div>
        ))}
        {busy && <div className="msg npc"><svg className="msg-av" width="28" height="32" viewBox="-14 -44 28 48"><Avatar id={id} role={n?.role ?? ""} director={n?.tier === 0} /></svg><div className="msg-b typing-b" aria-label={`${nm} is typing`}><i /><i /><i /><span className="small muted typing-t">{status} {elapsed} s</span></div></div>}
        <div ref={end} />
      </div>
      {msgs.length === 0 && <div className="sugg">{SUGGEST.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>}
      <form className="chat-in" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${nm}`} aria-label={`Message ${nm}`} disabled={busy} maxLength={300} />
        <Button type="submit" disabled={busy || !text.trim()} loading={busy} aria-label="Send"><Send size={14} strokeWidth={1.75} aria-hidden="true" /> Send</Button>
      </form>
      {busy && <p className="small muted" role="status">{status}… {elapsed} s. Replies usually take 10 to 15 seconds.</p>}
    </div>
  );
}

/* ---------- card ---------- */
export function PersonCard({ id, docked, onClose, bare }: { id: string; docked?: boolean; onClose?: () => void; bare?: boolean }) {
  const { role, npcs, agents, overview, events } = useStore();
  const home = role === "owner" ? "mind" : "talk";   // a villager's agent session is for the host only
  const [tab, setTab] = useState(home);
  const nmap = useMemo(() => new Map((npcs.data ?? []).map((x) => [x.id, x])), [npcs.data]);
  const n = nmap.get(id);
  const a = (agents.data?.agents ?? []).find((x: J) => x.agent === id);
  const info = usePoll<J>(`${W}/api/npc/${id}`, 6000, [id]);
  const prof = info.data?.id === id ? info.data : null;
  const live = overview?.live?.agents?.[id];
  const lines = useMemo(() => events.filter((e) => e.kind === "say" && e.npc === id).slice(-3).reverse(), [events, id]);
  const raw = useMemo(() => {
    const base: J[] = prof?.events ?? [];
    const have = new Map<number, J>(base.map((e) => [e.id, e]));
    for (const e of events) if ((e.npc === id || e.target === id) && !String(e.text ?? "").startsWith("mystery clue found:")) have.set(e.id, e);
    return [...have.values()].filter((e) => !String(e.text ?? "").startsWith("mystery clue found:")).sort((x, y) => y.id - x.id).slice(0, 60);
  }, [prof, events, id]);
  useEffect(() => setTab(home), [id, home]);
  if (!n) return <Empty>This person is not in town right now.</Empty>;
  const col = live?.decision ? DECISION_COLOR[live.decision] ?? "var(--series-1)" : "var(--series-1)";
  return (
    <div className={`person ${docked ? "docked" : ""}`}>
      {!bare && (
        <header className="person-h">
          {onClose && <button className="back" onClick={onClose} aria-label="Back to the town feed"><ArrowLeft size={16} strokeWidth={1.75} /> Town feed</button>}
          <div className="person-id">
            <svg className="big-av" width="84" height="96" viewBox="-30 -58 60 66" aria-hidden="true"><Avatar id={id} role={n.role} director={n.tier === 0} /></svg>
            <div>
              <h2>{n.name}</h2>
              <p className="muted">{prof?.job ?? n.role}</p>
              <p className="small"><b>{placeName(n.place)}</b>, feeling {n.mood}</p>
              <p className="small now">{live ? <span className="livepill" style={{ background: col }}>Generating on the GPU{live.since_s ? `, ${Math.round(live.since_s)} s` : ""}</span> : null} {doingNow(n)}</p>
            </div>
          </div>
        </header>
      )}
      <div className="person-tabs">
        <SegmentedControl label="Person views" value={tab} onValueChange={setTab} fullWidth options={[...(role === "owner" ? [{ value: "mind", label: "Their mind" }] : []), { value: "talk", label: "Talk to them" }, { value: "stats", label: "Stats" }, { value: "events", label: "Events" }]} />
      </div>
      <div className="person-b">
        {tab === "mind" && role === "owner" && (
          <>
            {lines.length > 0 && <div className="lastsaid small"><b>Latest words</b>{lines.map((l) => <p key={l.id}>“{clip(l.text, 150)}”</p>)}</div>}
            <Mind id={id} npcs={nmap} name={n.name} />
          </>
        )}
        {tab === "talk" && <Talk id={id} n={n} npcs={nmap} />}
        {tab === "stats" && (
          <div className="pstats">
            {prof && <><p>{prof.persona}</p><p className="small"><span className="muted">Speech: </span>{prof.speech_style}</p>{prof.goals?.length > 0 && <ul className="small goals">{prof.goals.map((g: string) => <li key={g}>{g}</li>)}</ul>}</>}
            <div className="npcp-stats">
              <div><span className="muted small">Memory used</span><b className="num">{a ? `${fmt(a.ctx_fill_pct, 1)}%` : "-"}</b><Bar pct={a?.ctx_fill_pct} label="Context fill" /></div>
              <div><span className="muted small">First token</span><b className="num">{a?.ttft_p50_s != null ? `${fmt(a.ttft_p50_s, 2)} s` : "-"}</b></div>
              <div><span className="muted small">Speed (1/TPOT p50)</span><b className="num">{a?.decode_tps_p50 != null ? `${fmt(a.decode_tps_p50, 0)} tok/s` : "-"}</b></div>
              <div><span className="muted small">Cache hit</span><b className="num">{a?.cached_pct != null ? `${fmt(a.cached_pct, 0)}%` : "-"}</b></div>
            </div>
            <div className="small muted">Route mix, last minute</div>
            <RouteMix mix={a?.route_decisions} />
            <p className="small muted">{n.turns ?? 0} turns, {n.errors ?? 0} errors, {a?.requests ?? 0} requests in the last minute, ${fmt(n.money, 0)}. Tasks: {n.tasks_passed ?? 0} passed, {n.tasks_failed ?? 0} failed.</p>
          </div>
        )}
        {tab === "events" && (raw.length === 0 ? <Empty>No town events yet.</Empty> : (
          <ol className="tx">{raw.map((e) => (
            <li key={e.id} className={`tx-i k-${e.kind}`}><div className="tx-h small muted"><b>{e.kind}</b> Day {e.day}, {String(Math.floor(e.hour)).padStart(2, "0")}:{String(Math.floor((e.hour % 1) * 60)).padStart(2, "0")}{e.place ? `, ${placeName(e.place)}` : ""}</div><p>{e.text}</p></li>
          ))}</ol>
        ))}
      </div>
    </div>
  );
}

/** modal drawer used on the other tabs */
export function NpcPanel() {
  const { selected, select, npcs } = useStore();
  const n = (npcs.data ?? []).find((x) => x.id === selected);
  return (
    <Drawer open={selected != null} onOpenChange={(o) => { if (!o) select(null); }}>
      {selected != null && (
        <DrawerContent title={n?.name ?? selected} description={n ? `${n.role}, ${placeName(n.place)}` : undefined} side="right" className="npc-drawer">
          <PersonCard id={selected} bare />
        </DrawerContent>
      )}
    </Drawer>
  );
}
