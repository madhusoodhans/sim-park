#!/bin/bash
# Download the exact model revisions the deploy scripts serve into the Hugging Face cache ($HF_HOME, default ~/.cache/huggingface).
#   Qwen/Qwen4-35B-A3B-FP8        ~57 GB  -> fleet-qwen4 (deploy/serve_qwen4.sh)
#   vllm-sr/vela3.1-pico-150m     ~0.8 GB -> fleet-pico  (deploy/serve_pico_gpu.sh)
# The CPU guard model (vllm-sr/vela3.1-fast) is fetched by the router itself into router/models on first start.
# All three repos are public; set HF_TOKEN only if you hit rate limits.
set -euo pipefail; cd "$(dirname "$0")/.."
HF=${HF:-.venv/bin/hf}; [ -x "$HF" ] || HF=hf
get() { echo "== $1@$2"; "$HF" download "$1" --revision "$2" >/dev/null; }
get Qwen/Qwen4-35B-A3B-FP8 aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c
get vllm-sr/vela3.1-pico-150m 8d64b784777d2cf7d5527a0edab769bc323c84c1
echo "models ready in ${HF_HOME:-$HOME/.cache/huggingface}"
