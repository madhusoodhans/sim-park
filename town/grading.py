"""Grade work submissions. ledger: numeric tolerance; lore: accept regexes; code: tests in the docker sandbox."""
import asyncio, json, re, subprocess, uuid

from . import content

HARNESS = r'''
import sys, json, types, traceback, math
src = json.load(sys.stdin)
class _Approx:
    def __init__(s, v, rel=1e-6, abs=1e-12): s.v, s.rel, s.abs = v, rel, abs
    def __eq__(s, o): return math.isclose(o, s.v, rel_tol=s.rel, abs_tol=s.abs)
class _Raises:
    def __init__(s, e): s.e = e
    def __enter__(s): return s
    def __exit__(s, t, v, tb):
        if t is None: raise AssertionError("DID NOT RAISE")
        return issubclass(t, s.e)
pt = types.ModuleType("pytest"); pt.approx = _Approx; pt.raises = _Raises
class _M:
    def parametrize(s, names, vals):
        def d(f): f._params = (names, vals); return f
        return d
    def __getattr__(s, n): return lambda *a, **k: (lambda f: f)
pt.mark = _M(); pt.fixture = lambda *a, **k: (lambda f: f) if not (a and callable(a[0])) else a[0]
sys.modules["pytest"] = pt
sol = types.ModuleType("solution"); sys.modules["solution"] = sol
ns = {"__name__": "town_task"}
res = {"ok": False, "passed": 0, "failed": 0, "err": ""}
try:
    exec(compile(src["code"], "solution.py", "exec"), sol.__dict__)
except BaseException:
    res["err"] = "solution error: " + traceback.format_exc(limit=2)[-400:]
    print(json.dumps(res)); sys.exit(0)
if src.get("tests"):
    try:
        exec(compile(src["tests"], "tests.py", "exec"), ns)
    except BaseException:
        res["err"] = "tests error: " + traceback.format_exc(limit=2)[-400:]; print(json.dumps(res)); sys.exit(0)
    for name, f in list(ns.items()):
        if name.startswith("test") and callable(f):
            cases = [()]
            if hasattr(f, "_params"):
                names, vals = f._params; n = len(names.split(","))
                cases = [tuple(v) if n > 1 else (v,) for v in vals]
            for c in cases:
                try: f(*c); res["passed"] += 1
                except BaseException:
                    res["failed"] += 1; res["err"] = (res["err"] + f"{name}: " + traceback.format_exc(limit=1).strip().splitlines()[-1][:150] + "\n")[-400:]
res["ok"] = res["failed"] == 0 and (res["passed"] > 0 or not src.get("tests"))
print(json.dumps(res))
'''
SEM = asyncio.Semaphore(4)


async def sandbox(code, tests="", timeout=15):
    """Run code (+ optional pytest-style tests) in docker. Returns dict {ok,passed,failed,err,stdout}."""
    name = "town-sbx-" + uuid.uuid4().hex[:10]
    payload = json.dumps({"code": code, "tests": tests or ""})
    # plain run (no tests): capture stdout of the user's code too
    async with SEM:
        p = await asyncio.create_subprocess_exec(
            "docker", "run", "--rm", "-i", "--name", name, "--network", "none", "--memory", "512m", "--cpus", "1",
            "--pids-limit", "128", "python:3.12-slim", "python", "-c", HARNESS,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        try:
            out, err = await asyncio.wait_for(p.communicate(payload.encode()), timeout)
        except asyncio.TimeoutError:
            subprocess.run(["docker", "rm", "-f", name], capture_output=True)
            try: p.kill()
            except ProcessLookupError: pass
            return {"ok": False, "passed": 0, "failed": 0, "err": f"time limit {timeout}s exceeded", "stdout": ""}
    txt = out.decode(errors="replace")
    lines = [l for l in txt.strip().splitlines() if l.startswith("{")]
    try:
        r = json.loads(lines[-1])
    except Exception:
        r = {"ok": False, "passed": 0, "failed": 0, "err": (err.decode(errors="replace") or txt)[-300:]}
    r["stdout"] = "\n".join(l for l in txt.splitlines() if not l.startswith('{"ok"'))[-600:]
    return r


async def run_free(code, timeout=10):
    """run_python without tests: return stdout/stderr of the script."""
    name = "town-sbx-" + uuid.uuid4().hex[:10]
    async with SEM:
        p = await asyncio.create_subprocess_exec(
            "docker", "run", "--rm", "-i", "--name", name, "--network", "none", "--memory", "512m", "--cpus", "1",
            "--pids-limit", "128", "python:3.12-slim", "python", "-",
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        try:
            out, _ = await asyncio.wait_for(p.communicate(code.encode()), timeout)
        except asyncio.TimeoutError:
            subprocess.run(["docker", "rm", "-f", name], capture_output=True)
            return f"[time limit {timeout}s exceeded]"
    return out.decode(errors="replace")[-1500:] or "(no output)"


NUM = re.compile(r"-?\d[\d,]*\.?\d*")


def grade_ledger(task, answer):
    nums = [float(x.replace(",", "")) for x in NUM.findall(str(answer)) if x.strip(",")]
    want, tol = float(task["answer"]), float(task.get("tolerance", 0.01))
    ok = any(abs(n - want) <= max(tol, 1e-9) for n in nums)
    return ok, {"want": want, "got": nums[:3]}


def _norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s.]", " ", str(s).lower().replace(",", ""))).strip()


def grade_lore(task, answer):
    a = str(answer)
    ok = any(re.search(rx, a, re.I) or re.search(rx, _norm(a), re.I) for rx in task.get("accept", []))
    if not ok and task.get("answer") is not None:
        want = str(task["answer"])
        if _norm(want) and _norm(want) in _norm(a):
            ok = True
    return ok, {"answer": str(answer)[:120]}


def extract_code(answer):
    m = re.findall(r"```(?:python)?\n(.*?)```", str(answer), re.S)
    return "\n".join(m) if m else str(answer)


async def grade(task, answer):
    sk = task["skill"]
    if sk == "ledger":
        ok, d = grade_ledger(task, answer)
    elif sk == "lore":
        ok, d = grade_lore(task, answer)
    else:
        r = await sandbox(extract_code(answer), task["tests"])
        ok, d = r["ok"], {"passed": r["passed"], "failed": r["failed"], "err": r["err"][:200]}
    return ok, d
