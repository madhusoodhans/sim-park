import { useEffect, useRef, useState } from "react";
import { CH, EV, emit } from "../game/bus";
import { useGame } from "../game/state";
import { Send, X } from "lucide-react";
import { W } from "../api";
import type { J } from "../api";
import { first, placeName } from "../names";
import { Portrait } from "../game/ui/Portrait";
import { applyMeta } from "../mystery";

export interface ChatMsg { id: number; from: "you" | "npc" | "guard" | "system"; text: string; streaming?: boolean; meta?: J; verdict?: string }
const threads = new Map<string, ChatMsg[]>();
let mid = 0;
/** loop_reset: the island forgets every conversation */
if (typeof window !== "undefined") window.addEventListener("game-forget", () => { threads.clear(); CH.said.clear(); });

/** An NPC spoke first (walked up to the player): the line opens that NPC's thread so the chat continues from it. */
export function seedThread(id: string, text: string) {
  const t = threads.get(id) ?? [];
  if (!t.some((m) => m.from === "npc" && m.text === text)) threads.set(id, [...t, { id: ++mid, from: "npc", text }]);
}

const TOOL_WORDS: Record<string, string> = { shop_info: "looking up prices", look_around: "looking around", read_ledger: "checking the ledger", read_book: "reading a book", trade: "working out a trade", move_to: "deciding where to go" };

const friendly = (nm: string) => `${nm} didn't catch that. Try again in a moment.`;
const MAX_LINE = 300;   // characters, the engine's limit (CONTRACT.md)
/** The line was not taken (too long, too fast, one already in flight): show the server's sentence and give the text back. */
class NotSent extends Error {}
/** a reply that is really a server error or raw JSON must never reach the player as text */
const looksRaw = (t: unknown) => typeof t !== "string" || /^\s*[{\[]/.test(t) || /"(error|detail|status)"\s*:/.test(t);

async function askStream(npc: string, text: string, on: { status: (s: string) => void; token: (t: string) => void; done: (m: ChatMsg) => void }, nm: string, signal: AbortSignal) {
  const r = await fetch(`${W}/api/player/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ npc, text, stream: true }), signal });
  if (r.status === 400 || r.status === 413 || r.status === 429) {
    const e: J = await r.json().catch(() => null);
    if (typeof e?.message === "string") throw new NotSent(e.message);
  }
  if (!r.ok) { on.done({ id: ++mid, from: "system", text: friendly(nm) }); return; }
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
          on.status(j.phase === "guard" ? "Checking your message…" : j.phase === "queued" ? `${nm} is thinking…` : j.phase === "tool" ? `${nm} is ${TOOL_WORDS[j.tool] ?? "thinking it over"}…` : `${nm} is replying…`);
        } else if (j.type === "blocked") {
          finished = true; on.done({ id: ++mid, from: "guard", text: j.reply ?? "Blocked.", verdict: j.verdict });
        } else if (j.type === "token") { acc += j.text ?? ""; on.token(acc); }
        else if (j.type === "error") { finished = true; on.done({ id: ++mid, from: "system", text: looksRaw(j.reply) ? friendly(nm) : j.reply }); }
        else if (j.type === "done") { finished = true; const t = j.reply ?? acc; on.done(looksRaw(t) ? { id: ++mid, from: "system", text: friendly(nm) } : { id: ++mid, from: "npc", text: t, meta: j.meta }); if (typeof j.notice === "string") on.done({ id: ++mid, from: "system", text: j.notice }); }
      }
    }
    if (!finished) on.done(acc ? { id: ++mid, from: "npc", text: acc } : { id: ++mid, from: "system", text: friendly(nm) });
    return;
  }
  let j: J = null; try { j = await r.json(); } catch { /* not json */ }
  if (j?.type === "error" || j?.error) on.done({ id: ++mid, from: "system", text: j?.reply && !looksRaw(j.reply) ? j.reply : friendly(nm) });
  else if (j?.blocked) on.done({ id: ++mid, from: "guard", text: j.reply ?? "Blocked.", verdict: j.verdict });
  else on.done(!looksRaw(j?.reply) ? { id: ++mid, from: "npc", text: j.reply, meta: j?.meta } : { id: ++mid, from: "system", text: friendly(nm) });
}

function MetaCard({ m }: { m: J }) {
  const g = m.guard ?? {};
  const rows: [string, string][] = [];
  if (m.decision) rows.push(["Route chosen by D3", `${m.decision}${m.d3_ms != null ? `, ${Math.round(m.d3_ms)} ms` : ""}`]);
  if (g.verdict) rows.push(["Guard", `${g.verdict}${g.p != null ? ` (p ${Number(g.p).toFixed(2)})` : ""}${g.ms != null ? `, ${Math.round(g.ms)} ms` : ""}${g.device ? ` on ${String(g.device).toUpperCase()}` : ""}`]);
  const tools = Array.isArray(m.tools) ? m.tools.map((t: J) => (typeof t === "string" ? t : t.name ?? t.tool)).filter(Boolean) : [];
  rows.push(["Tools used", tools.length ? tools.join(", ") : "none"]);
  if (m.ttft_s != null) rows.push(["First token", `${Number(m.ttft_s).toFixed(2)} s`]);
  if (m.decode_tps != null) rows.push(["Speed (1/TPOT)", `${Math.round(m.decode_tps)} tok/s`]);
  if (m.prompt_tokens != null) rows.push(["Context read", `${Number(m.prompt_tokens).toLocaleString("en-US")} tokens`]);
  if (m.total_s != null) rows.push(["Total", `${Number(m.total_s).toFixed(1)} s`]);
  return (
    <details className="g-how">
      <summary>How this answer was made</summary>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
    </details>
  );
}

export function WalkChat({ npc, onClose, onStream, onSay, thought, suggestions, askChips }: { npc: J; onClose: () => void; onStream: (id: string, text: string | null) => void; onSay: (text: string) => void; thought?: string | null; suggestions: string[]; askChips?: string[] }) {
  const id = npc.id as string, nm = first(npc.name);
  const { game, content } = useGame();
  const [, force] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [live, setLive] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const busy = status != null;
  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const msgs = threads.get(id) ?? [];
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = logRef.current; if (!el) return;
    const last = el.querySelector<HTMLElement>(".g-msg:last-of-type");
    // a long finished reply is shown from its first line; everything else follows the newest text
    if (!busy && last && last.offsetHeight > el.clientHeight * 0.7 && last.classList.contains("npc")) el.scrollTop = last.offsetTop - el.offsetTop - 4;
    else end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length, live, status, busy]);
  useEffect(() => { if (!busy) return; const t0 = Date.now(); const t = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500); return () => clearInterval(t); }, [busy]);
  useEffect(() => () => { ctl.current?.abort(); onStream(id, null); }, [id, onStream]);
  useEffect(() => { emit(EV.tip, { id: "chat_open" }); CH.npc = id; return () => { if (CH.npc === id) CH.npc = null; }; }, [id]);
  // suggested questions: the key holder's `asks`, or a helper's (game view first, then content)
  const chips = ((): string[] => {
    const keys: J[] = game?.keys ?? [];
    const asks = (x: unknown) => (Array.isArray(x) ? x.map(String).filter(Boolean).slice(0, 4) : []);
    const k = keys.find((q) => q.holder === id);
    const cur = keys.find((q) => q.status === "current") ?? keys.find((q) => q.status !== "earned");
    const helper = keys.flatMap((q) => (Array.isArray(q.helpers) ? q.helpers : [])).find((h: J) => h?.npc === id || h?.id === id);
    const src = asks(game?.asks?.[id]).length ? game?.asks?.[id] : k && (k.status === "current" || k.status === "in_progress" || k.status === "earned" || !cur) ? k.asks : helper?.asks ?? content?.asks?.[id] ?? (k ? k.asks : null);
    return asks(src);
  })();
  // Esc closes the chat (before the pause menu sees it)
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeRef.current(); } };
    window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true);
  }, []);

  const send = async (t: string) => {
    t = t.trim().slice(0, MAX_LINE);
    if (!t || busy) return;
    CH.said.set(id, (CH.said.get(id) ?? 0) + 1);
    setText(""); onSay(t);
    inputRef.current?.focus();   // a click on Send or a suggestion must not leave focus on a button that is about to go (typing would walk)
    threads.set(id, [...(threads.get(id) ?? []), { id: ++mid, from: "you", text: t }]);
    setStatus(`${nm} is thinking…`); setLive(null); setElapsed(0); force((x) => x + 1);
    ctl.current = new AbortController();
    try {
      await askStream(id, t, {
        status: setStatus,
        token: (acc) => { setLive(acc); onStream(id, acc); },
        done: (m) => { threads.set(id, [...(threads.get(id) ?? []), m]); if (m.from === "npc") { onStream(id, m.text); applyMeta(m.meta, id); } },
      }, nm, ctl.current.signal);
    } catch (e) {
      if (e instanceof NotSent) {
        threads.set(id, [...(threads.get(id) ?? []).filter((m, i, a) => !(i === a.length - 1 && m.from === "you")), { id: ++mid, from: "system", text: e.message }]);
        CH.said.set(id, Math.max(0, (CH.said.get(id) ?? 1) - 1)); setText(t);
      } else if ((e as Error).name !== "AbortError") threads.set(id, [...(threads.get(id) ?? []), { id: ++mid, from: "system", text: friendly(nm) }]);
    }
    setStatus(null); setLive(null); force((x) => x + 1);
    emit(EV.refresh);   // a finished reply can earn or start a key: the shell re-reads the game state
    setTimeout(() => onStream(id, null), 9000);
  };

  return (
    <aside className="g-root g-chat g-panel" role="dialog" aria-label={`Talk to ${npc.name}`}>
      <header>
        <Portrait id={id} name={String(npc.name)} />
        <div className="g-chat-id"><h2 className="g-display">{npc.name}</h2><p>{npc.role}, {placeName(npc.place)}</p></div>
        <button className="g-x" onClick={onClose} aria-label="Close chat (Esc)" title="Close (Esc)"><X size={18} strokeWidth={2.5} aria-hidden="true" /></button>
      </header>
      <div className="g-chat-log" aria-live="polite" ref={logRef}>
        {msgs.length === 0 && <p className="g-chat-empty">Say hello to {nm}. They are an AI character and will answer in their own words.</p>}
        {msgs.map((m) => (
          m.from === "system" ? <p key={m.id} className="g-sysnote" role="status">{m.text}</p> :
          <div key={m.id} className={`g-msg ${m.from}`}>
            <div className="g-bub">{m.from === "guard" && <b>{m.verdict ? "Message not sent" : "Not sent"}</b>}<p>{m.text}</p>{m.meta && <MetaCard m={m.meta} />}</div>
          </div>
        ))}
        {busy && (
          <div className="g-msg npc"><div className="g-bub">
            {live ? <p>{live}<span className="g-caret" /></p> : <div className="g-typing" aria-label={`${nm} is typing`}><i /><i /><i /></div>}
            <small role="status">{status}{elapsed >= 6 ? ` ${elapsed} s` : ""}</small>
          </div></div>
        )}
        <div ref={end} />
      </div>
      {chips.length > 0 && !busy && <div className="g-chips g-asks"><span>You could ask:</span>{chips.map((s) => <button className="g-chip" key={s} onClick={() => void send(s)}>{s}</button>)}</div>}
      {!chips.length && askChips && askChips.length > 0 && !busy && <div className="g-chips"><span>Ask:</span>{askChips.map((s) => <button className="g-chip" key={s} onClick={() => void send(s)}>{s}</button>)}</div>}
      {msgs.length === 0 && !chips.length && !askChips?.length && <div className="g-chips">{suggestions.map((s) => <button className="g-chip" key={s} onClick={() => void send(s)}>{s}</button>)}</div>}
      <form className="g-chat-in" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Say something to ${nm}`} aria-label={`Message ${nm}`} ref={inputRef} readOnly={busy} maxLength={MAX_LINE} autoFocus />
        <button type="submit" className="g-btn primary sm" disabled={busy || !text.trim()} aria-label="Send"><Send size={15} strokeWidth={2.5} aria-hidden="true" />Send</button>
      </form>
      <p className="g-chat-hint"><kbd className="g-kbd">Enter</kbd> to send · <kbd className="g-kbd">Esc</kbd> to close</p>
    </aside>
  );
}
