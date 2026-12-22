#!/bin/bash
# GPU models: Qwen4 (fleet-qwen4 :8680) and the pico decision model (fleet-pico :8682).
#
# Default = SHARED mode (what the dev copy next to the live Sim Park uses): only checks that both answer, never starts or stops them.
# STANDALONE mode (a host with no models yet): ESCAPE_I_OWN_THE_GPU=1 deploy/up.sh   (or: ESCAPE_I_OWN_THE_GPU=1 ./up.sh)
#   starts fleet-pico, then fleet-qwen4 (it sizes its KV cache from the GPU memory left, so it goes last) and waits until both are ready.
#   A model that runs is never removed: if it is still loading, this waits for it. RECREATE=1 replaces both (after changing a setting below; 10-15 min).
#   Needs the models in $HF_HOME (scripts/download_models.sh) and the pico image (install.sh --images). First start: 10-15 min.
#   Tunables: UTIL (0.68), KV_OFFLOAD_GB (64, 0 = off), MAX_SEQS (64), MAX_LEN (131072), HF_HOME.
set -uo pipefail; cd "$(dirname "$0")" || exit 1
QWEN=http://127.0.0.1:${QWEN4_PORT:-8680}/v1/models PICO=http://127.0.0.1:${PICO_PORT:-8682}/health
ok=0
if [ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ]; then
  export KV_OFFLOAD_GB="${KV_OFFLOAD_GB:-64}"
  running() { [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" = true ]; }
  bring_up() {   # name url seconds script
    if [ "${RECREATE:-0}" != 1 ] && running "$1"; then
      curl -sf -m 5 "$2" >/dev/null && { echo "ok   $1 already running"; return 0; }
      echo "     $1 is running but not ready yet, waiting"
    else
      "./$4" || return 1
      # restart after a crash, but not for ever, and not at boot: at boot this script starts them in the right order
      docker update --restart on-failure:3 "$1" >/dev/null || true
      docker network connect escape-vllm-sr-network "$1" 2>/dev/null || true   # a re-created container must be reachable for a router that is already up
    fi
    for _ in $(seq "$3"); do
      curl -sf -m 5 "$2" >/dev/null && { echo "ok   $1 ready"; return 0; }
      running "$1" || { echo "FAIL $1 stopped while loading (docker logs $1)"; return 1; }
      sleep 1
    done
    echo "FAIL $1 not ready after $3 s (docker logs $1)"; return 1
  }
  if [ "${RECREATE:-0}" = 1 ]; then docker stop -t 60 fleet-qwen4 fleet-pico >/dev/null 2>&1 || true; fi   # let running requests finish
  bring_up fleet-pico  "$PICO" 600  serve_pico_gpu.sh || exit 1
  bring_up fleet-qwen4 "$QWEN" 1800 serve_qwen4.sh    || exit 1
  exit 0
fi
chk() { if curl -sf -m 5 "$2" >/dev/null; then echo "ok   shared $1"; else echo "FAIL $1 is not answering (shared mode: not started from here; set ESCAPE_I_OWN_THE_GPU=1 to start your own)"; ok=1; fi; }
chk "fleet-qwen4 :8680" "$QWEN"
chk "fleet-pico :8682" "$PICO"
exit $ok
