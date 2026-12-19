#!/bin/bash
# GPU models: Qwen4 (fleet-qwen4 :8680) and the pico decision model (fleet-pico :8682).
#
# Default = SHARED mode (what the dev copy next to the live Sim Park uses): only checks that both answer, never starts or stops them.
# STANDALONE mode (a host with no models yet): ESCAPE_I_OWN_THE_GPU=1 deploy/up.sh   (or: ESCAPE_I_OWN_THE_GPU=1 ./up.sh)
#   starts fleet-pico, then fleet-qwen4 (it sizes its KV cache from the GPU memory left, so it goes last) and waits until both are ready.
#   Needs the models in $HF_HOME (scripts/download_models.sh) and the pico image (install.sh --images). First start: 10-15 min.
#   Tunables: UTIL (0.68), KV_OFFLOAD_GB (64, 0 = off), MAX_SEQS (64), MAX_LEN (131072), HF_HOME.
set -uo pipefail; cd "$(dirname "$0")"
ok=0
if [ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ]; then
  export KV_OFFLOAD_GB="${KV_OFFLOAD_GB:-64}"
  wait_for() {   # name url seconds
    for _ in $(seq "$3"); do curl -sf -m 5 "$2" >/dev/null && { echo "ok   $1 ready"; return 0; }; sleep 1; done
    echo "FAIL $1 not ready after $3 s (docker logs $1)"; return 1
  }
  ./serve_pico_gpu.sh  || exit 1
  wait_for fleet-pico http://127.0.0.1:8682/health 600 || exit 1
  ./serve_qwen4.sh     || exit 1
  wait_for fleet-qwen4 http://127.0.0.1:8680/v1/models 1800 || exit 1
  exit 0
fi
curl -sf -m 5 http://127.0.0.1:8680/v1/models >/dev/null && echo "ok   shared fleet-qwen4 :8680" || { echo "FAIL fleet-qwen4 :8680 is not answering (shared mode: not started from here; set ESCAPE_I_OWN_THE_GPU=1 to start your own)"; ok=1; }
curl -sf -m 5 http://127.0.0.1:8682/health    >/dev/null && echo "ok   shared fleet-pico :8682"  || { echo "FAIL fleet-pico :8682 is not answering (shared mode: not started from here; set ESCAPE_I_OWN_THE_GPU=1 to start your own)"; ok=1; }
exit $ok
