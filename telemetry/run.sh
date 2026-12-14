#!/bin/bash
# (Re)start the telemetry collector on 127.0.0.1:8684. PID in data/telemetry.pid.
cd "$(dirname "$0")/.."
[ -f data/telemetry.pid ] && kill "$(cat data/telemetry.pid)" 2>/dev/null; sleep 0.5
setsid nohup .venv/bin/python -m telemetry.collector > logs/telemetry.log 2>&1 &
echo $! > data/telemetry.pid; echo "telemetry pid $(cat data/telemetry.pid)"
