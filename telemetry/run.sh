#!/bin/bash
# (Re)start the telemetry collector on 127.0.0.1:8694. Log: logs/telemetry.log.
exec "$(dirname "$0")/../scripts/svc.sh" restart telemetry
