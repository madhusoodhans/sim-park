#!/bin/bash
cd "$(dirname "$0")/.."
for f in engine mcp; do
  if [ -f data/$f.pid ]; then kill "$(cat data/$f.pid)" 2>/dev/null; rm -f data/$f.pid; fi
done
rm -f data/api.pid
sleep 2
.venv/bin/python - <<'P'
from town.world import World
w = World(); w.x("update npc_state set active=0, activity='asleep'"); print("town stopped")
P
