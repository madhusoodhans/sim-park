#!/bin/bash
# (Re)start the metering proxy on 127.0.0.1:8693. Log: logs/meter.log.
exec "$(dirname "$0")/../scripts/svc.sh" restart meter
