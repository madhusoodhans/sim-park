#!/bin/bash
# Guard: the GPU containers are shared with the live Sim Park demo. Never (re)start them from this copy.
[ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ] || { echo "refused: fleet GPU containers belong to the live Sim Park (set ESCAPE_I_OWN_THE_GPU=1 only on a machine without it)"; exit 1; }
# vela3.1-pico-150m (D3 decisions + Vela guard, one 153M encoder) on GPU, 127.0.0.1:8682, container fleet-pico.
# Our deploy/vela3/vela3_server.py with PICO_PATH (adds the router's /v1/decisions batch API). 10-min stress with Qwen4 at 48 users: no deadlock (2026-12-10).
set -euo pipefail; cd "$(dirname "$0")"
HF_HOME="${HF_HOME:-$HOME/.cache/huggingface}"
SNAP=/root/.cache/huggingface/hub/models--vllm-sr--vela3.1-pico-150m/snapshots/8d64b784777d2cf7d5527a0edab769bc323c84c1
docker network inspect fleet-net >/dev/null 2>&1 || docker network create fleet-net >/dev/null   # standalone host: the router reaches the containers by name on this network
docker rm -f fleet-pico >/dev/null 2>&1 || true
docker run -d --name fleet-pico --network fleet-net --log-opt max-size=50m --log-opt max-file=5 \
  --device /dev/kfd --device /dev/dri --group-add video --ipc host --security-opt seccomp=unconfined \
  -e HF_HUB_OFFLINE=1 -e TRANSFORMERS_OFFLINE=1 -e HF_MODULES_CACHE=/tmp/hf_modules -e HIP_VISIBLE_DEVICES=0 \
  -e GPU_MAX_HW_QUEUES=${GPU_MAX_HW_QUEUES:-2} -e PYTHONUNBUFFERED=1 -e PICO_PATH=$SNAP \
  -v "$HF_HOME:/root/.cache/huggingface:ro" -v "$PWD/vela3:/srv:ro" -w /srv -p 127.0.0.1:8682:8000 \
  fleet-vela3:latest python3 -m uvicorn vela3_server:app --host 0.0.0.0 --port 8000 --workers 1 --log-level warning >/dev/null
docker network inspect fleet-vllm-sr-network >/dev/null 2>&1 && docker network connect fleet-vllm-sr-network fleet-pico || true
echo "started fleet-pico on 127.0.0.1:8682"
