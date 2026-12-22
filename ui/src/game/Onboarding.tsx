/** First visit: one form (name, email, access key) before the title. POST /w/api/access {name, email, key} -> {ok, name} | {ok:false, field, reason}. */
import { useEffect, useRef, useState } from "react";
import { Btn } from "./ui/kit";
import { Logo } from "./screens";
import { useMenuNav } from "./nav";
import { confirm as confirmSound } from "./audio";
import { useGame } from "./state";
import { setPlayerName } from "../names";

type Field = "name" | "email" | "key";
type Gender = "male" | "female" | "";
export const checkName = (v: string): string | null => {
  const t = v.trim();
  if (t.length < 2) return "Use at least 2 characters.";
  if (t.length > 10) return "Use at most 10 characters.";
  if (!/^\p{L}[\p{L} -]*$/u.test(t)) return "Letters, spaces and - only.";
  return null;
};
export const checkEmail = (v: string): string | null => (!v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? null : "Enter a valid email address.");
export const checkKey = (v: string): string | null => (v.trim().length < 6 ? "Paste your access key." : null);
const CHECK: Record<Field, (v: string) => string | null> = { name: checkName, email: checkEmail, key: checkKey };

/** small traveller portraits for the gender cards (no photo needed: a face, hair, a casual top and the backpack straps) */
function Avatar({ g }: { g: "male" | "female" }) {
  const f = g === "female";
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill={f ? "#e98fb4" : "#59b3e6"} opacity=".35" />
      <path d={f ? "M12 64c0-14 8-22 20-22s20 8 20 22z" : "M10 64c0-14 9-22 22-22s22 8 22 22z"} fill={f ? "#d6455f" : "#2f7fc1"} />
      <path d="M22 44l-4 20M42 44l4 20" stroke="#6b4a2a" strokeWidth="4" strokeLinecap="round" />
      <rect x="27" y="35" width="10" height="9" rx="3" fill="#f0c49a" />
      <circle cx="32" cy="27" r="11" fill="#f6cfa4" />
      {f ? <path d="M20 29c-3-14 6-19 13-19 9 0 14 7 11 19-1-7-4-10-9-11-5 3-12 3-15 11zM19 30c-2 8 0 14 3 17-1-6 0-12 2-15zM45 30c2 8 0 14-3 17 1-6 0-12-2-15z" fill="#5a3320" /> : <path d="M20.5 26c-1-10 6-15 12-15 7 0 12 5 11 15-2-5-5-8-11-8s-9 3-12 8z" fill="#3c2a1e" />}
      <circle cx="28" cy="28" r="1.4" fill="#2a1a10" /><circle cx="36" cy="28" r="1.4" fill="#2a1a10" />
      <path d="M28.5 33c2 1.8 5 1.8 7 0" stroke="#a0554a" strokeWidth="1.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Onboarding() {
  const { recheck, accessInfo } = useGame();
  const [gender, setGender] = useState<Gender>("");
  const [v, setV] = useState<Record<Field, string>>({ name: "", email: "", key: "" });
  const [touched, setTouched] = useState<Record<Field, boolean>>({ name: false, email: false, key: false });
  const [server, setServer] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [gTouched, setGTouched] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const [keep, setKeep] = useState(30);   // days; 0 = no automatic deletion
  useEffect(() => { fetch("/w/api/access").then((r) => r.json()).then((j) => { if (typeof j.keep_days === "number") setKeep(j.keep_days); }).catch(() => undefined); }, []);
  const root = useRef<HTMLDivElement>(null);
  useMenuNav(root);
  const err = (f: Field) => server[f] ?? (touched[f] ? CHECK[f](v[f]) : null);
  const set = (f: Field, x: string) => { setV((o) => ({ ...o, [f]: x })); setServer((s) => ({ ...s, [f]: undefined })); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ name: true, email: true, key: true }); setGTouched(true);
    if (!gender) return;
    if ((Object.keys(CHECK) as Field[]).some((f) => CHECK[f](v[f]))) return;
    setBusy(true); setFail(null);
    try {
      const r = await fetch("/w/api/access", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: v.name.trim(), email: v.email.trim(), key: v.key.trim(), gender }) });
      let j: { ok?: boolean; name?: string; field?: Field; reason?: string; message?: string } = {};
      try { j = await r.json(); } catch { /* not json */ }
      if (j.ok) { confirmSound(); setPlayerName(j.name || v.name.trim()); recheck(); }
      else if (j.field && j.field in CHECK) setServer({ [j.field]: j.reason || (j.field === "key" ? "That key is not valid." : "Check this field.") });
      else if (r.status === 401 || r.status === 403) setServer({ key: "That key is not valid." });
      else setFail(j.message || "The game server did not answer. Try again in a moment.");
    } catch { setFail("The game server did not answer. Try again in a moment."); }
    setBusy(false);
  };
  const row = (f: Field, label: string, p: React.InputHTMLAttributes<HTMLInputElement>, hint: string) => (
    <label className={`g-field${err(f) ? " bad" : ""}`}>
      <span className="g-field-l">{label}</span>
      <input value={v[f]} onChange={(e) => set(f, e.target.value)} onBlur={() => setTouched((t) => ({ ...t, [f]: true }))} aria-invalid={!!err(f)} aria-describedby={`ob-${f}`} disabled={busy} {...p} />
      <small id={`ob-${f}`} role={err(f) ? "alert" : undefined}>{err(f) ?? hint}</small>
    </label>
  );
  return (
    <div className="g-root g-onb" ref={root}>
      <form className="g-onb-card g-panel solid" onSubmit={submit} noValidate aria-label="Before you start">
        <Logo />
        <p className="g-onb-lead">{accessInfo.reason === "expired" ? "Your access has ended. Enter your details again to continue." : "Tell us who is playing, then paste your access key."}</p>
        {row("name", "Your name", { autoFocus: true, maxLength: 24, autoComplete: "given-name", placeholder: "Alex" }, "2 to 10 letters. This is your name on the island.")}
        <fieldset className={`g-gender${gTouched && !gender ? " bad" : ""}`} aria-describedby="ob-gender">
          <legend className="g-field-l">Your character</legend>
          <div className="g-gender-row" role="radiogroup" aria-label="Your character">
            {(["male", "female"] as const).map((g) => (
              <button key={g} type="button" role="radio" aria-checked={gender === g} className="g-gcard" disabled={busy} onClick={() => { setGender(g); setGTouched(true); }}><Avatar g={g} />{g === "male" ? "Male" : "Female"}</button>
            ))}
          </div>
          <small id="ob-gender" role={gTouched && !gender ? "alert" : undefined}>{gTouched && !gender ? "Choose Male or Female." : "Pick who you will be on the island. You can change it in Settings."}</small>
        </fieldset>
        {row("email", "Email (optional)", { type: "email", autoComplete: "email", placeholder: "you@example.com" }, "")}
        {row("key", "Access key", { type: "password", autoComplete: "off", spellCheck: false, placeholder: "Paste your key" }, "Paste the key you were given.")}
        {fail && <p className="g-onb-fail" role="alert">{fail}</p>}
        <Btn variant="primary" size="lg" type="submit" disabled={busy}>{busy ? "Checking…" : "Start"}</Btn>
        <p className="g-onb-lead" style={{ fontSize: ".8rem", textAlign: "left", fontWeight: 600 }}>
          <b>What we store.</b> Your name, your email if you give one (it is optional), and your game progress, until the host deletes them. What you write to villagers, a shortened network address, your country and your browser type are {keep > 0 ? `deleted after ${keep} days` : "kept until the host deletes them"}. Backups and technical logs can hold a copy a little longer. If you win, your name is shown on the leaderboard. Please do not type private details in the game.
        </p>
        <p className="g-legend" aria-hidden="true">↑↓ move between fields · Enter to submit</p>
      </form>
    </div>
  );
}
