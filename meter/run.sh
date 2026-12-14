#!/bin/bash
# (Re)start the metering proxy on 127.0.0.1:8683. PID in data/meter.pid.
cd "$(dirname "$0")/.."
[ -f data/meter.pid ] && kill "$(cat data/meter.pid)" 2>/dev/null; sleep 0.5
setsid nohup .venv/bin/python -m meter.proxy > logs/meter.log 2>&1 &
echo $! > data/meter.pid; echo "meter pid $(cat data/meter.pid)"
