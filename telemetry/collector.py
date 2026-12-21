"""Questopia telemetry collector + API on 127.0.0.1:8694.

  .venv/bin/python -m telemetry.collector

Samples GPU / CPU / RAM / vLLM / router every ~1 s into data/telemetry.db, and serves the Telemetry API
(see CONTRACT.md and telemetry/README.md). Per-agent numbers are computed from data/meter.db (+ data/town.db npc_state).
"""
import asyncio, csv, glob, json, math, os, re, sqlite3, subprocess, time
from collections import deque
import psutil
from aiohttp import web, ClientSession, ClientTimeout

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "data")
PORT = int(os.environ.get("TELEMETRY_PORT", "8694"))
TDB = os.environ.get("TELEMETRY_DB", os.path.join(DATA, "telemetry.db"))
MDB = os.path.join(DATA, "meter.db")
TOWN = os.path.join(DATA, "town.db")
SERVERS = {"qwen4": ("http://127.0.0.1:8680/metrics", 131072)}
INFLIGHT_URL = os.environ.get("METER_INFLIGHT", "http://127.0.0.1:8693/inflight")
ROUTER_URL = os.environ.get("ROUTER_METRICS", "http://127.0.0.1:12190/metrics")
CTX = {"qwen4-35b-a3b": 131072}
CTR_KEEP = ("fleet-qwen4", "fleet-pico", "escape-vllm-sr-router-container")
RAW_KEEP_S, MIN_KEEP_S = 6 * 3600, 14 * 86400

os.makedirs(DATA, exist_ok=True)
tdb = sqlite3.connect(TDB, isolation_level=None, check_same_thread=False)
tdb.execute("pragma journal_mode=wal"); tdb.execute("pragma synchronous=normal")
tdb.execute("create table if not exists samples(ts real, metric text, value real)")
tdb.execute("create index if not exists samples_m on samples(metric, ts)")
tdb.execute("create table if not exists samples_1m(ts real, metric text, value real, primary key(metric, ts))")

STATE = {"gpu": {}, "gpu_ts": 0, "ctr": {}, "overview": {}, "router": {}, "cpu": {}, "ram": {}, "srv": {}}
HIST = {k: deque(maxlen=300) for k in SERVERS}   # (ts, counters) for smoothed rates
GPU60 = deque()   # (ts, busy %, power W) over the last 60 s


# ---------- helpers ----------
def now(): return time.time()


def parse_window(s, default=60.0):
    if not s: return default
    m = re.fullmatch(r"([\d.]+)\s*([smhd]?)", s.strip())
    if not m: return default
    return float(m.group(1)) * {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}[m.group(2)]


def pct(vals, p):
    v = sorted(x for x in vals if x is not None)
    if not v: return None
    k = (len(v) - 1) * p / 100.0; lo, hi = math.floor(k), math.ceil(k)
    return round(v[lo] + (v[hi] - v[lo]) * (k - lo), 3)


LINE = re.compile(r'^([a-zA-Z_:][\w:]*)(?:\{(.*)\})? (\S+)$')
LAB = re.compile(r'(\w+)="([^"]*)"')


def parse_prom(text, prefixes):
    out = {}
    for ln in text.splitlines():
        if not ln or ln[0] == "#" or not ln.startswith(prefixes): continue
        m = LINE.match(ln)
        if not m: continue
        n = m.group(1)
        if n.endswith(("_bucket", "_created")): continue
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
    if rows: tdb.executemany("insert into samples values(?,?,?)", rows)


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
            m = parse_prom(await r.text(), ("vllm:",))
    except Exception as e:
        STATE["srv"][key] = {"up": False, "error": str(e)[:80]}
        return
    g = lambda n, **l: val(m, "vllm:" + n, **l)
    c = {"ts": ts, "prompt": g("prompt_tokens_total"), "gen": g("generation_tokens_total"), "pq": g("prefix_cache_queries_total"),
         "ph": g("prefix_cache_hits_total"), "eq": g("external_prefix_cache_queries_total"), "eh": g("external_prefix_cache_hits_total"),
         "pre": g("num_preemptions_total"), "drafts": g("spec_decode_num_drafts_total"), "dtok": g("spec_decode_num_draft_tokens_total"),
         "acc": g("spec_decode_num_accepted_tokens_total"), "ttft_s": g("time_to_first_token_seconds_sum"), "ttft_n": g("time_to_first_token_seconds_count"),
         "itl_s": g("inter_token_latency_seconds_sum"), "itl_n": g("inter_token_latency_seconds_count"),
         "off_in": g("kv_offload_total_bytes_total", transfer_type="GPU_to_CPU"), "off_out": g("kv_offload_total_bytes_total", transfer_type="CPU_to_GPU"),
         "req_done": g("request_success_total"),
         "tpot_s": g("request_time_per_output_token_seconds_sum"), "tpot_n": g("request_time_per_output_token_seconds_count"),
         "e2e_s": g("e2e_request_latency_seconds_sum"), "e2e_n": g("e2e_request_latency_seconds_count")}
    cfg = m.get("vllm:kv_offload_config_info")
    h = HIST[key]; h.append(c)

    def rate(name, secs):
        ref = next((x for x in h if ts - x["ts"] <= secs), h[0]) if len(h) > 1 else None
        if ref is None or c[name] is None or ref[name] is None or c["ts"] == ref["ts"]: return None
        return (c[name] - ref[name]) / (c["ts"] - ref["ts"])

    def delta(a, b, secs):
        ref = next((x for x in h if ts - x["ts"] <= secs), h[0]) if len(h) > 1 else None
        if ref is None or c[a] is None or ref[a] is None: return None
        da, db_ = c[a] - ref[a], (c[b] - ref[b]) if c[b] is not None else 0
        return da / db_ if db_ > 0 else None

    def ratio(num, den, secs, plus=0.0):
        ref = next((x for x in h if ts - x["ts"] <= secs), h[0]) if len(h) > 1 else None
        if ref is None or c[num] is None or ref[num] is None: return None
        dn = c[den] - ref[den]
        return (c[num] - ref[num]) / dn if dn > 0 else None

    s = {"up": True, "running": g("num_requests_running"), "waiting": g("num_requests_waiting"),
         "kv_usage_pct": (g("kv_cache_usage_perc") or 0) * 100, "preemptions_total": c["pre"], "requests_done_total": c["req_done"]}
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
             "requests_per_s": D("req_done") / dt if D("req_done") is not None else None}
        if c["drafts"] is not None and (D("dtok") or 0) > 0 and (D("drafts") or 0) > 0:
            w["spec_acceptance_pct"] = 100 * D("acc") / D("dtok"); w["spec_acceptance_len"] = 1 + D("acc") / D("drafts")
        s["w60"] = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in w.items()}
    out = {}  # stored 1 s metrics (raw deltas) vs overview (5 s smoothed)
    for tag, secs in (("raw", 1.5), ("ov", 5.0)):
        d = {"prompt_tps": rate("prompt", secs), "gen_tps": rate("gen", secs),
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
    flat = {"running": s["running"], "waiting": s["waiting"], "kv_pct": s["kv_usage_pct"], "preemptions": c["pre"]}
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
            STATE["live"] = {a: {"since_s": round(t - v["since"], 1), "phase": v["phase"], "decision": v.get("decision")} for a, v in d.items()}
        except Exception:
            STATE["live"] = {}
        await asyncio.sleep(1)


# ---------- router ----------
RH = deque(maxlen=120)


async def router_loop(sess):
    while True:
        try:
            async with sess.get(ROUTER_URL) as r:
                m = parse_prom(await r.text(), ("llm_", "sr_"))
            dec = {l["decision_name"].split("::")[-1]: v for l, v in m.get("llm_decision_match_total", [])}
            mod = {l["model"]: v for l, v in m.get("llm_model_requests_total", [])}
            sig_s = val(m, "llm_signal_extraction_latency_seconds_sum") or 0; sig_n = val(m, "llm_signal_extraction_latency_seconds_count") or 0
            rt_s = val(m, "llm_model_routing_latency_seconds_sum") or 0; rt_n = val(m, "llm_model_routing_latency_seconds_count") or 0
            cur = {"ts": now(), "dec": dec, "mod": mod, "sig": (sig_s, sig_n), "rt": (rt_s, rt_n)}
            prev = RH[-1] if RH else None; RH.append(cur)
            r_ = {"decisions_total": dec, "models_total": mod,
                  "signal_latency_ms_mean": round(1000 * sig_s / sig_n, 2) if sig_n else None,
                  "routing_latency_ms_mean": round(1000 * rt_s / rt_n, 2) if rt_n else None}
            if prev and cur["ts"] > prev["ts"]:
                dt = cur["ts"] - prev["ts"]
                flat = {}
                for k, v in dec.items(): flat[f"router.dec.{k}_per_s"] = (v - prev["dec"].get(k, 0)) / dt
                for k, v in mod.items(): flat[f"router.model.{k}_per_s"] = (v - prev["mod"].get(k, 0)) / dt
                dn = sig_n - prev["sig"][1]
                if dn > 0: flat["router.signal_latency_ms"] = 1000 * (sig_s - prev["sig"][0]) / dn
                dn = rt_n - prev["rt"][1]
                if dn > 0: flat["router.routing_latency_ms"] = 1000 * (rt_s - prev["rt"][0]) / dn
                store(now(), flat)
                r_["decisions_per_s"] = {k: round(v, 3) for k, v in flat.items() if k.startswith("router.dec.")}
            STATE["router"] = r_
        except Exception as e:
            STATE["router"] = {"error": str(e)[:100]}
        await asyncio.sleep(5)


# ---------- main sampler + retention ----------
def build_overview(ts):
    g = dict(STATE["gpu"]); g["sample_age_s"] = round(ts - STATE["gpu_ts"], 1)
    g = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in g.items()}
    srv = STATE["srv"]
    tot = {"gen_tps": round(sum((s.get("gen_tps") or 0) for s in srv.values()), 1),
           "prompt_tps": round(sum((s.get("prompt_tps") or 0) for s in srv.values()), 1),
           "running": sum((s.get("running") or 0) for s in srv.values()), "waiting": sum((s.get("waiting") or 0) for s in srv.values())}
    ph = [s.get("prefix_hit_pct") for s in srv.values() if s.get("prefix_hit_pct") is not None]
    hit = (sum(ph) / len(ph)) if ph else None
    tot["tokens"] = {"gen_tps": tot["gen_tps"], "prompt_tps": tot["prompt_tps"],
                     "prompt_cached_pct": None if hit is None else round(hit, 1),
                     "prompt_computed_tps": round(tot["prompt_tps"] * (1 - (hit or 0) / 100), 1)}
    ram = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in STATE["ram"].items()}
    return {"ts": ts, "gpu": g, "cpu": STATE["cpu"], "ram": ram, "servers": srv, "router": STATE["router"], "totals": tot, "d3": STATE.get("d3", {}),
            "live": {"generating": sum(1 for v in STATE.get("live", {}).values() if v["phase"] == "decoding"), "in_flight": len(STATE.get("live", {})), "agents": STATE.get("live", {})},
            "serving": STATE.get("serving")}


def d3_stats(w=60.0):
    """D3 / Vela call rate and latency from meter.db `dec` (entrypoint town/judge = GPU pico, town/guard = CPU vela)."""
    out = {}
    try:
        c = mconn()
        rows = c.execute("select model, ms from dec where ts>=?", (now() - w,)).fetchall(); c.close()
    except Exception:
        rows = []
    for key, ep in (("gpu", "town/judge"), ("cpu_guard", "town/guard")):
        ms = [r["ms"] for r in rows if r["model"] == ep and r["ms"] is not None]
        n = sum(1 for r in rows if r["model"] == ep)
        out[key] = {"calls_per_s": round(n / w, 3), "ms_p50": pct(ms, 50), "ms_p95": pct(ms, 95)}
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
                STATE["serving"] = await asyncio.to_thread(serving_summary, 60.0); STATE["serving_ts"] = ts
            STATE["overview"] = build_overview(ts)
            if ts - last_ret > 600:
                last_ret = ts; await asyncio.to_thread(retention)
        except Exception as e:
            print("sampler error", repr(e), flush=True)
        nxt += 1.0
        await asyncio.sleep(max(0.05, nxt - time.time()))
        if nxt < time.time() - 5: nxt = time.time()


def retention():
    cut = now() - RAW_KEEP_S
    c = sqlite3.connect(TDB, isolation_level=None, timeout=30)
    c.execute("insert or replace into samples_1m select cast(ts/60 as int)*60, metric, avg(value) from samples where ts<? group by cast(ts/60 as int), metric", (cut,))
    c.execute("delete from samples where ts<?", (cut,))
    c.execute("delete from samples_1m where ts<?", (now() - MIN_KEEP_S,))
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
        rs = [r for r in d["req"] if r["status"] == 200]
        pt = [r for r in rs if r["prompt_tokens"]]
        last = pt[-1] if pt else None
        fills = [100 * r["prompt_tokens"] / CTX.get(r["model"], 131072) for r in pt]
        prom = sum(r["prompt_tokens"] for r in pt); cac = sum(r["cached_tokens"] or 0 for r in pt)
        ttfts = [r["ttft_s"] for r in rs if r["stream"] and r["ttft_s"] is not None]
        dtps = [1 / r["tpot_s"] for r in rs if r.get("tpot_s")] or [r["decode_tps"] for r in rs if (r["completion_tokens"] or 0) > 8 and r["decode_tps"]]
        dm = {}
        for r in d["dec"]: dm[r["model"]] = dm.get(r["model"], 0) + 1
        o = {"agent": a, "requests": len(d["req"]), "errors": len(d["req"]) - len(rs),
             "ctx_last": last["prompt_tokens"] if last else None, "ctx_max": max((r["prompt_tokens"] for r in pt), default=None),
             "ctx_fill_pct": round(fills[-1], 2) if fills else None, "ctx_fill_max_pct": round(max(fills), 2) if fills else None,
             "last_model": last["model"] if last else None,
             "cached_pct": round(100 * cac / prom, 1) if prom else None,
             "ttft_p50_s": pct(ttfts, 50), "ttft_p95_s": pct(ttfts, 95),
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


SLO = {"ttft_s": 3.0, "tpot_s": 0.020}   # the game's goals: first token within 3 s, at least 50 tok/s per request (TPOT <= 20 ms)


def _q(vals, p):
    """percentile with linear interpolation (numpy's default), not rounded: TPOT is a few milliseconds"""
    v = sorted(vals)
    if not v: return None
    k = (len(v) - 1) * p / 100.0; lo, hi = math.floor(k), math.ceil(k)
    return v[lo] + (v[hi] - v[lo]) * (k - lo)


def serving_summary(window=60.0):
    """Serving metrics for THIS game's requests (the metering proxy sees only them), over one window, with the definitions of
    vLLM `bench serve` and NVIDIA GenAI-Perf. See docs/METRICS.md. A request counts in the window it finished in."""
    t1 = now(); t0 = t1 - window
    c = mconn()
    rows = [dict(r) for r in c.execute("select * from req where ts + total_s >= ? and ts + total_s < ?", (t0, t1))]
    first = c.execute("select min(ts) from req").fetchone()[0]
    c.close()
    W = min(window, t1 - first) if first else window          # a fresh server has seen less than a full window
    ok = [r for r in rows if r["status"] == 200]
    st = [r for r in ok if r["stream"] and r["ttft_s"] is not None]
    out_tok = sum(r["completion_tokens"] or 0 for r in ok); in_tok = sum(r["prompt_tokens"] or 0 for r in ok)
    cached = sum(r["cached_tokens"] or 0 for r in ok)
    tp = [r for r in st if (r["completion_tokens"] or 0) > 1 and r["total_s"] > r["ttft_s"]]
    tpots = [r.get("tpot_s") or (r["total_s"] - r["ttft_s"]) / (r["completion_tokens"] - 1) for r in tp]
    gen_time = sum(r["total_s"] - r["ttft_s"] for r in tp)
    ttfts = [r["ttft_s"] for r in st]; e2e = [r["total_s"] for r in ok]
    good = [r for r in tp if r["ttft_s"] <= SLO["ttft_s"] and (r.get("tpot_s") or (r["total_s"] - r["ttft_s"]) / (r["completion_tokens"] - 1)) <= SLO["tpot_s"]]
    pre = [((r["prompt_tokens"] or 0) - (r["cached_tokens"] or 0)) / r["ttft_s"] for r in st if r["prompt_tokens"] and r["ttft_s"] > 0]
    stat = lambda v, k=1.0: None if not v else {"mean": round(k * sum(v) / len(v), 3), "p50": round(k * _q(v, 50), 3), "p90": round(k * _q(v, 90), 3), "p95": round(k * _q(v, 95), 3), "p99": round(k * _q(v, 99), 3), "n": len(v)}
    r3 = lambda v: None if v is None else round(v, 3)
    return {
        "window_s": round(W, 1), "ts": t1, "scope": "this game (all its NPCs), measured at the metering proxy",
        "requests": len(rows), "completed": len(ok), "errors": len(rows) - len(ok), "streamed": len(st),
        "request_tps": r3(len(ok) / W) if W > 0 else None,
        "output_tps": r3(out_tok / W) if W > 0 else None, "input_tps": r3(in_tok / W) if W > 0 else None,
        "total_token_tps": r3((in_tok + out_tok) / W) if W > 0 else None,
        "prefill_computed_tps": r3((in_tok - cached) / W) if W > 0 else None, "prompt_cached_pct": r3(100 * cached / in_tok) if in_tok else None,
        "output_tokens": out_tok, "input_tokens": in_tok, "cached_tokens": cached,
        "ttft_s": stat(ttfts), "tpot_ms": stat(tpots, 1000), "e2e_s": stat(e2e),
        "speed_per_request_tps": None if not tpots else {"p50": r3(1 / _q(tpots, 50)), "p10": r3(1 / _q(tpots, 90)), "p1": r3(1 / _q(tpots, 99))},
        "speed_per_user_tps": r3(sum(r["completion_tokens"] - 1 for r in tp) / gen_time) if gen_time > 0 else None,
        "prefill_tps_per_request": stat(pre),
        "concurrency_in_flight": r3(sum(e2e) / W) if W > 0 else None, "concurrency_generating": r3(gen_time / W) if W > 0 else None,
        "slo": SLO, "goodput_pct": r3(100 * len(good) / len(tp)) if tp else None, "goodput_rps": r3(len(good) / W) if W > 0 else None,
        "chunks_per_request": stat([r["chunks"] for r in tp if r.get("chunks")]),
        "tokens_per_chunk": r3(sum(r["completion_tokens"] for r in tp if r.get("chunks")) / max(1, sum(r["chunks"] for r in tp if r.get("chunks")))) if any(r.get("chunks") for r in tp) else None,
    }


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
    w = parse_window(req.query.get("window"))
    return J({"window_s": w, "ts": now(), "agents": await asyncio.to_thread(agents_summary, w)})


def timeseries(metric, w):
    t0 = now() - w
    tbl = "samples" if w <= RAW_KEEP_S else "samples_1m"
    step = max(1, math.ceil(w / 600))
    if tbl == "samples_1m": step = max(60, step)
    rows = tdb.execute(f"select cast(ts/?1 as int)*?1, avg(value) from {tbl} where metric=?2 and ts>=?3 group by 1 order by 1", (step, metric, t0)).fetchall()
    return step, [[round(a, 1), round(b, 3)] for a, b in rows]


async def h_ts(req):
    m = req.query.get("metric")
    if not m:
        names = [r[0] for r in tdb.execute("select distinct metric from samples where ts>?", (now() - 120,))]
        return J({"metrics": sorted(names)})
    w = parse_window(req.query.get("window"), 300)
    step, pts = await asyncio.to_thread(timeseries, m, w)
    return J({"metric": m, "window_s": w, "step_s": step, "points": pts})


def routing(w, limit=30):
    c = mconn(); t0 = now() - w
    rows = c.execute("select decision, model, count(*) n, avg(ttft_s) ttft, avg(decode_tps) tps from req where ts>=? group by decision, model", (t0,)).fetchall()
    recent = c.execute("select id, ts, agent, decision, model, recipe, prompt_tokens, status from req order by id desc limit ?", (limit,)).fetchall()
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
    rows = c.execute("select * from dec where id>? order by id desc limit ?", (since, limit)).fetchall(); c.close()
    out = []
    for r in reversed(rows):
        r = dict(r)
        for k in ("qids", "qtypes", "answers", "routing"):
            try: r[k] = json.loads(r[k]) if r[k] else None
            except Exception: pass
        parts = []
        for q, a in (r["answers"] or {}).items():
            if not isinstance(a, dict): continue
            if "noul" in a: parts.append(f"{q}={a['noul']:.2f}")
            elif "choice" in a: parts.append(f"{q}={a['choice']}")
            else: parts.append(f"{q}={a.get('score', '?')}")
        r["outcome"] = ", ".join(parts); r["caller"] = r["agent"]
        out.append(r)
    return out


async def h_decisions(req):
    return J(await asyncio.to_thread(decisions, int(req.query.get("since", 0)), int(req.query.get("limit", 200))))


CALIB = os.path.join(ROOT, "results", "calib")
SWEEPS = (("20261210-125850", "D3 on CPU"), ("20261210-161736", "D3 on GPU (pico-150m)"))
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
    ids = [s for s in sorted(os.listdir(CALIB)) if os.path.exists(os.path.join(CALIB, s, "levels.csv"))] if os.path.isdir(CALIB) else []
    known = dict(SWEEPS)
    newest = [s for s in ids if s not in known and s > SWEEPS[-1][0]]
    sweeps = [(s, l) for s, l in SWEEPS if s in ids] + [(s, "N=48 verify (guard on CPU)") for s in newest[-1:]]
    return {"chosen_n": int(os.environ.get("TOWN_MAX_ACTIVE", "32")), "rules": {"decode_med_min": 50, "ttft_p95_max": 3.0},
            "sweeps": [{"id": s, "label": l, "levels": read_levels(s)} for s, l in sweeps]}


async def h_capacity(req): return J(await asyncio.to_thread(capacity))


ROUTER_YAML = os.path.join(ROOT, "router", "config.yaml")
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
    return {"recipes": recipes, "models": models}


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
            rq = [dict(r) for r in c.execute("select * from req where id>? order by id limit 500", (rid,))]
            c.close()
            dc = await asyncio.to_thread(decisions, did, 500) if True else []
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
    await app["sess"].close()


app = web.Application(middlewares=[cors])
app.on_startup.append(start); app.on_cleanup.append(stop)
for p, h in (("/api/overview", h_overview), ("/api/agents", h_agents), ("/api/timeseries", h_ts), ("/api/routing", h_routing),
             ("/api/decisions", h_decisions), ("/api/stream", h_stream), ("/api/health", h_health),
             ("/api/capacity", h_capacity), ("/api/router_config", h_router_config), ("/api/serving", h_serving)):
    app.router.add_get(p, h)
if __name__ == "__main__":
    web.run_app(app, host="127.0.0.1", port=PORT, access_log=None)
