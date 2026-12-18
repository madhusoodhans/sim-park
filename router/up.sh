#!/bin/bash
# Start (or re-apply) the vLLM-SR v0.5 stack "escape" (port offset 7000: listener :15899, dashboard :15700, Grafana :10000).
# Regenerates config.yaml from config.base.yaml, then pins the router container to CPUs 4-19 for the CPU Vela guard.
# VLLM_SR = vllm-sr 0.5.0 CLI (default: .venv-sr from scripts/setup.sh).
set -euo pipefail; cd "$(dirname "$0")"
VLLM_SR=${VLLM_SR:-../.venv-sr/bin/vllm-sr}; [ -x "$VLLM_SR" ] || VLLM_SR=vllm-sr
export VLLM_SR_STACK_NAME=escape VLLM_SR_PORT_OFFSET=7000
PY=${PY:-$(cd .. && pwd)/.venv/bin/python}
D3_MODEL=vllm-sr/d3-gpu VELA_MODEL=vllm-sr/vela-cpu $PY make_town_recipes.py config.base.yaml config.yaml
mkdir -p models
if docker ps --format '{{.Names}}' | grep -q '^escape-vllm-sr-router-container$'; then
  $VLLM_SR config apply --config config.yaml
  # config apply leaves old CPU model runtimes running: restart the router after deployment changes.
  docker restart escape-vllm-sr-router-container >/dev/null
else
  # --platform cpu: the CPU router image. On a GPU host vllm-sr would pick the ROCm image, whose CPU model runtime
  # served the Vela guard ~100x slower (every guard call hit the 30 s deadline).
  $VLLM_SR serve --config config.yaml --platform cpu --image-pull-policy ifnotpresent
fi
docker update --cpuset-cpus 4-19 escape-vllm-sr-router-container >/dev/null
docker network connect escape-vllm-sr-network fleet-pico 2>/dev/null || true
docker network connect escape-vllm-sr-network fleet-qwen4 2>/dev/null || true
echo "router stack escape up: listener :15899, dashboard :15700"
