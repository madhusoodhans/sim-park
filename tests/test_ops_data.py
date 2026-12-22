"""Backup, restore, delete one player, database layout check, tracked secrets, images, router start (stubbed docker), GPU stress script."""
import asyncio, glob, gzip, json, os, shutil, sqlite3, subprocess, sys, threading, time

import pytest
from aiohttp import web

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/scripts")
import backup, delete_player, restore

ME, OTHER = "abcdef0123456789", "abcdef0123450000"      # same first 12 characters: must not be mixed up
OLD_LAYOUT = """create table events(id integer primary key, ts real, npc text, target text, text text); create table checks(id integer primary key, npc text);
create table game(player text primary key, state text, updated real); create table access_log(player text, name text, email text, ts real);"""


@pytest.fixture
def root(tmp_path):
    from town import world
    r = tmp_path / "game"; (r / "data").mkdir(parents=True); (r / "ui").mkdir(); (r / "ui/.access-key").write_text("k\n")
    w = world.World(str(r / "data/town.db")); w.db.executescript("create table if not exists game(player text primary key, state text, updated real);"
        "create table if not exists access_log(player text primary key, name text, email text, ts real, gender text); create table if not exists leaderboard(player text, name text);")
    for t in ("events", "inbox"):
        if "player" not in [x[1] for x in w.db.execute(f"pragma table_info({t})")]: w.db.execute(f"alter table {t} add column player text")
    for p in (ME, OTHER):
        w.x("insert into game(player,state,updated) values(?,?,1)", (p, "{}")); w.x("insert into access_log(player,name,email,ts) values(?,?,?,1)", (p, "N" + p[-2:], p + "@example.com"))
        for i in range(3): w.x("insert into events(kind,npc,text,player) values('say','player',?,?)", (f"secret-words-{p}", p))
        w.x("insert into inbox(to_id,text,player) values('mira',?,?)", ("hi", p))
    w.x("insert into events(kind,npc,text) values('say','mira','public')"); w.db.close()
    s = sqlite3.connect(r / "data/sessions.db"); s.execute("create table sessions(token text, player text)"); s.executemany("insert into sessions values(?,?)", [("a", ME), ("b", ME), ("c", OTHER)]); s.commit(); s.close()
    (r / "data/guest-keys.json").write_text('{"keys": [{"key": "friend-1", "label": "friends"}]}')
    (r / "data/visits.jsonl").write_text("".join(json.dumps(x) + "\n" for x in ({"visitor": ME, "event": "login"}, {"visitor": ME[:12]}, {"visitor": OTHER}, {"visitor": ""})) + "not json\n")
    for home in ("home-visitor", "home-visitor/profiles/mira"):
        d = r / "hermes" / home; d.mkdir(parents=True, exist_ok=True); h = sqlite3.connect(d / "state.db", isolation_level=None)
        h.executescript(open(ROOT + "/tests/ops_hermes_state.sql").read())
        for p in (ME, OTHER):
            sid = f"mira-v3-u{p}-g1"
            h.execute("insert into sessions(id,source,started_at) values(?,'api',1)", (sid,))
            h.execute("insert into messages(session_id,role,content,timestamp) values(?,'user',?,1)", (sid, "secret-words-" + p))
            h.execute("insert into gateway_routing(scope,session_key,entry_json,updated_at) values('x',?,'{}',1)", ("agent:api:" + sid,))
        h.close()
    return str(r)


def rows(path, table):
    c = sqlite3.connect(path)
    try: return c.execute(f"select count(*) from {table}").fetchone()[0]
    finally: c.close()


def snapshot(root): return {f: open(f, "rb").read() for f in glob.glob(root + "/**", recursive=True) if os.path.isfile(f) and not f.endswith(("-shm", "-wal"))}


# ------------------------------------------------------------ delete one player
def test_dry_run_counts_and_changes_nothing(root):
    before = snapshot(root); r = delete_player.delete(ME, root)
    assert snapshot(root) == before
    assert r["town.db events"] == 3 and r["town.db game"] == r["town.db access_log"] == r["town.db inbox"] == 1 and r["sessions.db sessions"] == 2
    assert r["visits.jsonl lines"] == 1 and r["hermes sessions"] == r["hermes messages"] == r["hermes gateway_routing"] == 2


def test_delete_removes_all_of_one_player_and_nothing_else(root):
    other = delete_player.delete(OTHER, root); delete_player.delete(ME, root, really=True)
    assert delete_player.delete(ME, root) == {} and delete_player.delete(OTHER, root) == other
    assert rows(root + "/data/town.db", "events") == 4        # the other player's 3 and the public one
    left = b"".join(open(f, "rb").read() for f in glob.glob(root + "/**", recursive=True) if os.path.isfile(f) and "deleted_players" not in f)
    assert b"secret-words-" + ME.encode() not in left and ("secret-words-" + OTHER).encode() in left      # not even in free database pages
    assert open(root + "/data/visits.jsonl").read().count("\n") == 4
    h = sqlite3.connect(root + "/hermes/home-visitor/state.db"); assert h.execute("select count(*) from messages_fts where messages_fts match 'secret'").fetchone()[0] == 1


def test_delete_copes_with_old_layout_and_missing_files(tmp_path):
    (tmp_path / "data").mkdir(); c = sqlite3.connect(tmp_path / "data/town.db"); c.executescript(OLD_LAYOUT); c.execute("insert into game values(?,'',1)", (ME,)); c.commit(); c.close()
    assert delete_player.delete(ME, str(tmp_path), really=True) == {"town.db game": 1}
    for bad in ("", "%", "a' or 1", "../x"):
        with pytest.raises(SystemExit): delete_player.delete(bad, str(tmp_path), really=True)


def test_find_by_email_or_name(root): assert delete_player.find(ME.upper() + "@example.com", root) == [ME] and delete_player.find("x", root) == []


# ------------------------------------------------------------ backup and restore
def test_backup_while_writing_then_restore(root, tmp_path, monkeypatch):
    monkeypatch.setenv("BACKUP_MIN_FREE_GB", "0"); stop, n = threading.Event(), [0]
    def writer():
        c = sqlite3.connect(root + "/data/town.db", timeout=30, isolation_level=None)
        while not stop.is_set():      # two rows per transaction: a torn copy would show an odd number
            c.execute("begin immediate"); c.execute("insert into events(kind,text) values('w',?)", ("x" * 500,)); c.execute("insert into events(kind,text) values('w','y')"); c.execute("commit"); n[0] += 2
        c.close()
    t = threading.Thread(target=writer); t.start(); time.sleep(.5); a = n[0]; d = backup.main(root); b = n[0]; time.sleep(.2); stop.set(); t.join()
    man = json.load(open(d + "/manifest.json")); got = man["files"]["town.db.gz"]["rows"]["events"] - 7
    assert a <= got <= b + 2 and got % 2 == 0 and n[0] > b > 0
    assert {m["to"] for m in man["files"].values()} == {"data/town.db", "data/sessions.db", "data/guest-keys.json", "data/visits.jsonl", "ui/.access-key"}
    assert {oct(os.stat(f).st_mode)[-3:] for f in glob.glob(d + "/*")} == {"600"} and oct(os.stat(d).st_mode)[-3:] == oct(os.stat(os.path.dirname(d)).st_mode)[-3:] == "700"
    out = str(tmp_path / "out"); restore.restore(d, out)
    assert backup.counts(out + "/data/town.db") == man["files"]["town.db.gz"]["rows"] and open(out + "/data/visits.jsonl").read() == open(root + "/data/visits.jsonl").read()
    assert sqlite3.connect(out + "/data/town.db").execute("pragma integrity_check").fetchone()[0] == "ok" and oct(os.stat(out + "/ui/.access-key").st_mode)[-3:] == "600"
    # over the live files: today's go aside, a stale WAL does not get into the restored file
    open(root + "/data/town.db-wal", "ab").write(b"junk"); old = restore.restore(d, root)
    assert backup.counts(root + "/data/town.db") == man["files"]["town.db.gz"]["rows"] and os.path.exists(old + "/data__town.db-wal")


def test_backup_rotation_disk_check_and_damage(root, monkeypatch):
    dest = root + "/data/backups"; os.makedirs(dest); keepme = dest + "/my-notes"; os.makedirs(keepme)
    for d in ("20260101-000000", "20260102-000000", "20260103-000000"): os.makedirs(f"{dest}/{d}")
    monkeypatch.setenv("BACKUP_MIN_FREE_GB", "9999999")
    with pytest.raises(SystemExit, match="Nothing was written"): backup.main(root)
    assert len(os.listdir(dest)) == 4
    monkeypatch.setenv("BACKUP_MIN_FREE_GB", "0"); d = backup.main(root, keep=2)
    assert sorted(os.listdir(dest)) == sorted(["20260103-000000", os.path.basename(d), "my-notes"])
    with open(d + "/town.db.gz", "ab") as f: f.write(b"x")
    with pytest.raises(SystemExit, match="damaged"): restore.restore(d, root)


# ------------------------------------------------------------ layout number
def test_old_code_refuses_a_newer_database(tmp_path):
    from town import schema, world
    p = str(tmp_path / "town.db"); w = world.World(p); assert w.db.execute("pragma user_version").fetchone()[0] == schema.TOWN; world.World(p)
    w.db.execute("pragma user_version=99")
    with pytest.raises(SystemExit, match="newer code"): world.World(p)
    c = sqlite3.connect(tmp_path / "old.db"); c.executescript("""create table events(id integer primary key, ts real, day int, hour real, kind text, npc text, target text, place text, text text, data_json text);
        create table checks(id integer primary key, ts real, npc text, kind text, passed int, score real, detail_json text, n_active int);
        create table inbox(id integer primary key, ts real, to_id text, from_id text, from_name text, text text, kind text, read int default 0);"""); c.close()
    w = world.World(str(tmp_path / "old.db")); assert w.db.execute("pragma user_version").fetchone()[0] == schema.TOWN      # made before the number existed


# ------------------------------------------------------------ repository checks
def test_secrets_cannot_be_tracked(tmp_path):
    g = lambda *a: subprocess.run(["git", "-C", str(tmp_path), *a], capture_output=True, text=True)
    g("init", "-q"); (tmp_path / "scripts").mkdir(); shutil.copy(ROOT + "/scripts/check_tracked.sh", tmp_path / "scripts"); g("add", "."); c = str(tmp_path / "scripts/check_tracked.sh")
    assert subprocess.run([c]).returncode == 0 == subprocess.run([c, "--staged"]).returncode
    for f in ("router/.sr-bench/fleet/service-token", "data/town.db", "ui/.access-key", "hermes/home/auth.json", "x/visits.jsonl", "a.sqlite3-wal"):
        p = tmp_path / f; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("x"); g("add", "-f", f)
        for a in ([], ["--staged"]): r = subprocess.run([c, *a], capture_output=True, text=True); assert r.returncode == 1 and f in r.stdout
        g("rm", "-q", "--cached", f)
    assert subprocess.run([ROOT + "/scripts/check_tracked.sh"]).returncode == 0


def test_model_image_in_the_lock_is_the_one_served():
    lock = [l.split() for l in open(ROOT + "/deploy/images.lock") if l.strip() and l[0] != "#"]
    assert all(len(l) == 3 and l[1].startswith("sha256:") and len(l[1]) == 71 for l in lock)
    assert [l[1] for l in lock if l[2] == "model"][0] in open(ROOT + "/deploy/serve_qwen4.sh").read()


# ------------------------------------------------------------ router and models, with a docker that only takes notes
DOCKER = r'''#!/bin/bash
echo "docker $*" >> "$NOTES"
case "$1" in
  inspect) [ -e "$STATE/run-${!#}" ] && echo true || exit 1 ;;
  port) echo "$(cat "$STATE/addr"):15899" ;;
  stop|rm) for x in "$@"; do unlink "$STATE/run-$x" 2>/dev/null; done; exit 0 ;;
esac
'''
CLI = r'''#!/bin/bash
echo "cli $*" >> "$NOTES"
if [ "$1" = serve ]; then touch "$STATE/run-escape-vllm-sr-router-container"; awk '/address:/{print $2; exit}' config.yaml > "$STATE/addr"; docker run -d --name x img; fi
'''


@pytest.fixture
def stub(tmp_path):
    r = tmp_path / "g"; os.makedirs(r / "bin"); os.makedirs(r / "state"); shutil.copytree(ROOT + "/router", r / "router", ignore=shutil.ignore_patterns(".*", "models")); shutil.copytree(ROOT + "/deploy", r / "deploy"); os.makedirs(r / "router/.vllm-sr")
    for n, t in (("docker", DOCKER), ("vllm-sr", CLI)): (r / "bin" / n).write_text(t); os.chmod(r / "bin" / n, 0o755)
    import http.server
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self): self.send_response(200); self.end_headers()
        def log_message(self, *a): pass
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=s.serve_forever, daemon=True).start()
    env = {**os.environ, "PATH": f"{r}/bin:" + os.environ["PATH"], "NOTES": f"{r}/notes", "STATE": f"{r}/state", "VLLM_SR": f"{r}/bin/vllm-sr", "PY": sys.executable, "PYTHONPATH": ROOT}
    for k in ("ROUTER_PORT", "QWEN4_PORT", "PICO_PORT"): env[k] = str(s.server_port)
    def run(script, **e):
        open(r / "notes", "w").close(); x = subprocess.run([str(r / script)], env={**env, **e}, capture_output=True, text=True, timeout=60)
        return x, open(r / "notes").read()
    run.root = r
    yield run
    s.shutdown()


def test_router_is_closed_by_default_and_a_second_start_changes_nothing(stub):
    r, notes = stub("router/up.sh"); assert r.returncode == 0, r.stdout + r.stderr
    assert "cli serve" in notes and "--replace-active-config" in notes and "docker run --log-opt max-size=50m --log-opt max-file=3 -d --name x img" in notes
    assert (stub.root / "state/addr").read_text().strip() == "127.0.0.1"
    r, notes = stub("router/up.sh"); assert r.returncode == 0 and "already up" in r.stdout and "cli" not in notes and "restart" not in notes
    (stub.root / "state/addr").write_text("0.0.0.0")        # a stack from before: published on every address
    r, notes = stub("router/up.sh"); assert r.returncode == 0 and "cli serve" in notes and "config apply" not in notes
    p = stub.root / "router/config.base.yaml"; p.write_text(p.read_text().replace("timeout: 600s", "timeout: 500s", 1))
    r, notes = stub("router/up.sh"); assert "config apply" in notes and "cli serve" not in notes       # only the routing changed
    p.write_text(p.read_text().replace("address: 127.0.0.1", "address: 0.0.0.0", 1)); (stub.root / "state/addr").write_text("0.0.0.0")
    r, notes = stub("router/up.sh"); assert r.returncode == 1 and "public address" in r.stdout


def test_healthy_models_are_never_removed(stub):
    r, notes = stub("deploy/up.sh"); assert r.returncode == 0 and notes == ""             # shared mode: no docker at all
    own = {"ESCAPE_I_OWN_THE_GPU": "1"}; st = stub.root / "state"
    for n in ("fleet-pico", "fleet-qwen4"): (st / f"run-{n}").touch()
    r, notes = stub("deploy/up.sh", **own); assert r.returncode == 0 and "already running" in r.stdout
    assert not any(f"docker {x} " in notes for x in ("rm", "run", "stop", "restart", "update")), notes
    # running but still loading: wait for it, do not start over (here it dies after 2 s, which is reported, and nothing is removed)
    threading.Timer(2, (st / "run-fleet-qwen4").unlink).start()
    r, notes = stub("deploy/up.sh", **own, QWEN4_PORT="1"); assert r.returncode == 1 and "stopped while loading" in r.stdout
    assert not any(f"docker {x} " in notes for x in ("rm", "run", "stop")), notes
    (st / "run-fleet-qwen4").touch()
    r, notes = stub("deploy/down.sh", **own); assert "stop -t 60 fleet-qwen4 fleet-pico" in notes and "rm -f" not in notes


# ------------------------------------------------------------ GPU stress script against fake servers
@pytest.mark.parametrize("status,want", [(200, "OK"), (500, "NO ANSWER")])
async def test_gpu_stress(tmp_path, status, want):
    from conftest import serve_app
    a = web.Application()
    async def h(r): await r.read(); await asyncio.sleep(.02); return web.json_response({}, status=status)
    a.router.add_post("/{x:.*}", h); run, url = await serve_app(a)
    p = await asyncio.create_subprocess_exec(sys.executable, ROOT + "/scripts/gpu_stress.py", "2", "2", "1", env={**os.environ, "QWEN4_URL": url, "PICO_URL": url, "STRESS_OUT": str(tmp_path)}, stdout=-1, stderr=-1)
    out, err = await p.communicate(); await run.cleanup()
    assert f"RESULT {want}" in out.decode(), err.decode(); assert p.returncode == (0 if want == "OK" else 1)
    assert json.load(open(glob.glob(str(tmp_path) + "/*.json")[0]))["result"] == want
