"""Session 7 serving experiments: one setting at a time, 3 repeats, before and after tables.

    python deploy/experiments/run_session7.py --list
    python deploy/experiments/run_session7.py --dry-run capture
    python deploy/experiments/run_session7.py --i-will-interrupt-the-live-game capture

**This restarts the shared model server.** Both Sim Parks lose their model for 10-15 minutes per restart, and
in-flight player chats fail. It refuses to do anything without `--i-will-interrupt-the-live-game`, and the owner
should agree a time first. `--dry-run` needs no flag and runs nothing: it prints every command instead.

What it does per experiment, for the baseline and then each variant:
  1. pause both towns' NPCs (so the load is only the benchmark),
  2. restart fleet-qwen4 with the variant's environment (deploy/serve_qwen4.sh),
  3. wait for the server to answer /v1/models, with a time limit,
  4. run the benchmark harness (vLLM's own `bench serve` client) with the same cases, 3 repeats,
  5. write results under results/session7/<experiment>/<variant>/.
If a start fails or takes too long, it puts the baseline settings back, waits for them, unpauses the towns and
stops. The same restore runs on Ctrl-C and at the end of every run.

The benchmark harness is the review's: ~/escape-sim-park-review/evidence/bench (BENCH env to move it).
"""
import argparse, json, os, shutil, signal, subprocess, sys, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BENCH = os.environ.get("BENCH", os.path.expanduser("~/escape-sim-park-review/evidence/bench"))
IMG = os.environ.get("BENCH_IMAGE", "vllm/vllm-openai-rocm:nightly-c0e35334b8c4c904f45bd41eea3035a6634377d4")
TOK = os.environ.get("TOK", "/root/.cache/huggingface/hub/models--Qwen--Qwen4-35B-A3B-FP8/snapshots/aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c")
HEALTH = "http://127.0.0.1:8680/v1/models"
TOWNS = ("http://127.0.0.1:8686/api/control", "http://127.0.0.1:8691/api/control")
START_LIMIT = float(os.environ.get("START_LIMIT_S", 1200))     # a cold start loads 38.7 GiB of weights
NETWORKS = ("fleet-vllm-sr-network", "escape-vllm-sr-network")  # routers reach the model by name on these

# Baseline = the settings the live server runs with today (docker inspect, 2026-12-22).
BASELINE = {"KV_OFFLOAD_GB": "64"}
# One experiment per FIX-PLAN session 7 item. Each variant is the baseline plus these environment settings.
EXPERIMENTS = {
    "capture": ("S1: graph capture size vs TTFT for 600-2,000 uncached tokens",
                [("1024", {"CAPTURE": "1024"}), ("2048", {"CAPTURE": "2048"})], "prefill"),
    "kvoffload": ("O5: host KV tier off against 64 GB", [("off", {"KV_OFFLOAD_GB": "0"})], "game"),
    "chunk": ("S18: prefill chunk size vs inter-token latency under mixed load",
              [("4096", {"BATCHED_TOKENS": "4096"}), ("8192", {"BATCHED_TOKENS": "8192"})], "game"),
    "mtp": ("S19: MTP draft tokens 1, 2, 3 and off",
            [("1", {"SPEC_TOKENS": "1"}), ("2", {"SPEC_TOKENS": "2"}), ("off", {"SPEC_TOKENS": "off"})], "game"),
    "admission": ("O4: queue limit and player priority under overload",
                  [("queue", {"QUEUE_REQS": "96", "QUEUE_TOKENS": "131072"}),
                   ("priority", {"QUEUE_REQS": "96", "SCHED_POLICY": "priority"})], "overload"),
}
# Benchmark cases per experiment kind; `rep` is filled in for each of the 3 repeats.
CASES = {
    "prefill": [{"name": "tprefill-c1-isl{isl}", "dataset": "text", "isl": n, "osl": 1, "conc": 1, "n": 16, "warm": 1}
                for n in (512, 1024, 2048, 4096)],
    "game": [{"name": "game-6k128-c{conc}", "dataset": "text", "isl": 5900, "shared": 4950, "groups": 16, "osl": 128,
              "conc": c, "n": 16 * c if c < 16 else 160} for c in (1, 8, 16, 32)],
    "overload": [{"name": "overload-6k128-c{conc}", "dataset": "text", "isl": 5900, "shared": 4950, "groups": 16,
                  "osl": 128, "conc": c, "n": 10 * c} for c in (32, 64, 128)],
}
DRY = False


def sh(cmd, **kw):
    print("  $", " ".join(cmd) if isinstance(cmd, list) else cmd, flush=True)
    if DRY:
        return 0
    return subprocess.run(cmd, shell=isinstance(cmd, str), **kw).returncode


def towns(paused):
    for u in TOWNS:
        print(f"  $ curl -X POST -d '{{\"paused\":{paused}}}' {u}", flush=True)
        if DRY:
            continue
        try:
            urllib.request.urlopen(urllib.request.Request(u, json.dumps({"paused": paused}).encode(),
                                                          {"Content-Type": "application/json"}), timeout=10).read()
        except Exception as e:          # a town that is not running must not stop the experiment
            print(f"    (town {u} did not answer: {str(e)[:80]})")


def start(env, limit=START_LIMIT):
    """(Re)start fleet-qwen4 with these settings and wait until it answers. False when it did not come up in time."""
    e = {**os.environ, "ESCAPE_I_OWN_THE_GPU": "1", **BASELINE, **env}
    for k in ("CAPTURE", "QUEUE_REQS", "QUEUE_TOKENS", "SCHED_POLICY", "BATCHED_TOKENS", "SPEC_TOKENS"):
        if k not in env:
            e.pop(k, None)
    print(f"  settings: {dict(BASELINE, **env)}", flush=True)
    if sh([os.path.join(ROOT, "deploy", "serve_qwen4.sh")], env=e):
        return False
    for n in NETWORKS:
        sh(f"docker network connect {n} fleet-qwen4 2>/dev/null || true")
    t0 = time.time()
    while time.time() - t0 < limit:
        if DRY:
            return True
        try:
            urllib.request.urlopen(HEALTH, timeout=5).read()
            print(f"  up after {time.time()-t0:.0f} s", flush=True)
            return True
        except (urllib.error.URLError, OSError):
            time.sleep(5)
    return False


def restore(reason=""):
    print(f"\n== restoring the baseline settings {reason}", flush=True)
    ok = start(BASELINE)
    towns(0)
    print("== baseline restored" if ok else "== BASELINE DID NOT COME UP: check fleet-qwen4 by hand", flush=True)
    return ok


def bench(kind, outdir):
    """Run the benchmark cases, 3 repeats, with the review's harness inside the vLLM image."""
    plan = [dict(c, name=c["name"].format(**c) + f"-r{r}", rep=r) for r in (1, 2, 3) for c in CASES[kind]]
    os.makedirs(outdir, exist_ok=True)
    pp = os.path.join(outdir, "plan.json")
    if not DRY:
        json.dump(plan, open(pp, "w"), indent=1)
    sh(["docker", "run", "--rm", "--network", "fleet-net", "-v", f"{BENCH}:/work", "-v", f"{outdir}:/out",
        "-v", f"{os.path.expanduser('~/.cache/huggingface')}:/root/.cache/huggingface:ro",
        "-e", "BASE=http://fleet-qwen4:8000", "-e", f"TOK={TOK}", "-e", "HF_HUB_OFFLINE=1", "-w", "/work", IMG,
        "python3", "bench.py", "/out/plan.json" if not DRY else pp, "/out"])


def table(rows):
    """before / after table over the saved summary.jsonl of each variant."""
    head = f"{'variant':12s} {'case':28s} {'ttft p50':>9} {'ttft p95':>9} {'tpot p50':>9} {'out tok/s':>10} {'hit':>6}"
    print("\n" + head + "\n" + "-" * len(head))
    for name, recs in rows.items():
        by = {}
        for r in recs:
            by.setdefault(r["case"]["name"].rsplit("-r", 1)[0], []).append(r)
        for case, rs in by.items():
            med = lambda k: sorted(x["result"].get(k, 0) for x in rs)[len(rs) // 2]
            hit = sorted((x["server_delta"].get("prefix_cache_hits_total", 0) /
                          max(1, x["server_delta"].get("prompt_tokens_total", 1))) for x in rs)[len(rs) // 2]
            print(f"{name:12s} {case:28s} {med('median_ttft_ms'):9.0f} {med('p95_ttft_ms'):9.0f} "
                  f"{med('median_tpot_ms'):9.2f} {med('output_throughput'):10.0f} {hit:6.2f}")


def load(outdir):
    p = os.path.join(outdir, "summary.jsonl")
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []


def main():
    global DRY
    ap = argparse.ArgumentParser()
    ap.add_argument("experiment", nargs="?", choices=sorted(EXPERIMENTS))
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--i-will-interrupt-the-live-game", dest="go", action="store_true")
    a = ap.parse_args()
    if a.list or not a.experiment:
        for k, (what, variants, kind) in sorted(EXPERIMENTS.items()):
            print(f"{k:11s} {what}\n            variants: baseline, " + ", ".join(v for v, _ in variants) +
                  f"   cases: {kind}, 3 repeats")
        return 0
    DRY = a.dry_run
    if not DRY and not a.go:
        print("refused: this restarts the model server both Sim Parks use. Agree a time with the owner, then pass\n"
              "--i-will-interrupt-the-live-game (or use --dry-run to see what it would do).", file=sys.stderr)
        return 2
    if not DRY and not os.path.isdir(BENCH):
        print(f"refused: benchmark harness not found at {BENCH} (set BENCH=...)", file=sys.stderr)
        return 2
    what, variants, kind = EXPERIMENTS[a.experiment]
    out = os.path.join(ROOT, "results", "session7", a.experiment)
    print(f"== {a.experiment}: {what}\n== results in {out}", flush=True)
    signal.signal(signal.SIGINT, lambda *_: (restore("(interrupted)"), sys.exit(130)))
    towns(1)
    rows = {}
    try:
        for name, env in [("baseline", {})] + variants:
            print(f"\n== {name}", flush=True)
            if not start(env):
                restore(f"(start of '{name}' failed or took over {START_LIMIT:.0f} s)")
                return 1
            bench(kind, os.path.join(out, name))
            rows[name] = load(os.path.join(out, name))
    finally:
        restore()
    table(rows)
    return 0


if __name__ == "__main__":
    sys.exit(main())
