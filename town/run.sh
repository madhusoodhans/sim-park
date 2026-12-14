#!/bin/bash
# start MCP server + engine (+ API on :8686). pid files in data/
cd "$(dirname "$0")/.."
PY=.venv/bin/python
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
alive data/mcp.pid || { setsid nohup $PY -m town.mcp_server > logs/mcp.log 2>&1 & echo $! > data/mcp.pid; sleep 2; }
alive data/engine.pid || { setsid nohup $PY -m town.engine > logs/engine.log 2>&1 & sleep 2; }
echo "mcp pid $(cat data/mcp.pid)  engine pid $(cat data/engine.pid)  api http://127.0.0.1:8686/api/world"
