#!/usr/bin/env bash
# (Re)start a Cloudflare quick tunnel to the Questopia UI (127.0.0.1:8690). Pid in data/tunnel.pid, log in logs/tunnel.log.
# Quick tunnels get a new random trycloudflare.com URL on every start.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PID="$ROOT/data/tunnel.pid"; LOG="$ROOT/logs/tunnel.log"
P=$(cat "$PID" 2>/dev/null)   # the number may have been reused since: only stop it if it is our cloudflared
if [ -n "$P" ] && tr '\0' ' ' 2>/dev/null < "/proc/$P/cmdline" | grep -qF "$ROOT/bin/cloudflared"; then kill "$P"; sleep 1; fi
: > "$LOG"
nohup "$ROOT/bin/cloudflared-dl/cloudflared" tunnel --no-autoupdate --url http://127.0.0.1:8690 >> "$LOG" 2>&1 &
echo $! > "$PID"
for _ in $(seq 1 40); do U=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | head -1); [ -n "$U" ] && break; sleep 0.5; done
echo "${U:-tunnel URL not found yet; see $LOG}" | tee "$ROOT/data/tunnel.url"
