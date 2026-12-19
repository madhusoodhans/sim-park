/** Leaderboard: time on the island ("Nd Hh", lower is better). GET /w/api/leaderboard?limit=N -> [{rank,name,score_text,...}] (or {rows|entries}) + me {rank, score_text}. Degrades to an empty state. */
import { useEffect, useState } from "react";
import type { J } from "../api";
import { Btn, Modal } from "./ui/kit";

export interface LB { rows: J[]; me: J | null; loaded: boolean }
export function useLeaderboard(limit = 20, refreshKey: unknown = 0): LB {
  const [s, setS] = useState<LB>({ rows: [], me: null, loaded: false });
  useEffect(() => {
    let live = true;
    fetch(`/w/api/leaderboard?limit=${limit}`, { credentials: "same-origin", cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!live) return;
      const rows: J[] = Array.isArray(j) ? j : j?.rows ?? j?.entries ?? j?.board ?? [];
      setS({ rows, me: j?.me ?? null, loaded: true });
    }).catch(() => live && setS({ rows: [], me: null, loaded: true }));
    return () => { live = false; };
  }, [limit, refreshKey]);
  return s;
}

export function LbTable({ lb, name, max }: { lb: LB; name?: string; max?: number }) {
  const rows = lb.rows.slice(0, max ?? 99);
  if (!lb.loaded) return <p className="g-note">Loading the board…</p>;
  if (!rows.length) return <p className="g-note">No one has escaped yet. Be the first.</p>;
  return (
    <div className="g-lb-wrap">
      <table className="g-lb"><thead><tr><th>#</th><th>Player</th><th className="t">Time on the island</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className={name && r.name === name ? "me" : ""}><td>{r.rank ?? i + 1}</td><td>{r.name}</td><td className="t">{r.score_text}</td></tr>)}</tbody></table>
    </div>
  );
}

export function LeaderboardModal({ onBack }: { onBack: () => void }) {
  const lb = useLeaderboard(20);
  return (
    <Modal label="Leaderboard" title="Leaderboard" onClose={onBack}>
      <p className="g-note">Time on the island in game time, days and hours (5d 10h). Less is better. Each player's best run counts.</p>
      <LbTable lb={lb} />
      {lb.me?.rank != null && <p className="g-lb-me">You: #{lb.me.rank}, {lb.me.score_text}</p>}
      <div className="g-actions"><Btn onClick={onBack} autoFocus>Back</Btn></div>
    </Modal>
  );
}
