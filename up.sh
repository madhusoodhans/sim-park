#!/bin/bash
# Start all of Questopia in dependency order (first start: 10-15 min, mostly Qwen4 loading + graph capture).
# Safe to run again: whatever is up and answers is left alone.
#   deploy/up.sh   fleet-pico :8682 (GPU), then fleet-qwen4 :8680 (GPU)
#   router/up.sh   vLLM-SR stack "escape": listener 127.0.0.1:15899, dashboard :15700 (CPU Vela guard inside)
#   meter :8693, telemetry :8694, town (MCP :8692, Hermes gateways :8695/:8696, engine/API :8691), UI :8690
# Settings that must survive a reboot go into data/escape.env. With scripts/systemd.sh --install, systemd runs the services.
set -euo pipefail; cd "$(dirname "$0")"
. scripts/lib.sh
private_modes
deploy/up.sh
router/up.sh
scripts/svc.sh start meter telemetry
town/up.sh
scripts/svc.sh start ui
[ -n "$(unit_prefix)" ] && systemctl --user start "$(unit_prefix)town.target"
scripts/smoke.sh
echo "Questopia is up: http://127.0.0.1:${ESCAPE_UI_PORT:-8690}  (access key: ui/.access-key)"
