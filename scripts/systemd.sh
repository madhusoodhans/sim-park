#!/bin/bash
# systemd user units (no root): start order, restart with back-off, health check, daily backup and log rotation.
#   scripts/systemd.sh --print DIR    write the unit files into DIR and do nothing else
#   scripts/systemd.sh --install      write them to ~/.config/systemd/user, enable them, but start nothing
#   scripts/systemd.sh --uninstall    stop and remove them
# After --install: ./up.sh, ./down.sh and */run.sh work through systemd. Services started without systemd must be stopped once (./down.sh).
# To start at boot without anybody logged in, once:  sudo loginctl enable-linger $USER
# Why systemd and not Compose: the services are host Python processes with their own venvs, the router containers belong to the
# vllm-sr CLI and the model containers may be shared with another site. Compose could manage none of these without rebuilding them.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"; cd "$ROOT"
P=$(unit_prefix); P=${P:-${ESCAPE_UNIT_PREFIX:-escape-}}; UD=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user

write_units() {
  local d=$1 n after; mkdir -p "$d"
  # Three tries, then the game starts without them (players see an error text, the health check reports it) instead of waiting for ever.
  for n in models router; do
    after=; [ $n = router ] && after=${P}models.service
    cat > "$d/$P$n.service" <<U
[Unit]
Description=Questopia: $n
After=$after
PartOf=${P}town.target
[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=$ROOT
ExecStartPre=/bin/bash -c '. scripts/lib.sh; for i in \$\$(seq \$\${DOCKER_WAIT:-60}); do docker info >/dev/null 2>&1 && exit 0; sleep 2; done; echo no Docker; exit 1'
ExecStart=/bin/bash -c '. scripts/lib.sh; for i in 1 2 3; do $([ $n = models ] && echo deploy || echo router)/up.sh && exit 0; sleep 20; done; exit 1'
TimeoutStartSec=120min
U
  done
  for n in $SERVICES; do
    svc "$n"
    case $n in meter) after=${P}router.service ;; telemetry|mcp) after=${P}meter.service ;; gateway|gateway_v) after=${P}mcp.service ;;
      engine) after="${P}gateway.service ${P}gateway_v.service" ;; ui) after=${P}engine.service ;; esac
    # ExecStartPost waits until the service answers, so "After" means "after it is ready". Back-off: 2 s growing to 60 s (systemd 254+;
    # older versions ignore the last two settings and always wait 2 s). It never gives up.
    cat > "$d/$P$n.service" <<U
[Unit]
Description=Questopia: $n (:$PORT)
After=$after
PartOf=${P}town.target
StartLimitIntervalSec=0
[Service]
Type=exec
WorkingDirectory=$ROOT
ExecStart=$ROOT/scripts/svc.sh run $n
ExecStartPost=$ROOT/scripts/svc.sh wait $n
StandardOutput=append:$ROOT/logs/$n.log
StandardError=inherit
UMask=0077
KillMode=mixed
SuccessExitStatus=143
TimeoutStartSec=$((UPS + STOP + 30))
TimeoutStopSec=$((STOP + 10))
Restart=always
RestartSec=2
RestartSteps=6
RestartMaxDelaySec=60
U
  done
  cat > "$d/${P}town.target" <<U
[Unit]
Description=Questopia
Wants=${P}models.service ${P}router.service $(for n in $SERVICES; do printf '%s ' "$P$n.service"; done)
[Install]
WantedBy=default.target
U
  timer health "OnActiveSec=${HEALTH_FIRST:-3min}"$'\n'"OnUnitActiveSec=${HEALTH_EVERY:-2min}"$'\nAccuracySec=5s' \
    "ExecStart=/bin/bash -c '. scripts/lib.sh; exec \"\$\$PY\" scripts/health.py'"
  timer daily $'OnCalendar=*-*-* 04:30\nPersistent=true' \
    "ExecStart=/bin/bash -c '. scripts/lib.sh; exec \"\$\$PY\" scripts/backup.py'"$'\n'"ExecStart=$ROOT/scripts/svc.sh rotate"
}
timer() {   # name, "when" lines, command lines (uses $d of write_units)
  printf '[Unit]\nDescription=Questopia: %s\n[Service]\nType=oneshot\nWorkingDirectory=%s\nUMask=0077\nNice=10\n%s\n' "$1" "$ROOT" "$3" > "$d/$P$1.service"
  printf '[Unit]\nDescription=Questopia: %s\n[Timer]\n%s\n[Install]\nWantedBy=timers.target\n' "$1" "$2" > "$d/$P$1.timer"
}

case "${1:-}" in
  --print) write_units "${2:?--print needs a directory}"; ls "$2" ;;
  --install)
    [ -x "$PY" ] || { echo "no Python at $PY: run ./install.sh first"; exit 1; }
    private_modes; write_units "$UD"; echo "$P" > data/units.prefix
    systemctl --user daemon-reload
    # The user manager keeps the groups it was started with: after `usermod -aG docker` it cannot reach Docker until it is restarted.
    systemd-run --user --wait --quiet docker info >/dev/null 2>&1 ||
      echo "WARN systemd's user manager cannot use Docker (the router unit and the code sandbox need it). Reboot, or: sudo systemctl restart user@$(id -u)  (ends all your sessions)"
    systemctl --user enable "${P}town.target" "${P}health.timer" "${P}daily.timer"
    echo "installed in $UD. Nothing was started."
    echo "Next: ./down.sh if services still run without systemd, then ./up.sh, then: systemctl --user start ${P}health.timer ${P}daily.timer"
    [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" = yes ] ||
      echo "To start at boot: sudo loginctl enable-linger $(id -un)   (off now: the services stop when the last login session ends)" ;;
  --uninstall)
    systemctl --user disable --now "${P}health.timer" "${P}daily.timer" "${P}town.target" 2>/dev/null || true
    for n in $SERVICES; do systemctl --user stop "$P$n.service" 2>/dev/null || true; done
    for n in $SERVICES models router health daily; do rm -f "${UD:?}/${P:?}${n:?}.service"; done
    rm -f "${UD:?}/${P:?}health.timer" "${UD:?}/${P:?}daily.timer" "${UD:?}/${P:?}town.target" "${ROOT:?}/data/units.prefix"
    systemctl --user daemon-reload; systemctl --user reset-failed "$P*" 2>/dev/null || true
    echo "removed" ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
