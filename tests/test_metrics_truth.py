"""Known-truth tests: the real meter and the real collector, as processes, against a fake model server whose timing is exactly known."""
import asyncio, os, socket, sqlite3, statistics as st, subprocess, sys, time
import aiohttp
import pytest
import pytest_asyncio

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAKES = os.path.join(ROOT, "tests", "fakes")


def free_port():
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); return s.getsockname()[1]


class Stack:
    def __init__(self, tmp):
        self.db, self.town = str(tmp / "meter.db"), str(tmp / "town.db"); self.pk, self.pm, self.pt = free_port(), free_port(), free_port()
        self.fake, self.meter, self.tele = (f"http://127.0.0.1:{p}" for p in (self.pk, self.pm, self.pt))
        self.env = {**os.environ, "PYTHONPATH": ROOT, "METER_UPSTREAM": self.fake, "METER_PORT": str(self.pm), "METER_DB": self.db, "TELEMETRY_PORT": str(self.pt), "METER_TIMEOUT": "3",
                    "TELEMETRY_DB": str(tmp / "telemetry.db"), "TOWN_DB": self.town, "QWEN4_METRICS": self.fake + "/metrics", "METER_INFLIGHT": self.meter + "/inflight", "ROUTER_METRICS": self.fake + "/none"}
        self.procs = {}

    def run(self, name, *args):
        self.procs[name] = subprocess.Popen([sys.executable, *args], env=self.env, cwd=ROOT)

    def kill(self, name):
        p = self.procs.pop(name); p.terminate()
        try: p.wait(10)
        except subprocess.TimeoutExpired: p.kill(); p.wait()

    async def up(self, url):
        for _ in range(100):
            try:
                async with self.s.get(url) as r: await r.read(); return
            except aiohttp.ClientError: await asyncio.sleep(.1)
        raise RuntimeError("did not start: " + url)

    async def req(self, abort=None, stream=True, hang_up_on=None, **mock):
        """One chat through the meter. abort: hang up after so many seconds. hang_up_on: hang up as soon as these bytes arrive."""
        got = b""
        async def go():
            nonlocal got
            async with self.s.post(self.meter + "/a/npc1/v1/chat/completions", json={"model": "q", "stream": stream, "messages": [], "mock": mock}) as r:
                async for c in r.content.iter_any():
                    got += c
                    if hang_up_on and hang_up_on in got: r.close(); return "hung up"
                return r.status
        try: return await asyncio.wait_for(go(), abort or 15)
        except (aiohttp.ClientError, asyncio.TimeoutError) as e: return type(e).__name__

    async def json(self, url):
        async with self.s.get(url) as r: return await r.json()

    def rows(self, table="req"):
        c = sqlite3.connect(self.db); c.row_factory = sqlite3.Row
        out = [dict(r) for r in c.execute(f"select * from {table} order by id")]; c.close(); return out

    async def wait_rows(self, n, table="req", secs=5):
        end = time.time() + secs
        while time.time() < end and len(self.rows(table)) < n: await asyncio.sleep(.05)
        await asyncio.sleep(.15)                 # a second row for the same request would show up now
        return self.rows(table)


@pytest_asyncio.fixture
async def stack(tmp_path):
    k = Stack(tmp_path)
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=0)) as k.s:
        k.run("fake", os.path.join(FAKES, "fake_llm.py"), str(k.pk)); k.run("meter", "-m", "meter.proxy")
        await k.up(k.fake + "/truth"); await k.up(k.meter + "/inflight")
        yield k
    for n in list(k.procs): k.kill(n)


async def with_tele(k):
    k.run("tele", os.path.join(FAKES, "collector_no_host.py")); await k.up(k.tele + "/api/health")


def near(got, truth, floor):
    """within 2%, or within the scheduler jitter of a busy test machine"""
    assert got is not None and abs(got - truth) <= max(.02 * truth, floor), f"got {got}, truth {truth}"


async def test_every_value_matches_the_truth(stack):
    k = stack; await with_tele(k); await asyncio.sleep(2.2)       # a first sample of the counters
    t0 = time.time()

    async def user():
        while time.time() - t0 < 6: await k.req(ttft=.15, gap=.02, chunks=30, k=3, tail=.1)
    await asyncio.gather(*(user() for _ in range(5)))
    tr = await k.json(k.fake + "/truth"); rows = await k.wait_rows(len(tr))
    assert len(rows) == len(tr) and {r["outcome"] for r in rows} == {"ok"}
    sv = await k.json(k.tele + "/api/serving"); W = sv["window_s"]
    n, out, inp = len(tr), sum(x["out"] for x in tr), sum(x["prompt"] for x in tr)
    q = lambda key, p: st.quantiles([x[key] for x in tr], n=100, method="inclusive")[p - 1]
    assert (sv["requests"], sv["completed"], sv["errors"], sv["output_tokens"], sv["input_tokens"]) == (n, n, 0, out, inp)
    near(sv["output_tps"], out / W, .5); near(sv["input_tps"], inp / W, 60); near(sv["request_tps"], n / W, .01)
    for p in (50, 90, 95):
        if sv["ttft_s"][f"p{p}"] is None: continue
        near(sv["ttft_s"][f"p{p}"], q("ttft", p), .012); near(sv["tpot_ms"][f"p{p}"], 1000 * q("tpot", p), .25); near(sv["e2e_s"][f"p{p}"], q("e2e", p), .015)
    near(sv["speed_per_user_tps"], sum(x["out"] - 1 for x in tr) / sum(x["e2e"] - x["ttft"] for x in tr), 1)
    near(sv["concurrency_generating"], sum(x["e2e"] - x["ttft"] for x in tr) / W, .02)
    near(sv["tokens_per_chunk"], 88 / 30, .001); assert sv["prompt_cached_pct"] == pytest.approx(100 * 5 / 6, .001)
    assert sv["ttft_s"]["p99"] is None or n >= 100
    near(sv["goodput_pct"], 100 * sum(x["tpot"] <= .02 for x in tr) / n, .1)
    await asyncio.sleep(1.5)                                       # the server side, from counter differences
    w = (await k.json(k.tele + "/api/overview"))["servers"]["qwen4"]["w60"]
    near(w["output_tps"] * w["window_s"], out, out * .02); near(w["tpot_ms"], 1000 * st.mean(x["tpot"] for x in tr), .02)
    near(w["ttft_ms"], 1000 * st.mean(x["ttft"] for x in tr), .5); near(w["prefill_ms"], 50, .1); near(w["queue_ms"], 10, .1)
    near(w["decode_ms"], 1000 * st.mean(x["e2e"] - x["ttft"] for x in tr), 1); near(w["prefill_tps_engine"], 1000 / .05, 1)
    assert w["spec_acceptance_len"] == pytest.approx(3) and "prefill_tps_per_request" not in sv


async def test_time_after_the_last_token_is_not_tpot(stack):
    await stack.req(chunks=8, k=2, gap=.02, tail=.3); r = (await stack.wait_rows(1))[0]
    near(1000 * r["tpot_s"], 10, .4); assert r["total_s"] - r["t_last_s"] > .28


async def test_first_token_is_not_the_first_byte(stack):
    await stack.req(role_early=True, ttft=.4); r = (await stack.wait_rows(1))[0]
    near(r["ttft_s"], .4, .015); assert r["ttfb_s"] < .1


@pytest.mark.parametrize("kw, want", [
    (dict(mode="http500"), "upstream_error"), (dict(mode="http400"), "upstream_error"), (dict(mode="refuse"), "upstream_error"),
    (dict(mode="drop"), "stream_error"), (dict(mode="sse_error"), "stream_error"), (dict(mode="cut"), "stream_error"),
    (dict(mode="hang"), "timeout"), (dict(abort=.35), "client_gone"), (dict(abort=.1, ttft=.6), "client_gone"),
    (dict(hang_up_on=b'"finish_reason": "stop"', tail=.2), "ok"), (dict(hang_up_on=b'"usage"', linger=.5), "ok"), (dict(hang_up_on=b"[DONE]", linger=.5), "ok"),
    (dict(stream=False), "ok"), (dict(stream=False, mode="http500"), "upstream_error"), (dict(stream=False, abort=.2), "client_gone")])
async def test_every_request_is_recorded_once(stack, kw, want):
    k = stack
    res = await asyncio.gather(*(k.req(**kw) for _ in range(5)))
    if kw.get("mode") in ("drop", "hang"): assert set(res) == {"ClientPayloadError"}, "the caller must see that the reply is cut off"
    rows = await k.wait_rows(5)
    assert [r["outcome"] for r in rows] == [want] * 5, rows
    assert (await k.json(k.meter + "/inflight")) == {}
    if want == "ok": assert all(r["completion_tokens"] == 58 and r["error"] is None for r in rows), rows      # the token counts are not lost either
    else: assert all(r["error"] and "SECRET" not in r["error"] for r in rows)
    if want == "client_gone":                                      # and the model stops working for nobody
        tr = await k.json(k.fake + "/truth"); assert [x["end"] for x in tr] == ["closed by the caller"] * 5
        assert all(x["closed_after"] < kw["abort"] + .3 for x in tr)


async def test_model_server_down(stack):
    k = stack; k.kill("fake"); assert await k.req() == 502
    r = (await k.wait_rows(1))[0]; assert (r["outcome"], r["status"]) == ("upstream_error", 502)


async def test_failures_in_the_summary(stack):
    k = stack; await with_tele(k)
    await asyncio.gather(*(k.req(**kw) for kw in [dict(gap=.01)] * 6 + [dict(mode="http500")] * 2 + [dict(mode="drop")] + [dict(abort=.3)] * 3))
    await k.wait_rows(12); sv = await k.json(k.tele + "/api/serving")
    assert (sv["requests"], sv["completed"], sv["errors"], sv["client_gone"]) == (12, 6, 3, 3)
    assert sv["goodput_n"] == 9 and sv["goodput_pct"] == pytest.approx(100 * 6 / 9, .001)      # leavers with a first token in time are left out


async def test_model_server_restart_gives_no_negative_rate(stack):
    k = stack; await with_tele(k)
    await asyncio.sleep(1.2); await asyncio.gather(*(k.req(chunks=20) for _ in range(8))); await asyncio.sleep(1.5)
    async with k.s.post(k.fake + "/reset?restart=1") as r: assert r.status == 200
    seen = []
    for _ in range(4):
        await k.req(chunks=5, gap=.01); await asyncio.sleep(.7); seen.append((await k.json(k.tele + "/api/overview"))["servers"]["qwen4"])
    neg = [(n, v) for q in seen for d in (q, q["w60"]) for n, v in d.items() if isinstance(v, (int, float)) and v < 0]
    assert not neg
    w = seen[-1]["w60"]; assert w["restarted"] and w["output_tps"] * w["window_s"] == pytest.approx(8 * 58 + 13 * w["requests_n"] - 13 * 8, rel=.02)
    c = sqlite3.connect(k.env["TELEMETRY_DB"]); assert c.execute("select count(*) from samples where value<0").fetchone()[0] == 0


async def test_stop_during_a_write(tmp_path):
    """SIGTERM while old rows are blanked, deleted and averaged and new ones arrive: no crash, no damage, nothing finished is lost."""
    from test_metrics_collector import old_db
    k = Stack(tmp_path); now = time.time()
    c = old_db(k.db); c.executemany("insert into dec(ts,state) values(?,?)", ((now - i % 2 * 40 * 86400, "x" * 300) for i in range(60000))); c.commit(); c.close()
    c = sqlite3.connect(k.env["TELEMETRY_DB"]); c.execute("create table samples(ts real, metric text, value real)")
    c.executemany("insert into samples values(?,?,1)", ((now - 7 * 3600 - i, f"m{i % 40}") for i in range(200000))); c.commit(); c.close()
    codes, done = [], 0
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=0)) as k.s:
        k.run("fake", os.path.join(FAKES, "fake_llm.py"), str(k.pk))
        for wait in (.05, .4, 1.2):
            k.run("meter", "-m", "meter.proxy"); await k.up(k.meter + "/inflight"); await with_tele(k)
            res = await asyncio.gather(*(k.req(ttft=.02, gap=.002) for _ in range(20))); done += res.count(200)
            busy = asyncio.gather(*(k.json(k.tele + "/api/timeseries?metric=m1&window=1d") for _ in range(10)), return_exceptions=True)
            await asyncio.sleep(wait)
            for n in ("meter", "tele"):
                p = k.procs.pop(n); p.terminate(); codes.append(await asyncio.to_thread(p.wait, 30))
            await busy
        k.kill("fake")
    assert codes == [0] * 6 and done == 60
    assert [r["outcome"] for r in k.rows()] == ["ok"] * 60
    for f in (k.db, k.env["TELEMETRY_DB"]): c = sqlite3.connect(f); assert c.execute("pragma integrity_check").fetchone() == ("ok",); c.close()


async def test_decision_calls_store_no_text(stack):
    k = stack
    for fail in (0, 1):
        async with k.s.post(k.meter + "/a/visitors/v1/systemone", json={"model": "town/guard", "state": "SECRET PLAYER TEXT", "questions": {"attack": {"type": "noul"}}, "fail": fail}) as r: await r.read()
    rows = await k.wait_rows(2, "dec")
    assert [r["status"] for r in rows] == [200, 503] and all(r["state"] is None for r in rows)
    await with_tele(k)
    for u in (k.meter + "/recent_dec", k.tele + "/api/decisions"):
        async with k.s.get(u) as r: t = await r.text(); assert "attack" in t and "SECRET" not in t and '"state"' not in t


@pytest.mark.slow
async def test_200_streams_at_once(stack):
    k = stack; body = {"model": "q", "stream": True, "stream_options": {"include_usage": True}, "messages": [{"role": "user", "content": "x" * 20000}], "mock": {"ttft": .5, "gap": .02, "chunks": 60}}

    async def one(url):
        t = time.perf_counter()
        async with k.s.post(url, json=body) as r:
            async for c in r.content.iter_any():
                if b'"content"' in c: first = time.perf_counter() - t; break
            async for c in r.content.iter_any(): pass
        return first
    p95 = {}
    for name, url in (("direct", k.fake + "/v1/chat/completions"), ("meter", k.meter + "/a/x/v1/chat/completions")):
        v = sorted([x for _ in range(3) for x in await asyncio.gather(*(one(url) for _ in range(200)))]); p95[name] = v[int(.95 * len(v))]
    print("TTFT p95 at 200 streams:", p95)
    assert p95["meter"] - p95["direct"] < .35, p95
    assert len(await k.wait_rows(600)) == 600
