import { HAIR, SKIN, hash } from "../../avatar";
import type { Acc } from "./gear";

/* Who wears what. A Look is the full recipe for one person; lookFor() builds one deterministically from the id and the job,
   and LOOKS holds the hand-made ones (villains, key holders). No labels: the story bible's tells are clothes and props only. */
export const MODELS = ["Male_Casual", "Male_LongSleeve", "Male_Shirt", "Male_Suit", "Female_Alternative", "Female_Casual", "Female_Dress", "Female_TankTop"] as const;
export type ModelName = (typeof MODELS)[number];
export interface Look {
  model: ModelName;
  cloth: string;          // shirt, dress, tee
  outer?: string;         // jacket, cardigan, coat (models that have one)
  pants?: string; shoes?: string; hair?: string; skin?: string; tie?: string; accent?: string; iris?: string;
  acc?: Acc[];
  height?: number;        // metres
  width?: number;         // 1 = normal
  bald?: boolean;
  stoop?: number;         // radians of forward lean for older people
  female?: boolean;
}
export type Kind = "npc" | "director" | "player" | "visitor";

export const FEMALE = new Set("anna cathy diane grace karen lucy donna julie laura lily olivia emma helen monica nina susan alice amber chloe diana hannah holly janet jessica katie linda maria mia nancy rachel rebecca sarah zoe dolly marguerite".split(" "));
const MALE = new Set("tim greg michael paul robert aaron adam andrew craig dennis joshua richard ryan steve tyler ben carl chris danny eric frank george jake john kevin leo mark oliver tony walter nick gideon pip".split(" "));
const OLDER = new Set("george marguerite gideon john paul richard mayor susan dennis walter frank".split(" "));

export const LOOKS: Record<string, Look> = {
  gideon: { model: "Male_Suit", cloth: "#8b8e95", pants: "#45464e", shoes: "#2b2b30", hair: "#9a9aa0", skin: "#f1cfae", tie: "#d6a21a", acc: ["stamp", "squareglasses"], height: 1.7, stoop: 0.05 },
  dolly: { model: "Female_Alternative", cloth: "#e8dfd0", outer: "#1f9a98", pants: "#2c3340", shoes: "#2b2b30", hair: "#c9b79a", skin: "#e9b98f", acc: ["quilt", "curls", "pearls", "trolley"], accent: "#1f9a98", female: true },
  pip: { model: "Male_Casual", cloth: "#4b73ad", pants: "#3a5b8c", shoes: "#c9c0ad", hair: "#5a3a22", skin: "#e9b98f", acc: ["beanie", "patches", "whistle", "stubble"], height: 1.58, width: 0.95 },
  marguerite: { model: "Female_Alternative", cloth: "#cdbfe0", outer: "#7e4fb0", pants: "#3d3548", shoes: "#2b2530", hair: "#e4e2e6", skin: "#f1cfae", acc: ["bun", "pearls", "pin", "torch", "glasses"], height: 1.5, stoop: 0.14, female: true },
  grace: { model: "Female_Alternative", cloth: "#f1efe8", outer: "#3f8f5d", pants: "#3a3328", hair: "#6b3f22", acc: ["glasses", "pen", "bun", "lanyard"], accent: "#3f8f5d", female: true },
  michael: { model: "Male_Suit", cloth: "#243a63", pants: "#1f2638", hair: "#2b1d14", tie: "#b3262b", acc: ["briefcase", "moustache"] },
  helen: { model: "Female_Casual", cloth: "#6a4fb0", pants: "#2a2f3a", hair: "#2b1d14", acc: ["glasses", "lanyard", "laptopbag", "ponytail"], accent: "#e6a23a", female: true },
  george: { model: "Male_Casual", cloth: "#a9c8e6", pants: "#9bb9d6", shoes: "#d8d8dc", hair: "#e6e6ea", skin: "#e9c4a0", acc: ["gown", "slippers", "stubble"], height: 1.62, stoop: 0.12 },
  karen: { model: "Female_Alternative", cloth: "#46689b", outer: "#22385f", pants: "#1b2538", shoes: "#14161c", hair: "#3a2418", acc: ["policecap", "badge", "belt", "radio", "bun"], female: true },
};

const CASUAL = ["#c4503a", "#3f7f94", "#d9a93a", "#7a5aa8", "#4f8a5a", "#d47a8c", "#8a6a4a", "#5a78b8", "#e8e2d4", "#2f6f8f", "#b8523a", "#6a8f4a", "#e07a2e", "#8a8f99"];
const OUTER = ["#3a4a63", "#5a4a3a", "#2f3a30", "#6a3a44", "#4a4f5a", "#8a7a5a"];
const PANTS = ["#2a2f3a", "#3a5b8c", "#4a3a30", "#b49a6e", "#26262b", "#5a6270", "#3a4a38", "#6a5a48"];
const SHOES = ["#1c1c20", "#4a3a2c", "#e8e4dc", "#7a3a2a", "#2a3a5a"];
const IRIS = ["#5a3a22", "#5a3a22", "#6b4a2a", "#3f6f9a", "#4f7f55"];
const SUIT = ["#2a3a5a", "#33363f", "#4a4a52", "#243a63", "#3a3330"];
const TIES = ["#b3262b", "#2f5f9a", "#2f7a52", "#6a3a8a", "#d6a21a", "#2a2a30"];

const has = (r: string, ...k: string[]) => k.some((x) => r.includes(x));

export function lookFor(id: string, role: string, kind: Kind): Look {
  if (kind === "player") return { model: "Male_LongSleeve", cloth: "#e07a2e", pants: "#26324a", shoes: "#f1efe8", hair: "#3a2418", skin: "#e9b98f", acc: ["backpack", "scarf"], accent: "#8a5a2e", height: 1.66 };
  if (kind === "director") return { model: "Male_Suit", cloth: "#1d2a4a", pants: "#161c2c", tie: "#c9a43a", hair: "#2b1d14", acc: ["glasses"], height: 1.7 };
  if (LOOKS[id]) return LOOKS[id];
  const h = hash(id), r = role.toLowerCase();
  const pick = <T,>(a: readonly T[], sh = 0): T => a[((h >>> sh) ^ (h >>> (sh + 7))) % a.length];
  const female = FEMALE.has(id) || (!MALE.has(id) && (h & 1) === 1);
  const older = OLDER.has(id) || has(r, "retired", "mayor", "head librarian");
  const base: Look = { model: "Male_Casual", cloth: pick(CASUAL, 3), pants: pick(PANTS, 5), shoes: pick(SHOES, 8), female };
  const L = base;
  const M = (m: ModelName[], f: ModelName[]) => (female ? pick(f, 11) : pick(m, 11));
  const acc: Acc[] = [];
  const rnd = (n: number, sh: number) => ((h >>> sh) % n);
  if (has(r, "police", "officer") && !has(r, "compliance", "permits", "health", "records")) {   // uniform
    L.model = female ? "Female_Alternative" : "Male_LongSleeve"; L.cloth = "#46689b"; L.outer = "#22385f"; L.pants = "#1b2538"; L.shoes = "#14161c"; acc.push("policecap", "badge", "belt", "radio");
  } else if (has(r, "cadet", "dispatcher")) {
    L.model = female ? "Female_Alternative" : "Male_LongSleeve"; L.cloth = "#7a9bc4"; L.outer = "#22385f"; L.pants = "#1b2538"; acc.push("badge", "belt", "headset");
  } else if (has(r, "doctor")) {
    L.model = female ? "Female_Alternative" : "Male_Suit"; L.cloth = "#e9eef0"; L.outer = "#f4f6f6"; L.pants = "#2a2f3a"; L.tie = "#3f7f94"; acc.push("stethoscope", "lanyard"); if (rnd(2, 4)) acc.push("glasses");
  } else if (has(r, "nurse", "midwife")) {
    L.model = female ? "Female_Casual" : "Male_Shirt"; const sc = pick(["#4fb3a9", "#5a9bd0", "#8a6ab8"], 2); L.cloth = sc; L.pants = sc; L.shoes = "#e8e4dc"; acc.push("lanyard", "stethoscope");
  } else if (has(r, "mechanic")) {
    L.model = female ? "Female_Casual" : "Male_Shirt"; const oc = pick(["#2b4a7a", "#3a4a38", "#6a3a2a"], 2); L.cloth = oc; L.pants = oc; L.shoes = "#2a2220"; acc.push(female ? "headband" : "cap", "keys"); L.accent = "#c4503a";
  } else if (has(r, "ranger", "groundskeeper", "maintenance")) {
    L.model = female ? "Female_TankTop" : "Male_Shirt"; L.cloth = "#6b8a45"; L.pants = "#4a4030"; L.shoes = "#3a2c20"; acc.push(has(r, "head park ranger", "ranger") ? "rangerhat" : "cap", "vest"); L.accent = "#6b8a45";
  } else if (has(r, "caretaker")) {
    L.model = "Male_Shirt"; L.cloth = "#6d7480"; L.pants = "#3a4048"; acc.push("keys", "cap"); L.accent = "#3a4048";
  } else if (has(r, "technician")) {
    L.model = "Male_Casual"; L.cloth = "#26262b"; L.pants = "#26262b"; acc.push("headset", "keys");
  } else if (has(r, "chef")) {
    L.model = female ? "Female_Casual" : "Male_Shirt"; L.cloth = "#f4f1ea"; L.pants = "#3a3a3f"; acc.push("chefhat", "apron"); L.accent = "#f4f1ea";
  } else if (has(r, "butcher")) {
    L.model = "Male_Casual"; L.cloth = "#d8d4c8"; L.pants = "#3a3a3f"; acc.push("butcherapron", "flatcap"); if (h % 2) acc.push("moustache");
  } else if (has(r, "barista", "waitress", "café owner", "pastry", "diner owner")) {
    L.model = female ? "Female_Casual" : "Male_Casual"; L.accent = has(r, "diner", "waitress") ? "#b3262b" : "#8a5a3a"; acc.push("apron");
  } else if (has(r, "swim", "personal trainer", "trainer")) {
    L.model = female ? "Female_TankTop" : "Male_Casual"; L.cloth = pick(["#e0603f", "#3f9fd0", "#4fb36a", "#e0b43a"], 2); L.pants = "#26262b"; L.shoes = "#e8e4dc"; acc.push("whistle", rnd(2, 6) ? "headband" : "cap"); L.accent = "#e8e4dc";
  } else if (has(r, "mayor")) {
    L.model = female ? "Female_Alternative" : "Male_Suit"; L.cloth = "#f1efe8"; L.outer = "#5a2f6a"; L.pants = "#2a2330"; L.tie = "#c9a43a"; acc.push("pearls", "badge");
  } else if (has(r, "bank", "teller", "accountant", "compliance", "clerk", "secretary", "principal", "theatre manager", "inspector", "permits", "store manager", "events", "software lead")) {
    L.model = female ? "Female_Alternative" : "Male_Suit"; const sc = pick(SUIT, 2); L.cloth = female ? pick(["#f1efe8", "#c4d6e8", "#e8c4c4", "#d8e8d0"], 4) : sc; L.outer = sc; L.pants = female ? sc : "#1f2638"; L.tie = pick(TIES, 6);
    acc.push(...(female ? [rnd(2, 5) ? "pearls" : "scarf"] : [rnd(3, 5) === 0 ? "briefcase" : "lanyard"]) as Acc[]); if (rnd(3, 9) === 0) acc.push("glasses"); L.accent = pick(["#c9a43a", "#b3262b", "#2f7a52"], 3);
    if (has(r, "inspector")) acc.push("clipboard");
  } else if (has(r, "teacher", "librarian", "library assistant", "records")) {
    L.model = female ? "Female_Alternative" : "Male_LongSleeve"; L.cloth = pick(["#f1efe8", "#c4d6e8"], 3); L.outer = pick(["#8a4756", "#4a6a8a", "#5a7a4a", "#8a6a4a", "#6a4a7a"], 2); if (!female) L.cloth = pick(["#8a4756", "#4a6a8a", "#5a7a4a"], 2); acc.push(rnd(4, 2) ? "glasses" : "squareglasses", female ? "lanyard" : "satchel"); L.accent = "#6a4a2a";
  } else if (has(r, "developer", "engineer", "software", "qa ", "tester")) {
    L.model = female ? "Female_Casual" : "Male_LongSleeve"; L.cloth = pick(["#4a5568", "#2f6f8f", "#6a4fb0", "#3a4a38"], 2); acc.push("lanyard", rnd(2, 3) ? "glasses" : "laptopbag"); L.accent = "#e6a23a";
  } else if (has(r, "student")) {
    L.model = "Female_Casual"; acc.push("backpack"); L.accent = pick(["#e0a63f", "#d47a8c", "#3f7f94"], 2);
  } else if (has(r, "musician")) {
    L.model = "Male_Casual"; L.cloth = "#2a2a30"; acc.push("guitar", "beanie"); L.accent = "#3a3a44";
  } else if (has(r, "driver")) {
    L.model = female ? "Female_Casual" : "Male_Shirt"; L.cloth = "#d48a3c"; L.pants = "#2a2f3a"; acc.push("cap", "lanyard"); L.accent = "#2a2f3a";
  } else if (has(r, "reporter", "editor", "blogger", "promoter", "announcer", "buyer")) {
    L.model = female ? pick(["Female_Casual", "Female_Dress", "Female_TankTop"], 2) : pick(["Male_Casual", "Male_Shirt", "Male_LongSleeve"], 2);
    acc.push(has(r, "reporter", "editor") ? "satchel" : rnd(2, 3) ? "tote" : "lanyard"); if (has(r, "announcer")) acc.push("headset"); L.accent = pick(["#d9a93a", "#3f7f94", "#c4503a"], 4);
  } else {
    L.model = M(["Male_Casual", "Male_LongSleeve", "Male_Shirt"], ["Female_Casual", "Female_Dress", "Female_TankTop", "Female_Alternative"]);
    if (L.model === "Female_Alternative") L.outer = pick(OUTER, 6);
    const extra = rnd(9, 10); if (extra === 0) acc.push("backpack"); else if (extra === 1) acc.push("tote"); else if (extra === 2) acc.push("satchel"); else if (extra === 3) acc.push("glasses"); else if (extra === 4) acc.push("cap"); else if (extra === 5) acc.push("scarf"); L.accent = pick(["#d9a93a", "#3f7f94", "#c4503a", "#6a8f4a"], 4);
  }
  // models that only have one outfit piece take the cloth colour; suits keep a white shirt when no tie colour is used
  if (L.model === "Female_Dress" && !L.cloth) L.cloth = pick(CASUAL, 3);
  // hair, beard, glasses by hash
  const gold = rnd(7, 12);
  L.hair = older ? pick(["#d8d8de", "#a9a9b0", "#8f8f95"], 3) : HAIR[((h >>> 4) % HAIR.length)];
  void gold;
  L.skin = SKIN[((h >>> 8) % SKIN.length)];
  L.iris = pick(IRIS, 13);
  if (!has(r, "doctor") && L.skin === SKIN[5]) L.hair = pick(["#1a120c", "#2b1d14", "#1a120c"], 3);
  if (female) {
    const st = rnd(8, 14);
    if (!acc.some((a) => ["policecap", "chefhat", "headset", "rangerhat", "beanie", "cap", "headband", "flatcap"].includes(a)) || st > 4) { if (st === 0) acc.push("bun"); else if (st === 1) acc.push("ponytail"); else if (st === 2) acc.push("longhair"); else if (st === 3) acc.push(rnd(2, 20) ? "afro" : "curls"); }
    if (acc.includes("chefhat") || acc.includes("policecap")) { const i = acc.findIndex((a) => ["afro", "longhair", "curls"].includes(a)); if (i >= 0) acc.splice(i, 1); }
  } else {
    const st = rnd(10, 14);
    if (st === 0 && !acc.some((a) => ["cap", "beanie", "policecap", "chefhat", "rangerhat", "hardhat", "flatcap"].includes(a))) L.bald = true;
    else if (st === 1 || st === 2) acc.push(older ? "moustache" : "beard"); else if (st === 3) acc.push("stubble"); else if (st === 4) acc.push("moustache");
    if (rnd(6, 17) === 0 && !acc.some((a) => ["glasses", "squareglasses", "sunglasses"].includes(a)) && !acc.includes("beard")) acc.push("sunglasses");
  }
  if (!female && L.model === "Male_Suit" && !L.tie) L.tie = pick(TIES, 6);
  if (older) L.stoop = 0.07;
  L.acc = acc;
  L.height = (female ? 1.52 : 1.6) + ((h >>> 3) % 11) / 100;
  L.width = 0.92 + ((h >>> 15) % 17) / 100;
  return L;
}
