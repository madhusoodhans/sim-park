/** Player-facing copy. The game server (content/escape.json via GET /api/game/content) owns the words; these are the same words as a fallback. */
import { useMemo } from "react";
import type { J } from "../api";
import { useGame } from "./state";

export interface Copy {
  title: string; tagline: string; smallprint: string;
  intro: { text: string; place: string | null }[];
  howto: { title: string; points: string[]; warning: string; controls: [string, string][] };
  tips: Record<string, string>;
  firstTask: string;
  pause: { text: string; behind: string };
  ending: { title: string; text: string };
}

export const FALLBACK: Copy = {
  title: "Escape Sim Park",
  tagline: "Every day on this island is the same day. Find a way off.",
  smallprint: "Every person here is an AI character. Talk to them like you would to a real person.",
  intro: [
    { text: "You sailed to Sim Park, a small island, in your own little boat. The engine died as you reached the jetty.", place: null },
    { text: "At the Boatyard, Joshua wipes his hands. \"Part comes tomorrow.\"", place: "garage" },
    { text: "You sleep at the Motel. Tim hands you the key to room 6.", place: "gym" },
    { text: "You wake up and it is the same day again. Every time you sail out, the sea brings you back to the jetty. Day 1.", place: "gym" },
  ],
  howto: {
    title: "How to get off the island",
    points: [
      "The old motor boat at the Harbour is your way out. It needs 5 keys to start.",
      "Five people on the island each hold one key. They will not just hand it over. Talk to them, ask questions and work out what each one needs.",
      "When you have all 5 keys, go to the boat at the Harbour and use it.",
      "A day lasts 8 minutes. At midnight the day starts again at the Motel. Keys you have earned stay with you.",
    ],
    warning: "Not everyone wants you to leave. Some people will lie to you. Ask more than one person.",
    controls: [["Arrow keys or W A S D", "walk"], ["Space", "talk to the nearest person (E picks the next one)"], ["Enter", "send your message"], ["Esc", "pause menu"]],
  },
  tips: {
    near_person: "Press Space to talk to the person in front of you.",
    chat_open: "Just type. Ask anything: what is going on, who to see, what they know.",
    key_started: "This person holds a key. Find out what they want before they will give it.",
    key_earned: "One key earned. The objective at the top shows your next lead.",
    night: "Night is falling. At midnight the day starts again. Keys you have earned stay with you.",
    approach: "Someone wants a word. Press Space to answer, or just walk away.",
    all_keys: "You have all five keys. Go to the boat at the Harbour and press Space.",
    boat_near: "This is the boat. It needs all five keys.",
  },
  firstTask: "Go to the Cafe and talk to Cathy. She has been here longer than anyone.",
  pause: { text: "Paused. The clock has stopped.", behind: "See the AI behind the island: the characters, the models and how each conversation was routed." },
  ending: { title: "You're out.", text: "You put the five keys in the old motor boat. The engine coughs, catches and runs. You cast off from the Harbour jetty and this time the sea lets you go. Sim Park gets smaller behind you, and the sun is still up. Tomorrow is a different day." },
};

/** The old town story ("car", "garage") must not show up: the island intro mentions a boat or a jetty. */
const islandIntro = (a: J[] | undefined) => Array.isArray(a) && a.length > 0 && a.some((b) => /boat|jetty|island/i.test(String(b.text)));

export function mergeCopy(c: J | undefined, ending?: J | null): Copy {
  const x = c ?? {};
  return {
    title: x.title || FALLBACK.title,
    tagline: x.tagline && /island|way off/i.test(x.tagline) ? x.tagline : FALLBACK.tagline,
    smallprint: FALLBACK.smallprint,
    intro: islandIntro(x.intro) ? x.intro : FALLBACK.intro,
    howto: x.how_to_play?.points?.length ? { ...FALLBACK.howto, ...x.how_to_play } : FALLBACK.howto,
    tips: { ...FALLBACK.tips, ...(x.tips ?? {}) },
    firstTask: x.first_task || FALLBACK.firstTask,
    pause: { text: x.pause?.text || FALLBACK.pause.text, behind: x.pause?.behind || FALLBACK.pause.behind },
    ending: { title: ending?.title || x.ending?.title || FALLBACK.ending.title, text: ending?.text || x.ending?.text || FALLBACK.ending.text },
  };
}

export function useCopy(): Copy {
  const { content, game } = useGame();
  return useMemo(() => mergeCopy(content, game?.ending), [content, game?.ending]);
}

/** split "5 keys" / "8 minutes" out of a sentence so it can be set in bold */
export function emphasise(text: string): (string | { b: string })[] {
  const out: (string | { b: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(/\b(\d+ keys?|all \d+ keys|\d+ minutes)\b/gi)) {
    out.push(text.slice(last, m.index)); out.push({ b: m[0] }); last = (m.index ?? 0) + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter((s) => s !== "");
}
