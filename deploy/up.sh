#!/bin/bash
# Escape Sim Park SHARES the GPU models of the live Sim Park demo (fleet-qwen4 :8680, fleet-pico :8682).
# This script never starts, stops or restarts them: it only checks they answer. They are owned by ~/agent-fleet.
set -uo pipefail
ok=0
curl -sf -m 5 http://127.0.0.1:8680/v1/models >/dev/null && echo "ok   shared fleet-qwen4 :8680" || { echo "FAIL fleet-qwen4 :8680 is not answering (owned by the live Sim Park, not started from here)"; ok=1; }
curl -sf -m 5 http://127.0.0.1:8682/health    >/dev/null && echo "ok   shared fleet-pico :8682"  || { echo "FAIL fleet-pico :8682 is not answering (owned by the live Sim Park, not started from here)"; ok=1; }
exit $ok
