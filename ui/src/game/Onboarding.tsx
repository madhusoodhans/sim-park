/** First visit: one form (name, email, access key) before the title. POST /w/api/access {name, email, key} -> {ok, name} | {ok:false, field, reason}. */
import { useRef, useState } from "react";
import { Btn } from "./ui/kit";
import { Logo } from "./screens";
import { useMenuNav } from "./nav";
import { confirm as confirmSound } from "./audio";
import { useGame } from "./state";
import { setPlayerName } from "../names";

type Field = "name" | "email" | "key";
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

export function Onboarding() {
  const { recheck, accessInfo } = useGame();
  const [v, setV] = useState<Record<Field, string>>({ name: "", email: "", key: "" });
  const [touched, setTouched] = useState<Record<Field, boolean>>({ name: false, email: false, key: false });
  const [server, setServer] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useMenuNav(root);
  const err = (f: Field) => server[f] ?? (touched[f] ? CHECK[f](v[f]) : null);
  const set = (f: Field, x: string) => { setV((o) => ({ ...o, [f]: x })); setServer((s) => ({ ...s, [f]: undefined })); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ name: true, email: true, key: true });
    if ((Object.keys(CHECK) as Field[]).some((f) => CHECK[f](v[f]))) return;
    setBusy(true); setFail(null);
    try {
      const r = await fetch("/w/api/access", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: v.name.trim(), email: v.email.trim(), key: v.key.trim() }) });
      let j: { ok?: boolean; name?: string; field?: Field; reason?: string } = {};
      try { j = await r.json(); } catch { /* not json */ }
      if (j.ok) { confirmSound(); setPlayerName(j.name || v.name.trim()); recheck(); }
      else if (j.field && j.field in CHECK) setServer({ [j.field]: j.reason || (j.field === "key" ? "That key is not valid." : "Check this field.") });
      else if (r.status === 401 || r.status === 403) setServer({ key: "That key is not valid." });
      else setFail("The game server did not answer. Try again in a moment.");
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
        {row("email", "Email (optional)", { type: "email", autoComplete: "email", placeholder: "you@example.com" }, "")}
        {row("key", "Access key", { autoComplete: "off", spellCheck: false, placeholder: "Paste your key" }, "Paste the key you were given.")}
        {fail && <p className="g-onb-fail" role="alert">{fail}</p>}
        <Btn variant="primary" size="lg" type="submit" disabled={busy}>{busy ? "Checking…" : "Start"}</Btn>
        <p className="g-legend" aria-hidden="true">↑↓ move between fields · Enter to submit</p>
      </form>
    </div>
  );
}
