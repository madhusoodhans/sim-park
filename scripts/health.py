"""Health check and watchdog, one run per call (systemd runs it every 2 minutes; see scripts/systemd.sh). Exit code 1 = something is wrong.

  .venv/bin/python scripts/health.py [--probe]       --probe: send the two small model requests now

1. Every service answers.
2. Every HEALTH_PROBE_MIN (10) minutes: one 8-token generation and one yes/no decision through the router. They skip the meter, so
   they never show up in the game's own numbers.
3. Watchdog: vLLM reports running requests but its token counter has not moved for HEALTH_STALL_MIN (5) minutes = the GPU hang where
   /health still answers. This only REPORTS: other sites may share the model server, so restarting it is the owner's decision.
   HEALTH_ON_STALL="<shell command>" runs once per stall, for example to send a message.
4. Under systemd, one of our own Python services (never a model or the router) that fails 3 checks in a row is restarted. HEALTH_RESTART=0: off.
State: data/health.json. Log, one line per problem and per recovery: logs/health.log.
"""
import json, os, subprocess, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = os.environ.get
STATE, LOG = os.path.join(ROOT, "data", "health.json"), os.path.join(ROOT, "logs", "health.log")
METRICS = E("QWEN4_METRICS", "http://127.0.0.1:8680/metrics")
PICO = f"http://127.0.0.1:{E('PICO_PORT', '8682')}/health"
ROUTER = E("METER_UPSTREAM", "http://127.0.0.1:15899")
STALL_S, PROBE_S = float(E("HEALTH_STALL_MIN", "5")) * 60, float(E("HEALTH_PROBE_MIN", "10")) * 60


def http(url, body=None, timeout=5):
    req = urllib.request.Request(url, json.dumps(body).encode() if body else None, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def tokens_and_running(text):
    """Sums over all label sets of the two vLLM metrics the watchdog needs."""
    s = {"vllm:generation_tokens_total": 0.0, "vllm:num_requests_running": 0.0}
    for line in text.splitlines():
        name = line.split("{", 1)[0].split(" ", 1)[0]
        if name in s:
            s[name] += float(line.rsplit(" ", 1)[1])
    return s["vllm:generation_tokens_total"], s["vllm:num_requests_running"]


def stall(st, tokens, running, now):
    """Seconds without a new token while requests are running. st keeps the last counter and when it last moved."""
    if running <= 0 or tokens != st.get("tokens"):
        st["tokens"], st["moved"] = tokens, now
    return now - st["moved"]


def probe():
    """One short generation and one decision through the router. Returns the problems found."""
    bad = {}
    try:
        r = json.loads(http(ROUTER + "/v1/chat/completions", {"model": "town/npc", "max_tokens": 8, "metadata": {"town_role": "npc"},
                            "messages": [{"role": "user", "content": "Say hello."}]}, 60))
        if not (r.get("usage") or {}).get("completion_tokens"): bad["generation"] = "no tokens came back"
    except Exception as e:
        bad["generation"] = repr(e)[:120]
    try:
        r = json.loads(http(ROUTER + "/v1/systemone", {"model": "town/judge", "state": "The shop is open.",
                            "questions": {"open": {"type": "noul", "instructions": "Is the shop open?"}}}, 30))
        if not isinstance(r["answers"]["open"].get("noul"), (int, float)): bad["decision"] = "no usable answer"
    except Exception as e:
        bad["decision"] = repr(e)[:120]
    return bad


def main():
    now, bad = time.time(), {}
    try: st = json.load(open(STATE))
    except (OSError, ValueError): st = {}
    out = subprocess.run([os.path.join(ROOT, "scripts", "svc.sh"), "status"], capture_output=True, text=True).stdout
    down = [l.split()[1] for l in out.splitlines() if l.startswith("DOWN")]
    bad.update({n: "does not answer" for n in down})
    fails = {n: st.get("fails", {}).get(n, 0) + 1 for n in down}
    try: http(PICO)
    except Exception as e: bad["pico"] = repr(e)[:120]
    stalled = 0
    try: stalled = stall(st, *tokens_and_running(http(METRICS)), now)
    except Exception as e: bad["qwen4"] = repr(e)[:120]
    if stalled >= STALL_S:
        bad["STALL"] = (f"requests are running but no token for {stalled / 60:.0f} min. The model server probably hangs; "
                        "restarting it is the owner's decision (docs/TROUBLESHOOTING.md)")
        if E("HEALTH_ON_STALL") and not st.get("stall_told"): subprocess.run(E("HEALTH_ON_STALL"), shell=True, timeout=60)
    st["stall_told"] = stalled >= STALL_S
    if "--probe" in sys.argv or (now - st.get("probed", 0) >= PROBE_S - 5 and stalled < 60):   # never add load to a hanging server
        st["probed"], st["probe_bad"] = now, probe()
    bad.update(st.get("probe_bad", {}))
    try: prefix = open(os.path.join(ROOT, "data", "units.prefix")).read().strip()
    except OSError: prefix = ""
    if prefix and E("HEALTH_RESTART", "1") != "0":
        for n in [n for n, c in fails.items() if c >= 3]:
            bad[n] += ", restarted after 3 failed checks"; fails[n] = 0
            subprocess.run(["systemctl", "--user", "restart", "--no-block", f"{prefix}{n}.service"])
    lines = [f"PROBLEM {k}: {v}" for k, v in bad.items()] + [f"OK again: {k}" for k in st.get("bad", []) if k not in bad]
    st.update(ts=now, ok=not bad, bad=sorted(bad), fails=fails)
    os.umask(0o077)
    with open(STATE + ".tmp", "w") as f: json.dump(st, f)
    os.replace(STATE + ".tmp", STATE)
    if lines:
        with open(LOG, "a") as f: f.writelines(time.strftime("%Y-%m-%d %H:%M:%S ") + l + "\n" for l in lines)
    print("\n".join(lines) or "all healthy")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
