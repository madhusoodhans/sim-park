#!/usr/bin/env bash
# Build a clean release tarball: dist/escape-sim-park-<version>.tar.gz
#   scripts/package.sh [--build-ui]       (or: make dist)
# Contents = the committed tree (git archive HEAD), so nothing untracked can leak in: no keys (ui/.access-key), no data/, logs/,
# .venv*, models, hermes/, router/models or node_modules. With --build-ui the UI is rebuilt first and the fresh web/ replaces the committed one.
# The script also refuses to run if the committed tree contains anything that looks like a key or runtime state.
set -euo pipefail
cd "$(dirname "$0")/.."
BUILD=0; [ "${1:-}" = "--build-ui" ] && BUILD=1
VER=$(git describe --tags --always --dirty 2>/dev/null || git rev-parse --short HEAD)
NAME=escape-sim-park-$VER
bad=$(git ls-files | grep -E '(^|/)(\.access-key|\.env|data/|logs/|\.venv|node_modules/)|\.(pem|key)$' || true)
[ -z "$bad" ] || { echo "refusing: tracked files that must not ship:"; echo "$bad"; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || echo "note: uncommitted changes are NOT in the tarball (it is built from HEAD)"
mkdir -p dist; rm -f "dist/$NAME.tar.gz"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
git archive --format=tar --prefix="$NAME/" HEAD | tar -x -C "$T"
if [ "$BUILD" = 1 ]; then
  (cd ui && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)
  rm -rf "$T/$NAME/web"; cp -R web "$T/$NAME/web"
fi
[ -f "$T/$NAME/web/index.html" ] || { echo "web/index.html missing: run with --build-ui"; exit 1; }
tar -C "$T" -czf "dist/$NAME.tar.gz" "$NAME"
echo "dist/$NAME.tar.gz  ($(du -h "dist/$NAME.tar.gz" | cut -f1))"
