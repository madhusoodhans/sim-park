#!/bin/bash
# Check every Questopia service answers, then send one NPC-style request through the meter -> router -> Qwen4 path.
cd "$(dirname "$0")/.."
ok=0
chk() { if curl -sf -m 5 -o /dev/null "$2"; then echo "ok   $1"; else echo "FAIL $1 ($2)"; ok=1; fi; }
chk "qwen4 :8680"     http://127.0.0.1:8680/v1/models
chk "pico :8682"      http://127.0.0.1:8682/health
chk "router :15899"   http://127.0.0.1:15899/v1/models
chk "meter :8693"     http://127.0.0.1:8693/recent
chk "telemetry :8694" http://127.0.0.1:8694/api/overview
chk "gateway :8695"   http://127.0.0.1:8695/health
chk "visitor gw :8696" http://127.0.0.1:8696/health
chk "engine :8691"    http://127.0.0.1:8691/api/world
code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8690/); [ "$code" = 200 ] || [ "$code" = 303 ] && echo "ok   ui :8690" || { echo "FAIL ui :8690 ($code)"; ok=1; }
r=$(curl -s -m 60 http://127.0.0.1:8693/a/smoke/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"town/npc","max_tokens":40,"metadata":{"town_role":"npc"},"messages":[{"role":"user","content":"Say hello to a neighbour in one short sentence."}]}')
echo "$r" | grep -q '"content"' && echo "ok   NPC request through router" || { echo "FAIL NPC request: ${r:0:200}"; ok=1; }
exit $ok
