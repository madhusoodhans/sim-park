#!/bin/bash
# Make sure the Docker images in deploy/images.lock are here with the exact digest.  scripts/pull_images.sh [--check] [GROUP ...]
# Groups: model router sandbox (default: all). An image that is here under the same tag with another digest is reported and never replaced
# (other projects on this host may use that tag). --check pulls nothing. Exit 1 if something is missing (--check) or differs.
set -uo pipefail; cd "$(dirname "$0")/.." || exit 1
CHECK=0; [ "${1:-}" = --check ] && { CHECK=1; shift; }
want=" ${*:-model router sandbox} "; rc=0
while read -r tag digest group; do
  case "$tag" in ''|\#*) continue ;; esac
  case "$want" in *" $group "*) ;; *) continue ;; esac
  have=$(docker image inspect "$tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' 2>/dev/null)
  if grep -qF "@$digest" <<< "$have"; then echo "ok   $tag"
  elif docker image inspect "$tag" >/dev/null 2>&1; then echo "DIFF $tag is here with another digest than deploy/images.lock"; rc=1
  elif [ $CHECK = 1 ]; then echo "todo $tag"; rc=1
  elif docker pull -q "${tag%:*}@$digest" >/dev/null && docker tag "${tag%:*}@$digest" "$tag"; then echo "ok   $tag pulled"
  else echo "FAIL $tag"; rc=1; fi
done < deploy/images.lock
exit $rc
