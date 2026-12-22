#!/bin/bash
# Stop the engine and the MCP server, and wait until they are gone (an engine up to v0.9.1 can need 2 minutes).
cd "$(dirname "$0")/.." || exit 1
. scripts/lib.sh
scripts/svc.sh stop mcp engine || exit 1
"$PY" - <<'P'
from town.world import World
w = World(); w.x("update npc_state set active=0, activity='asleep'"); print("town stopped")
P
