import { useEffect, useRef, useState } from "react";
import { EV, emit } from "../game/bus";
import { Send, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { W } from "../api";
import type { J } from "../api";
import { Avatar } from "../avatar";
import { first, placeName } from "../names";
import { applyMeta } from "../mystery";

export interface ChatMsg { id: number; from: "you" | "npc" | "guard"; text: string; streaming?: boolean; meta?: J; verdict?: string }
const threads = new Map<string, ChatMsg[]>();
let mid = 0;

/** An NPC spoke first (walked up to the player): the line opens that NPC's thread so the chat continues from it. */
export function seedThread(id: string, text: string) {
  const t = threads.get(id) ?? [];
  if (!t.some((m) => m.from === "npc" && m.text === text)) threads.set(id, [...t, { id: ++mid, from: "npc", text }]);
}

const TOOL_WORDS: Record<string, string> = { shop_info: "looking up prices", look_around: "looking around", read_ledger: "checking the ledger", read_book: "reading a book", trade: "working out a trade", move_to: "deciding where to go" };

async function askStream(npc: string, text: string, on: { status: (s: string) => void; token: (t: string) => void; done: (m: ChatMsg) => void }, nm: string, signal: AbortSignal) {
  const r = await fetch(`${W}/api/player/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ npc, text, stream: true }), signal });
  if (!r.ok) throw new Error(String(r.status));
  const ct = r.headers.get("content-type") ?? "";
  if (ct.includes("ndjson") && r.body) {
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = "", acc = "", finished = false;
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let j: J; try { j = JSON.parse(line); } catch { continue; }
        if (j.type === "status") {
          on.status(j.phase === "guard" ? "The guard is checking your message… (on the CPU)" : j.phase === "queued" ? `${nm} is waiting for the GPU…` : j.phase === "tool" ? `${nm} is ${TOOL_WORDS[j.tool] ?? "using a tool"}${j.tool ? ` (${j.tool})` : ""}…` : `${nm} is replying on the GPU…`);
        } else if (j.type === "blocked") {
          finished = true; on.done({ id: ++mid, from: "guard", text: j.reply ?? "Blocked.", verdict: j.verdict });
        } else if (j.type === "token") { acc += j.text ?? ""; on.token(acc); }
        else if (j.type === "done") { finished = true; on.done({ id: ++mid, from: "npc", text: j.reply ?? acc, meta: j.meta }); }
      }
    }
    if (!finished) on.done({ id: ++mid, from: "npc", text: acc || "No reply came back. They may be busy, try again in a moment." });
    return;
  }
  const j = await r.json();
  if (j?.error) on.done({ id: ++mid, from: "guard", text: String(j.error) });
  else if (j?.blocked) on.done({ id: ++mid, from: "guard", text: j.reply ?? "Blocked.", verdict: j.verdict });
  else on.done({ id: ++mid, from: "npc", text: j?.reply ?? "No reply came back. They may be busy, try again in a moment.", meta: j?.meta });
}

function MetaCard({ m }: { m: J }) {
  const g = m.guard ?? {};
  const rows: [string, string][] = [];
  if (m.decision) rows.push(["Route chosen by D3", `${m.decision}${m.d3_ms != null ? `, ${Math.round(m.d3_ms)} ms` : ""}`]);
  if (g.verdict) rows.push(["Guard", `${g.verdict}${g.p != null ? ` (p ${Number(g.p).toFixed(2)})` : ""}${g.ms != null ? `, ${Math.round(g.ms)} ms` : ""}${g.device ? ` on ${String(g.device).toUpperCase()}` : ""}`]);
  const tools = Array.isArray(m.tools) ? m.tools.map((t: J) => (typeof t === "string" ? t : t.name ?? t.tool)).filter(Boolean) : [];
  rows.push(["Tools used", tools.length ? tools.join(", ") : "none"]);
  if (m.ttft_s != null) rows.push(["First token", `${Number(m.ttft_s).toFixed(2)} s`]);
  if (m.decode_tps != null) rows.push(["Speed", `${Math.round(m.decode_tps)} tok/s`]);
  if (m.prompt_tokens != null) rows.push(["Context read", `${Number(m.prompt_tokens).toLocaleString("en-US")} tokens`]);
  if (m.total_s != null) rows.push(["Total", `${Number(m.total_s).toFixed(1)} s`]);
  const dec = m.decision ? String(m.decision).replace(/^\w/, (x: string) => x.toUpperCase()) : "Reply";
  const summary = [dec, m.ttft_s != null ? `${Number(m.ttft_s).toFixed(1)} s first token` : null, g.verdict ? `guard ${g.verdict === "normal" ? "ok" : g.verdict}` : null].filter(Boolean).join(" · ");
  return (
    <details className="how">
      <summary className="small"><b>How this answer was made</b><span className="muted"> · {summary}</span></summary>
      <dl>{rows.map(([k, v]) => <div key={k}><dt className="muted small">{k}</dt><dd className="small num">{v}</dd></div>)}</dl>
    </details>
  );
}

export function WalkChat({ npc, onClose, onStream, onSay, thought, suggestions, askChips }: { npc: J; onClose: () => void; onStream: (id: string, text: string | null) => void; onSay: (text: string) => void; thought?: string | null; suggestions: string[]; askChips?: string[] }) {
  const id = npc.id as string, nm = first(npc.name);
  const [, force] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [live, setLive] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const busy = status != null;
  const end = useRef<HTMLDivElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const msgs = threads.get(id) ?? [];
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length, live, status]);
  useEffect(() => { if (!busy) return; const t0 = Date.now(); const t = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500); return () => clearInterval(t); }, [busy]);
  useEffect(() => () => { ctl.current?.abort(); onStream(id, null); }, [id, onStream]);

  const send = async (t: string) => {
    t = t.trim();
    if (!t || busy) return;
    setText(""); onSay(t);
    threads.set(id, [...(threads.get(id) ?? []), { id: ++mid, from: "you", text: t }]);
    setStatus("Sending…"); setLive(null); setElapsed(0); force((x) => x + 1);
    ctl.current = new AbortController();
    try {
      await askStream(id, t, {
        status: setStatus,
        token: (acc) => { setLive(acc); onStream(id, acc); },
        done: (m) => { threads.set(id, [...(threads.get(id) ?? []), m]); if (m.from === "npc") { onStream(id, m.text); applyMeta(m.meta, id); } },
      }, nm, ctl.current.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") threads.set(id, [...(threads.get(id) ?? []), { id: ++mid, from: "guard", text: `Could not send (${(e as Error).message}).` }]);
    }
    setStatus(null); setLive(null); force((x) => x + 1);
    emit(EV.refresh);   // a finished reply can earn or start a key: the shell re-reads the game state
    setTimeout(() => onStream(id, null), 9000);
  };

  return (
    <aside className="w3-chat" role="dialog" aria-label={`Talk to ${npc.name}`}>
      <header>
        <svg className="big-av" width="64" height="74" viewBox="-30 -58 60 66" aria-hidden="true"><Avatar id={id} role={npc.role} director={npc.tier === 0} /></svg>
        <div className="grow"><h2>{npc.name}</h2><p className="muted small">{npc.role}, {placeName(npc.place)}</p>{thought && <p className="w3-thought-line small">{thought}</p>}</div>
        <button className="intro-x static" onClick={onClose} aria-label="Close chat"><X size={18} strokeWidth={1.75} /></button>
      </header>
      <div className="chat-note small"><ShieldAlert size={14} strokeWidth={1.75} aria-hidden="true" /> You are a traveller. A guard model checks your message first, then {nm} answers in character. Esc or a click outside gives control back.</div>
      <div className="chat-log" aria-live="polite">
        {msgs.length === 0 && <div className="chat-empty muted small">Say hello to {nm}.</div>}
        {msgs.map((m) => (
          <div key={m.id} className={`msg ${m.from}`}>
            <div className="msg-b">{m.from === "guard" && <b className="small">{m.verdict ? `Blocked by the guard (${m.verdict})` : "Guard"}</b>}<p>{m.text}</p>{m.meta && <MetaCard m={m.meta} />}</div>
          </div>
        ))}
        {busy && (
          <div className="msg npc"><div className="msg-b">
            {live ? <p>{live}<span className="caret" /></p> : <div className="typing-b"><i /><i /><i /></div>}
            <p className="small muted" role="status">{status} {elapsed} s</p>
          </div></div>
        )}
        <div ref={end} />
      </div>
      {askChips && askChips.length > 0 && !busy && <div className="sugg ask"><span className="small muted">Ask:</span>{askChips.map((s) => <button key={s} onClick={() => void send(s)}>{s}</button>)}</div>}
      {msgs.length === 0 && !askChips?.length && <div className="sugg">{suggestions.map((s) => <button key={s} onClick={() => void send(s)}>{s}</button>)}</div>}
      <form className="chat-in" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${nm}`} aria-label={`Message ${nm}`} disabled={busy} maxLength={300} autoFocus />
        <Button type="submit" disabled={busy || !text.trim()} loading={busy} aria-label="Send"><Send size={14} strokeWidth={1.75} aria-hidden="true" /> Send</Button>
      </form>
    </aside>
  );
}
