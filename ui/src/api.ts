import { useEffect, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type J = any;

export async function getJSON<T = J>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal, cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status}`);
  return (await r.json()) as T;
}

export async function postJSON<T = J>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) { let m = ""; try { m = String((await r.json())?.message ?? ""); } catch { /* not json */ } throw new Error(m || `${r.status}`); }   // the server's own sentence when it sent one
  return (await r.json()) as T;
}

export interface Poll<T> { data: T | null; error: string | null; loading: boolean; missing: boolean; }

/** Poll a URL every `ms`. A 404 sets `missing` (endpoint not deployed yet) and backs off. */
export function usePoll<T = J>(url: string | null, ms: number, deps: unknown[] = []): Poll<T> {
  const [st, setSt] = useState<Poll<T>>({ data: null, error: null, loading: true, missing: false });
  useEffect(() => {
    if (!url) return;
    let stop = false;
    let timer: number | undefined;
    const ctl = new AbortController();
    const tick = async () => {
      let wait = ms;
      try {
        const d = await getJSON<T>(url, ctl.signal);
        if (!stop) setSt({ data: d, error: null, loading: false, missing: false });
      } catch (e: any) {
        if (stop) return;
        const missing = String(e?.message) === "404";
        if (missing) wait = Math.max(ms, 15000);
        setSt((p) => ({ data: missing ? null : p.data, error: String(e?.message ?? e), loading: false, missing }));
      }
      if (!stop) timer = window.setTimeout(tick, wait);
    };
    tick();
    return () => { stop = true; ctl.abort(); if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ms, ...deps]);
  return st;
}

/** SSE with reconnect; a null url keeps it closed. handlers: event name -> fn(parsed json). Returns connection state. */
export function useSSE(url: string | null, handlers: Record<string, (d: J) => void>): boolean {
  const [up, setUp] = useState(false);
  const h = useRef(handlers);
  h.current = handlers;
  useEffect(() => {
    if (!url) { setUp(false); return; }
    let es: EventSource | null = null;
    let stop = false;
    let retry = 1000;
    let timer: number | undefined;
    const open = () => {
      es = new EventSource(url);
      es.onopen = () => { retry = 1000; setUp(true); };
      es.onerror = () => {
        setUp(false);
        es?.close();
        if (!stop) { timer = window.setTimeout(open, retry); retry = Math.min(retry * 2, 30000); }
      };
      for (const name of Object.keys(h.current)) {
        es.addEventListener(name, (ev) => {
          try { h.current[name](JSON.parse((ev as MessageEvent).data)); } catch { /* ignore bad frame */ }
        });
      }
    };
    open();
    return () => { stop = true; if (timer) clearTimeout(timer); es?.close(); };
  }, [url]);
  return up;
}

export const T = "/t";
export const W = "/w";

export function median(a: number[]): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function pctile(a: number[], p: number): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}
export const fmt = (v: number | null | undefined, d = 0): string =>
  v == null || Number.isNaN(v) ? "-" : v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
export const fmtK = (v: number | null | undefined): string => {
  if (v == null) return "-";
  if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
  if (v >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + "k";
  return String(Math.round(v));
};
export function clockStr(hour: number | undefined): string {
  if (hour == null) return "--:--";
  const h = Math.floor(hour) % 24, m = Math.floor((hour % 1) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
export function ago(ts: number, now: number): string {
  const s = Math.max(0, now / 1000 - ts);
  if (s < 90) return `${Math.round(s)}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
