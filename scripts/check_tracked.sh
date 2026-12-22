#!/bin/bash
# Refuse runtime state and secrets in git.
#   scripts/check_tracked.sh             all tracked files (CI)
#   scripts/check_tracked.sh --staged    what is about to be committed (.githooks/pre-commit; turn on once: git config core.hooksPath .githooks)
set -uo pipefail; cd "$(dirname "$0")/.." || exit 1
if [ "${1:-}" = --staged ]; then list=$(git diff --cached --name-only --diff-filter=ACR); else list=$(git ls-files); fi
bad=$(grep -E '(^|/)(\.sr-bench|\.vllm-sr|storage-secrets|management-credential|hermes/home[^/]*|node_modules|\.venv[^/]*)/|^(data|logs|hermes)/|(^|/)(service-token|\.access-key|\.town-key|auth\.json|\.env|\.bb_token|visits\.jsonl|state\.db)$|\.(pem|key|p12|sqlite3?|db)(-shm|-wal|-journal)?$' <<< "$list")
[ -z "$bad" ] && exit 0
echo "These files hold secrets, visitor data or runtime state and must not be in git (git rm --cached FILE, and add them to .gitignore):"
echo "$bad"; exit 1
