#!/bin/bash
# One-time setup: Python venv for the town services, Hermes v1.0.0 (+ local patch), NPC profiles, UI build.
# Needs: uv, Python 3.14 (Hermes), Node 18+, git.
set -euo pipefail; cd "$(dirname "$0")/.."
python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
mkdir -p hermes data logs
[ -d hermes/hermes-agent ] || git clone --branch v1.0.0 --depth 1 https://github.com/NousResearch/hermes-agent hermes/hermes-agent
(cd hermes/hermes-agent && git apply --check ../../patches/hermes-v1.0.0-compress-workers.patch 2>/dev/null && git apply ../../patches/hermes-v1.0.0-compress-workers.patch || true)
(cd hermes/hermes-agent && UV_PROJECT_ENVIRONMENT=../venv uv sync --frozen --python 3.14)
.venv/bin/python -m town.profiles --jobs 6        # one Hermes profile per NPC + director in hermes/home
(cd ui && npm ci && npm run build)                 # builds into ../web
[ -f ui/.access-key ] || { python3 -c 'import secrets; print(secrets.token_urlsafe(18))' > ui/.access-key; chmod 600 ui/.access-key; }
echo "setup done. UI access key: ui/.access-key"
