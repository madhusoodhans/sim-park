#!/bin/bash
# Full town start in dependency order: MCP server -> Hermes gateway (discovers MCP tools per profile) -> engine/API.
# GPU services + router + meter + telemetry must already be up (deploy/up.sh, router stack, meter/run.sh, telemetry/run.sh).
set -uo pipefail; cd "$(dirname "$0")/.."
PY=.venv/bin/python; export HERMES_HOME=$PWD/hermes/home HERMES_COMPRESS_WORKERS=${HERMES_COMPRESS_WORKERS:-16}
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
alive data/mcp.pid || { setsid nohup $PY -m town.mcp_server > logs/mcp.log 2>&1 & echo $! > data/mcp.pid; }
for i in $(seq 30); do curl -s -o /dev/null localhost:8692/ && break; sleep 1; done
GW=; [ -f data/gateway.pid ] && tr "\0" " " < /proc/$(cat data/gateway.pid)/cmdline 2>/dev/null | grep -q "hermes gateway run" && GW=$(cat data/gateway.pid)  # pid file, never pgrep -f (it can match the calling shell)
# The gateway drains open runs on SIGTERM and keeps answering /health meanwhile: wait for it to exit (up to 120 s,
# then SIGKILL) and for :8695 to free up, otherwise the new gateway cannot bind and the town ends with no gateway.
if [ -n "$GW" ] && [ "${RESTART_GATEWAY:-1}" = 1 ]; then
  kill "$GW"; for i in $(seq 120); do kill -0 "$GW" 2>/dev/null || break; sleep 1; done
  kill -0 "$GW" 2>/dev/null && kill -9 "$GW"
  for i in $(seq 30); do ss -ltn | grep -q ':8695 ' || break; sleep 1; done; GW=
fi
[ -z "$GW" ] && { setsid nohup hermes/venv/bin/hermes gateway run > logs/gateway.log 2>&1 & echo $! > data/gateway.pid; sleep 5; kill -0 "$(cat data/gateway.pid)" 2>/dev/null || { echo "gateway exited at start, see logs/gateway.log"; exit 1; }; }
for i in $(seq 120); do curl -sf -m 3 localhost:8695/health >/dev/null && break; sleep 2; done
curl -sf -m 3 localhost:8695/health >/dev/null || { echo "gateway not healthy"; exit 1; }
# Visitor gateway (:8696): a second Hermes process only for player conversations (the NPC gateway is too busy: ~4.6 s before the model call).
# Same profiles (copied), so it also needs a restart whenever profiles/MCP tools change.
$PY -m town.visitor_home >/dev/null
GV=; [ -f data/gateway_v.pid ] && tr "\0" " " < /proc/$(cat data/gateway_v.pid)/cmdline 2>/dev/null | grep -q "hermes gateway run" && GV=$(cat data/gateway_v.pid)
if [ -n "$GV" ] && [ "${RESTART_GATEWAY:-1}" = 1 ]; then
  kill "$GV"; for i in $(seq 60); do kill -0 "$GV" 2>/dev/null || break; sleep 1; done
  kill -0 "$GV" 2>/dev/null && kill -9 "$GV"
  for i in $(seq 30); do ss -ltn | grep -q ':8696 ' || break; sleep 1; done; GV=
fi
[ -z "$GV" ] && { HERMES_HOME=$PWD/hermes/home-visitor setsid nohup hermes/venv/bin/hermes gateway run > logs/gateway_v.log 2>&1 & echo $! > data/gateway_v.pid; sleep 3; }
for i in $(seq 60); do curl -sf -m 3 localhost:8696/health >/dev/null && break; sleep 2; done
alive data/engine.pid || { setsid nohup $PY -m town.engine > logs/engine.log 2>&1 & echo $! > data/engine.pid; }
for i in $(seq 30); do curl -sf localhost:8691/api/world >/dev/null && break; sleep 1; done
echo "town up: mcp :8692, gateway :8695, engine/api :8691"
