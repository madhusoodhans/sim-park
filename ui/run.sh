#!/usr/bin/env bash
# (Re)start the Questopia UI server on 127.0.0.1:8690. Pid in data/ui.pid, log in logs/ui.log.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PID="$ROOT/data/ui.pid"
mkdir -p "$ROOT/data" "$ROOT/logs"
if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then
  kill "$(cat "$PID")" 2>/dev/null || true
  for _ in $(seq 1 30); do kill -0 "$(cat "$PID")" 2>/dev/null || break; sleep 0.1; done
fi
cd "$ROOT/ui"
nohup "$ROOT/.venv/bin/python" serve.py >> "$ROOT/logs/ui.log" 2>&1 &
echo $! > "$PID"
echo "Questopia ui: http://127.0.0.1:8690 (pid $(cat "$PID"))"
