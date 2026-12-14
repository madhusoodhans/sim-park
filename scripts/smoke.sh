#!/bin/bash
# Check every Sim Park service answers, then send one NPC-style request through the meter -> router -> Qwen4 path.
cd "$(dirname "$0")/.."
ok=0
chk() { if curl -sf -m 5 -o /dev/null "$2"; then echo "ok   $1"; else echo "FAIL $1 ($2)"; ok=1; fi; }
chk "qwen4 :8680"     http://127.0.0.1:8680/v1/models
chk "pico :8682"      http://127.0.0.1:8682/health
chk "router :11899"   http://127.0.0.1:11899/v1/models
chk "meter :8683"     http://127.0.0.1:8683/recent
chk "telemetry :8684" http://127.0.0.1:8684/api/overview
chk "gateway :8642"   http://127.0.0.1:8642/health
chk "visitor gw :8643" http://127.0.0.1:8643/health
chk "engine :8686"    http://127.0.0.1:8686/api/world
code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8687/); [ "$code" = 200 ] || [ "$code" = 303 ] && echo "ok   ui :8687" || { echo "FAIL ui :8687 ($code)"; ok=1; }
r=$(curl -s -m 60 http://127.0.0.1:8683/a/smoke/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"town/npc","max_tokens":40,"metadata":{"town_role":"npc"},"messages":[{"role":"user","content":"Say hello to a neighbour in one short sentence."}]}')
echo "$r" | grep -q '"content"' && echo "ok   NPC request through router" || { echo "FAIL NPC request: ${r:0:200}"; ok=1; }
exit $ok
