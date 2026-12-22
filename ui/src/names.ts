import type { J } from "./api";

export const PLACE_NAMES: Record<string, string> = {
  cafe: "Café", supermarket: "General Store", city_hall: "Town Hall", library: "Library", hospital: "Hospital", gym: "Motel", garage: "Boatyard",
  restaurant: "Diner", park: "Village Green", bank: "Bank", office: "Tech Office", theatre: "Harbour", police: "Police Station", school: "School", homes: "Cottages", projector: "The boat",
};
export const town = { name: "Questopia" };
/** the API's place names win when it serves them (call from the world poll) */
export function setWorld(w: { name?: string; places?: { id: string; name: string }[] } | null | undefined) {
  if (!w) return;
  if (w.name) town.name = w.name;
  const places = w.places;
  if (!places) return;
  for (const p of places) if (p.id in PLACE_NAMES && p.name && !/^[a-z_]+$/.test(p.name) && p.name.length < 22) PLACE_NAMES[p.id] = p.name;
}
export const placeName = (id: string | null | undefined): string =>
  id ? PLACE_NAMES[id] ?? id.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Somewhere";
/** "in the Bakery" / "at the Market" style phrase */
export const placeAt = (id: string | null | undefined): string => {
  const n = placeName(id);
  return n === "Homes" ? "at home" : `at the ${n.toLowerCase()}`;
};
export const first = (name: string | undefined): string => (name ?? "").split(/\s+/)[0] || "Someone";

export type NpcMap = Map<string, J>;
export const who = (id: string | null | undefined, m: NpcMap, withRole = false): string => {
  if (!id) return "Someone";
  if (id === "director") return "The director";
  if (id === "player") return "A visitor";
  const n = m.get(id);
  if (!n) return id.startsWith("v:") ? "A visitor" : id;
  return withRole ? `${first(n.name)} the ${n.role}` : first(n.name);
};

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const dj = (e: J): J => { try { return JSON.parse(e.data_json ?? "{}") ?? {}; } catch { return {}; } };

export type StoryKind = "talk" | "move" | "director" | "guard" | "visitor" | "trade" | "work";
export interface StoryLine { id: number; kind: StoryKind; head: string; quote?: string; tone?: "bad" | "good"; ts: number; npc?: string }

/** Turn a raw engine event into one plain-language line, or null to hide it. */
export function story(e: J, m: NpcMap, seen: Set<string>): StoryLine | null {
  const base = { id: e.id, ts: e.ts, npc: e.npc as string | undefined };
  const intro = (id: string) => { const full = !seen.has(id); seen.add(id); return who(id, m, full); };
  const d = dj(e);
  switch (e.kind) {
    case "say": {
      if (!e.text || e.npc === "player") return null;
      const a = intro(e.npc);
      const t = e.target && e.target !== "all" ? (e.target.startsWith("v:") ? "a visitor" : who(e.target, m)) : null;
      return { ...base, kind: "talk", head: t ? `${a} is telling ${t}` : `${a} says to everyone`, quote: clip(e.text, 200) };
    }
    case "move": {
      const to = String(e.text ?? "").split("->").pop()?.trim();
      if (!to) return null;
      return { ...base, kind: "move", head: `${who(e.npc, m)} walked to the ${placeName(to).toLowerCase()}` };
    }
    case "director": {
      const text = String(e.text ?? "");
      if (d.op === "fallback" || text === "(no reply)") return null;
      if (d.op === "nudge") return { ...base, kind: "director", head: `The director nudged ${who(e.target, m)}`, quote: clip(text.replace(/^NUDGE \w+:\s*/, ""), 200) };
      if (d.op === "inject_event") return { ...base, kind: "director", head: "The director started a new event", quote: clip(text.replace(/^EVENT\s*/, ""), 200) };
      if (d.op === "close_thread") return { ...base, kind: "director", head: "The director wrapped up a storyline", quote: clip(text, 160) };
      return { ...base, kind: "director", head: "The director checked in on the town", quote: clip(text, 200) };
    }
    case "guard": {
      const blocked = d.blocked === true || /^BLOCKED/.test(String(e.text));
      const line = String(e.text ?? "").replace(/^(BLOCKED|passed) \([^)]*\)\s*/, "");
      return { ...base, kind: "guard", tone: blocked ? "bad" : "good", head: blocked ? `The guard blocked a visitor's message to ${who(e.npc, m)} (${d.verdict ?? "unsafe"})` : `The guard let a visitor's message through to ${who(e.npc, m)}`, quote: clip(line, 140) };
    }
    case "visitor": {
      const t = String(e.text ?? "");
      if (/ arrives at /.test(t)) return { ...base, kind: "visitor", head: `${t.replace(/ at (.*)$/, "")} at the ${placeName(e.place).toLowerCase()}` };
      return { ...base, kind: "visitor", head: `A visitor speaks to ${who(e.target, m)}`, quote: clip(t.replace(/^[^:]+:\s*/, ""), 160) };
    }
    case "trade": return { ...base, kind: "trade", head: `${who(e.npc, m)} made a deal`, quote: clip(String(e.text ?? ""), 140) };
    case "work": return { ...base, kind: "work", head: `${who(e.npc, m)} is working`, quote: clip(String(e.text ?? ""), 140) };
    default: return null;
  }
}

/** one plain sentence for what an NPC is doing right now */
export function doingNow(n: J | undefined): string {
  if (!n) return "";
  if (!n.active) return "Asleep";
  if (n.task) return `Working on a ${n.task.skill ?? "work"} task`;
  const a = String(n.activity ?? "");
  if (a === "thinking") return "Thinking about what to do next";
  if (a.startsWith("walking")) return `Walking to the ${placeName(a.split(" ").pop())}`;
  if (a === "waking up") return "Waking up";
  return "Just spoke, now between turns";
}

/** replace backend place display names inside free text with the plain names ("Questopia Library" -> "the library") */
export function plainPlaces(text: string, places: J[] | undefined): string {
  if (!text || !places?.length) return text;
  let out = text;
  for (const p of [...places].sort((a, b) => b.name.length - a.name.length)) {
    const esc = String(p.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(\\bthe\\s+)?${esc}`, "gi"), `the ${placeName(p.id).toLowerCase()}`);
  }
  return out;
}

/** the visitor's name (from the access form / game state); "You" until known */
let pname = ((): string => { try { return localStorage.getItem("escape.name") || "You"; } catch { return "You"; } })();
export const playerName = (): string => pname;
export function setPlayerName(n: string) { if (!n || n === pname) return; pname = n; try { localStorage.setItem("escape.name", n); } catch { /* ignore */ } }
