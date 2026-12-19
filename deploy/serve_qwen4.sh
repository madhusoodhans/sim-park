#!/bin/bash
# Guard: the GPU containers are shared with the live Sim Park demo. Never (re)start them from this copy.
[ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ] || { echo "refused: fleet GPU containers belong to the live Sim Park (set ESCAPE_I_OWN_THE_GPU=1 only on a machine without it)"; exit 1; }
# Qwen4-35B-A3B FP8 + MTP (updated 2026-12-07 MTP weights, 3 draft tokens) on vLLM nightly, 127.0.0.1:8680, container fleet-qwen4.
# Prefix caching ON (agents resend long shared prefixes). Optional CPU KV offload: KV_OFFLOAD_GB=<GB>.
set -euo pipefail
HF_HOME="${HF_HOME:-$HOME/.cache/huggingface}"
IMG=vllm/vllm-openai-rocm:nightly-c0e35334b8c4c904f45bd41eea3035a6634377d4
SNAP=/root/.cache/huggingface/hub/models--Qwen--Qwen4-35B-A3B-FP8/snapshots/aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c
EXTRA=()
[ -n "${KV_OFFLOAD_GB:-}" ] && [ "${KV_OFFLOAD_GB}" != 0 ] && EXTRA+=(--kv-offloading-size "$KV_OFFLOAD_GB" --kv-offloading-backend native)
docker network inspect fleet-net >/dev/null 2>&1 || docker network create fleet-net >/dev/null   # standalone host: the router reaches the containers by name on this network
docker rm -f fleet-qwen4 >/dev/null 2>&1 || true
docker run -d --name fleet-qwen4 --network fleet-net \
  --device /dev/kfd --device /dev/dri --group-add video --ipc host --security-opt seccomp=unconfined \
  -e HIP_VISIBLE_DEVICES=0 -e GPU_MAX_HW_QUEUES=${GPU_MAX_HW_QUEUES:-2} -e VLLM_ROCM_USE_AITER=${AITER:-1} -e HF_HUB_OFFLINE=1 -e HF_MODULES_CACHE=/tmp/hf_modules \
  -v "$HF_HOME:/root/.cache/huggingface:ro" -p 127.0.0.1:8680:8000 $IMG \
  "$SNAP" --served-model-name qwen4-35b-a3b --max-model-len ${MAX_LEN:-131072} --gpu-memory-utilization ${UTIL:-0.68} \
  --max-num-seqs ${MAX_SEQS:-64} --enable-prefix-caching --enable-prompt-tokens-details --language-model-only --trust-remote-code \
  --reasoning-parser qwen4 --enable-auto-tool-choice --tool-call-parser ${TOOL_PARSER:-qwen4} \
  --speculative-config '{"method":"mtp","num_speculative_tokens":3,"index_share_for_mtp_iteration":true,"draft_lm_head_quantization":"fp8"}' \
  "${EXTRA[@]}" >/dev/null
docker network inspect fleet-vllm-sr-network >/dev/null 2>&1 && docker network connect fleet-vllm-sr-network $(grep -o "name fleet-[a-z0-9]*" "$0" | head -1 | cut -d" " -f2) || true
echo "started fleet-qwen4 on 127.0.0.1:8680"
