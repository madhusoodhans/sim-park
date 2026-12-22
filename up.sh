#!/bin/bash
# Start all of Questopia in dependency order (first start: 10-15 min, mostly Qwen4 loading + graph capture).
#   deploy/up.sh   fleet-pico :8682 (GPU), then fleet-qwen4 :8680 (GPU)
#   router/up.sh   vLLM-SR stack "fleet": listener :15899, dashboard :15700 (CPU Vela guard inside)
#   meter :8693, telemetry :8694, town (MCP :8692, Hermes gateways :8695/:8696, engine/API :8691), UI :8690
set -euo pipefail; cd "$(dirname "$0")"
mkdir -p data logs
deploy/up.sh
router/up.sh
meter/run.sh
telemetry/run.sh
town/up.sh
ui/run.sh
scripts/smoke.sh
echo "Questopia is up: http://127.0.0.1:8690  (access key: ui/.access-key)"
