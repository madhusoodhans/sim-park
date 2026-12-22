#!/bin/bash
# Start, stop and check the Python services of this copy.  scripts/svc.sh ACTION [NAME ...]   (no name = all)
#   start    start what is not running and wait until it answers; a healthy service with the present code is left alone
#   stop     SIGTERM, wait for the real exit, SIGKILL only after the service's own limit
#   restart  stop, then start          status   one line per service
#   run      run ONE service in the foreground (what systemd and `start` use)
#   wait     wait until a service answers
#   rotate   rotate logs/*.log bigger than LOG_MAX_MB (20), keep LOG_KEEP (5) compressed copies
# Names: meter telemetry mcp gateway gateway_v engine ui
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"; cd "$ROOT" || exit 1
SELF=$ROOT/scripts/svc.sh
act=${1:-status}; [ $# -gt 0 ] && shift
[ $# -gt 0 ] || { read -ra all <<< "$SERVICES"; set -- "${all[@]}"; }

wait_healthy() { svc "$1" || return 2; local i; for ((i = 0; i < ${2:-$UPS} * 4; i++)); do healthy "$1" && return 0; sleep 0.25; done; return 1; }

run_one() {
  local n=$1; svc "$n" || exit 2
  private_modes; umask 077
  # The lock lives as long as the process (it inherits fd 9): two engines of this copy can never run at the same time.
  exec 9>> "data/$n.lock"
  flock -w "$STOP" 9 || { echo "$n: another one is still running after $STOP s, not starting"; exit 1; }
  # processes from before this script have no lock: wait for them, and for the port, as well
  for ((i = 0; i < STOP; i++)); do [ -z "$(pids_of "$n")" ] && ! port_busy "$PORT" && break; sleep 1; done
  if [ -n "$(pids_of "$n")" ] || port_busy "$PORT"; then echo "$n: port $PORT or an old $n is still there after $STOP s, not starting"; exit 1; fi
  echo $$ > "data/$n.pid"; code_id "$n" > "data/$n.code"
  export HERMES_COMPRESS_WORKERS=${HERMES_COMPRESS_WORKERS:-16}
  case "$n" in
    ui)        cd ui && exec "$PY" serve.py ;;
    gateway)   export HERMES_HOME=$ROOT/hermes/home; exec "$HERMES_BIN" gateway run ;;
    gateway_v) "$PY" -m town.visitor_home > /dev/null || exit 1       # copies the profiles for the second gateway
               export HERMES_HOME=$ROOT/hermes/home-visitor; exec "$HERMES_BIN" gateway run ;;
    *)         read -ra cmd <<< "$PAT"; exec "$PY" "${cmd[@]}" ;;
  esac
}

stop_one() {
  local n=$1 p i left; svc "$n" || return 2
  [ -n "$(unit_prefix)" ] && systemctl --user stop "$(unit_prefix)$n.service"
  left=$(pids_of "$n")
  for p in $left; do kill "$p" 2>/dev/null; done
  for ((i = 0; i < STOP * 2; i++)); do [ -z "$(pids_of "$n")" ] && break; sleep 0.5; done
  for p in $(pids_of "$n"); do echo "$n: still running after $STOP s, SIGKILL"; kill -9 "$p" 2>/dev/null; sleep 1; done
  if [ -n "$(pids_of "$n")" ]; then echo "FAIL $n does not stop"; return 1; fi
  rm -f "data/$n.pid"; [ "$n" = engine ] && rm -f data/api.pid
  [ -n "$left" ] && echo "stopped $n"
  return 0
}

start_one() (   # a subshell: the start lock goes away with it. Two starts at the same time: the second one finds the service running.
  n=$1; svc "$n" || return 2
  exec 8>> "data/$n.start.lock"; flock 8
  if stale "$n"; then echo "$n: running old code, restarting it"; stop_one "$n" || return 1; fi
  if [ -n "$(unit_prefix)" ]; then systemctl --user start "$(unit_prefix)$n.service" && echo "ok   $n :$PORT (systemd)"; return; fi
  pids=$(pids_of "$n")
  if [ -n "$pids" ]; then
    # one process that answers (or is just starting) is left alone
    if [ "$(wc -w <<< "$pids")" = 1 ] && wait_healthy "$n" 30; then echo "ok   $n :$PORT already running"; return 0; fi
    echo "$n: running but not answering, restarting it"; stop_one "$n" || return 1
  elif port_busy "$PORT"; then echo "FAIL $n: port $PORT is used by a process that is not ours"; return 1; fi
  setsid nohup "$SELF" run "$n" >> "logs/$n.log" 2>&1 < /dev/null 8>&- &
  child=$!
  for ((i = 0; i < UPS * 4; i++)); do
    healthy "$n" && { echo "ok   $n :$PORT started"; return 0; }
    kill -0 "$child" 2>/dev/null || break
    sleep 0.25
  done
  kill "$child" 2>/dev/null   # nothing may stay behind that starts it later
  echo "FAIL $n did not come up, see logs/$n.log"; return 1
)

rotate() {
  local f i max=$(( ${LOG_MAX_MB:-20} * 1048576 )) keep=${LOG_KEEP:-5}
  for f in logs/*.log; do
    [ -f "$f" ] && [ "$(stat -c %s "$f")" -gt "$max" ] || continue
    for ((i = keep; i > 1; i--)); do [ -f "$f.$((i - 1)).gz" ] && mv "$f.$((i - 1)).gz" "$f.$i.gz"; done
    # copy, then truncate: the services append (>>), so they go on writing at the start of the same file
    (umask 077; gzip -c "$f" > "$f.1.gz") && : > "$f" && echo "rotated $f"
  done
}

rc=0
case "$act" in
  run)     [ $# = 1 ] || { echo "run needs one name"; exit 2; }; run_one "$1" ;;
  wait)    for n in "$@"; do wait_healthy "$n" || rc=1; done ;;
  start)   private_modes; rotate; for n in "$@"; do start_one "$n" || { rc=1; break; }; done ;;   # each one needs the ones before it
  stop)    for ((k = $#; k > 0; k--)); do stop_one "${!k}" || rc=1; done ;;
  restart) for ((k = $#; k > 0; k--)); do stop_one "${!k}" || exit 1; done
           for n in "$@"; do start_one "$n" || { rc=1; break; }; done ;;
  status)  for n in "$@"; do p=$(pids_of "$n" | tr '\n' ' '); svc "$n" || exit 2
             if healthy "$n"; then echo "ok   $n :$PORT pid ${p:-?}"; else echo "DOWN $n :$PORT pid ${p:-none}"; rc=1; fi; done ;;
  rotate)  rotate ;;
  *) sed -n '2,11p' "$SELF" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
exit $rc
