"""Collector and meter database: counter resets, the router panel, percentiles, upgrades, indexes, retention, player waits."""
import importlib.util, json, os, random, sqlite3, subprocess, sys, time
import pytest
from telemetry import collector as t

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture
def meter(tmp_path, monkeypatch):
    """meter.proxy as a fresh module on its own database"""
    def load(path=None):
        monkeypatch.setenv("METER_DB", str(path or tmp_path / "meter.db"))
        spec = importlib.util.spec_from_file_location("meter_under_test", os.path.join(ROOT, "meter", "proxy.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        monkeypatch.setattr(t, "MDB", m.DB); return m
    return load


# the tables exactly as commit 3a35fb1 made them, and as v0.9.1 did (without the last five columns)
OLD_REQ = """create table req(id integer primary key, ts real, agent text, path text, status int, decision text, model text, recipe text, replay_id text, prompt_tokens int,
  cached_tokens int, completion_tokens int, reasoning_tokens int, ttft_s real, total_s real, decode_tps real, stream int, error text)"""
OLD_DEC = "create table dec(id integer primary key, ts real, agent text, model text, qids text, qtypes text, answers text, routing text, ms real, status int, state text)"


def old_db(path, extra=True):
    c = sqlite3.connect(path); c.execute(OLD_REQ); c.execute(OLD_DEC)
    if extra:
        for col, typ in (("ttfb_s", "real"), ("tpot_s", "real"), ("chunks", "int"), ("itl_max_s", "real"), ("t_last_s", "real")): c.execute(f"alter table req add column {col} {typ}")
    return c


def test_counters_never_fall():
    m = t.Monotonic()
    assert m.feed({"a": 100, "le.1": 5}) == {"a": 100, "le.1": 5}
    assert m.feed({"a": 110, "le.1": 6})["a"] == 110
    assert m.feed({"a": 4, "le.1": 7}) == {"a": 114, "le.1": 13}, "one counter fell: all of them started again"
    assert m.feed({}) == {"a": 114 , "le.1": 13}, "a labelled counter is absent until its first use after a restart"
    m = t.Monotonic(); m.feed({"a": 5}, epoch=1.0); assert m.feed({"a": 50}, epoch=2.0)["a"] == 55, "a restart that already counted past the old value"
    m = t.Monotonic(); m.feed({"a": 5, "b": None}); assert m.feed({"a": 6, "b": float("nan")}) == {"a": 6}


def prom(n=100, rt=0.03, chatter=80, sha="x", name="town-npc::think", start=1):
    m = {"llm_config_active_info": [({"hash": sha}, 1.0)], "process_start_time_seconds": [({}, start)], "llm_model_requests_total": [({"model": "q"}, n)],
         "llm_decision_match_total": [({"decision_name": name}, n - chatter), ({"decision_name": "town-npc::chatter"}, n)],
         "llm_recipe_selections_total": [({"decision": "chatter"}, chatter), ({"decision": "think"}, n - chatter)],
         "llm_model_routing_latency_seconds_sum": [({}, n * rt)], "llm_model_routing_latency_seconds_count": [({}, n)],
         "llm_model_routing_latency_seconds_bucket": [({"le": "0.025"}, n * .5), ({"le": "0.05"}, n * .97), ({"le": "+Inf"}, n)],
         "llm_signal_extraction_latency_seconds_sum": [({"signal_type": "systemone"}, 2 * n * .02), ({"signal_type": "metadata"}, 0)],
         "llm_signal_extraction_latency_seconds_count": [({"signal_type": "systemone"}, 2 * n), ({"signal_type": "metadata"}, n)]}
    return m


def test_router_panel_is_the_last_minute_not_the_lifetime(monkeypatch):
    monkeypatch.setattr(t, "RMONO", t.Monotonic()); t.RH.clear()
    t.router_window(prom(100000, .5, 90000), 0); t.router_window(prom(100000, .5, 90000), 5)      # a slow past
    m = prom(100100, .5, 90080); m["llm_model_routing_latency_seconds_sum"][0] = ({}, 50000 + 100 * .03); m["llm_signal_extraction_latency_seconds_sum"][0] = ({"signal_type": "systemone"}, 200000 * .02 + 200 * .04)
    for l, v in (("0.025", 50000 + 10), ("0.05", 97000 + 96), ("+Inf", 100100)): m["llm_model_routing_latency_seconds_bucket"][("0.025", "0.05", "+Inf").index(l)] = ({"le": l}, v)
    p, flat = t.router_window(m, 60)
    assert (p["requests"], p["window_s"], p["routing_latency_ms_mean"], p["routing_latency_ms_p95_below"], p["signal_latency_ms_mean"]) == (100, 60, 30, 50, 40)
    assert p["decisions_per_s"] == {"router.dec.chatter_per_s": round(80 / 60, 3), "router.dec.think_per_s": round(20 / 60, 3)}, "chatter is not counted for every request"
    p, flat = t.router_window(prom(40, .03, 30, start=2), 65)                                      # the router restarted
    assert p["requests"] == 140 and min(flat.values()) >= 0 and min(p["decisions_per_s"].values()) >= 0
    t.RH.clear()


def test_router_of_another_stack_is_an_error(tmp_path, monkeypatch):
    import hashlib
    f = tmp_path / "runtime.yaml"; f.write_text("mine"); monkeypatch.setattr(t, "ROUTER_RUNTIME", str(f))
    assert t.router_problem(prom(sha=hashlib.sha256(b"mine").hexdigest())) is None
    assert "another stack" in t.router_problem(prom(sha="other"))
    f.unlink()                                                  # no rendered configuration here: compare the routes
    assert t.router_problem(prom()) is None
    assert "town-npc::story" in t.router_problem(prom(name="town-npc::story"))
    assert t.router_problem({}) and t.ROUTER_URL == "http://127.0.0.1:16190/metrics"


def test_percentiles_need_samples():
    s = t.stat([float(i) for i in range(5)]); assert (s["p50"], s["p90"], s["p95"], s["p99"], s["n"]) == (2, None, None, None, 5)
    s = t.stat([float(i) for i in range(101)]); assert (s["p95"], s["p99"]) == (95, 99)
    assert t.pct([1, 2, None], 5) is None and t.stat([]) is None


def test_old_rows_are_upgraded_blanked_and_not_mixed_in(tmp_path, meter):
    p = tmp_path / "old.db"; c = old_db(p, extra=False); now = time.time()
    c.execute("insert into req(ts,agent,status,prompt_tokens,completion_tokens,ttft_s,total_s,stream) values(?,?,200,10,101,9.0,10.0,1)", (now - 15, "a")); c.commit(); c.close()
    c = sqlite3.connect(p)
    for col, typ in (("ttfb_s", "real"), ("tpot_s", "real"), ("chunks", "int"), ("itl_max_s", "real"), ("t_last_s", "real")): c.execute(f"alter table req add column {col} {typ}")
    c.execute("insert into req(ts,agent,status,prompt_tokens,completion_tokens,ttft_s,total_s,stream,tpot_s,t_last_s,chunks) values(?,?,200,10,101,1.0,4.0,1,.03,2.0,40)", (now - 10, "a"))
    c.executemany("insert into dec(ts,agent,model,status,ms,state) values(?,?,?,200,5,?)", [(now - 5, "visitors", "town/guard", f"SECRET {i}") for i in range(1201)]); c.commit(); c.close()
    for _ in range(2):                                          # safe to run twice
        m = meter(p); steps = sum(1 for _ in m.clean_up()); m.db.close()
    c = sqlite3.connect(p); assert c.execute("select count(*), sum(state is not null) from dec").fetchone() == (1201, 0); c.close()
    assert not any(b"SECRET" in open(f, "rb").read() for f in (str(p), str(p) + "-wal") if os.path.exists(f)), "the text is gone from the file, not only from the table"
    s = t.serving_summary(60)
    assert (s["completed"], s["legacy_rows"], s["legacy_untimed"], s["output_tokens"]) == (2, 2, 1, 202)
    assert s["ttft_s"]["n"] == 1 and s["tpot_ms"]["p50"] == 10 and s["e2e_s"]["p50"] == 2, "recalculated up to the last token; the untimed row is left out"


def test_retention_in_small_batches(meter, monkeypatch):
    m = meter(); now = time.time()
    m.db.executemany("insert into req(ts,total_s) values(?,1)", [(now - 31 * 86400,)] * 1700 + [(now - 29 * 86400,)] * 300)
    m.db.executemany("insert into dec(ts) values(?)", [(now - 31 * 86400,)] * 10)
    left = [2000]
    for _ in m.clean_up(): left.append(m.db.execute("select count(*) from req").fetchone()[0])
    assert left[-1] == 300 and max(a - b for a, b in zip(left, left[1:])) <= 500 and m.db.execute("select count(*) from dec").fetchone()[0] == 0
    m.db.execute("insert into req(ts,total_s) values(1,1)"); monkeypatch.setattr(m, "KEEP_DAYS", 0); list(m.clean_up())
    assert m.db.execute("select count(*) from req where ts=1").fetchone()[0] == 1, "0 keeps everything"


@pytest.mark.slow
def test_dashboard_queries_use_the_index_on_a_million_rows(meter):
    m = meter(); now = time.time(); N = 1_000_000; rnd = random.Random(1)
    m.db.execute("begin")
    m.db.executemany("insert into req(ts,agent,status,decision,model,prompt_tokens,cached_tokens,completion_tokens,ttft_s,total_s,stream,t_last_s,chunks,outcome) values(?,'a',200,'think','q',5800,5000,111,.2,?,1,.7,40,'ok')",
                     ((now - (N - i) * 2.2, rnd.random() * 3) for i in range(N)))
    m.db.executemany("insert into dec(ts,agent,model,ms,status) values(?,'g','town/guard',5,200)", ((now - (N - i) * 2.2,) for i in range(N))); m.db.execute("commit")
    plan = lambda q, *a: " ".join(r[3] for r in m.db.execute("explain query plan " + q, a))
    assert "INDEX req_end" in plan("select * from req where ts + total_s >= ? and ts + total_s < ?", 1, 2)
    assert "INDEX req_ts" in plan("select * from req where ts>=? order by ts", 1) and "INDEX req_ts" in plan("select min(ts) from req")
    assert "INDEX dec_ts" in plan("select model, ms, status from dec where ts>=?", 1)
    took = {}
    for name, f in (("serving", t.serving_summary), ("d3", t.d3_stats), ("agents", lambda: t.agents_summary(60)), ("routing", lambda: t.routing(300))):
        a = time.perf_counter(); r = f(); took[name] = round(1000 * (time.perf_counter() - a), 2)
        if name == "serving": assert 20 < r["requests"] < 32
    a = time.perf_counter(); m.db.execute("select count(*) from req where +ts + total_s >= ?", (now - 60,)).fetchone(); took["serving query without an index"] = round(1000 * (time.perf_counter() - a), 2)
    print("milliseconds on 1M rows:", took)
    assert max(v for k, v in took.items() if "without" not in k) < 25


def test_player_wait(tmp_path, monkeypatch):
    p = tmp_path / "town.db"; monkeypatch.setattr(t, "TOWN", str(p)); assert t.player_wait()["available"] is False
    c = sqlite3.connect(p); c.execute("create table events(id integer)"); c.commit(); assert t.player_wait()["available"] is False
    c.execute("create table player_turns(id integer primary key, ts real, npc text, outcome text, guard_ms real, first_word_s real, total_s real)"); c.commit()
    assert t.player_wait() | {"window_s": 0} == {"window_s": 0, "available": True, "lines": 0, "outcomes": {}, "first_word_s": None, "guard_ms": None}
    now = time.time()
    c.executemany("insert into player_turns(ts,npc,outcome,guard_ms,first_word_s,total_s) values(?,'n',?,?,?,1)", [(now - 7200, "ok", 9, 99, )] + [(now - 60, "ok", 1000, 1.0 + i / 10) for i in range(21)]
                  + [(now - 50, "blocked", 1000, .01), (now - 40, "upstream_error", 1000, None), (now - 30, "guard_error", None, None)]); c.commit()
    w = t.player_wait()
    assert w["lines"] == 24 and w["outcomes"] == {"ok": 21, "blocked": 1, "upstream_error": 1, "guard_error": 1}
    assert w["first_word_s"]["n"] == 21 and w["first_word_s"]["p50"] == 2.0 and w["first_word_s"]["p95"] == pytest.approx(2.9) and w["guard_ms"]["p50"] == 1000


def test_capacity_shows_the_benchmark_and_no_old_pass(monkeypatch):
    monkeypatch.delenv("TOWN_MAX_ACTIVE", raising=False); c = t.capacity()
    b = c["benchmark"]; game = next(x for x in b["tables"] if x["id"] == "game")
    assert b["date"] == "2026-12-22" and b["hardware"] and b["server"] and all(len(r) == len(x["columns"]) for x in b["tables"] for r in x["rows"])
    assert {r[0]: r[1] for r in game["rows"]}[32] == 48 and c["max_active"] == 8
    assert len(c["sweeps"]) == 4 and not any(l["passed"] for s in c["sweeps"] for l in s["levels"]) and all(s["superseded"] for s in c["sweeps"])


def test_no_unsupported_claim_is_left():
    files = subprocess.run(["git", "ls-files", "*.md", "*.py", "*.sh", "*.tsx", "*.ts"], cwd=ROOT, capture_output=True, text=True).stdout.split()
    bad = [f for f in files if not f.startswith(("results/", "tests/", "CHANGELOG")) for ln in open(os.path.join(ROOT, f), encoding="utf-8")
           if any(x in ln for x in ("at or above 50 tok", "32 measured", "measured limit is 32", "allows at most 32", "32 keeps decode", "32 at most"))]
    assert not bad


def test_minute_means_are_not_overwritten(tmp_path, monkeypatch):
    p = tmp_path / "t.db"; monkeypatch.setattr(t, "TDB", str(p)); base = 1_800_000_000 // 60 * 60
    c = sqlite3.connect(p); c.execute("create table samples(ts real, metric text, value real)"); c.execute("create table samples_1m(ts real, metric text, value real, primary key(metric, ts))")
    c.executemany("insert into samples values(?,'m',?)", [(base + i, 0 if i < 30 else 100) for i in range(60)]); c.commit()
    for s in (31, 61):
        monkeypatch.setattr(t, "now", lambda s=s: base + s + t.RAW_KEEP_S); t.retention()
    assert c.execute("select ts, value from samples_1m").fetchall() == [(base, 50)]


def _gen(ts, ttft, last, n):
    return {"ts": ts, "ttft_s": ttft, "t_last_s": last, "completion_tokens": n}


def test_busy_throughput_leaves_out_quiet_time():
    # one request generating 101 tokens over 1 s in a 60 s window: 100 tok/s while busy, not 100/60
    tps, busy = t.busy_throughput([_gen(10, 0.0, 1.0, 101)], 0, 60)
    assert tps == 100 and busy == 1.0
    # two overlapping requests: busy time is the union (1.5 s), tokens add up
    tps, busy = t.busy_throughput([_gen(10, 0.0, 1.0, 101), _gen(10.5, 0.0, 1.0, 101)], 0, 60)
    assert busy == 1.5 and tps == round(200 / 1.5, 3)
    # a span that began before the window counts only its part inside it
    tps, busy = t.busy_throughput([_gen(-1, 0.0, 2.0, 201)], 0, 60)
    assert busy == 1.0 and tps == 100
    assert t.busy_throughput([], 0, 60) == (None, 0.0)
    assert t.busy_throughput([_gen(10, 0.5, None, 50)], 0, 60) == (None, 0.0), "no last-token time: not counted"


def test_capacity_is_the_best_load_that_meets_both_targets():
    cap = t.bench_capacity()
    b = json.load(open(os.path.join(t.BENCH, sorted(f for f in os.listdir(t.BENCH) if f.endswith(".json"))[-1])))
    g = next(x for x in b["tables"] if x["id"] == "game"); c = g["columns"]
    ok = [r for r in g["rows"] if r[c.index("Met both targets (%)")] >= 100]
    assert cap["output_tps"] == max(r[c.index("Output throughput (tok/s)")] for r in ok)
    assert cap["decode_peak_tps"] >= cap["output_tps"]
