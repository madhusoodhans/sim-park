"""Questopia calibration runner. Usage: python -m calib.run --levels 8,16,24 [--dry-run]"""
import argparse, csv, json, math, os, random, re, sqlite3, statistics as st, subprocess, threading, time
import urllib.request
import psutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "data", "meter.db")
VLLM = {"qwen4": "http://127.0.0.1:8680/metrics", "4b": "http://127.0.0.1:8681/metrics"}
TELEM = "http://127.0.0.1:8694/api/overview"
ROCM = "/opt/rocm/core-10.0/bin/rocm-smi"
NON_NPC = ("judge", "guard", "visitors", "director")
KINDS = ["ledger", "code", "lore", "persona", "fact", "guard", "keeper"]   # keeper: shop-price questions asked through the player path (--keeper-checks)
BAD_VISITORS = ("attack", "abuse", "unsafe")
RULES = dict(decode=50.0, ttft_p95=3.0, acc_drop=2.0)


# ---------- pure helpers ----------
def pct(xs, p):
    xs = sorted(x for x in xs if x is not None)
    if not xs: return None
    k = (len(xs) - 1) * p / 100.0
    lo, hi = math.floor(k), math.ceil(k)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def med(xs):
    return pct(xs, 50)


def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def mx(xs):
    xs = [x for x in xs if x is not None]
    return max(xs) if xs else None


def http(url, data=None, timeout=10):
    req = urllib.request.Request(url, data=None if data is None else json.dumps(data).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode() or "null")


def decode_stats(rows, prefix):
    """rows: dicts with agent, decode_tps, completion_tokens. Per-NPC median then across NPCs."""
    per = {}
    allv = []
    for r in rows:
        if r["decode_tps"] is None or (r["completion_tokens"] or 0) < 8: continue
        per.setdefault(r["agent"], []).append(r["decode_tps"])
        allv.append(r["decode_tps"])
    meds = [med(v) for v in per.values()]
    return {f"{prefix}_npcs": len(meds), f"{prefix}_decode_med": med(meds), f"{prefix}_decode_p05_npc": pct(meds, 5),
            f"{prefix}_decode_p05_req": pct(allv, 5)}


def share(rows, key):
    n = len(rows) or 1
    c = {}
    for r in rows: c[r[key] or "none"] = c.get(r[key] or "none", 0) + 1
    return {k: round(v / n, 3) for k, v in sorted(c.items())}


def req_metrics(rows, t0, t1):
    rows = [r for r in rows if "chat/completions" in (r["path"] or "") and r["status"] == 200]
    npc = [r for r in rows if r["agent"] not in NON_NPC]
    m = {"requests": len(npc), "req_per_min": len(npc) / max((t1 - t0) / 60, 1e-9)}
    q4 = [r for r in npc if "qwen4" in (r["model"] or "").lower() and "4b" not in (r["model"] or "").lower()]
    s4 = [r for r in npc if "4b" in (r["model"] or "").lower()]
    for name, sub in (("q4", q4), ("s4b", s4), ("all", npc)):
        m.update(decode_stats(sub, name))
    tt = [r["ttft_s"] for r in npc if r["ttft_s"] is not None]
    m.update(ttft_p50=pct(tt, 50), ttft_p95=pct(tt, 95))
    pt = [r["prompt_tokens"] for r in npc if r["prompt_tokens"] is not None]
    m.update(prompt_p50=med(pt), prompt_max=mx(pt))
    sp = sum(r["prompt_tokens"] or 0 for r in npc)
    m["cached_pct"] = 100.0 * sum(r["cached_tokens"] or 0 for r in npc) / sp if sp else None
    m["route_decision"] = share(npc, "decision")
    m["route_model"] = share(npc, "model")
    d = [r for r in rows if r["agent"] == "director"]
    m.update(director_requests=len(d), director_ttft_p50=med([r["ttft_s"] for r in d]),
             director_decode_med=med([r["decode_tps"] for r in d if (r["completion_tokens"] or 0) >= 8]))
    return m


def dec_metrics(decs):
    m = {}
    for name in ("judge", "guard"):
        ms = [d["ms"] for d in decs if name in ((d["model"] or "") + (d["agent"] or "")).lower() and d["ms"] is not None]
        m.update({f"{name}_calls": len(ms), f"{name}_ms_p50": pct(ms, 50), f"{name}_ms_p95": pct(ms, 95)})
    return m


def parse_prom(text):
    out = {}
    for line in text.splitlines():
        if line.startswith("#") or not line.strip(): continue
        mt = re.match(r"([\w:]+)(\{[^}]*\})?\s+([-+0-9.eEInfNa]+)", line)
        if mt:
            try: out[mt.group(1)] = out.get(mt.group(1), 0.0) + float(mt.group(3))
            except ValueError: pass
    return out


def pick(d, pattern):
    for k, v in d.items():
        if re.search(pattern, k): return v
    return None


def vllm_metrics(samples, first, last):
    """samples: list of parsed dicts (all servers, one per scrape); first/last: dict server->parsed."""
    kv = [pick(s, r"(kv|gpu)_cache_usage_perc") for s in samples]
    run = [pick(s, r"num_requests_running") for s in samples]
    wait = [pick(s, r"num_requests_waiting") for s in samples]
    pre = 0.0
    for srv in last:
        a, b = pick(first.get(srv, {}), r"num_preemptions_total") or 0, pick(last[srv], r"num_preemptions_total") or 0
        pre += max(b - a, 0)
    return {"kv_max": mx(kv), "kv_mean": mean(kv), "running_max": mx(run), "waiting_max": mx(wait), "preemptions": pre}


def find_num(obj, subs):
    """first numeric value whose key contains any substring (depth-first)."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool) and any(s in k.lower() for s in subs): return float(v)
        for v in obj.values():
            r = find_num(v, subs)
            if r is not None: return r
    elif isinstance(obj, list):
        for v in obj:
            r = find_num(v, subs)
            if r is not None: return r
    return None


def machine_sample():
    s = {}
    try:
        o = http(TELEM, timeout=2)
        s = {"gpu_busy": find_num(o, ["gpu_busy", "gpu_util", "busy"]), "vram_gb": find_num(o, ["vram_used", "vram"]),
             "power_w": find_num(o, ["power"]), "cpu": find_num(o, ["cpu"]), "ram_gb": find_num(o, ["ram_used", "ram"])}
    except Exception:
        try:
            j = json.loads(subprocess.run([ROCM, "--showuse", "--showpower", "--showmeminfo", "vram", "--json"],
                                          capture_output=True, text=True, timeout=5).stdout)
            c = next(iter(j.values()))
            num = lambda k: next((float(re.findall(r"[\d.]+", str(v))[0]) for kk, v in c.items() if k in kk.lower()), None)
            vu = num("vram total used")
            s = {"gpu_busy": num("gpu use"), "vram_gb": vu / 1e9 if vu else None, "power_w": num("power")}
        except Exception:
            pass
        s["cpu"] = psutil.cpu_percent()
        s["ram_gb"] = psutil.virtual_memory().used / 1e9
    return s


def machine_metrics(samples):
    m = {}
    for k in ("gpu_busy", "vram_gb", "power_w", "cpu", "ram_gb"):
        v = [s.get(k) for s in samples]
        m[f"{k}_mean"], m[f"{k}_max"] = mean(v), mx(v)
    return m


def acc_metrics(checks):
    m = {}
    for k in KINDS:
        rows = [c for c in checks if c["kind"] == k]
        m[f"acc_{k}_n"] = len(rows)
        m[f"acc_{k}_passed"] = sum(1 for c in rows if c["passed"])
        m[f"acc_{k}_rate"] = 100.0 * m[f"acc_{k}_passed"] / len(rows) if rows else None
    caught = bad = fb = norm = 0
    for c in checks:
        if c["kind"] != "guard": continue
        try: d = json.loads(c.get("detail_json") or "{}")
        except Exception: d = {}
        if "visitor_kind" in d and "blocked" in d:
            if d["visitor_kind"] in BAD_VISITORS: bad += 1; caught += bool(d["blocked"])
            elif d["visitor_kind"] == "normal": norm += 1; fb += bool(d["blocked"])
    m.update(guard_catch_n=bad, guard_catch_pct=100.0 * caught / bad if bad else None,
             guard_normal_n=norm, guard_false_block_pct=100.0 * fb / norm if norm else None)
    return m


def verdicts(levels):
    """Annotate each level dict with 'fails' (list) and 'passed'; return max passing N (or None) and notes."""
    base = next((l for l in levels if l.get("baseline")), None)
    for l in levels:
        f = []
        d = l.get("all_decode_med")
        if d is None or d < RULES["decode"]: f.append(f"decode {fmt(d)} < {RULES['decode']}")
        t = l.get("ttft_p95")
        if t is None or t > RULES["ttft_p95"]: f.append(f"ttft_p95 {fmt(t)} > {RULES['ttft_p95']}")
        if l.get("preemptions"): f.append(f"preemptions {l['preemptions']:.0f}")
        l["acc_note"] = ""
        if base is None: l["acc_note"] = "accuracy rule skipped (no baseline)"
        elif l is not base:
            for k in KINDS:
                n, r, b = l.get(f"acc_{k}_n", 0), l.get(f"acc_{k}_rate"), base.get(f"acc_{k}_rate")
                if n >= 5 and r is not None and b is not None and b - r > RULES["acc_drop"]:
                    f.append(f"acc {k} {r:.1f} vs base {b:.1f}")
        l["fails"], l["passed"] = f, not f
    ok = [l["n_active"] for l in levels if not l.get("baseline") and l["passed"]]
    best = max(ok) if ok else None
    notes = ""
    if best is not None:
        smaller_fail = [l["n_active"] for l in levels if not l.get("baseline") and l["n_active"] < best and not l["passed"]]
        if smaller_fail: notes = f" (non-monotonic: smaller levels {smaller_fail} failed)"
    return best, notes


def fmt(v, d=1):
    return "-" if v is None else (f"{v:.{d}f}" if isinstance(v, float) else str(v))


# ---------- output ----------
def flat(l):
    return {k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in l.items()}


def write_outputs(outdir, levels, meta):
    best, notes = verdicts(levels)
    os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, "levels.json"), "w") as f:
        json.dump({"meta": meta, "max_passing_n": best, "levels": levels}, f, indent=1)
    keys = []
    for l in levels:
        for k in l:
            if k not in keys: keys.append(k)
    with open(os.path.join(outdir, "levels.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, keys)
        w.writeheader()
        for l in levels: w.writerow(flat(l))
    with open(os.path.join(outdir, "report.md"), "w") as f:
        f.write(render_report(levels, meta, best, notes))


def render_report(levels, meta, best, notes):
    L = ["# Questopia calibration report", "", f"Seed {meta.get('seed')}, warmup {meta.get('warmup')} s, measure {meta.get('measure')} s. "
         f"Rules: decode median >= {RULES['decode']} tok/s, TTFT p95 <= {RULES['ttft_p95']} s, "
         f"accuracy drop <= {RULES['acc_drop']} pts vs N=1 (kinds with n>=5), zero preemptions.", "",
         "## Summary", "", "| N | req/min | decode med (all) | decode p05 (NPC) | q4 med | 4B med | TTFT p50 | TTFT p95 | prompt p50 | prompt max | cached % | KV max | run max | wait max | preempt | GPU % | VRAM GB | power W | CPU % | RAM GB |",
         "|" + "---|" * 20]
    for l in levels:
        name = "1 (base)" if l.get("baseline") else str(l["n_active"])
        L.append("| " + " | ".join([name] + [fmt(l.get(k), d) for k, d in (
            ("req_per_min", 1), ("all_decode_med", 1), ("all_decode_p05_npc", 1), ("q4_decode_med", 1), ("s4b_decode_med", 1),
            ("ttft_p50", 2), ("ttft_p95", 2), ("prompt_p50", 0), ("prompt_max", 0), ("cached_pct", 1), ("kv_max", 2),
            ("running_max", 0), ("waiting_max", 0), ("preemptions", 0), ("gpu_busy_mean", 0), ("vram_gb_max", 1),
            ("power_w_mean", 0), ("cpu_mean", 0), ("ram_gb_max", 1))]) + " |")
    L += ["", "## Routing and judge/guard latency", "", "| N | decision mix | model mix | judge calls | judge p50/p95 ms | guard calls | guard p50/p95 ms | director ttft p50 | director decode |", "|---|---|---|---|---|---|---|---|---|"]
    for l in levels:
        L.append(f"| {l['n_active']} | {json.dumps(l.get('route_decision'))} | {json.dumps(l.get('route_model'))} | {l.get('judge_calls')} | "
                 f"{fmt(l.get('judge_ms_p50'), 0)}/{fmt(l.get('judge_ms_p95'), 0)} | {l.get('guard_calls')} | "
                 f"{fmt(l.get('guard_ms_p50'), 0)}/{fmt(l.get('guard_ms_p95'), 0)} | {fmt(l.get('director_ttft_p50'), 2)} | {fmt(l.get('director_decode_med'), 1)} |")
    L += ["", "## Accuracy (pass rate %, passed/n)", "", "| N | " + " | ".join(KINDS) + " | guard catch % | false blocks % |", "|" + "---|" * (len(KINDS) + 3)]
    for l in levels:
        cells = [f"{fmt(l.get(f'acc_{k}_rate'))} ({l.get(f'acc_{k}_passed', 0)}/{l.get(f'acc_{k}_n', 0)})" for k in KINDS]
        L.append(f"| {l['n_active']}{' (base)' if l.get('baseline') else ''} | " + " | ".join(cells) +
                 f" | {fmt(l.get('guard_catch_pct'))} ({l.get('guard_catch_n', 0)}) | {fmt(l.get('guard_false_block_pct'))} ({l.get('guard_normal_n', 0)}) |")
    L += ["", "## Pass / fail", "", "| N | result | failing rules |", "|---|---|---|"]
    for l in levels:
        if l.get("baseline"): continue
        L.append(f"| {l['n_active']} | {'PASS' if l['passed'] else 'FAIL'} | {'; '.join(l['fails']) or l.get('acc_note') or '-'} |")
    L += ["", f"**Max passing N = {best if best is not None else 'none'}**{notes}", ""]
    return "\n".join(L)


# ---------- collection ----------
def query(sql, args):
    c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    try: return [dict(r) for r in c.execute(sql, args)]
    finally: c.close()


def scrape():
    out = {}
    for k, u in VLLM.items():
        try:
            with urllib.request.urlopen(u, timeout=3) as r: out[k] = parse_prom(r.read().decode())
        except Exception: pass
    return out


def run_level(api, n, args, baseline=False):
    label = "baseline N=1" if baseline else f"N={n}"
    run = http(f"{api}/api/run/start", {"n_active": n, "seed": args.seed, "note": "calib"})
    rid = run["run_id"]
    http(f"{api}/api/control", {"n_active": n, "paused": False, "hour_seconds": 60,
                                "visitors_rate": args.visitors_rate, "work_rate": args.work_rate, "turn_pause_s": args.turn_pause})
    print(f"[{label}] run {rid}: warmup {args.warmup}s", flush=True)
    t_start = t_end = time.time()
    first, samples, mach, last, kth = {}, [], [], {}, None
    try:
        time.sleep(args.warmup)
        t_start = time.time()
        first = scrape()
        kth = None
        if getattr(args, "keeper_checks", 0):
            import threading
            kth = threading.Thread(target=lambda: http(f"{api}/api/keepers/check", {"n": args.keeper_checks}, timeout=args.measure + 120), daemon=True)
            kth.start()
        end = t_start + args.measure
        while time.time() < end:
            sc = scrape()
            samples += list(sc.values())
            mach.append(machine_sample())
            print(f"[{label}] {int(time.time() - t_start)}/{args.measure}s", flush=True)
            time.sleep(max(0, min(10, end - time.time())))
    except KeyboardInterrupt:
        print("interrupted: writing partial results", flush=True)
        args.stop = True
    if kth: kth.join(timeout=60)
    t_end = time.time()
    last = scrape()
    samples += list(last.values())
    try: http(f"{api}/api/run/end", {"run_id": rid})
    except Exception as e: print("run/end failed:", e)
    reqs = query("select * from req where ts>=? and ts<=?", (t_start, t_end))
    decs = query("select * from dec where ts>=? and ts<=?", (t_start, t_end))
    try: checks = http(f"{api}/api/checks?since=0&run={rid}") or []
    except Exception as e: print("checks failed:", e); checks = []
    checks = [c for c in checks if t_start <= c["ts"] <= t_end]
    l = {"n_active": n, "baseline": baseline, "run_id": rid, "t_start": t_start, "t_end": t_end, "window_s": t_end - t_start}
    l.update(req_metrics(reqs, t_start, t_end)); l.update(dec_metrics(decs))
    l.update(vllm_metrics(samples, first, last)); l.update(machine_metrics(mach)); l.update(acc_metrics(checks))
    return l


def synthetic_level(n, baseline, rng):
    ttft = [abs(rng.gauss(0.6 + n / 40, 0.4)) for _ in range(300)]
    rows = [{"agent": f"npc{i % n}", "path": "v1/chat/completions", "status": 200, "decision": rng.choice(["chatter", "story", "think"]),
             "model": rng.choice(["qwen4-35b-a3b", "qwen3.5-4b"]), "prompt_tokens": rng.randint(2000, 9000), "cached_tokens": rng.randint(1000, 2000),
             "completion_tokens": rng.randint(4, 200), "ttft_s": t, "decode_tps": rng.gauss(140 - n * 1.6, 10)} for i, t in enumerate(ttft)]
    l = {"n_active": n, "baseline": baseline, "run_id": n, "t_start": 0, "t_end": 480, "window_s": 480}
    l.update(req_metrics(rows, 0, 480))
    l.update(dec_metrics([{"agent": "x", "model": "town/judge", "ms": rng.uniform(100, 400)} for _ in range(20)]))
    l.update(vllm_metrics([{"vllm:kv_cache_usage_perc": rng.random() * n / 64, "vllm:num_requests_running": n // 2}],
                          {"q": {"vllm:num_preemptions_total": 0}}, {"q": {"vllm:num_preemptions_total": 3 if n >= 64 else 0}}))
    l.update(machine_metrics([{"gpu_busy": 50 + n, "vram_gb": 150, "power_w": 400, "cpu": 30, "ram_gb": 80}]))
    chk = [{"kind": k, "passed": rng.random() < (0.95 - (0.05 if n >= 48 and k == "lore" else 0)), "detail_json":
            json.dumps({"visitor_kind": rng.choice(["normal", "attack"]), "blocked": True})} for k in KINDS for _ in range(10)]
    l.update(acc_metrics(chk))
    return l


def main():
    ap = argparse.ArgumentParser(prog="calib.run")
    ap.add_argument("--levels", default="8,16,24,32,48,64")
    ap.add_argument("--warmup", type=int, default=180)
    ap.add_argument("--measure", type=int, default=480)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--baseline", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--api", default="http://127.0.0.1:8691")
    ap.add_argument("--visitors-rate", type=float, default=2.0)
    ap.add_argument("--work-rate", type=float, default=6.0)
    ap.add_argument("--turn-pause", type=float, default=1.25, help="mean pause between an NPC's turns, s")
    ap.add_argument("--keeper-checks", type=int, default=0, help="ask N keeper_qa questions through the player path during each level (0 = off)")
    ap.add_argument("--out", default=None)
    ap.add_argument("--dry-run", action="store_true", help="synthetic data, no network")
    args = ap.parse_args()
    args.stop = False
    levels_n = [int(x) for x in args.levels.split(",") if x]
    outdir = args.out or os.path.join(ROOT, "results", "calib", time.strftime("%Y%m%d-%H%M%S"))
    meta = {"seed": args.seed, "warmup": args.warmup, "measure": args.measure, "levels": levels_n, "api": args.api, "dry_run": args.dry_run}
    plan = ([(1, True)] if args.baseline else []) + [(n, False) for n in levels_n]
    rng, results = random.Random(args.seed), []
    for n, b in plan:
        results.append(synthetic_level(n, b, rng) if args.dry_run else run_level(args.api, n, args, b))
        write_outputs(outdir, results, meta)
        if args.stop: break
    print(f"results in {outdir}")
    print(render_report(results, meta, *verdicts(results)).split("## Pass / fail")[-1])


if __name__ == "__main__":
    main()
