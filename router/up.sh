#!/bin/bash
# Start (or re-apply) the vLLM-SR v0.5 stack "escape" (port offset 7000: listener 127.0.0.1:15899, dashboard :15700, Grafana :10000).
# Regenerates config.yaml from config.base.yaml. If the stack runs with this config, answers and is closed, nothing is touched (FORCE=1 re-applies).
# The listener's `address` in config.base.yaml is the HOST side of the published port: inside the container the router always binds
# every address (start-router.sh passes -listener-address=0.0.0.0). 127.0.0.1 there keeps the port off the network; other containers
# reach the router over the Docker network and are not affected. It only takes effect when the container is created, not on `config apply`.
# VLLM_SR = vllm-sr 0.5.0 CLI (default: .venv-sr from scripts/setup.sh).
set -euo pipefail; cd "$(dirname "$0")"
VLLM_SR=${VLLM_SR:-../.venv-sr/bin/vllm-sr}; [ -x "$VLLM_SR" ] || VLLM_SR=vllm-sr
export VLLM_SR_STACK_NAME=escape VLLM_SR_PORT_OFFSET=7000
C=escape-vllm-sr-router-container URL=http://127.0.0.1:${ROUTER_PORT:-15899}/v1/models MARK=.vllm-sr/up.applied
PY=${PY:-$(cd .. && pwd)/.venv/bin/python}
D3_MODEL=vllm-sr/d3-gpu VELA_MODEL=vllm-sr/vela-cpu $PY make_town_recipes.py config.base.yaml config.yaml
mkdir -p models
sum=$(sha256sum < config.yaml)
running() { [ "$(docker inspect -f '{{.State.Running}}' "$C" 2>/dev/null)" = true ]; }
closed() { local a; a=$(docker port "$C" 8899/tcp); [ -n "$a" ] && ! grep -qvE '^(127\.0\.0\.1|\[::1\]):' <<< "$a"; }
if running && closed && [ "${FORCE:-0}" != 1 ] && [ "$(cat $MARK 2>/dev/null)" = "$sum" ] && curl -sf -m 5 "$URL" >/dev/null; then
  echo "ok   router stack escape already up with this config"
else
  export PATH="$PWD/shim:$PATH"
  if running && closed; then
    $VLLM_SR config apply --config config.yaml
    # config apply leaves old CPU model runtimes running: restart the router after deployment changes.
    docker restart "$C" >/dev/null
  else
    # Not running, or published on a public address: only creating the container again changes that (under a minute without routing).
    # --replace-active-config: this file is the source of truth; without it the CLI can keep the old runtime config, public address included.
    # --platform cpu: the CPU router image. On a GPU host vllm-sr would pick the ROCm image, whose CPU model runtime
    # served the Vela guard ~100x slower (every guard call hit the 30 s deadline).
    # --restart-policy unless-stopped: comes back after a crash and after a reboot.
    $VLLM_SR serve --config config.yaml --platform cpu --image-pull-policy ifnotpresent --restart-policy unless-stopped --replace-active-config
  fi
  echo "$sum" > $MARK
fi
# Keep the CPU guard off the first cores (they serve the game). Hosts with fewer than 20 cores use what they have.
N=$(nproc); CPUS=${ROUTER_CPUS:-4-$((N < 20 ? N - 1 : 19))}
[ "$N" -gt 8 ] && docker update --cpuset-cpus "$CPUS" "$C" >/dev/null
docker network connect escape-vllm-sr-network fleet-pico 2>/dev/null || true
docker network connect escape-vllm-sr-network fleet-qwen4 2>/dev/null || true
for _ in $(seq 120); do curl -sf -m 5 "$URL" >/dev/null && break; sleep 1; done
curl -sf -m 5 "$URL" >/dev/null || { echo "FAIL router does not answer on $URL (docker logs --tail 50 $C)"; exit 1; }
closed || { echo "FAIL the router port is published on a public address:"; docker port "$C" 8899/tcp; exit 1; }
echo "router stack escape up: listener 127.0.0.1:15899, dashboard :15700"
