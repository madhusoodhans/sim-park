#!/bin/bash
# Stop and remove Sim Park's GPU containers (fleet-qwen4, fleet-pico); nothing else is touched.
for n in fleet-qwen4 fleet-pico; do docker rm -f "$n" >/dev/null 2>&1 && echo "removed $n"; done; true
