"""Who used the Questopia UI: python scripts/visitors.py [--since 2026-12-17] [--actions]
Reads data/visits.jsonl, written by ui/serve.py: logins, failed keys, page visits, and actions (chats, controls)."""
import collections, json, os, sys

path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "visits.jsonl")
since = sys.argv[sys.argv.index("--since") + 1] if "--since" in sys.argv else ""
rows = [r for r in (json.loads(l) for l in open(path) if l.strip()) if r["ts"] >= since]
by = collections.defaultdict(list)
for r in rows:
    by[r.get("visitor") or "(no id) " + r.get("ip", "")].append(r)
named = [v for v in by if not v.startswith("(no id)")]
print(f"{len(rows)} events, {len(named)} visitors since {since or 'start'}\n")
print(f"{'visitor':14} {'first':19} {'last':19} {'ip':16} {'cc':3} {'logins':>6} {'chats':>5} {'ctrl':>4}  browser")
for v, rs in sorted(by.items(), key=lambda kv: kv[1][-1]["ts"], reverse=True):
    ev = collections.Counter(r["event"] for r in rs)
    acts = [r for r in rs if r["event"] == "action"]
    chats = sum(a["action"] == "api/player/say" for a in acts)
    ua = next((r.get("ua", "") for r in rs if r.get("ua")), "")
    cc = next((r.get("country", "") for r in rs if r.get("country")), "")
    print(f"{v[:14]:14} {rs[0]['ts']:19} {rs[-1]['ts']:19} {rs[-1].get('ip', ''):16} {cc:3} "
          f"{ev['login']:>6} {chats:>5} {len(acts) - chats:>4}  {ua[:50]}")
if "--actions" in sys.argv:
    print("\nactions:")
    for r in rows:
        if r["event"] == "action":
            what = r.get("text", "") or json.dumps(r.get("control", ""))
            print(f"  {r['ts']} {r['visitor'][:12]:12} {r['action']:22} {r.get('npc', ''):10} {what}"[:200])
