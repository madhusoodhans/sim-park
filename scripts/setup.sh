#!/bin/bash
# One-time setup on a fresh clone. Safe to re-run (every step is idempotent).
#   1. checks the tools it needs        5. Hermes home + one profile per NPC
#   2. Python venv (.venv) + vllm-sr    6. UI build (ui/ -> web/) and the UI access key
#   3. Hermes v1.0.0 + local patch      7. the pico Docker image (fleet-vela3)
#   4. data/ and logs/
# Models are downloaded separately: scripts/download_models.sh.
# SKIP_IMAGES=1 skips step 7 (no Docker needed for the rest).
set -euo pipefail; cd "$(dirname "$0")/.."
need() { command -v "$1" >/dev/null || { echo "missing: $1 ($2)"; exit 1; }; }
need git "git"; need python3 "Python 3.11+"; need uv "https://docs.astral.sh/uv/"; need npm "Node 18+"
[ "${SKIP_IMAGES:-0}" = 1 ] || { need docker "Docker with ROCm GPU access"; need rocm-smi "ROCm"; }

echo "== Python venv"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q --require-hashes -r requirements.lock
[ -d .venv-sr ] || python3 -m venv .venv-sr          # vLLM-SR CLI in its own venv (its pins clash with ours)
.venv-sr/bin/pip install -q --require-hashes -r requirements-sr.lock

echo "== Hermes v1.0.0"
HERMES_EXTRA=(); [ "${HERMES_TOOLS:-0}" = 1 ] && HERMES_EXTRA=(--extra mcp)   # villager tools, see install.sh
mkdir -p hermes data logs
[ -d hermes/hermes-agent ] || git clone -q --branch v1.0.0 --depth 1 https://github.com/NousResearch/hermes-agent hermes/hermes-agent
P=$PWD/patches/hermes-v1.0.0-compress-workers.patch
(cd hermes/hermes-agent && { git apply --reverse --check "$P" 2>/dev/null || git apply "$P"; })
(cd hermes/hermes-agent && UV_PROJECT_ENVIRONMENT=../venv uv sync --frozen --python 3.14 -q "${HERMES_EXTRA[@]}")

echo "== Hermes home + NPC profiles"
.venv/bin/python -m town.hermes_home
.venv/bin/python -m town.profiles --jobs 6 | tail -1

echo "== UI"
(cd ui && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)
[ -f ui/.access-key ] || { python3 -c 'import secrets; print(secrets.token_urlsafe(18))' > ui/.access-key; chmod 600 ui/.access-key; }

if [ "${SKIP_IMAGES:-0}" != 1 ]; then
  echo "== pico image (fleet-vela3)"
  scripts/pull_images.sh || echo "note: see the lines above"
  docker image inspect fc-vela3 >/dev/null 2>&1 || docker build -q -t fc-vela3 deploy/vela3
  docker image inspect fleet-vela3 >/dev/null 2>&1 || docker build -q -t fleet-vela3 -f deploy/vela3/Dockerfile.fleet deploy/vela3
fi
echo "setup done. Next: scripts/download_models.sh, then ./up.sh. UI access key: ui/.access-key"
