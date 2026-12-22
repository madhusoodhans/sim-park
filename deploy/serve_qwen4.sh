#!/bin/bash
# Guard: the GPU containers are shared with the live Sim Park demo. Never (re)start them from this copy.
[ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ] || { echo "refused: fleet GPU containers belong to the live Sim Park (set ESCAPE_I_OWN_THE_GPU=1 only on a machine without it)"; exit 1; }
# Qwen4-35B-A3B FP8 + MTP (updated 2026-12-07 MTP weights, 3 draft tokens) on vLLM nightly, 127.0.0.1:8680, container fleet-qwen4.
# Prefix caching ON (agents resend long shared prefixes). Optional CPU KV offload: KV_OFFLOAD_GB=<GB>.
#
# Tuning knobs, all off by default so this script starts exactly the server we measured on 2026-12-22
# (docs/METRICS.md). Each flag was checked against this image's own argument parser:
#   CAPTURE=<n>        --max-cudagraph-capture-size (default: vLLM's own 512; S1: 67% of live requests are longer)
#   QUEUE_REQS=<n>     --max-num-queued-reqs    in-flight cap, HTTP 503 above it (O4)
#   QUEUE_TOKENS=<n>   --max-num-queued-tokens  prompt tokens in prefill, HTTP 503 above it (O4, TTFT QoS)
#   SCHED_POLICY=priority  --scheduling-policy, then a lower `priority` value jumps the queue (O4; fcfs ignores it)
#   BATCHED_TOKENS=<n> --max-num-batched-tokens (default 16384; prefill chunk size)
#   SPEC_TOKENS=<n>|off  MTP draft tokens (default 3; `off` runs without speculative decoding, the expert baseline)
#   KV_OFFLOAD_GB=<GB> host KV tier. The live server runs with 64; this script's default is none, so pass
#                      KV_OFFLOAD_GB=64 to reproduce the live server exactly (O5: the tier serves 0.59% of lookups).
set -euo pipefail
HF_HOME="${HF_HOME:-$HOME/.cache/huggingface}"
IMG=vllm/vllm-openai-rocm@sha256:46ec9cdee83e7dc01e7557d38f3e1923e149c93bd968446f8d3abf0c1de002c1   # nightly-c0e35334b8c4c904f45bd41eea3035a6634377d4
SNAP=/root/.cache/huggingface/hub/models--Qwen--Qwen4-35B-A3B-FP8/snapshots/aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c
EXTRA=()
[ -n "${KV_OFFLOAD_GB:-}" ] && [ "${KV_OFFLOAD_GB}" != 0 ] && EXTRA+=(--kv-offloading-size "$KV_OFFLOAD_GB" --kv-offloading-backend native)
[ -n "${CAPTURE:-}" ] && EXTRA+=(--max-cudagraph-capture-size "$CAPTURE")
[ -n "${QUEUE_REQS:-}" ] && EXTRA+=(--max-num-queued-reqs "$QUEUE_REQS")
[ -n "${QUEUE_TOKENS:-}" ] && EXTRA+=(--max-num-queued-tokens "$QUEUE_TOKENS")
[ -n "${SCHED_POLICY:-}" ] && EXTRA+=(--scheduling-policy "$SCHED_POLICY")
[ -n "${BATCHED_TOKENS:-}" ] && EXTRA+=(--max-num-batched-tokens "$BATCHED_TOKENS")
SPEC=${SPEC_TOKENS:-3}
[ "$SPEC" != off ] && EXTRA+=(--speculative-config "{\"method\":\"mtp\",\"num_speculative_tokens\":$SPEC,\"index_share_for_mtp_iteration\":true,\"draft_lm_head_quantization\":\"fp8\"}")
docker network inspect fleet-net >/dev/null 2>&1 || docker network create fleet-net >/dev/null   # standalone host: the router reaches the containers by name on this network
docker rm -f fleet-qwen4 >/dev/null 2>&1 || true
docker run -d --name fleet-qwen4 --network fleet-net --log-opt max-size=50m --log-opt max-file=5 \
  --device /dev/kfd --device /dev/dri --group-add video --ipc host --security-opt seccomp=unconfined \
  -e HIP_VISIBLE_DEVICES=0 -e GPU_MAX_HW_QUEUES=${GPU_MAX_HW_QUEUES:-2} -e VLLM_ROCM_USE_AITER=${AITER:-1} -e HF_HUB_OFFLINE=1 -e HF_MODULES_CACHE=/tmp/hf_modules \
  -v "$HF_HOME:/root/.cache/huggingface:ro" -p 127.0.0.1:8680:8000 $IMG \
  "$SNAP" --served-model-name qwen4-35b-a3b --max-model-len ${MAX_LEN:-131072} --gpu-memory-utilization ${UTIL:-0.68} \
  --max-num-seqs ${MAX_SEQS:-64} --enable-prefix-caching --enable-prompt-tokens-details --language-model-only --trust-remote-code \
  --reasoning-parser qwen4 --enable-auto-tool-choice --tool-call-parser ${TOOL_PARSER:-qwen4} \
  "${EXTRA[@]}" >/dev/null
docker network inspect fleet-vllm-sr-network >/dev/null 2>&1 && docker network connect fleet-vllm-sr-network fleet-qwen4 || true
echo "started fleet-qwen4 on 127.0.0.1:8680"
