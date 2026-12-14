#!/bin/bash
# Start the GPU services in a safe order. vLLM's extensible KV cache grows into free GPU memory,
# so the small pico service starts first and Qwen4 last. KV_OFFLOAD_GB (default 64) = CPU RAM tier for Qwen4's KV cache.
# Only these two processes may share the GPU: a third GPU process (e.g. a second LLM) deadlocks the MI300X VF under load.
set -euo pipefail; cd "$(dirname "$0")"
wait_ok() { for i in $(seq 180); do curl -sf "$1" >/dev/null && return 0; docker ps --format '{{.Names}}' | grep -q "^$2\$" || { echo "$2 died"; docker logs --tail 20 "$2"; exit 1; }; sleep 5; done; echo "$2 timeout"; exit 1; }
docker network inspect fleet-net >/dev/null 2>&1 || docker network create fleet-net >/dev/null
docker ps --format "{{.Names}}" | grep -q "^fleet-pico$" || { ./serve_pico_gpu.sh; wait_ok localhost:8682/health fleet-pico; }
docker rm -f fleet-qwen4 >/dev/null 2>&1 || true
KV_OFFLOAD_GB=${KV_OFFLOAD_GB:-64} ./serve_qwen4.sh; wait_ok localhost:8680/v1/models fleet-qwen4
echo "all up"; rocm-smi --showmeminfo vram | grep Used; free -g | head -2
