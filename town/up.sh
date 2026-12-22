#!/bin/bash
# Full town start in dependency order: MCP server -> Hermes gateways (they discover the MCP tools per profile) -> engine/API.
# What already runs, answers and has the present code is left alone. If town/ or content/ changed since one of the four was started, all
# four are stopped first and started again together: they depend on each other's version (the gateways drain open runs, up to 2 minutes).
# RESTART_GATEWAY=1 restarts the two gateways anyway: needed after rebuilding profiles (python -m town.profiles) without a code change.
# GPU services + router + meter + telemetry must already be up (deploy/up.sh, router/up.sh, meter/run.sh, telemetry/run.sh).
set -euo pipefail; cd "$(dirname "$0")/.."
. scripts/lib.sh
for n in mcp gateway gateway_v engine; do
  if stale "$n"; then echo "$n runs old code: restarting MCP server, gateways and engine together"; scripts/svc.sh stop mcp gateway gateway_v engine; break; fi
done
[ "${RESTART_GATEWAY:-0}" = 1 ] && scripts/svc.sh stop gateway gateway_v
# gateway_v (:8696) is a second Hermes process only for player conversations: the NPC gateway is too busy (~4.6 s before the model call).
scripts/svc.sh start mcp gateway gateway_v engine
echo "town up"
