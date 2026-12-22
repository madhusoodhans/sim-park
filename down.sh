#!/bin/bash
# Stop all of Questopia (only its own processes and containers). KEEP_GPU=1 leaves the model containers running.
cd "$(dirname "$0")"
town/stop.sh 2>/dev/null || true
for f in gateway gateway_v ui meter telemetry tunnel; do
  [ -f data/$f.pid ] || continue
  p=$(cat data/$f.pid); rm -f data/$f.pid
  kill "$p" 2>/dev/null || continue
  # Hermes gateways drain open runs on SIGTERM and keep their port meanwhile: wait (120 s), then SIGKILL
  for i in $(seq 120); do kill -0 "$p" 2>/dev/null || break; sleep 1; done
  kill -0 "$p" 2>/dev/null && kill -9 "$p"
  echo "stopped $f"
done
VLLM_SR=.venv-sr/bin/vllm-sr; [ -x "$VLLM_SR" ] || VLLM_SR=vllm-sr
VLLM_SR_STACK_NAME=escape VLLM_SR_PORT_OFFSET=7000 $VLLM_SR stop 2>/dev/null || true
deploy/down.sh   # shared GPU: only prints a note
