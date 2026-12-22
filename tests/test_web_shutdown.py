"""Stopping the web server while a session is being saved must not crash the process (closing SQLite under another thread's feet segfaults)."""
import os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CODE = """
import sys, threading, time, tempfile
sys.path[:0] = [sys.argv[1], sys.argv[1] + "/ui"]
import serve
for i in range(25):
    s = serve.Sessions(tempfile.mkdtemp() + "/sessions.db")
    go = lambda: [s._write("insert or replace into sessions values(?,?,?,?,?,?)", [(str(n), "p", "k", "player", 0.0, 1.0) for n in range(200)]) for _ in range(40)]
    ts = [threading.Thread(target=go) for _ in range(3)]
    for t in ts: t.start()
    time.sleep(0.004)
    s.close()
    for t in ts: t.join()
"""


def test_stop_while_saving_a_session(tmp_path):
    r = subprocess.run([sys.executable, "-c", CODE, ROOT], capture_output=True, text=True, timeout=60, env={**os.environ})
    assert r.returncode == 0, f"exit {r.returncode}: {r.stderr[-300:]}"
