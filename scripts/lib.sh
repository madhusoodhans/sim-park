# shellcheck shell=bash
# Shared by the start and stop scripts (source it; it does not cd). One table of our Python services, and safe ways to find, stop and check them.
# Tests and private copies override the ports with the same variables the services read.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
# data/escape.env: settings that must survive a reboot (KEY=value lines, e.g. TOWN_MAX_ACTIVE=8). The caller's environment wins.
if [ -f "$ROOT/data/escape.env" ]; then
  while IFS='=' read -r _k _v; do
    [[ $_k =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && [ -z "${!_k+x}" ] && export "$_k=$_v"
  done < "$ROOT/data/escape.env"
fi
export PY=${PY:-$ROOT/.venv/bin/python} HERMES_BIN=${HERMES_BIN:-$ROOT/hermes/venv/bin/hermes}
SERVICES="meter telemetry mcp gateway gateway_v engine ui"   # start order; stopped in reverse

# shellcheck disable=SC2034  # the variables are for the scripts that source this
svc() {   # svc NAME: sets PORT URL PAT (end of the command line) STOP (s until SIGKILL) UPS (s until healthy)
  STOP=20 UPS=60
  case "$1" in
    meter)     PORT=${METER_PORT:-8693};             URL="/recent?since=999999999"; PAT="-m meter.proxy" ;;
    telemetry) PORT=${TELEMETRY_PORT:-8694};         URL=/api/overview;           PAT="-m telemetry.collector" ;;
    mcp)       PORT=${TOWN_MCP_PORT:-8692};          URL=;                        PAT="-m town.mcp_server" ;;
    # Hermes drains open runs on SIGTERM and keeps its port and /health meanwhile
    gateway)   PORT=${TOWN_GATEWAY_PORT:-8695};      URL=/health;                 PAT="hermes gateway run"; STOP=120 UPS=240 ;;
    gateway_v) PORT=${VISITOR_GATEWAY_PORT:-8696};   URL=/health;                 PAT="hermes gateway run"; STOP=120 UPS=240 ;;
    # engines up to v0.9.1 need 2 minutes to stop while a browser is connected; newer ones about 10 s
    engine)    PORT=${TOWN_API_PORT:-8691};          URL=/api/world;              PAT="-m town.engine"; STOP=150 ;;
    ui)        PORT=${ESCAPE_UI_PORT:-8690};         URL=/;                       PAT="serve.py"; STOP=75 ;;   # aiohttp waits 60 s for open streams
    *) echo "unknown service: $1 (one of: $SERVICES)" >&2; return 2 ;;
  esac
  STOP=${SVC_STOP_S:-$STOP}
}

# Is this pid really service $2 of THIS copy? Command line, working directory and (for the two gateways) HERMES_HOME must match:
# a pid file can be stale and its number reused, and the live Sim Park next door runs modules with the same names.
is_ours() {
  local pid=$1 cwd cmd
  svc "$2" || return 2
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || return 1
  case "$cwd/" in "$ROOT"/*) ;; *) return 1 ;; esac
  cmd=$(tr '\0' ' ' 2>/dev/null < "/proc/$pid/cmdline") || return 1
  case "$cmd" in *"$PAT ") ;; *) return 1 ;; esac
  case "$2" in
    gateway)   tr '\0' '\n' 2>/dev/null < "/proc/$pid/environ" | grep -qx "HERMES_HOME=$ROOT/hermes/home" ;;
    gateway_v) tr '\0' '\n' 2>/dev/null < "/proc/$pid/environ" | grep -qx "HERMES_HOME=$ROOT/hermes/home-visitor" ;;
  esac
}
# Every running process of a service, found by what it is and not by a pid file. More than one means an old one is still leaving.
pids_of() {
  local p; svc "$1" || return 2
  for p in $(pgrep -u "$(id -u)" -f -- "$PAT"); do is_ours "$p" "$1" && echo "$p"; done
  return 0
}
healthy() {   # healthy NAME: does it answer? The UI may redirect; the MCP server has no health page, so any HTTP answer counts.
  local code; svc "$1" || return 2
  code=$(curl -s -m "${2:-5}" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT$URL")
  case "$1:$code" in mcp:000) return 1 ;; mcp:*|*:200|ui:303) return 0 ;; esac; return 1
}
# What a service runs: a checksum of its code and content, noted at its start. Another value now = it runs old code. The MCP server, both
# gateways and the engine share one value: after an update they must change together (new visitor profiles use MCP paths an old server answers with 404).
code_id() {
  case "$1" in
    ui) set -- ui/serve.py ;;
    meter|telemetry) set -- "$1"/*.py town/schema.py ;;
    *) set -- town/*.py content/*.json content/*/*.md ;;
  esac
  (cd "$ROOT" && for f in "$@"; do case "$f" in content/access.json) ;; *) [ -f "$f" ] && sha256sum "$f" ;; esac; done | sha256sum | cut -c1-16)
}
stale() { [ -n "$(pids_of "$1")" ] && [ "$(cat "$ROOT/data/$1.code" 2>/dev/null)" != "$(code_id "$1")" ]; }
port_busy() { ss -Hltn "sport = :$1" | grep -q .; }
# game ports that listen on something else than loopback (prints them; empty = good)
public_ports() { ss -Hltn | awk -v want=" $* " '{ n=split($4,a,":"); p=a[n]; h=substr($4,1,length($4)-length(p)-1)
  if (index(want," " p " ") && h !~ /^127\./ && h !~ /^\[?(::ffff:)?127\./ && h!="[::1]") print $4 }' | sort -u; }
# systemd: scripts/systemd.sh --install writes the unit name prefix here; then start/stop go through systemctl.
unit_prefix() { cat "$ROOT/data/units.prefix" 2>/dev/null || true; }
private_modes() {   # visitor names, emails and chats live here: owner only
  mkdir -p "$ROOT/data" "$ROOT/logs"; chmod -R go-rwx "$ROOT/data" "$ROOT/logs" 2>/dev/null || true
}
