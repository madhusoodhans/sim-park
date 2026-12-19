import { useState } from "react";

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const hue = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/** NPC portrait: /assets/characters/portraits/<id>.webp when it exists (workstream C renders them), initials on a coloured disc otherwise. */
export function Portrait({ id, name, size = "4.2rem" }: { id: string; name: string; size?: string }) {
  const [bad, setBad] = useState(false);
  return (
    <span className="g-portrait" style={{ width: size, height: size, background: `linear-gradient(160deg, hsl(${hue(id)} 55% 52%), hsl(${(hue(id) + 40) % 360} 50% 34%))` }}>
      {!bad ? <img src={`/assets/characters/portraits/${id}.webp`} alt="" onError={() => setBad(true)} draggable={false} /> : <b className="g-display" aria-hidden="true">{initials(name)}</b>}
    </span>
  );
}
