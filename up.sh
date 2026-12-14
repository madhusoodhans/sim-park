#!/bin/bash
# Start all of Sim Park in dependency order (first start: 10-15 min, mostly Qwen4 loading + graph capture).
#   deploy/up.sh   fleet-pico :8682 (GPU), then fleet-qwen4 :8680 (GPU)
#   router/up.sh   vLLM-SR stack "fleet": listener :11899, dashboard :11700 (CPU Vela guard inside)
#   meter :8683, telemetry :8684, town (MCP :8685, Hermes gateways :8642/:8643, engine/API :8686), UI :8687
set -euo pipefail; cd "$(dirname "$0")"
mkdir -p data logs
deploy/up.sh
router/up.sh
meter/run.sh
telemetry/run.sh
town/up.sh
ui/run.sh
scripts/smoke.sh
echo "Sim Park is up: http://127.0.0.1:8687  (access key: ui/.access-key)"
