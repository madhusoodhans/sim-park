#!/bin/bash
# Same as town/up.sh (it only starts what is not running).
exec "$(dirname "$0")/up.sh"
