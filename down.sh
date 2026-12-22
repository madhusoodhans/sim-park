#!/bin/bash
# Stop all of Questopia (only its own processes and containers) and wait until each part is gone. KEEP_GPU=1 leaves the model containers running.
cd "$(dirname "$0")" || exit 1
. scripts/lib.sh
rc=0
p=$(cat data/tunnel.pid 2>/dev/null)   # the public tunnel first; only if that pid is still our cloudflared
if [ -n "$p" ] && tr '\0' ' ' 2>/dev/null < "/proc/$p/cmdline" | grep -qF "$ROOT/bin/cloudflared"; then kill "$p" && echo "stopped tunnel"; fi
rm -f data/tunnel.pid
[ -n "$(unit_prefix)" ] && systemctl --user stop "$(unit_prefix)town.target"
scripts/svc.sh stop ui || rc=1
town/stop.sh || rc=1
scripts/svc.sh stop meter telemetry gateway gateway_v || rc=1
VLLM_SR=.venv-sr/bin/vllm-sr; [ -x "$VLLM_SR" ] || VLLM_SR=vllm-sr
VLLM_SR_STACK_NAME=escape VLLM_SR_PORT_OFFSET=7000 $VLLM_SR stop 2>/dev/null || true
deploy/down.sh   # shared GPU: only prints a note
exit $rc
