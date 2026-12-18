import type { ReactNode } from "react";

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export const SKIN = ["#f6d3b3", "#e9b98f", "#d49a6a", "#b7794b", "#8d5a38", "#6b4229"];
export const HAIR = ["#2b1d14", "#5a3a22", "#a2632b", "#d8b15a", "#8f8f95", "#b8472a", "#3b3b4f"];

type Cue = { torso: string; hat?: ReactNode; face?: ReactNode; label: string };

/** role keywords to a visual cue (hat or tool) and a torso colour */
export function cueFor(role: string): Cue {
  const r = role.toLowerCase();
  const has = (...k: string[]) => k.some((x) => r.includes(x));
  const glasses = <g fill="none" stroke="#2b2b30" strokeWidth="1"><circle cx="-3.5" cy="-22" r="3" /><circle cx="3.5" cy="-22" r="3" /><path d="M-0.5 -22 h1" /></g>;
  const cap = (c: string) => <g><path d="M-8.5 -27 Q0 -37 8.5 -27 Z" fill={c} /><rect x="-9" y="-28" width="19" height="2.4" rx="1.2" fill={c} opacity=".85" /></g>;
  if (has("chef", "cook", "barista", "caf", "baker")) return { label: "apron", torso: "#c98a5a" };
  if (has("doctor", "nurse", "medical")) return { label: "scrubs", torso: "#7cc4bd" };
  if (has("police", "officer", "detective")) return { label: "police cap", torso: "#3f5f8f", hat: cap("#2b3f63") };
  if (has("mechanic", "garage")) return { label: "overalls", torso: "#3d5f9a" };
  if (has("coach", "trainer", "fitness", "gym")) return { label: "sportswear", torso: "#e0603f" };
  if (has("teacher", "professor", "tutor")) return { label: "glasses", torso: "#8a6aa8", face: glasses };
  if (has("librarian", "archiv")) return { label: "glasses", torso: "#8a4756", face: glasses };
  if (has("developer", "engineer", "software", "qa", "designer", "it ", "tech")) return { label: "hoodie", torso: "#4a5568", face: glasses };
  if (has("manager", "banker", "bank", "clerk", "mayor", "secretary", "accountant", "lawyer")) return { label: "shirt and tie", torso: "#33415c" };
  if (has("ranger", "park", "gardener")) return { label: "ranger cap", torso: "#5e8f4a", hat: cap("#4a7a3a") };
  if (has("driver", "delivery", "courier")) return { label: "cap", torso: "#d48a3c", hat: cap("#b8693a") };
  if (has("student")) return { label: "backpack", torso: "#e0a63f" };
  if (has("reporter", "editor", "journalist")) return { label: "press", torso: "#d48a3c" };
  if (has("manager", "owner", "shop", "store", "cashier", "assistant")) return { label: "shirt", torso: "#3f8f94" };
  return { label: "casual", torso: "#8c8f99" };
}

/** Escape Sim Park: the same villain and key-holder looks as the 3D view (torso, hair, hat), keyed by person id. */
const beanie = <g><path d="M-8.8 -25 Q0 -38 8.8 -25 Z" fill="#f2c21b" /><rect x="-9.4" y="-26.6" width="18.8" height="3" rx="1.5" fill="#d9a50f" /><circle cx="0" cy="-35.5" r="2" fill="#f2c21b" /></g>;
const pcap = <g><path d="M-8.5 -27 Q0 -37 8.5 -27 Z" fill="#1b2a4a" /><rect x="-9" y="-28" width="19" height="2.4" rx="1.2" fill="#111a30" /></g>;
const ID_CUES: Record<string, { torso: string; hair?: string; hat?: ReactNode; face?: ReactNode }> = {
  gideon: { torso: "#8b8e95", hair: "#9a9aa0", face: <path d="M-1.6 -14.5 L0 -10 L1.6 -14.5 Z" fill="#d6a21a" /> },
  dolly: { torso: "#1f9a98", hair: "#c9b79a" },
  pip: { torso: "#4b73ad", hair: "#5a3a22", hat: beanie },
  marguerite: { torso: "#7e4fb0", hair: "#e4e2e6", face: <circle cx="-3" cy="-13" r="1.2" fill="#f6f1e6" /> },
  grace: { torso: "#3f8f5d" }, michael: { torso: "#243a63", face: <path d="M-1.6 -14.5 L0 -10 L1.6 -14.5 Z" fill="#b3262b" /> }, helen: { torso: "#6a4fb0" },
  george: { torso: "#a9c8e6", hair: "#e6e6ea" }, karen: { torso: "#22385f", hat: pcap },
};

export interface AvatarProps { id: string; role: string; director?: boolean; visitor?: boolean }

/** Drawn with its feet at (0,0), about 44 units tall. */
export function Avatar({ id, role, director, visitor }: AvatarProps) {
  const h = hash(id);
  const skin = SKIN[h % SKIN.length];
  const idc = ID_CUES[id];
  const hair = idc?.hair ?? HAIR[(h >> 4) % HAIR.length];
  const style = (h >> 8) % 6;
  const cue = visitor ? { torso: "#5b6b4f", label: "visitor" } as Cue : director ? ({ torso: "#1f2a44", label: "director" } as Cue) : idc ? ({ ...cueFor(role), torso: idc.torso, hat: idc.hat, face: idc.face } as Cue) : cueFor(role);
  const hairBack = style === 1 ? <path d="M-9.5 -22 Q-10 -34 0 -34 Q10 -34 9.5 -22 L9.5 -12 Q6 -14 6 -22 L-6 -22 Q-6 -14 -9.5 -12 Z" fill={hair} /> : null;
  const hairTop =
    style === 0 ? <path d="M-8.6 -23 Q-9 -32.5 0 -32.5 Q9 -32.5 8.6 -23 Q4 -28 -2 -27.5 Q-6 -27 -8.6 -23Z" fill={hair} /> :
    style === 1 ? <path d="M-8.8 -23 Q-9 -33 0 -33 Q9 -33 8.8 -23 Q3 -28 -8.8 -23Z" fill={hair} /> :
    style === 2 ? <g fill={hair}><path d="M-8.6 -23 Q-9 -32.5 0 -32.5 Q9 -32.5 8.6 -23 Q3 -28 -8.6 -23Z" /><circle cx="0" cy="-35" r="4" /></g> :
    style === 3 ? <g fill={hair}><circle cx="-6" cy="-28.5" r="4.4" /><circle cx="0" cy="-31.5" r="4.8" /><circle cx="6" cy="-28.5" r="4.4" /></g> :
    style === 4 ? null :
    <path d="M-8.8 -23 Q-10 -34 -1 -33 Q8 -35 8.8 -23 L8.8 -17 Q6 -20 5 -25 Q-3 -26 -8.8 -17Z" fill={hair} />;
  const showHairUnderHat = !cue.hat || style === 1;
  return (
    <g>
      <ellipse cx="0" cy="0" rx="10" ry="2.8" fill="#000" opacity=".18" />
      {director && <circle cx="0" cy="-20" r="25" fill="none" stroke="#d6a93a" strokeWidth="1.6" strokeDasharray="3 3" opacity=".9" />}
      {hairBack}
      <path d="M-9.5 0 Q-10 -13 -5.5 -14.5 L5.5 -14.5 Q10 -13 9.5 0 Z" fill={cue.torso} stroke="#000" strokeOpacity=".15" strokeWidth=".6" />
      <circle cx="0" cy="-22" r="9" fill={skin} stroke="#000" strokeOpacity=".15" strokeWidth=".6" />
      {showHairUnderHat && hairTop}
      {cue.hat && !showHairUnderHat && style !== 4 && <path d="M-8.6 -23 q0 5 1.2 6 M8.6 -23 q0 5 -1.2 6" stroke={hair} strokeWidth="2.4" fill="none" strokeLinecap="round" />}
      <circle cx="-3.2" cy="-21.5" r="1.15" fill="#2a2018" /><circle cx="3.2" cy="-21.5" r="1.15" fill="#2a2018" />
      <path d="M-2.6 -17.6 Q0 -15.6 2.6 -17.6" stroke="#2a2018" strokeWidth="1" fill="none" strokeLinecap="round" />
      <circle cx="-5.6" cy="-18.4" r="1.5" fill="#e0675a" opacity=".25" /><circle cx="5.6" cy="-18.4" r="1.5" fill="#e0675a" opacity=".25" />
      {cue.face}
      {cue.hat}
      {director && (
        <g>
          <path d="M-10 -35.5 L-6 -43 L-2 -37 L0 -44 L2 -37 L6 -43 L10 -35.5 Z" fill="#e0b43e" stroke="#a9801f" strokeWidth=".7" />
          <circle cx="0" cy="-8" r="5.6" fill="#f4e4a0" stroke="#c49a2c" strokeWidth="1" />
          <path d="M0 -12 L1.8 -8 L0 -4 L-1.8 -8 Z" fill="#c1432e" /><path d="M0 -12 L1.8 -8 L0 -8 Z" fill="#fff" opacity=".6" />
        </g>
      )}
    </g>
  );
}
