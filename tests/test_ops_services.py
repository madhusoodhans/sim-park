"""Start and stop scripts, on a private copy with fake services on ports 18500-18599 (never the live ones, no GPU, no Docker)."""
import json, os, shutil, signal, socket, subprocess, sys, time

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAKE = '''
import http.server, json, os, signal, sys, threading, time
def run(var, default="0"):
    port, slow = int(os.environ[var]), float(os.environ.get("FAKE_STOP_S", "0"))
    with open("%s/starts.log", "a") as f: f.write(var + "\\n")
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self): self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
        def log_message(self, *a): pass
    s = http.server.ThreadingHTTPServer(("127.0.0.1", port), H); s.daemon_threads = True
    def term(*a): threading.Thread(target=lambda: (time.sleep(slow), os._exit(0))).start()
    signal.signal(signal.SIGTERM, term); print("up", flush=True); s.serve_forever()
'''
MODS = {"meter/proxy.py": "METER_PORT", "telemetry/collector.py": "TELEMETRY_PORT", "town/mcp_server.py": "TOWN_MCP_PORT", "town/engine.py": "TOWN_API_PORT", "ui/serve.py": "ESCAPE_UI_PORT"}
PORTS = (*MODS.values(), "TOWN_GATEWAY_PORT", "VISITOR_GATEWAY_PORT")


def free_ports(n):
    out = []
    lo = int(os.environ.get("OPS_TEST_PORTS", "18500"))      # give each one its own hundred when two runs share a machine
    for p in range(lo, lo + 100):
        with socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try: s.bind(("127.0.0.1", p)); out.append(p)
            except OSError: continue
        if len(out) == n: return out
    pytest.skip("no free ports")


class Copy:
    def __init__(self, d):
        self.root = d = str(d)
        for f in ("scripts/lib.sh", "scripts/svc.sh", "scripts/systemd.sh", "scripts/health.py", "scripts/smoke.sh", "town/up.sh", "town/stop.sh", "town/run.sh", "meter/run.sh", "telemetry/run.sh", "ui/run.sh", "up.sh", "down.sh"):
            os.makedirs(os.path.dirname(f"{d}/{f}"), exist_ok=True); shutil.copy(f"{ROOT}/{f}", f"{d}/{f}")
        for x in ("deploy", "router", "data", "logs", "hermes/venv/bin"): os.makedirs(f"{d}/{x}", exist_ok=True)
        for f in ("deploy/up.sh", "deploy/down.sh", "router/up.sh"): self.write(f, "#!/bin/sh\nexit 0\n")
        self.write("fake.py", FAKE % d)
        for f, var in MODS.items(): self.write(f, f"import sys; sys.path.insert(0, {d!r})\nfrom fake import run\nrun({var!r})\n")
        self.write("town/world.py", "class World:\n    def x(self, *a): pass\n"); self.write("town/visitor_home.py", "")
        self.write("hermes/venv/bin/hermes", f"#!{sys.executable}\nimport os, sys; sys.path.insert(0, {d!r})\nfrom fake import run\nrun('VISITOR_GATEWAY_PORT' if os.environ['HERMES_HOME'].endswith('visitor') else 'TOWN_GATEWAY_PORT')\n")
        self.ports = dict(zip(PORTS, map(str, free_ports(len(PORTS)))))
        self.env = {**{k: v for k, v in os.environ.items() if not k.startswith(("TOWN_", "METER_", "ESCAPE_"))}, **self.ports, "PY": sys.executable, "VLLM_SR": "true", "PATH": f"{d}/bin:" + os.environ["PATH"]}
        self.write("bin/vllm-sr", "#!/bin/sh\nexit 0\n")

    def write(self, f, text):
        p = f"{self.root}/{f}"; os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w") as h: h.write(text)
        os.chmod(p, 0o755)

    def sh(self, *cmd, timeout=100, **env):
        r = subprocess.run([f"{self.root}/{cmd[0]}", *cmd[1:]], cwd="/", env={**self.env, **env}, capture_output=True, text=True, timeout=timeout)
        r.out = r.stdout + r.stderr; return r

    def pids(self, name):
        r = subprocess.run(["bash", "-c", f". {self.root}/scripts/lib.sh; pids_of {name}"], env=self.env, capture_output=True, text=True); return [int(x) for x in r.stdout.split()]

    def starts(self):
        try: return open(f"{self.root}/starts.log").read().split()
        except OSError: return []


@pytest.fixture
def copy(tmp_path):
    c = Copy(tmp_path / "game")
    yield c
    for n in ("ui", "engine", "gateway_v", "gateway", "mcp", "telemetry", "meter"):
        for p in c.pids(n): os.kill(p, signal.SIGKILL)


def listen(host, port):
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind((host, int(port))); s.listen(); return s


def alive(pid):
    try: return open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()[0] != "Z"
    except OSError: return False


def test_start_twice_changes_nothing_and_stop_stops_all(copy):
    r = copy.sh("scripts/svc.sh", "start"); assert r.returncode == 0, r.out
    before = {n: copy.pids(n) for n in ("meter", "telemetry", "mcp", "gateway", "gateway_v", "engine", "ui")}
    assert all(len(p) == 1 for p in before.values()), before
    for f in ("town/up.sh", "town/run.sh"): r = copy.sh(f); assert r.returncode == 0, r.out
    r = copy.sh("scripts/svc.sh", "start"); assert r.returncode == 0 and r.out.count("already running") == 7
    assert {n: copy.pids(n) for n in before} == before and len(copy.starts()) == 7
    assert oct(os.stat(copy.root + "/data").st_mode)[-3:] == "700" and oct(os.stat(copy.root + "/logs/engine.log").st_mode)[-3:] == "600"
    r = copy.sh("down.sh"); assert r.returncode == 0, r.out
    assert not any(copy.pids(n) for n in before) and not [f for f in os.listdir(copy.root + "/data") if f.endswith(".pid")]


def test_update_restarts_the_four_town_services_together(copy):
    names = ("meter", "mcp", "gateway", "gateway_v", "engine"); copy.write("content/npcs.json", "[]"); copy.write("content/access.json", "{}")
    assert copy.sh("scripts/svc.sh", "start").returncode == 0; a = {n: copy.pids(n) for n in names}
    copy.write("content/access.json", '{"keys": []}'); copy.sh("town/up.sh"); assert {n: copy.pids(n) for n in names} == a       # read at every login, no restart
    copy.write("town/visitor_home.py", "# new\n")
    r = copy.sh("town/up.sh"); assert r.returncode == 0 and "together" in r.out, r.out
    b = {n: copy.pids(n) for n in names}; assert b["meter"] == a["meter"] and all(b[n] != a[n] and len(b[n]) == 1 for n in names[1:])
    os.remove(copy.root + "/data/mcp.code")      # started by the scripts from before: unknown version = old
    copy.sh("town/up.sh"); assert copy.pids("mcp") != b["mcp"] and copy.pids("engine") != b["engine"]


@pytest.mark.parametrize("stop_s", [6])
def test_engine_that_needs_long_to_stop(copy, stop_s):
    """stop.sh used to wait 2 s and delete the pid file: the old engine lived on, unknown, next to the new one."""
    assert copy.sh("scripts/svc.sh", "start", "mcp", "engine", FAKE_STOP_S=str(stop_s)).returncode == 0
    old = copy.pids("engine"); t = time.time()
    r = copy.sh("town/stop.sh"); assert r.returncode == 0, r.out
    assert time.time() - t >= stop_s and not alive(old[0]) and "SIGKILL" not in r.out
    assert copy.sh("scripts/svc.sh", "start", "mcp", "engine").returncode == 0 and len(copy.pids("engine")) == 1


def test_old_engine_without_pid_file_is_found(copy):
    """What the old stop.sh leaves behind: a draining engine and no pid file."""
    copy.sh("scripts/svc.sh", "start", "engine", FAKE_STOP_S="5"); old = copy.pids("engine")[0]
    os.kill(old, signal.SIGTERM); os.remove(copy.root + "/data/engine.pid")
    r = copy.sh("scripts/svc.sh", "restart", "engine"); assert r.returncode == 0, r.out
    new = copy.pids("engine"); assert len(new) == 1 and new[0] != old and not alive(old)


def test_never_two_engines(copy):
    ps = [subprocess.Popen([copy.root + "/scripts/svc.sh", "start", "engine"], env=copy.env, stdout=subprocess.DEVNULL) for _ in range(4)]
    assert [p.wait(60) for p in ps]== [0] * 4
    assert len(copy.pids("engine")) == 1
    assert not subprocess.run(["pgrep", "-f", copy.root + "/scripts/svc.sh run"], capture_output=True).stdout      # nobody waits to start a second one later
    r = copy.sh("scripts/svc.sh", "run", "engine", SVC_STOP_S="1"); assert r.returncode == 1 and "not starting" in r.out
    assert copy.starts().count("TOWN_API_PORT") == 1


def test_stubborn_engine_is_killed(copy):
    copy.sh("scripts/svc.sh", "start", "engine", FAKE_STOP_S="600")
    r = copy.sh("scripts/svc.sh", "stop", "engine", SVC_STOP_S="2"); assert "SIGKILL" in r.out and r.returncode == 0 and not copy.pids("engine")


def test_reused_pid_is_not_killed(copy):
    """A pid file from before a reboot can name somebody else's process."""
    other = subprocess.Popen(["sleep", "300"])
    try:
        for n in ("ui", "meter", "telemetry", "engine", "mcp", "gateway", "gateway_v", "tunnel"):
            with open(f"{copy.root}/data/{n}.pid", "w") as f: f.write(str(other.pid))
        assert copy.sh("meter/run.sh").returncode == 0
        assert copy.sh("down.sh").returncode == 0
        assert other.poll() is None
    finally: other.kill()


def test_same_service_of_another_copy_is_left_alone(copy, tmp_path):
    b = Copy(tmp_path / "other"); b.env["TOWN_API_PORT"] = str(free_ports(9)[-1])
    copy.sh("scripts/svc.sh", "start", "engine"); b.sh("scripts/svc.sh", "start", "engine")
    try:
        assert copy.sh("scripts/svc.sh", "stop", "engine").returncode == 0
        assert not copy.pids("engine") and len(b.pids("engine")) == 1
    finally: b.sh("scripts/svc.sh", "stop", "engine")


def test_foreign_process_on_the_port(copy):
    s = listen("127.0.0.1", copy.ports["TOWN_API_PORT"])
    r = copy.sh("scripts/svc.sh", "start", "engine"); assert r.returncode == 1 and "not ours" in r.out and not copy.pids("engine"); s.close()


def test_log_rotation(copy):
    log = copy.root + "/logs/meter.log"; copy.sh("scripts/svc.sh", "start", "meter")
    with open(log, "a") as f: f.write("x" * (3 << 20))
    for _ in range(4):
        with open(log, "a") as f: f.write("y" * (3 << 20))
        r = copy.sh("scripts/svc.sh", "rotate", LOG_MAX_MB="1", LOG_KEEP="2"); assert "rotated" in r.out
    names = sorted(f for f in os.listdir(copy.root + "/logs") if f.startswith("meter")); assert names == ["meter.log", "meter.log.1.gz", "meter.log.2.gz"]
    assert os.path.getsize(log) == 0 and oct(os.stat(log + ".1.gz").st_mode)[-3:] == "600"


def test_settings_file(copy):
    copy.write("data/escape.env", "# comment\nTOWN_MAX_ACTIVE=12\nTOWN_API_PORT=1\n")
    r = subprocess.run(["bash", "-c", f". {copy.root}/scripts/lib.sh; echo $TOWN_MAX_ACTIVE $TOWN_API_PORT"], env=copy.env, capture_output=True, text=True)
    assert r.stdout.split() == ["12", copy.ports["TOWN_API_PORT"]]       # the caller's environment wins


def test_public_port_check(copy):
    p = free_ports(1)[0]; s = listen("0.0.0.0", p)
    r = copy.sh("scripts/smoke.sh", "--ports", ROUTER_PORT=str(p)); assert r.returncode == 1 and f"0.0.0.0:{p}" in r.out
    s.close(); s = listen("127.0.0.1", p)
    r = subprocess.run(["bash", "-c", f". {copy.root}/scripts/lib.sh; public_ports {p}"], env=copy.env, capture_output=True, text=True); assert r.stdout == "" ; s.close()


# ---------------------------------------------------------------- health and watchdog
def test_watchdog_reports_a_stall_once(copy):
    """Requests running, token counter frozen, everything else answers: report, run the hook once, restart nothing."""
    import http.server, threading
    st = {"tokens": 100, "bodies": []}

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self): self.reply(f'# HELP x\nvllm:generation_tokens_total{{e="0"}} {st["tokens"]}\nvllm:num_requests_running{{e="0"}} 3.0\n')
        def do_POST(self):
            st["bodies"].append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.reply(json.dumps({"usage": {"completion_tokens": 8}} if "messages" in st["bodies"][-1] else {"answers": {"open": {"noul": 0.9}}}))
        def reply(self, t): self.send_response(200); self.end_headers(); self.wfile.write(t.encode())
        def log_message(self, *a): pass
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=s.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{s.server_port}"
    env = {**copy.env, "QWEN4_METRICS": base, "METER_UPSTREAM": base, "PICO_PORT": str(s.server_port), "HEALTH_STALL_MIN": "0.02", "HEALTH_ON_STALL": f"echo told >> {copy.root}/told"}
    run = lambda *a: subprocess.run([sys.executable, copy.root + "/scripts/health.py", *a], env=env, capture_output=True, text=True)
    assert copy.sh("scripts/svc.sh", "start").returncode == 0
    r = run("--probe"); assert r.returncode == 0 and "all healthy" in r.stdout, r.stdout + r.stderr
    assert [b.get("max_tokens") for b in st["bodies"]] == [8, None] and len(st["bodies"][1]["questions"]) == 1
    time.sleep(1.3); r = run(); assert r.returncode == 1 and "STALL" in r.stdout
    run(); assert open(copy.root + "/told").read() == "told\n" and len(st["bodies"]) == 2
    st["tokens"] = 200; r = run(); assert r.returncode == 0 and "OK again: STALL" in r.stdout
    os.kill(copy.pids("engine")[0], signal.SIGKILL); time.sleep(.3); r = run(); assert r.returncode == 1 and "PROBLEM engine" in r.stdout
    s.shutdown()


# ---------------------------------------------------------------- systemd, on the real user manager with throw-away unit names
def has_systemd(): return shutil.which("systemctl") and subprocess.run(["systemctl", "--user", "show-environment"], capture_output=True).returncode == 0


@pytest.mark.slow
@pytest.mark.skipif(not has_systemd(), reason="no systemd user manager here")
def test_systemd_units_start_in_order_and_come_back(copy):
    copy.env["ESCAPE_UNIT_PREFIX"] = P = f"fix-ops-{os.getpid()}-"
    sc = lambda *a: subprocess.run(["systemctl", "--user", *a], capture_output=True, text=True)
    copy.write("data/escape.env", "".join(f"{k}={copy.env[k]}\n" for k in (*PORTS, "PY")) + "DOCKER_WAIT=0\n")      # no Docker needed: the models and router units then fail, and the game must start without them
    try:
        r = copy.sh("scripts/systemd.sh", "--install"); assert r.returncode == 0, r.out
        assert not copy.starts()                                     # install starts nothing
        r = copy.sh("town/up.sh"); assert r.returncode == 0, r.out    # the usual scripts go through systemd now
        sc("start", P + "town.target")
        for _ in range(60):
            if len(copy.starts()) >= 7: break
            time.sleep(1)
        assert copy.sh("scripts/svc.sh", "status").returncode == 0
        for n in ("meter", "telemetry", "mcp", "gateway", "gateway_v", "engine", "ui"):
            old = copy.pids(n); assert len(old) == 1
            os.kill(old[0], signal.SIGKILL); t = time.time()
            while (copy.pids(n) in ([], old)) or copy.sh("scripts/svc.sh", "status", n).returncode:
                assert time.time() - t < 40, f"{n} did not come back"
                time.sleep(.3)
            print(f"{n}: killed, answers again after {time.time() - t:.1f} s")
        r = copy.sh("down.sh"); assert r.returncode == 0, r.out
        time.sleep(4); assert not any(copy.pids(n) for n in ("meter", "engine", "ui"))      # a wanted stop is not undone
        n0 = len(copy.starts()); sc("start", P + "town.target")       # what happens at boot: the target alone, in order
        for _ in range(60):
            if len(copy.starts()) >= n0 + 7: break
            time.sleep(1)
        order = copy.starts()[n0:]; assert order[0] == "METER_PORT" and order[-2:] == ["TOWN_API_PORT", "ESCAPE_UI_PORT"], order
    finally:
        r = copy.sh("scripts/systemd.sh", "--uninstall")
    assert not [u for u in os.listdir(os.path.expanduser("~/.config/systemd/user")) if u.startswith(P)] and P not in sc("list-units", "--all").stdout
