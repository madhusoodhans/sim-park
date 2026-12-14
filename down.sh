#!/bin/bash
# Stop all of Sim Park (only its own processes and containers). KEEP_GPU=1 leaves the model containers running.
cd "$(dirname "$0")"
town/stop.sh 2>/dev/null || true
for f in gateway gateway_v ui meter telemetry tunnel; do
  [ -f data/$f.pid ] && kill "$(cat data/$f.pid)" 2>/dev/null && echo "stopped $f"; rm -f data/$f.pid
done
VLLM_SR=.venv-sr/bin/vllm-sr; [ -x "$VLLM_SR" ] || VLLM_SR=vllm-sr
VLLM_SR_STACK_NAME=fleet VLLM_SR_PORT_OFFSET=3000 $VLLM_SR stop 2>/dev/null || true
[ "${KEEP_GPU:-0}" = 1 ] || deploy/down.sh
