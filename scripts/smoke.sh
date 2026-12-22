#!/bin/bash
# Check every Questopia service answers and no game port is open to the network, then send one NPC-style request through the
# meter -> router -> Qwen4 path.   scripts/smoke.sh --ports: only the port check, sends nothing.
cd "$(dirname "$0")/.." || exit 1
. scripts/lib.sh
ok=0
bad() { echo "FAIL $1"; ok=1; }
# Docker's published ports go past ufw, so the address itself must be loopback (15700: dashboard)
pub=$(public_ports 8680 8682 8690 8691 8692 8693 8694 8695 8696 15700 "${ROUTER_PORT:-15899}" "${ESCAPE_UI_PORT:-8690}" "${TOWN_API_PORT:-8691}")
if [ -z "$pub" ]; then echo "ok   no game port is open to the network"; else bad "open to the network: ${pub//$'\n'/ } (router port: run router/up.sh)"; fi
[ "${1:-}" = --ports ] && exit $ok
chk() { if curl -sf -m 5 -o /dev/null "$2"; then echo "ok   $1"; else bad "$1 ($2)"; fi; }
chk "qwen4 :8680"     http://127.0.0.1:8680/v1/models
chk "pico :8682"      http://127.0.0.1:8682/health
chk "router :15899"   http://127.0.0.1:15899/v1/models
scripts/svc.sh status || ok=1
# information, not a failure: without the `mcp` package Hermes starts fine and the villagers simply have no tools
if "$(dirname "$HERMES_BIN")/python" -c 'import mcp' 2>/dev/null; then echo "ok   villager tools are on"; else echo "note villager tools are off (the default; HERMES_TOOLS=1 ./install.sh turns them on)"; fi
r=$(curl -s -m 60 "http://127.0.0.1:${METER_PORT:-8693}/a/smoke/v1/chat/completions" -H 'Content-Type: application/json' \
  -d '{"model":"town/npc","max_tokens":40,"metadata":{"town_role":"npc"},"messages":[{"role":"user","content":"Say hello to a neighbour in one short sentence."}]}')
if grep -q '"content"' <<< "$r"; then echo "ok   NPC request through router"; else bad "NPC request: ${r:0:200}"; fi
exit $ok
