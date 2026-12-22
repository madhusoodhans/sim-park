"""O9: deploy/vela3 input limits, bounded queue (429), size limit (413) and dropping work whose caller has gone.

No GPU and no model: the heavy imports (torch, transformers, fastapi) are stubbed, so the real endpoint
functions of vela3_server run against a stub model that only records how often it was called.
"""
import asyncio, os, sys, types

import pytest

VELA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "deploy", "vela3")
sys.path.insert(0, VELA)
import limits  # noqa: E402


# ---------------------------------------------------------------- limits.py on its own
def test_size_limits():
    limits.check("x" * 10, {"a": {}})
    with pytest.raises(limits.TooBig):
        limits.check("x" * (limits.MAX_CHARS + 1), {"a": {}})
    with pytest.raises(limits.TooBig):
        limits.check("ok", {str(i): {} for i in range(limits.MAX_QUESTIONS + 1)})
    with pytest.raises(limits.TooBig):
        limits.check_batch({str(i): {"state": "s", "questions": {}} for i in range(limits.MAX_STATES + 1)})
    with pytest.raises(limits.TooBig):   # a huge state inside a batch is caught too
        limits.check_batch({"a": {"state": "x" * (limits.MAX_CHARS + 1), "questions": {}}})


async def test_queue_is_bounded_and_rejects_with_429():
    g = limits.Gate(max_queue=2)
    started = asyncio.Event()

    async def work(hold):
        async with g.enter():
            started.set()
            await asyncio.sleep(hold)

    runner = asyncio.create_task(work(0.3))
    await started.wait()
    waiters = [asyncio.create_task(work(0)) for _ in range(2)]
    await asyncio.sleep(0.05)
    with pytest.raises(limits.Busy):           # one running + two waiting: the next one is refused at once
        async with g.enter():
            pass
    assert g.rejected == 1
    await asyncio.gather(runner, *waiters)


async def test_work_is_dropped_when_the_caller_has_gone():
    g = limits.Gate(max_queue=4)
    ran = []

    async def hold():
        async with g.enter():
            await asyncio.sleep(0.2)

    async def late(gone):
        try:
            async with g.enter(is_gone=lambda: asyncio.sleep(0, result=gone)):
                ran.append(gone)
        except limits.Gone:
            pass

    h = asyncio.create_task(hold())
    await asyncio.sleep(0.02)
    await asyncio.gather(late(True), late(False), h)
    assert ran == [False] and g.dropped == 1


# ---------------------------------------------------------------- the real endpoints, stub model
@pytest.fixture()
def server(monkeypatch):
    calls = []

    class StubModel:
        def system_one(self, state, questions):
            calls.append((state, tuple(questions)))
            return {"answers": {k: {"noul": 0.5} for k in questions}, "usage": {}}

    if "fastapi" not in sys.modules:
        fa = types.ModuleType("fastapi")

        class HTTPException(Exception):
            def __init__(self, status_code, detail=None):
                self.status_code, self.detail = status_code, detail

        class FastAPI:
            def __init__(self, **kw): pass
            def _dec(self, *a, **k): return lambda f: f
            get = post = _dec

        fa.FastAPI, fa.HTTPException, fa.Request = FastAPI, HTTPException, object
        sys.modules["fastapi"] = fa
    if "torch" not in sys.modules:
        t = types.ModuleType("torch")
        t.cuda = types.SimpleNamespace(is_available=lambda: True, get_device_name=lambda i: "stub",
                                       memory_allocated=lambda: 0)
        sys.modules["torch"] = t
    if "transformers" not in sys.modules:
        tr = types.ModuleType("transformers")
        tr.AutoModel = types.SimpleNamespace(from_pretrained=lambda *a, **k: StubModel())
        sys.modules["transformers"] = tr
    monkeypatch.delenv("PICO_PATH", raising=False)
    sys.modules.pop("vela3_server", None)
    import vela3_server as v
    v.model = StubModel()
    v.GATE = limits.Gate(max_queue=1)
    calls.clear()                       # drop the import-time warm-up calls
    return v, calls


class Gone:
    """A caller that has already hung up."""
    async def is_disconnected(self):
        return True


async def test_oversized_state_is_413_and_never_reaches_the_model(server):
    v, calls = server
    with pytest.raises(Exception) as e:
        await v.systemone(v.Ask(state="x" * (limits.MAX_CHARS + 1), questions={"a": {"type": "noul"}}), None)
    assert e.value.status_code == 413 and calls == []
    with pytest.raises(Exception) as e:
        await v.decisions(v.Batch(states={str(i): {"state": "s", "questions": {}} for i in range(limits.MAX_STATES + 1)}), None)
    assert e.value.status_code == 413 and calls == []


async def test_normal_request_still_works(server):
    v, calls = server
    r = await v.systemone(v.Ask(state="a player line", questions={"a": {"type": "noul"}}), None)
    assert r["answers"]["a"]["noul"] == 0.5 and len(calls) == 1


async def test_queue_full_is_429(server):
    v, calls = server
    slow = asyncio.Event()
    v.model = type("M", (), {"system_one": lambda self, state, questions: (slow.wait(), calls.append(1))})()

    async def one():
        return await v.systemone(v.Ask(state="s", questions={"a": {}}), None)

    v.model = type("M", (), {"system_one": staticmethod(lambda state, questions: (__import__("time").sleep(0.3),
                                                                                  calls.append(1))[1] or
                                                        {"answers": {}, "usage": {}})})()
    running = asyncio.create_task(one())
    await asyncio.sleep(0.05)
    waiting = asyncio.create_task(one())
    await asyncio.sleep(0.05)
    with pytest.raises(Exception) as e:          # 1 running + 1 waiting (the limit) -> refused
        await one()
    assert e.value.status_code == 429
    await asyncio.gather(running, waiting)


async def test_caller_gone_drops_the_work(server):
    v, calls = server

    async def hold():
        return await v.systemone(v.Ask(state="s", questions={"a": {}}), None)

    v.model = type("M", (), {"system_one": staticmethod(lambda state, questions: (__import__("time").sleep(0.3),
                                                                                  {"answers": {}, "usage": {}})[1])})()
    h = asyncio.create_task(hold())
    await asyncio.sleep(0.05)
    with pytest.raises(Exception) as e:
        await v.systemone(v.Ask(state="s", questions={"a": {}}), Gone())
    assert e.value.status_code == 499
    await h
    assert v.GATE.dropped == 1
