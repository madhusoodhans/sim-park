#!/bin/bash
# Default (shared mode): never stops the GPU containers, they belong to the live Sim Park.
# Standalone (ESCAPE_I_OWN_THE_GPU=1): stops fleet-qwen4 and fleet-pico unless KEEP_GPU=1.
if [ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ] && [ "${KEEP_GPU:-0}" != 1 ]; then
  docker stop -t 60 fleet-qwen4 fleet-pico >/dev/null 2>&1 || true   # let running requests finish
  docker rm fleet-qwen4 fleet-pico >/dev/null 2>&1 || true
  echo "stopped fleet-qwen4 and fleet-pico"
elif [ "${ESCAPE_I_OWN_THE_GPU:-0}" = 1 ]; then
  echo "KEEP_GPU=1: fleet-qwen4 and fleet-pico left running."
else
  echo "GPU containers are shared with the live Sim Park: left running."
fi
