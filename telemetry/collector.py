"""Questopia telemetry collector + API on 127.0.0.1:8694.

  .venv/bin/python -m telemetry.collector

Samples GPU / CPU / RAM / vLLM / router every ~1 s into data/telemetry.db, and serves the Telemetry API
(see CONTRACT.md and telemetry/README.md). Per-agent numbers are computed from data/meter.db (+ data/town.db npc_state).
"""
import asyncio, csv, hashlib, json, math, os, re, sqlite3, subprocess, threading, time
from collections import deque
import psutil
from aiohttp import web, ClientSession, ClientTimeout

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "data")
PORT = int(os.environ.get("TELEMETRY_PORT", "8694"))
TDB = os.environ.get("TELEMETRY_DB", os.path.join(DATA, "telemetry.db"))
MDB = os.environ.get("METER_DB", os.path.join(DATA, "meter.db"))
TOWN = os.environ.get("TOWN_DB", os.path.join(DATA, "town.db"))
SERVERS = {"qwen4": (os.environ.get("QWEN4_METRICS", "http://127.0.0.1:8680/metrics"), 131072)}
INFLIGHT_URL = os.environ.get("METER_INFLIGHT", "http://127.0.0.1:8693/inflight")
ROUTER_URL = os.environ.get("ROUTER_METRICS", "http://127.0.0.1:16190/metrics")   # stack "escape": 9190 + port offset 7000
ROUTER_YAML = os.path.join(ROOT, "router", "config.yaml")
# the file vllm-sr renders for our stack; the router reports the SHA-256 of the configuration it runs
ROUTER_RUNTIME = os.environ.get("ROUTER_RUNTIME_CONFIG", os.path.join(ROOT, "router", ".vllm-sr", f"runtime-config.{os.environ.get('VLLM_SR_STACK_NAME', 'escape')}.yaml"))
CTX = {"qwen4-35b-a3b": 131072}
CTR_KEEP = ("fleet-qwen4", "fleet-pico", "escape-vllm-sr-router-container")
RAW_KEEP_S, MIN_KEEP_S = 6 * 3600, 14 * 86400
PLAYER_WINDOW_S = 3600.0   # player lines are rare: one minute would hold two or three
MAX_WINDOW_S = 86400.0     # per-request statistics are read row by row

os.makedirs(DATA, exist_ok=True)
tdb = sqlite3.connect(TDB, isolation_level=None, check_same_thread=False)
TLOCK, TCLOSED = threading.Lock(), []     # tdb is shared by the event loop and worker threads; closing it during a query crashes Python
tdb.execute("pragma journal_mode=wal"); tdb.execute("pragma synchronous=normal")
tdb.execute("create table if not exists samples(ts real, metric text, value real)")
tdb.execute("create index if not exists samples_m on samples(metric, ts)")
tdb.execute("create table if not exists samples_1m(ts real, metric text, value real, primary key(metric, ts))")

STATE = {"gpu": {}, "gpu_ts": 0, "ctr": {}, "overview": {}, "router": {}, "cpu": {}, "ram": {}, "srv": {}}
HIST = {k: deque(maxlen=300) for k in SERVERS}   # (ts, counters) for smoothed rates
MONO = {}        # server -> Monotonic
GPU60 = deque()   # (ts, busy %, power W) over the last 60 s


# ---------- helpers ----------
def now(): return time.time()


def parse_window(s, default=60.0):
    if not s: return default
    m = re.fullmatch(r"([\d.]+)\s*([smhd]?)", s.strip())
    if not m: return default
    return float(m.group(1)) * {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}[m.group(2)]


# A percentile needs samples beyond it: p95 of 5 requests is just the slowest one. Below this many samples the value is None.
MIN_N = {90: 10, 95: 20, 99: 100}


def _q(vals, p):
    """percentile with linear interpolation between the closest ranks (numpy's default), not rounded: TPOT is a few milliseconds"""
    v = sorted(vals)
    if len(v) < max(1, MIN_N.get(max(p, 100 - p), 1)): return None
    k = (len(v) - 1) * p / 100.0; lo, hi = math.floor(k), math.ceil(k)
    return v[lo] + (v[hi] - v[lo]) * (k - lo)


def r3(v): return None if v is None else round(v, 3)


def pct(vals, p): return r3(_q([x for x in vals if x is not None], p))


def stat(v, k=1.0):
    """mean, percentiles and the number of samples; k scales the unit"""
    if not v: return None
    q = lambda p: (lambda x: None if x is None else round(k * x, 3))(_q(v, p))
    return {"mean": round(k * sum(v) / len(v), 3), "p50": q(50), "p90": q(90), "p95": q(95), "p99": q(99), "n": len(v)}


class Monotonic:
    """Prometheus counters start again from zero when their server restarts. This keeps them rising: after a reset, everything counted
    before it is added back, so a difference between two samples is what was really counted and can never be negative.
    All counters of one server are treated together. Histogram buckets are counters too."""
    def __init__(self): self.raw, self.off, self.epoch, self.resets = None, {}, None, 0

    def feed(self, raw, epoch=None):
        """raw: name -> value (None = not exported). epoch: the server's start time, if it reports one."""
        raw = {k: v for k, v in raw.items() if v is not None and v == v}
        if self.raw is not None and ((None not in (epoch, self.epoch) and epoch != self.epoch) or any(raw.get(k, 0) < v for k, v in self.raw.items())):
            for k, v in self.raw.items(): self.off[k] = self.off.get(k, 0) + v
            self.resets += 1
        self.raw, self.epoch = raw, epoch
        return {k: raw.get(k, 0) + self.off.get(k, 0) for k in raw.keys() | self.off.keys()}


LINE = re.compile(r'^([a-zA-Z_:][\w:]*)(?:\{(.*)\})? (\S+)$')
LAB = re.compile(r'(\w+)="([^"]*)"')


def parse_prom(text, prefixes, buckets=()):
    """buckets: histogram names whose _bucket series are wanted too"""
    out = {}; buckets = tuple(b + "_bucket" for b in buckets)
    for ln in text.splitlines():
        if not ln or ln[0] == "#" or not ln.startswith(prefixes): continue
        m = LINE.match(ln)
        if not m: continue
        n = m.group(1)
        if n.endswith(("_bucket", "_created")) and n not in buckets: continue
        try: v = float(m.group(3))
        except ValueError: continue
        out.setdefault(n, []).append((dict(LAB.findall(m.group(2) or "")), v))
    return out


def val(m, name, **lab):
    tot, found = 0.0, False
    for l, v in m.get(name, []):
        if all(l.get(k) == x for k, x in lab.items()):
            tot += v; found = True
    return tot if found else None


def store(ts, d):
    rows = [(ts, k, float(v)) for k, v in d.items() if v is not None and not (isinstance(v, float) and math.isnan(v))]
    with TLOCK:
        if rows and not TCLOSED: tdb.executemany("insert into samples values(?,?,?)", rows)


def tquery(sql, args=()):
    with TLOCK: return [] if TCLOSED else tdb.execute(sql, args).fetchall()


# ---------- GPU (thread) ----------
def _rocm():
    out = subprocess.run(["rocm-smi", "--showuse", "--showmeminfo", "vram", "--showpower", "--json"],
                         capture_output=True, text=True, timeout=10).stdout
    c = next(iter(json.loads(out).values()))
    used, tot = float(c["VRAM Total Used Memory (B)"]), float(c["VRAM Total Memory (B)"])
    return {"busy_pct": float(c["GPU use (%)"]), "vram_used_gb": used / 2**30, "vram_total_gb": tot / 2**30,
            "vram_pct": 100 * used / tot, "power_w": float(c["Current Socket Graphics Package Power (W)"])}


async def gpu_loop():
    iv = 1.0
    while True:
        t0 = time.time()
        try:
            g = await asyncio.to_thread(_rocm)
            GPU60.append((now(), g["busy_pct"], g["power_w"]))
            while GPU60 and GPU60[0][0] < now() - 60: GPU60.popleft()
            # the dashboard shows 60 s means (the window of every serving metric); the 1 s sample stays in busy_pct / power_w
            g["busy_pct_60s"] = sum(x[1] for x in GPU60) / len(GPU60); g["power_w_60s"] = sum(x[2] for x in GPU60) / len(GPU60)
            STATE["gpu"], STATE["gpu_ts"] = g, now()
            store(now(), {"gpu." + k: v for k, v in g.items()})
        except Exception as e:
            STATE["gpu"] = {"error": str(e)[:100]}
        el = time.time() - t0
        iv = 2.0 if el > 1.0 else 1.0
        await asyncio.sleep(max(0.05, iv - el))


def _docker():
    out = subprocess.run(["docker", "stats", "--no-stream", "--format", "{{.Name}}|{{.MemUsage}}"],
                         capture_output=True, text=True, timeout=30).stdout
    res = {}
    for ln in out.splitlines():
        n, _, u = ln.partition("|")
        m = re.match(r"([\d.]+)(\w+)\s*/", u)
        if m: res[n] = float(m.group(1)) * {"B": 1, "KiB": 2**10, "MiB": 2**20, "GiB": 2**30, "TiB": 2**40}.get(m.group(2), 1) / 2**30
    return res


async def docker_loop():
    while True:
        try:
            STATE["ctr"] = await asyncio.to_thread(_docker)
            store(now(), {"ctr." + k.replace("fleet-", "").replace("escape-vllm-sr-router-container", "router") + "_gb": v for k, v in STATE["ctr"].items() if k in CTR_KEEP})
        except Exception:
            pass
        await asyncio.sleep(10)


# ---------- host ----------
def meminfo():
    d = {}
    for ln in open("/proc/meminfo"):
        k, _, v = ln.partition(":"); d[k] = float(v.split()[0]) / 2**20  # GiB
    return d


def sample_host(ts):
    pc = psutil.cpu_percent(percpu=True)
    mi = meminfo()
    cpu = {"pct": round(sum(pc) / len(pc), 1), "max_core_pct": max(pc), "cores": len(pc)}
    ram = {"total_gb": mi["MemTotal"], "available_gb": mi["MemAvailable"], "used_gb": mi["MemTotal"] - mi["MemAvailable"],
           "pinned_shared_gb": mi.get("Shmem", 0), "containers_gb": {k.replace("fleet-", "").replace("escape-vllm-sr-router-container", "router"): round(v, 2) for k, v in STATE["ctr"].items() if k in CTR_KEEP}}
    STATE["cpu"], STATE["ram"] = cpu, ram
    store(ts, {"cpu.pct": cpu["pct"], "cpu.max_core_pct": cpu["max_core_pct"], "ram.used_gb": ram["used_gb"],
               "ram.available_gb": ram["available_gb"], "ram.shared_gb": ram["pinned_shared_gb"]})


# ---------- vLLM ----------
async def sample_server(sess, key, url, ts):
    try:
        async with sess.get(url) as r:
            m = parse_prom(await r.text(), ("vllm:", "process_start_time_seconds"))
            if r.status != 200 or val(m, "vllm:generation_tokens_total") is None: raise RuntimeError(f"HTTP {r.status}, no vLLM metrics here")
    except Exception as e:
        STATE["srv"][key] = {"up": False, "error": str(e)[:80]}
        return
    g = lambda n, **l: val(m, "vllm:" + n, **l)
    c = {"prompt": g("prompt_tokens_total"), "gen": g("generation_tokens_total"), "pq": g("prefix_cache_queries_total"),
         "ph": g("prefix_cache_hits_total"), "eq": g("external_prefix_cache_queries_total"), "eh": g("external_prefix_cache_hits_total"),
         "pre": g("num_preemptions_total"), "drafts": g("spec_decode_num_drafts_total"), "dtok": g("spec_decode_num_draft_tokens_total"),
         "acc": g("spec_decode_num_accepted_tokens_total"), "ttft_s": g("time_to_first_token_seconds_sum"), "ttft_n": g("time_to_first_token_seconds_count"),
         "itl_s": g("inter_token_latency_seconds_sum"), "itl_n": g("inter_token_latency_seconds_count"),
         "off_in": g("kv_offload_total_bytes_total", transfer_type="GPU_to_CPU"), "off_out": g("kv_offload_total_bytes_total", transfer_type="CPU_to_GPU"),
         "req_done": g("request_success_total"),
         "tpot_s": g("request_time_per_output_token_seconds_sum"), "tpot_n": g("request_time_per_output_token_seconds_count"),
         "e2e_s": g("e2e_request_latency_seconds_sum"), "e2e_n": g("e2e_request_latency_seconds_count"),
         "queue_s": g("request_queue_time_seconds_sum"), "queue_n": g("request_queue_time_seconds_count"),
         "prefill_s": g("request_prefill_time_seconds_sum"), "prefill_n": g("request_prefill_time_seconds_count"),
         "decode_s": g("request_decode_time_seconds_sum"), "decode_n": g("request_decode_time_seconds_count"),
         "prefill_tok": g("request_prefill_kv_computed_tokens_sum")}
    pre_total, done_total = c["pre"], c["req_done"]          # as the server reports them: since its start
    names, mono = list(c), MONO.setdefault(key, Monotonic())
    c = mono.feed(c, val(m, "process_start_time_seconds")); c = {**{k: c.get(k) for k in names}, "ts": ts, "resets": mono.resets}
    cfg = m.get("vllm:kv_offload_config_info")
    h = HIST[key]; h.append(c)

    def rate(name, secs):
        ref = next((x for x in h if ts - x["ts"] <= secs), h[0]) if len(h) > 1 else None
        if ref is None or c[name] is None or ref[name] is None or c["ts"] == ref["ts"]: return None
        return (c[name] - ref[name]) / (c["ts"] - ref["ts"])

    def ratio(num, den, secs):
        ref = next((x for x in h if ts - x["ts"] <= secs), h[0]) if len(h) > 1 else None
        if ref is None or c[num] is None or ref[num] is None: return None
        dn = (c[den] or 0) - (ref[den] or 0)
        return (c[num] - ref[num]) / dn if dn > 0 else None

    s = {"up": True, "running": g("num_requests_running"), "waiting": g("num_requests_waiting"),
         "kv_usage_pct": (g("kv_cache_usage_perc") or 0) * 100, "preemptions_total": pre_total, "requests_done_total": done_total}
    # the 60 s window, the same one every serving metric on the dashboard uses (whole server: every client of this vLLM counts)
    ref = next((x for x in h if ts - x["ts"] <= 60), h[0]) if len(h) > 1 else None
    if ref is not None and c["ts"] > ref["ts"]:
        D = lambda k: (c[k] - ref[k]) if c.get(k) is not None and ref.get(k) is not None else None
        dt = c["ts"] - ref["ts"]; dp, dg, dph, deh = D("prompt"), D("gen"), D("ph"), D("eh")
        w = {"window_s": round(dt, 1), "output_tps": dg / dt if dg is not None else None, "prompt_tps": dp / dt if dp is not None else None,
             "prefix_hit_pct": 100 * dph / D("pq") if dph is not None and (D("pq") or 0) > 0 else None,
             "host_prefix_hit_pct": 100 * deh / D("eq") if deh is not None and (D("eq") or 0) > 0 else None,
             "prefill_computed_tps": max(0.0, dp - (dph or 0) - (deh or 0)) / dt if dp is not None else None,
             "prompt_cached_pct": 100 * ((dph or 0) + (deh or 0)) / dp if dp else None,   # GPU + host hits are disjoint (vLLM scheduler)
             "tpot_ms": 1000 * D("tpot_s") / D("tpot_n") if (D("tpot_n") or 0) > 0 else None,
             "itl_step_ms": 1000 * D("itl_s") / D("itl_n") if (D("itl_n") or 0) > 0 else None,
             "ttft_ms": 1000 * D("ttft_s") / D("ttft_n") if (D("ttft_n") or 0) > 0 else None,
             "e2e_s": D("e2e_s") / D("e2e_n") if (D("e2e_n") or 0) > 0 else None,
             # vLLM's own phases of a request, each recorded when the request finishes: queued, then prefill, then decode
             "queue_ms": 1000 * D("queue_s") / D("queue_n") if (D("queue_n") or 0) > 0 else None,
             "prefill_ms": 1000 * D("prefill_s") / D("prefill_n") if (D("prefill_n") or 0) > 0 else None,
             "decode_ms": 1000 * D("decode_s") / D("decode_n") if (D("decode_n") or 0) > 0 else None,
             # computed prompt tokens / prefill time of the same requests. Prefills overlap, so this is the speed one request saw, not what the GPU can do
             "prefill_tps_engine": D("prefill_tok") / D("prefill_s") if D("prefill_tok") is not None and (D("prefill_s") or 0) > 0 else None,
             "requests_n": D("e2e_n"), "restarted": c["resets"] > ref["resets"],
             "requests_per_s": D("req_done") / dt if D("req_done") is not None else None}
        if c["drafts"] is not None and (D("dtok") or 0) > 0 and (D("drafts") or 0) > 0:
            w["spec_acceptance_pct"] = 100 * D("acc") / D("dtok"); w["spec_acceptance_len"] = 1 + D("acc") / D("drafts")
        s["w60"] = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in w.items()}
    out = {}  # stored 1 s metrics (raw deltas) vs overview (5 s smoothed)
    for tag, secs in (("raw", 1.5), ("ov", 5.0)):
        pr, hits = rate("prompt", secs), (rate("ph", secs) or 0) + (rate("eh", secs) or 0)
        d = {"prompt_tps": pr, "gen_tps": rate("gen", secs), "prompt_computed_tps": None if pr is None else max(0.0, pr - hits),
             "prefix_hit_pct": (lambda r: None if r is None else 100 * r)(ratio("ph", "pq", secs)),
             "host_prefix_hit_pct": (lambda r: None if r is None else 100 * r)(ratio("eh", "eq", secs)),
             "preempt_rate": rate("pre", secs), "ttft_ms": (lambda r: None if r is None else 1000 * r)(ratio("ttft_s", "ttft_n", secs)),
             "itl_ms": (lambda r: None if r is None else 1000 * r)(ratio("itl_s", "itl_n", secs))}
        if c["drafts"] is not None:
            a = ratio("acc", "dtok", secs); l = ratio("acc", "drafts", secs)
            d["accept_rate_pct"] = None if a is None else 100 * a
            d["mean_accepted_len"] = None if l is None else 1 + l    # accepted drafts + the bonus token
        if cfg:
            d["offload_to_cpu_mb_s"] = (rate("off_in", secs) or 0) / 1e6
            d["offload_from_cpu_mb_s"] = (rate("off_out", secs) or 0) / 1e6
        out[tag] = d
    if cfg:
        s["offload"] = {"cpu_cache_gb": float(cfg[0][0].get("cpu_kv_cache_size_bytes", 0)) / 2**30,
                        "cpu_cache_tokens": int(cfg[0][0].get("cpu_kv_cache_size_tokens", 0)),
                        "usage_pct": (g("kv_offload_cpu_cache_usage_perc") or 0) * 100,
                        "resident_pct": (g("kv_offload_cpu_cache_resident_perc") or 0) * 100}
    s.update({k: (None if v is None else round(v, 2)) for k, v in out["ov"].items()})
    STATE["srv"][key] = s
    flat = {"running": s["running"], "waiting": s["waiting"], "kv_pct": s["kv_usage_pct"], "preemptions": pre_total}
    flat.update(out["raw"])
    if "offload" in s: flat["offload_usage_pct"] = s["offload"]["usage_pct"]; flat["offload_resident_pct"] = s["offload"]["resident_pct"]
    store(ts, {f"{key}.{k}": v for k, v in flat.items()})


# ---------- live (in-flight requests from the metering proxy) ----------
async def live_loop(sess):
    while True:
        try:
            async with sess.get(INFLIGHT_URL) as r:
                d = await r.json()
            t = now()
            STATE["live"] = {a: {"since_s": round(t - v["since"], 1), "phase": v["phase"], "decision": v.get("decision"), "count": v.get("count", 1),
                                 "decoding": v.get("decoding", int(v["phase"] == "decoding"))} for a, v in d.items()}
            store(t, {"live.in_flight": sum(v["count"] for v in STATE["live"].values()), "live.generating": sum(v["decoding"] for v in STATE["live"].values())})
        except Exception:
            STATE["live"] = {}
        await asyncio.sleep(1)


# ---------- router ----------
RH, RMONO = deque(maxlen=120), Monotonic()
ROUTING_H = "llm_model_routing_latency_seconds"


def router_problem(m):
    """None if these metrics come from this game's router, else what is wrong. Several vLLM-SR stacks run side by side on one machine,
    and the metrics do not name the stack. They do carry the hash of the active configuration."""
    active = next((l.get("hash") for l, v in m.get("llm_config_active_info", []) if v == 1), None)
    try:
        with open(ROUTER_RUNTIME, "rb") as f: mine = hashlib.sha256(f.read()).hexdigest()
    except OSError: mine = None
    if active and mine:
        return None if active == mine else "the router at this address runs another configuration, so it belongs to another stack (or our last configuration was not applied)"
    seen = {l["decision_name"] for l, _ in m.get("llm_decision_match_total", []) if "::" in l.get("decision_name", "")}
    if not seen: return "no routing metrics from a vLLM-SR router at this address"
    import yaml
    with open(ROUTER_YAML) as f: cfg = yaml.safe_load(f)
    odd = seen - {f"{r['name']}::{d['name']}" for r in cfg.get("recipes", []) for d in r.get("decisions", [])}
    return f"the router at this address has routes this game does not have ({', '.join(sorted(odd))[:80]}), so it belongs to another stack" if odd else None


def router_window(m, ts, secs=61.0):
    """Router numbers over the last 60 s, from differences of its counters. Returns (panel, series to store)."""
    raw = {"rt_s": val(m, ROUTING_H + "_sum"), "rt_n": val(m, ROUTING_H + "_count"),
           "sig_s": val(m, "llm_signal_extraction_latency_seconds_sum", signal_type="systemone"), "sig_n": val(m, "llm_signal_extraction_latency_seconds_count", signal_type="systemone")}
    # selections, not llm_decision_match_total: that one also counts the fallback route "chatter" for every request
    for pre, name, lab in (("dec.", "llm_recipe_selections_total", "decision"), ("mod.", "llm_model_requests_total", "model"), ("le.", ROUTING_H + "_bucket", "le")):
        for l, v in m.get(name, []): raw[pre + l[lab]] = raw.get(pre + l[lab], 0) + v
    group = lambda d, pre: {k[len(pre):]: v for k, v in d.items() if k.startswith(pre) and v is not None}
    cur = {**RMONO.feed(raw, val(m, "process_start_time_seconds")), "ts": ts}
    prev = RH[-1] if RH else None; RH.append(cur)
    out = {"decisions_total": group(raw, "dec."), "models_total": group(raw, "mod.")}
    flat = {}

    def per(ref, k): return cur.get(k, 0) - ref.get(k, 0)
    if prev and ts > prev["ts"]:
        dt = ts - prev["ts"]
        for k in cur:
            if k.startswith("dec."): flat[f"router.dec.{k[4:]}_per_s"] = per(prev, k) / dt
            if k.startswith("mod."): flat[f"router.model.{k[4:]}_per_s"] = per(prev, k) / dt
        if per(prev, "sig_n") > 0: flat["router.signal_latency_ms"] = 1000 * per(prev, "sig_s") / per(prev, "sig_n")
        if per(prev, "rt_n") > 0: flat["router.routing_latency_ms"] = 1000 * per(prev, "rt_s") / per(prev, "rt_n")
    ref = next(x for x in RH if ts - x["ts"] <= secs)
    if ref["ts"] < ts:
        dt, n, ns = ts - ref["ts"], per(ref, "rt_n"), per(ref, "sig_n")
        les = sorted((math.inf if k[3:] == "+Inf" else float(k[3:]), per(ref, k)) for k in cur if k.startswith("le."))
        # the buckets are wide (25 to 50 ms), so an interpolated p95 would be a guess: report the bucket limit that 95% of requests stay under
        p95 = next((le for le, c in les if c >= 0.95 * n), None) if n >= MIN_N[95] else None
        out.update(window_s=round(dt, 1), requests=round(n), requests_per_s=round(n / dt, 3),
                   routing_latency_ms_mean=round(1000 * per(ref, "rt_s") / n, 2) if n > 0 else None,
                   routing_latency_ms_p95_below=round(1000 * p95, 1) if p95 is not None and p95 < math.inf else None,
                   signal_latency_ms_mean=round(1000 * per(ref, "sig_s") / ns, 2) if ns > 0 else None, signals=round(ns),
                   decisions_per_s={f"router.dec.{k[4:]}_per_s": round(per(ref, k) / dt, 3) for k in cur if k.startswith("dec.")})
    return out, flat


async def router_loop(sess):
    while True:
        try:
            async with sess.get(ROUTER_URL) as r:
                text = await r.text()
                if r.status != 200: raise RuntimeError(f"HTTP {r.status}")
            m = parse_prom(text, ("llm_", "process_start_time_seconds"), (ROUTING_H,))
            bad = router_problem(m)
            if bad: raise RuntimeError(bad)
            STATE["router"], flat = router_window(m, now())
            if flat: store(now(), flat)
        except Exception as e:
            RH.clear()
            STATE["router"] = {"error": f"{ROUTER_URL}: {str(e) or type(e).__name__}"[:300]}
        await asyncio.sleep(5)


# ---------- main sampler + retention ----------
def build_overview(ts):
    g = dict(STATE["gpu"]); g["sample_age_s"] = round(ts - STATE["gpu_ts"], 1)
    g = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in g.items()}
    srv = STATE["srv"]
    tot = {"gen_tps": round(sum((s.get("gen_tps") or 0) for s in srv.values()), 1),
           "prompt_tps": round(sum((s.get("prompt_tps") or 0) for s in srv.values()), 1),
           "running": sum((s.get("running") or 0) for s in srv.values()), "waiting": sum((s.get("waiting") or 0) for s in srv.values())}
    comp = sum((s.get("prompt_computed_tps") or 0) for s in srv.values())
    tot["tokens"] = {"gen_tps": tot["gen_tps"], "prompt_tps": tot["prompt_tps"],
                     "prompt_cached_pct": round(100 * (1 - comp / tot["prompt_tps"]), 1) if tot["prompt_tps"] else None,
                     "prompt_computed_tps": round(comp, 1)}
    ram = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in STATE["ram"].items()}
    return {"ts": ts, "gpu": g, "cpu": STATE["cpu"], "ram": ram, "servers": srv, "router": STATE["router"], "totals": tot, "d3": STATE.get("d3", {}),
            "live": {"generating": sum(v["decoding"] for v in STATE.get("live", {}).values()), "in_flight": sum(v["count"] for v in STATE.get("live", {}).values()), "agents": STATE.get("live", {})},
            "serving": STATE.get("serving"), "player_wait": STATE.get("player_wait")}


def d3_stats(w=60.0):
    """D3 / Vela call rate and latency from meter.db `dec` (entrypoint town/judge = GPU pico, town/guard = CPU vela)."""
    out = {}
    try:
        c = mconn()
        rows = c.execute("select model, ms, status from dec where ts>=?", (now() - w,)).fetchall(); c.close()
    except Exception:
        rows = []
    for key, ep in (("gpu", "town/judge"), ("cpu_guard", "town/guard")):
        ms = [r["ms"] for r in rows if r["model"] == ep and r["ms"] is not None and r["status"] == 200]
        n = sum(1 for r in rows if r["model"] == ep)
        out[key] = {"calls_per_s": round(n / w, 3), "n": n, "errors": n - len(ms), "ms_p50": pct(ms, 50), "ms_p95": pct(ms, 95)}
    return out


async def sampler(sess):
    psutil.cpu_percent(percpu=True)
    nxt = time.time()
    last_ret = 0
    while True:
        ts = now()
        try:
            sample_host(ts)
            await asyncio.gather(*(sample_server(sess, k, u, ts) for k, (u, _) in SERVERS.items()))
            STATE["d3"] = await asyncio.to_thread(d3_stats)
            if ts - STATE.get("serving_ts", 0) >= 2:
                STATE["serving_ts"] = ts
                for k, f in (("serving", serving_summary), ("player_wait", player_wait)):
                    try: STATE[k] = await asyncio.to_thread(f)
                    except Exception as e: STATE[k] = None; print(k, "error", repr(e)[:200], flush=True)
            STATE["overview"] = build_overview(ts)
            if ts - last_ret > 600:
                last_ret = ts; await asyncio.to_thread(retention)
        except Exception as e:
            print("sampler error", repr(e), flush=True)
        nxt += 1.0
        await asyncio.sleep(max(0.05, nxt - time.time()))
        if nxt < time.time() - 5: nxt = time.time()


def retention():
    cut = int((now() - RAW_KEEP_S) // 60) * 60      # whole minutes only: half a minute would later be overwritten by its other half
    c = sqlite3.connect(TDB, isolation_level=None, timeout=30)
    for (m,) in c.execute("select distinct metric from samples").fetchall():   # one short, indexed transaction per metric
        c.execute("begin immediate")
        c.execute("insert or replace into samples_1m select cast(ts/60 as int)*60, metric, avg(value) from samples where metric=? and ts<? group by cast(ts/60 as int)", (m, cut))
        c.execute("delete from samples where metric=? and ts<?", (m, cut))
        c.execute("delete from samples_1m where metric=? and ts<?", (m, now() - MIN_KEEP_S))
        c.execute("commit"); time.sleep(0.005)
    c.close()


# ---------- per-agent aggregation ----------
def mconn():
    c = sqlite3.connect(f"file:{MDB}?mode=ro", uri=True, timeout=5); c.row_factory = sqlite3.Row
    return c


def town_state():
    if not os.path.exists(TOWN): return {}
    try:
        c = sqlite3.connect(f"file:{TOWN}?mode=ro", uri=True, timeout=2); c.row_factory = sqlite3.Row
        rows = c.execute("select * from npc_state").fetchall(); c.close()
        return {r["npc"]: dict(r) for r in rows}
    except Exception:
        return {}


def rout(r):
    """outcome of a request row. Rows from before the column existed: only the HTTP status is known, and requests that broke off are missing."""
    return r.get("outcome") or ("ok" if r["status"] == 200 else "upstream_error")


def rtpot(r):
    """(time of the last token - time of the first) / (output tokens - 1), in seconds, or None. Calculated from the stored times and not from
    tpot_s, which before v0.9.2 also contained the time after the last token. Older rows have no last-token time and give None."""
    n, a, b = r["completion_tokens"] or 0, r["ttft_s"], r.get("t_last_s")
    return (b - a) / (n - 1) if n > 1 and a is not None and b is not None and b > a else None


def agents_summary(window):
    t0 = now() - window
    c = mconn()
    req = [dict(r) for r in c.execute("select * from req where ts>=? order by ts", (t0,))]
    dec = [dict(r) for r in c.execute("select agent, model, ts, ms from dec where ts>=?", (t0,))]
    c.close()
    by = {}
    for r in req: by.setdefault(r["agent"], {"req": [], "dec": []})["req"].append(r)
    for r in dec: by.setdefault(r["agent"], {"req": [], "dec": []})["dec"].append(r)
    town = town_state()
    for n in town: by.setdefault(n, {"req": [], "dec": []})
    out = []
    for a, d in sorted(by.items()):
        rs = [r for r in d["req"] if rout(r) == "ok"]; gone = sum(rout(r) == "client_gone" for r in d["req"])
        pt = [r for r in rs if r["prompt_tokens"]]
        last = pt[-1] if pt else None
        fills = [100 * r["prompt_tokens"] / CTX.get(r["model"], 131072) for r in pt]
        prom = sum(r["prompt_tokens"] for r in pt); cac = sum(r["cached_tokens"] or 0 for r in pt)
        ttfts = [r["ttft_s"] for r in rs if r["stream"] and r["ttft_s"] is not None]
        dtps = [1 / rtpot(r) for r in rs if rtpot(r)]
        dm = {}
        for r in d["dec"]: dm[r["model"]] = dm.get(r["model"], 0) + 1
        o = {"agent": a, "requests": len(d["req"]), "errors": len(d["req"]) - len(rs) - gone, "client_gone": gone,
             "ctx_last": last["prompt_tokens"] if last else None, "ctx_max": max((r["prompt_tokens"] for r in pt), default=None),
             "ctx_fill_pct": round(fills[-1], 2) if fills else None, "ctx_fill_max_pct": round(max(fills), 2) if fills else None,
             "last_model": last["model"] if last else None,
             "cached_pct": round(100 * cac / prom, 1) if prom else None,
             "ttft_n": len(ttfts), "ttft_p50_s": pct(ttfts, 50), "ttft_p95_s": pct(ttfts, 95),
             "decode_tps_p50": pct(dtps, 50), "decode_tps_p05": pct(dtps, 5),   # output speed per request = 1 / TPOT
             "completion_tokens": sum(r["completion_tokens"] or 0 for r in rs), "prompt_tokens": prom,
             "route_decisions": _count(d["req"], "decision"), "route_models": _count(d["req"], "model"),
             "judge_calls": dm.get("town/judge", 0), "guard_calls": dm.get("town/guard", 0), "dec_calls": len(d["dec"]),
             "last_ts": max([r["ts"] for r in d["req"]] + [r["ts"] for r in d["dec"]], default=None)}
        lv = STATE.get("live", {}).get(a)
        o["live"] = ("generating" if lv["phase"] == "decoding" else "prefill") if lv else None
        o["last_turn_ago_s"] = round(now() - o["last_ts"], 1) if o["last_ts"] else None
        if a in town:
            o["town"] = {k: town[a].get(k) for k in ("place", "activity", "mood", "active", "updated_ts")}
        out.append(o)
    return out


def busy_throughput(rows, t0, t1):
    """Output tokens per second counted only over the seconds in [t0, t1) in which at least one request was generating (the union of
    their first-token to last-token spans), so quiet time between requests is left out. Each request's tokens count in proportion to
    the part of its span inside the window. Returns (tok/s or None, busy seconds)."""
    spans, tok = [], 0.0
    for r in rows:
        if not rtpot(r): continue
        a, b = r["ts"] + r["ttft_s"], r["ts"] + r["t_last_s"]
        lo, hi = max(a, t0), min(b, t1)
        if hi <= lo: continue
        spans.append((lo, hi)); tok += (r["completion_tokens"] - 1) * (hi - lo) / (b - a)
    busy, end = 0.0, None
    for lo, hi in sorted(spans):
        if end is None or lo > end: busy += hi - lo; end = hi
        elif hi > end: busy += hi - end; end = hi
    return (r3(tok / busy) if busy > 0 else None), busy


_CAP = {"key": None, "val": None}


def bench_capacity():
    """Output tok/s this device can serve with game-shaped requests while every request still meets both targets (TTFT and TPOT): the
    best 'Output throughput' among the rows of the newest results/bench file's 'game' table where 'Met both targets (%)' is 100.
    Read again only when the file changes. None without a benchmark."""
    files = sorted(f for f in os.listdir(BENCH) if f.endswith(".json")) if os.path.isdir(BENCH) else []
    if not files: return None
    f = os.path.join(BENCH, files[-1]); key = (f, os.path.getmtime(f))
    if _CAP["key"] != key:
        val = None
        try:
            b = json.load(open(f)); t = next(t for t in b["tables"] if t["id"] == "game"); c = t["columns"]
            met, out, conc = c.index("Met both targets (%)"), c.index("Output throughput (tok/s)"), c.index("Simultaneous requests")
            ok = [r for r in t["rows"] if r[met] >= 100]
            if ok:
                best = max(ok, key=lambda r: r[out])
                peak = next((max(r[1] for r in t2["rows"]) for t2 in b["tables"] if t2["id"] == "decode"), None)
                val = {"output_tps": best[out], "simultaneous": best[conc], "date": b.get("date"), "decode_peak_tps": peak,
                       "basis": "game-shaped requests, all meeting TTFT <= 3 s and TPOT <= 20 ms (results/bench)"}
        except (OSError, ValueError, KeyError, StopIteration, TypeError): val = None
        _CAP.update(key=key, val=val)
    return _CAP["val"]


SLO = {"ttft_s": 3.0, "tpot_s": 0.020}   # the game's goals: first token within 3 s, at least 50 tok/s per request (TPOT <= 20 ms)


def serving_summary(window=60.0):
    """Serving metrics for THIS game's requests (the metering proxy sees only them), over one window, with the definitions of
    vLLM `bench serve`. See docs/METRICS.md. A request counts in the window it finished in. This is the load that arrived, not capacity."""
    window = min(window, MAX_WINDOW_S)
    t1 = now(); t0 = t1 - window
    c = mconn()
    rows = [dict(r) for r in c.execute("select * from req where ts + total_s >= ? and ts + total_s < ?", (t0, t1))]   # index req_end
    first = c.execute("select min(ts) from req").fetchone()[0]
    c.close()
    W = min(window, t1 - first) if first else window          # a fresh server has seen less than a full window
    per = lambda v: r3(v / W) if W > 0 else None
    legacy = [r for r in rows if r.get("outcome") is None]
    outcomes = {k: 0 for k in ("ok", "upstream_error", "stream_error", "timeout", "client_gone")}
    for r in rows: outcomes[rout(r)] = outcomes.get(rout(r), 0) + 1
    ok = [r for r in rows if rout(r) == "ok"]; errors = len(rows) - len(ok) - outcomes["client_gone"]
    # up to v0.9.1 "TTFT" was the first byte and the last token was not timed: such rows count in throughput, not in latency
    st = [r for r in ok if r["stream"] and r["ttft_s"] is not None and r.get("t_last_s") is not None]
    out_tok = sum(r["completion_tokens"] or 0 for r in ok); in_tok = sum(r["prompt_tokens"] or 0 for r in ok)
    cached = sum(r["cached_tokens"] or 0 for r in ok)
    tp = [r for r in st if rtpot(r)]; tpots = [rtpot(r) for r in tp]
    gen_time = sum(r["t_last_s"] - r["ttft_s"] for r in tp)
    ttfts = [r["ttft_s"] for r in st]; e2e = [r["t_last_s"] for r in st] + [r["total_s"] for r in ok if not r["stream"]]
    # goodput, streamed requests: failures miss. Someone who left is a miss only if the first token was already late, otherwise nobody can say
    good = miss = 0
    for r in rows:
        if not r["stream"] or (rout(r) == "ok" and (r.get("t_last_s") is None or r["completion_tokens"] is None)): continue
        late = (r["ttft_s"] if r["ttft_s"] is not None else r["total_s"]) > SLO["ttft_s"]
        if rout(r) == "ok":
            if late or (rtpot(r) or 0) > SLO["tpot_s"]: miss += 1
            else: good += 1
        elif rout(r) != "client_gone" or late: miss += 1
    speed = lambda p: (lambda q: r3(1 / q) if q else None)(_q(tpots, p))
    ch = [r for r in st if r["chunks"] and r["completion_tokens"]]
    busy_tps, busy_s = busy_throughput(tp, t0, t1)
    cap = bench_capacity(); out_tps = per(out_tok)
    return {
        "window_s": round(W, 1), "ts": t1, "scope": "this game (villagers, director and player chats), measured at the metering proxy", "kind": "live load, not capacity",
        "requests": len(rows), "completed": len(ok), "errors": errors, "client_gone": outcomes["client_gone"], "outcomes": outcomes, "streamed": len(st),
        "error_pct": r3(100 * errors / len(rows)) if rows else None, "usage_missing": sum(r["completion_tokens"] is None for r in ok),
        "legacy_rows": len(legacy), "legacy_untimed": sum(1 for r in legacy if r["stream"] and r.get("t_last_s") is None),
        "percentiles": "linear interpolation between the closest ranks", "percentile_min_n": {f"p{k}": v for k, v in MIN_N.items()},
        "request_tps": per(len(ok)), "output_tps": out_tps,
        "busy_output_tps": busy_tps, "busy_s": r3(busy_s), "busy_pct": r3(100 * busy_s / W) if W > 0 else None,
        "capacity": cap, "load_pct": r3(100 * out_tps / cap["output_tps"]) if cap and out_tps is not None else None, "input_tps": per(in_tok), "total_token_tps": per(in_tok + out_tok),
        "prefill_computed_tps": per(in_tok - cached), "prompt_cached_pct": r3(100 * cached / in_tok) if in_tok else None,
        "output_tokens": out_tok, "input_tokens": in_tok, "cached_tokens": cached,
        "ttft_s": stat(ttfts), "tpot_ms": stat(tpots, 1000), "e2e_s": stat(e2e),
        "speed_per_request_tps": None if not tpots else {"p50": speed(50), "p10": speed(90), "p1": speed(99), "n": len(tpots)},
        "speed_per_user_tps": r3(sum(r["completion_tokens"] - 1 for r in tp) / gen_time) if gen_time > 0 else None,
        "concurrency_in_flight": per(sum(r["total_s"] for r in rows)), "concurrency_generating": per(gen_time),
        "slo": SLO, "goodput_pct": r3(100 * good / (good + miss)) if good + miss else None, "goodput_rps": per(good), "goodput_n": good + miss,
        "chunks_per_request": stat([r["chunks"] for r in ch]),
        "tokens_per_chunk": r3(sum(r["completion_tokens"] for r in ch) / sum(r["chunks"] for r in ch)) if ch else None,
    }


def player_wait(window=PLAYER_WINDOW_S):
    """What a player waits, from sending a line to the first visible word: safety check, queue, agent and model. Written by the engine
    (town.db, table player_turns). None of this is in TTFT, which starts when the agent calls the model."""
    out = {"window_s": window, "available": False, "lines": 0, "outcomes": {}, "first_word_s": None, "guard_ms": None}
    if not os.path.exists(TOWN): return out
    c = sqlite3.connect(f"file:{TOWN}?mode=ro", uri=True, timeout=2); c.row_factory = sqlite3.Row
    try:
        # ids follow time closely, so the newest rows are found through the primary key
        rows = c.execute("select outcome, guard_ms, first_word_s from player_turns where id > (select max(id) from player_turns) - 5000 and ts>=?", (now() - window,)).fetchall()
    except sqlite3.OperationalError as e:
        if "no such" in str(e): return out          # an engine from before the table existed
        raise
    finally: c.close()
    # a blocked line shows a fixed text at once: counting it would make the wait look shorter
    words = [r["first_word_s"] for r in rows if r["first_word_s"] is not None and r["outcome"] not in ("blocked", "rejected", "guard_error")]
    out.update(available=True, lines=len(rows), outcomes=_count(rows, "outcome"), first_word_s=stat(words), guard_ms=stat([r["guard_ms"] for r in rows if r["guard_ms"] is not None]))
    return out


def _count(rows, k):
    d = {}
    for r in rows: d[r[k] or "none"] = d.get(r[k] or "none", 0) + 1
    return d


# ---------- HTTP ----------
@web.middleware
async def cors(req, handler):
    if req.method == "OPTIONS": resp = web.Response()
    else:
        try: resp = await handler(req)
        except web.HTTPException as e: resp = web.json_response({"error": e.reason}, status=e.status)
    o = req.headers.get("Origin", "")
    if re.match(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$", o):
        resp.headers["Access-Control-Allow-Origin"] = o; resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Headers"] = "*"; resp.headers["Access-Control-Allow-Methods"] = "GET, OPTIONS"
    return resp


def J(d): return web.json_response(d, dumps=lambda x: json.dumps(x, default=str))


async def h_overview(req): return J(STATE["overview"] or build_overview(now()))


async def h_serving(req):
    return J(await asyncio.to_thread(serving_summary, float(parse_window(req.query.get("window")))))


async def h_agents(req):
    w = min(parse_window(req.query.get("window")), MAX_WINDOW_S)
    return J({"window_s": w, "ts": now(), "agents": await asyncio.to_thread(agents_summary, w)})


def timeseries(metric, w):
    t0 = now() - w
    # older than 6 hours there are only 1-minute means; the newest hours are not in that table yet
    tbl = "samples" if w <= RAW_KEEP_S else "(select ts, metric, value from samples_1m union all select ts, metric, value from samples)"
    step = max(1, math.ceil(w / 600))
    if w > RAW_KEEP_S: step = max(60, step)
    rows = tquery(f"select cast(ts/?1 as int)*?1, avg(value) from {tbl} where metric=?2 and ts>=?3 group by 1 order by 1", (step, metric, t0))
    return step, [[round(a, 1), round(b, 3)] for a, b in rows]


async def h_ts(req):
    m = req.query.get("metric")
    if not m:
        names = await asyncio.to_thread(lambda: [r[0] for r in tquery("select distinct metric from samples where ts>?", (now() - 120,))])
        return J({"metrics": sorted(names)})
    w = parse_window(req.query.get("window"), 300)
    step, pts = await asyncio.to_thread(timeseries, m, w)
    return J({"metric": m, "window_s": w, "step_s": step, "points": pts})


def routing(w, limit=30):
    w = min(w, MAX_WINDOW_S)
    c = mconn(); t0 = now() - w
    # speed = all tokens after the first / all the time spent on them (a mean of per-request speeds would favour short replies)
    rows = c.execute("select decision, model, count(*) n, avg(case when outcome='ok' then ttft_s end) ttft, "
                     "sum(case when outcome='ok' and t_last_s>ttft_s and completion_tokens>1 then completion_tokens-1 end) / "
                     "sum(case when outcome='ok' and t_last_s>ttft_s and completion_tokens>1 then t_last_s-ttft_s end) tps from req where ts>=? group by decision, model", (t0,)).fetchall()
    recent = c.execute("select id, ts, agent, decision, model, recipe, prompt_tokens, cached_tokens, reasoning_tokens, ttft_s, decode_tps, status, outcome from req order by id desc limit ?", (limit,)).fetchall()
    dm = c.execute("select model, count(*) n, avg(ms) ms from dec where ts>=? group by model", (t0,)).fetchall()
    c.close()
    flows = [{"decision": r["decision"], "model": r["model"], "count": r["n"], "ttft_s_mean": r["ttft"], "decode_tps_mean": r["tps"]} for r in rows]
    bd, bm = {}, {}
    for f in flows:
        bd[f["decision"] or "none"] = bd.get(f["decision"] or "none", 0) + f["count"]; bm[f["model"] or "none"] = bm.get(f["model"] or "none", 0) + f["count"]
    return {"window_s": w, "flows": flows, "by_decision": bd, "by_model": bm,
            "d3_calls": [{"entrypoint": r["model"], "count": r["n"], "ms_mean": r["ms"]} for r in dm],
            "recent": [dict(r) for r in recent], "router": STATE["router"]}


async def h_routing(req):
    return J(await asyncio.to_thread(routing, parse_window(req.query.get("window"), 300)))


def decisions(since, limit):
    c = mconn()
    # never the column `state`: it held what was judged, which is a player's chat
    rows = c.execute("select id, ts, agent, model, qids, qtypes, answers, routing, ms, status from dec where id>? order by id desc limit ?", (since, max(1, min(limit, 1000)))).fetchall(); c.close()
    out = []
    for r in reversed(rows):
        r = dict(r)
        for k in ("qids", "qtypes", "answers", "routing"):
            try: r[k] = json.loads(r[k]) if r[k] else None
            except Exception: pass
        parts = []
        for q, a in (r["answers"] if isinstance(r["answers"], dict) else {}).items():
            if not isinstance(a, dict): continue
            if "noul" in a: parts.append(f"{q}={a['noul']:.2f}")
            elif "choice" in a: parts.append(f"{q}={a['choice']}")
            else: parts.append(f"{q}={a.get('score', '?')}")
        r["outcome"] = ", ".join(parts); r["caller"] = r["agent"]
        out.append(r)
    return out


async def h_decisions(req):
    try: since, limit = int(req.query.get("since") or 0), int(req.query.get("limit") or 200)
    except ValueError: return web.json_response({"error": "bad_request", "message": "since and limit must be numbers"}, status=400)
    return J(await asyncio.to_thread(decisions, since, limit))


CALIB = os.path.join(ROOT, "results", "calib")
BENCH = os.path.join(ROOT, "results", "bench")
SWEEPS = {"20261210-125850": "D3 decisions on the CPU", "20261210-161736": "D3 decisions on the GPU",
          "20261211-043440": "48 villagers, guard on the CPU", "20261211-080536": "8,000-token sessions, guard on the CPU"}
NUM = ("n_active", "req_per_min", "all_decode_med", "all_decode_p05_npc", "ttft_p50", "ttft_p95", "cached_pct", "gpu_busy_mean", "power_w_mean",
       "cpu_mean", "ram_gb_mean", "kv_max", "preemptions", "judge_ms_p50", "judge_ms_p95", "guard_ms_p50", "guard_ms_p95", "requests",
       "acc_ledger_rate", "acc_code_rate", "acc_lore_rate", "acc_persona_rate", "acc_fact_rate", "acc_guard_rate", "acc_keeper_rate", "gpu_busy_max", "vram_gb_mean",
       "kv_mean", "running_max", "waiting_max", "all_decode_p05_req", "prompt_p50", "guard_catch_pct", "guard_false_block_pct")


def _fl(v):
    try: return float(v) if v not in ("", None) else None
    except ValueError: return None


def read_levels(sid):
    rows = []
    with open(os.path.join(CALIB, sid, "levels.csv")) as f:
        for r in csv.DictReader(f):
            o = {k: _fl(r.get(k)) for k in NUM}
            o["n_active"] = int(o["n_active"]) if o["n_active"] is not None else None
            o["baseline"] = r.get("baseline") == "True"; o["passed"] = r.get("passed") == "True"
            o["run_id"] = int(r["run_id"]) if r.get("run_id") else None
            try: o["fails"] = json.loads(r.get("fails") or "[]")
            except Exception: o["fails"] = []
            o["note"] = r.get("acc_note") or None
            rows.append(o)
    return rows


def capacity():
    """The model server's measured capacity (newest file in results/bench) and, apart from it, the old full-game sweeps."""
    files = sorted(f for f in os.listdir(BENCH) if f.endswith(".json")) if os.path.isdir(BENCH) else []
    bench = json.load(open(os.path.join(BENCH, files[-1]))) if files else None
    ids = [s for s in sorted(os.listdir(CALIB)) if os.path.exists(os.path.join(CALIB, s, "levels.csv"))] if os.path.isdir(CALIB) else []
    sweeps = [{"id": s, "label": SWEEPS.get(s, s), "superseded": s <= max(SWEEPS), "levels": read_levels(s)} for s in ids]
    for s in sweeps:
        if s["superseded"]:                 # their own verdict must not look like a pass
            for l in s["levels"]: l["passed"] = False
    return {"benchmark": bench, "max_active": int(os.environ.get("TOWN_MAX_ACTIVE", "8")), "sweeps": sweeps,
            "sweeps_note": "Recorded on an earlier version of the town and its routing, one run per level, accuracy judged on 11 to 16 samples, "
                           "and speed measured from the first byte to the end of the stream. They do not show how many villagers or players this version can serve."}


async def h_capacity(req): return J(await asyncio.to_thread(capacity))


MODEL_WHAT = {"qwen4-35b-a3b": "Qwen4-35B-A3B FP8 + MTP (all NPC and director turns)",
              "vllm-sr/d3-gpu": "vela3.1-pico-150m D3 decisions (routing signals + town/judge)",
              "vllm-sr/vela-cpu": "vela3.1-fast guard on CPU (visitor screen)"}


def _when(rules):
    if not rules or not rules.get("conditions"): return "otherwise (everything else)"
    parts = []
    for c in rules["conditions"]:
        if "conditions" in c: parts.append("(" + _when(c) + ")"); continue
        t, n = c.get("type"), c.get("name")
        if t == "metadata": parts.append(f"metadata {n}")
        elif c.get("label"): parts.append(f"{n} = {c['label']}")
        else: parts.append(f"{n} signal fires")
    return f" {rules.get('operator', 'AND')} ".join(parts)


def router_config():
    import yaml
    cfg = yaml.safe_load(open(ROUTER_YAML))
    eps = {}
    for e in cfg.get("entrypoints", []):
        for m in e.get("model_names", []): eps.setdefault(e["recipe"], m)
    recipes = []
    for r in cfg.get("recipes", []):
        sigs = []
        for typ, lst in (r.get("signals") or {}).items():
            for s in lst:
                o = {"name": s["name"], "type": typ if typ != "systemone" else (s.get("question") or {}).get("type", "systemone")}
                q = s.get("question")
                if q:
                    o["question"] = q.get("instructions")
                    if q.get("choices"): o["options"] = [c["key"] if isinstance(c, dict) else c for c in q["choices"]]
                if typ == "systemone": o["source"] = "systemone"
                if typ == "metadata": o["question"] = s.get("description"); o["key"] = s.get("key")
                pr = s.get("predicate") or {}
                if "gte" in pr: o["threshold"] = pr["gte"]
                sigs.append(o)
        decs = []
        for d in r.get("decisions", []):
            refs = d.get("modelRefs") or []
            decs.append({"name": d["name"], "priority": d.get("priority"), "when": _when(d.get("rules")),
                         "model": refs[0]["model"] if refs else None, "thinking": any(m.get("use_reasoning") for m in refs),
                         "description": d.get("description")})
        recipes.append({"name": r["name"], "entrypoint": eps.get(r["name"]), "signals": sigs, "decisions": decs})
    models = []
    for m in cfg.get("providers", {}).get("models", []):
        cpu = m.get("deployment", "").endswith("cpu") or "cpu" in m["name"]
        models.append({"name": m["name"], "where": "CPU" if cpu else "GPU", "what": MODEL_WHAT.get(m["name"], m.get("description"))})
    try: from town.guard import THRESH              # the guard's limits are applied by the engine, not by the router
    except Exception: THRESH = {}
    return {"recipes": recipes, "models": models, "guard_thresholds": THRESH}


async def h_router_config(req): return J(await asyncio.to_thread(router_config))


async def h_health(req):
    return J({"ok": True, "ts": now(), "gpu_age_s": round(now() - STATE["gpu_ts"], 1),
              "servers": {k: v.get("up") for k, v in STATE["srv"].items()}, "router_ok": "error" not in STATE["router"]})


async def h_stream(req):
    resp = web.StreamResponse(headers={"Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
    o = req.headers.get("Origin", "")
    if re.match(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$", o): resp.headers["Access-Control-Allow-Origin"] = o
    await resp.prepare(req)
    c = mconn()
    rid = c.execute("select coalesce(max(id),0) from req").fetchone()[0]; did = c.execute("select coalesce(max(id),0) from dec").fetchone()[0]
    c.close()
    try:
        while True:
            c = mconn()
            rq = [{k: r[k] for k in r.keys() if k != "error"} for r in c.execute("select * from req where id>? order by id limit 500", (rid,))]
            c.close()
            dc = await asyncio.to_thread(decisions, did, 500)
            dc = [d for d in dc if d["id"] > did]
            msg = f"event: overview\ndata: {json.dumps(STATE['overview'] or build_overview(now()), default=str)}\n\n"
            if rq: rid = rq[-1]["id"]; msg += f"event: req\ndata: {json.dumps(rq)}\n\n"
            if dc: did = max(d["id"] for d in dc); msg += f"event: dec\ndata: {json.dumps(dc, default=str)}\n\n"
            await resp.write(msg.encode())
            await asyncio.sleep(1)
    except (ConnectionResetError, asyncio.CancelledError):
        pass
    return resp


async def start(app):
    sess = ClientSession(timeout=ClientTimeout(total=3)); app["sess"] = sess
    app["tasks"] = [asyncio.create_task(f) for f in (gpu_loop(), docker_loop(), router_loop(sess), live_loop(sess), sampler(sess))]


async def stop(app):
    for t in app["tasks"]: t.cancel()
    await asyncio.gather(*app["tasks"], return_exceptions=True)
    await app["sess"].close()
    await asyncio.get_running_loop().shutdown_default_executor()      # queries and retention still running in threads
    with TLOCK: TCLOSED.append(True); tdb.close()


app = web.Application(middlewares=[cors])
app.on_startup.append(start); app.on_cleanup.append(stop)
for p, h in (("/api/overview", h_overview), ("/api/agents", h_agents), ("/api/timeseries", h_ts), ("/api/routing", h_routing),
             ("/api/decisions", h_decisions), ("/api/stream", h_stream), ("/api/health", h_health),
             ("/api/capacity", h_capacity), ("/api/router_config", h_router_config), ("/api/serving", h_serving)):
    app.router.add_get(p, h)
if __name__ == "__main__":
    web.run_app(app, host="127.0.0.1", port=PORT, access_log=None)
