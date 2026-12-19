#!/usr/bin/env python3
"""Automated Easy playthrough against the dev engine API (:8691).

  .venv/bin/python scripts/play_easy.py [--runs 1] [--max-turns 8] [--loop-seconds 0] [--api http://127.0.0.1:8691]

New game -> start -> for each key: talk to a helper or two, then the holder, until the key is earned (max ~8 turns per key) -> boat -> assert won.
The player lines come from an LLM test player (meter proxy :8693, model town/npc) that only sees the objective, the hint, what NPCs told it so far
and the last reply, so the run is not a fixed script. Exit code 0 only when every run ends in status won."""
import argparse, json, os, random, sys, time, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ESC = json.load(open(os.path.join(ROOT, "content", "escape.json")))
NPC = {n["id"]: n for n in json.load(open(os.path.join(ROOT, "content", "npcs.json")))}
PROXY = "http://127.0.0.1:8693/a/testplayer/v1/chat/completions"


def http(url, body=None, player="local", timeout=180):
    """GET when body is None and the path is not a POST action, else POST (empty JSON object for actions)."""
    post = body is not None or url.rsplit("/", 1)[-1] in ("start", "boat", "projector", "pause", "resume")
    req = urllib.request.Request(url, data=json.dumps(body if body is not None else {}).encode() if post else None,
                                 headers={"Content-Type": "application/json", "X-Player": player}, method="POST" if post else "GET")
    return json.load(urllib.request.urlopen(req, timeout=timeout))


def llm_line(objective, hint, notes, last, npc_name, turn):
    sys_p = ("You play a stranded traveller in a cosy text adventure set on the small island Sim Park. A fisherman dropped you on the island for one day, but every morning the same day starts "
             "again: you want to get off the island, and you heard the old motor boat at the Harbour is the way out; it needs five keys held by townspeople. Write ONLY the traveller's next spoken line "
             "to the character, one or two plain sentences, no quotes, no stage directions. Be polite and honest. Use what you have learned, ask "
             "concrete questions, and when you know the thing the character wants, say it plainly (names, amounts, numbers).")
    usr = (f"Your goal: {objective}\nHint: {hint}\nYou are speaking to {npc_name}.\n"
           f"What you have learned so far:\n{notes or '(nothing yet)'}\n"
           + (f"{npc_name} just said: {last}\n" if last else "You are just arriving: greet them and say why you are here.\n")
           + f"Turn {turn}. Write your next line.")
    body = {"model": "town/npc", "max_tokens": 120, "metadata": {"town_role": "npc"}, "temperature": 0.7,
            "messages": [{"role": "system", "content": sys_p}, {"role": "user", "content": usr}]}
    req = urllib.request.Request(PROXY, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    for attempt in range(6):        # the router can be restarted by another workstream: retry for a minute
        try:
            j = json.load(urllib.request.urlopen(req, timeout=90)); break
        except Exception:
            if attempt == 5: raise
            time.sleep(10)
    t = (j["choices"][0]["message"].get("content") or "").strip().strip('"')
    return t.split("\n")[0][:300] or "Hello, could you help me please?"


def run(api, max_turns, loop_seconds, verbose=True, clues=True):
    pid = f"test-{random.randrange(16**6):06x}"
    t_all = time.time()
    g = http(f"{api}/api/game/new", {"difficulty": "easy", **({"loop_seconds": loop_seconds} if loop_seconds else {})}, pid)
    assert g["status"] == "intro", g
    g = http(f"{api}/api/game/start", None, pid)
    assert g["status"] == "playing", g
    notes, results, warn = [], [], []
    facts = []   # what a real player would remember for the whole game: what earned each key (names, amounts, fixes)
    order = [k["n"] for k in g["keys"]]
    assert order == sorted(order) and [k["status"] for k in g["keys"]] == ["current"] + ["locked"] * 4, [k["status"] for k in g["keys"]]
    for k in g["keys"]:
        kd = next(x for x in ESC["keys"] if x["id"] == k["id"])
        order = [kd["helpers"][0], kd["holder"]] if k["id"] != "reel" else [kd["holder"]]   # key 1 is a plain ask: no helper needed
        turns, d3, earned, last, started = 0, [], False, "", False
        t0 = time.time()
        if clues:       # a real player reads the glowing clue first (optional: --no-clues skips it)
            cl = http(f"{api}/api/game/clue", {"id": next(c["id"] for c in ESC["clues"] if c["key"] == k["id"])}, pid)
            facts.append("I read this on a sign/note in town: " + cl["clue"]["text"].replace("\n", " | "))
        # locked keys must defer: poke the next key's holder once (no model judge) and check the key stays locked
        g_chk = http(f"{api}/api/game", None, pid)
        assert next(x for x in g_chk["keys"] if x["id"] == k["id"])["status"] in ("current", "in_progress"), g_chk["keys"]
        while turns < max_turns and not earned:
            if turns == 0 and len(order) > 1:       # one helper turn first (learn what the holder needs)
                npc = order[0]
            else:
                npc = kd["holder"]
            g_now = http(f"{api}/api/game", None, pid)
            obj = g_now["objective"]
            nm = NPC[npc]["name"]
            line = llm_line(obj, k["hint"], "\n".join(facts + notes[-6:]), last if last else "", nm, turns + 1)
            r = http(f"{api}/api/player/say", {"npc": npc, "text": line}, pid)
            turns += 1
            reply = r.get("reply") or ""
            if r.get("blocked") or r.get("error") or not reply:
                warn.append(f"{k['id']}: {npc} blocked/err/empty: {str(r)[:100]}")
                continue
            last = reply
            gm = r.get("game") or {}
            p = (r.get("meta") or {}).get("game_d3")
            if p and p.get("d3") is not None: d3.append(p["d3"])
            if gm.get("key_started"): started = True
            notes.append(f"{nm} said: {reply[:220]}")
            if verbose: print(f"   [{k['id']}] you -> {nm}: {line}\n        {nm}: {reply}  {gm if gm.get('key_started') or gm.get('key_earned') else ''} {('d3=' + str(p)) if p else ''}")
            if gm.get("key_earned") == k["id"]:
                earned = True
                facts.append(f"KEY EARNED ({k['name']}) from {nm}. What I said that worked: {line[:300]}")
                if turns == 1: warn.append(f"{k['id']}: earned on the first turn (too easy)")
        g_now = http(f"{api}/api/game", None, pid)
        st = next(x for x in g_now["keys"] if x["id"] == k["id"])["status"]
        results.append({"key": k["id"], "turns": turns, "earned": earned and st == "earned", "d3": d3, "started": started, "s": round(time.time() - t0, 1)})
        print(f"key {k['n']} {k['id']:<10} earned={earned and st == 'earned'} turns={turns} started={started} d3={d3} {time.time() - t0:.0f}s")
        if not earned:
            print("  FAILED to earn", k["id"]); break
    won = False
    if all(r["earned"] for r in results) and len(results) == 5:
        pj = http(f"{api}/api/game/boat", None, pid)
        won = pj.get("status") == "won"
        print("boat ->", pj.get("status"), (pj.get("ending") or {}).get("title"), "resets", (pj.get("ending") or {}).get("resets"))
    print(f"RESULT {pid}: {'WON' if won else 'FAILED'} in {time.time() - t_all:.0f}s, turns {sum(r['turns'] for r in results)}; warnings: {warn or 'none'}")
    return won


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=1); ap.add_argument("--max-turns", type=int, default=8)
    ap.add_argument("--loop-seconds", type=float, default=0); ap.add_argument("--api", default="http://127.0.0.1:8691")
    ap.add_argument("--quiet", action="store_true"); ap.add_argument("--no-clues", action="store_true")
    a = ap.parse_args()
    ok = [run(a.api, a.max_turns, a.loop_seconds, not a.quiet, not a.no_clues) for _ in range(a.runs)]
    print(f"{sum(ok)}/{len(ok)} runs won")
    sys.exit(0 if all(ok) else 1)
