#!/usr/bin/env bash
# (Re)start the Questopia UI server on 127.0.0.1:8690. Log: logs/ui.log.
exec "$(dirname "$0")/../scripts/svc.sh" restart ui
