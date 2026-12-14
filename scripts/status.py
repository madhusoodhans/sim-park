"""Quick town status from data/meter.db + data/town.db: last N minutes."""
import sqlite3, sys, time, statistics as st
mins = float(sys.argv[1]) if len(sys.argv) > 1 else 5
t0 = time.time() - mins * 60
m = sqlite3.connect("data/meter.db"); w = sqlite3.connect("data/town.db")
rows = m.execute("select agent, decision, model, prompt_tokens, cached_tokens, completion_tokens, ttft_s, decode_tps, error, total_s from req where ts>?", (t0,)).fetchall()
ok = [r for r in rows if not r[8]]
print(f"last {mins:g} min: {len(rows)} LLM requests, {len(rows)-len(ok)} errors, agents {len({r[0] for r in rows})}")
for mdl in sorted({r[2] for r in ok if r[2]}):
    rr = [r for r in ok if r[2] == mdl]
    d = [r[7] for r in rr if r[7]]; tt = sorted(r[6] for r in rr if r[6] is not None); p = [r[3] or 0 for r in rr]; c = [r[4] or 0 for r in rr]
    print(f"  {mdl}: n={len(rr)} decode p50={st.median(d) if d else 0:.0f} p05={sorted(d)[int(len(d)*.05)] if d else 0:.0f} tok/s  "
          f"ttft p50={tt[len(tt)//2] if tt else 0:.2f} p95={tt[int(len(tt)*.95)] if tt else 0:.2f}s  prompt p50={st.median(p) if p else 0:.0f} max={max(p) if p else 0}  cached={100*sum(c)/max(1,sum(p)):.0f}%")
dec = {}
for r in ok: dec[r[1]] = dec.get(r[1], 0) + 1
print("  decisions:", dec)
errs = {}
for r in rows:
    if r[8]: errs[r[8][:90]] = errs.get(r[8][:90], 0) + 1
for e, n in list(errs.items())[:4]: print("  ERR", n, e)
try:
    d = m.execute("select agent, model, ms from dec where ts>?", (t0,)).fetchall()
    print(f"  D3/Vela calls: {len(d)}  ms p50={st.median([x[2] for x in d if x[2]]) if d else 0:.0f}")
except Exception as e: print("  dec:", e)
ev = w.execute("select kind, count(*) from events where ts>? group by kind", (t0,)).fetchall(); print("  events:", dict(ev))
ck = w.execute("select kind, count(*), sum(passed) from checks where ts>? group by kind", (t0,)).fetchall()
print("  checks:", {k: f"{p or 0}/{n}" for k, n, p in ck})
