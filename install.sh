#!/usr/bin/env bash
# Questopia installer for a fresh Ubuntu 22.04 / 24.04 host with ROCm, Docker and one AMD MI300X.
# Idempotent: every step skips what is already done, so it is safe to re-run.
#
#   ./install.sh --check        report only (strictly read-only): prerequisites + what is already installed
#   ./install.sh                install everything except models and Docker images
#   ./install.sh --images       also build the pico image and pull the vLLM ROCm image (~80 GB of Docker layers)
#   ./install.sh --models       also download the models into $MODELS_DIR (~58 GB)
#   ./install.sh --images --models     the full standalone install
#   ./install.sh --help
#
# Environment:
#   MODELS_DIR   where the models go (default: $HF_HOME or ~/.cache/huggingface). The deploy scripts mount it read-only
#                into the GPU containers, so run them with the same HF_HOME=$MODELS_DIR.
#   SKIP_DOCKER=1   skip the Docker/ROCm checks and image steps (UI + town only, e.g. to develop against remote models)
#   PYTHON       the Python for the venvs (default python3; 3.11 or newer)
#   HERMES_TOOLS=1  give the villagers their tools (look around, trade, read books, ...): installs Hermes with its `mcp` extra. Default 0: the
#                game was tuned and measured without tools; with them villagers act more and use more GPU time. Give it on every run of
#                install.sh (a run without it removes the extra again), then restart the town: RESTART_GATEWAY=1 town/up.sh
#   HF_TOKEN     optional, only if Hugging Face rate-limits you (all repos are public)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
ROOT=$PWD

CHECK=0; MODELS=0; IMAGES=0
for a in "$@"; do
  case "$a" in
    --check) CHECK=1 ;;
    --models) MODELS=1 ;;
    --images) IMAGES=1 ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $a (try --help)" >&2; exit 2 ;;
  esac
done

MODELS_DIR="${MODELS_DIR:-${HF_HOME:-$HOME/.cache/huggingface}}"
SKIP_DOCKER="${SKIP_DOCKER:-0}"
PYTHON="${PYTHON:-python3}"
HERMES_EXTRA=(); [ "${HERMES_TOOLS:-0}" = 1 ] && HERMES_EXTRA=(--extra mcp)
# pinned revisions: identical to deploy/serve_*.sh and scripts/download_models.sh
QWEN_REPO=Qwen/Qwen4-35B-A3B-FP8;      QWEN_REV=aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c
PICO_REPO=vllm-sr/vela3.1-pico-150m;   PICO_REV=8d64b784777d2cf7d5527a0edab769bc323c84c1
HERMES_TAG=v1.0.0
MIN_DISK_GB=200     # ~58 models + ~81 Docker images + ~7 router models + venvs/Hermes/UI, with headroom for layer extraction

FAILS=0; WARNS=0
ok()   { printf '  ok    %s\n' "$*"; }
warn() { printf '  WARN  %s\n' "$*"; WARNS=$((WARNS+1)); }
bad()  { printf '  FAIL  %s\n        fix: %s\n' "$1" "$2"; FAILS=$((FAILS+1)); }
have() { command -v "$1" >/dev/null 2>&1; }
step() { printf '\n== %s\n' "$*"; }
ver_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -1)" = "$2" ]; }   # ver_ge have want
free_gb() { local d=$1; while [ ! -d "$d" ]; do d=$(dirname "$d"); done; df -Pk "$d" | awk 'NR==2{printf "%d", $4/1024/1024}'; }

[ "$CHECK" = 1 ] && echo "Questopia install check (read-only: nothing is created or changed)"

# ---------------------------------------------------------------- prerequisites
step "Prerequisites"
if [ -r /etc/os-release ]; then
  . /etc/os-release
  case "${ID:-}:${VERSION_ID:-}" in
    ubuntu:22.04|ubuntu:24.04) ok "OS ${PRETTY_NAME}" ;;
    *) warn "OS ${PRETTY_NAME:-unknown}: only Ubuntu 22.04 / 24.04 are tested" ;;
  esac
fi
if have git; then ok "git $(git --version | awk '{print $3}')"; else bad "git missing" "sudo apt-get install -y git"; fi
if have "$PYTHON"; then
  PYV=$("$PYTHON" -c 'import sys; print("%d.%d" % sys.version_info[:2])')
  if ver_ge "$PYV" 3.11; then ok "python3 $PYV (3.12 and 3.14 tested; the locked packages need 3.11+)"; else bad "python3 $PYV is too old" "sudo apt-get install -y python3.12 python3.12-venv (or use Ubuntu 24.04), then run PYTHON=python3.12 ./install.sh"; fi
  "$PYTHON" -c 'import venv, ensurepip' 2>/dev/null || bad "python3-venv missing" "sudo apt-get install -y python3-venv"
else bad "python3 missing" "sudo apt-get install -y python3 python3-venv python3-pip"; fi
if have node && have npm; then
  NV=$(node -p 'process.versions.node')
  if ver_ge "$NV" 18; then ok "node $NV (the UI builds on 18+; 20 LTS recommended)"; else bad "node $NV is too old" "install Node 20 LTS: https://nodejs.org or 'curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs'"; fi
else bad "node/npm missing" "install Node 20 LTS: curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs"; fi
have curl && ok "curl" || bad "curl missing" "sudo apt-get install -y curl"

if [ "$SKIP_DOCKER" != 1 ]; then
  if have docker; then
    if docker info >/dev/null 2>&1; then ok "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null)"
    else bad "docker is installed but the daemon is not reachable for this user" "sudo systemctl start docker; sudo usermod -aG docker \$USER (then log in again)"; fi
  else bad "docker missing" "install Docker Engine: https://docs.docker.com/engine/install/ubuntu/"; fi
  if have amd-smi || have rocm-smi; then
    ok "ROCm tools ($(have amd-smi && echo amd-smi || echo rocm-smi))"
  else bad "ROCm not found (no amd-smi / rocm-smi)" "install ROCm for your MI300X: https://rocm.docs.amd.com/projects/install-on-linux/en/latest/"; fi
  if [ -e /dev/kfd ] && [ -d /dev/dri ]; then
    if [ -r /dev/kfd ] && [ -w /dev/kfd ]; then ok "/dev/kfd and /dev/dri present and accessible"
    else warn "/dev/kfd is not accessible to $USER (fine for Docker, needed for host rocm tools: sudo usermod -aG render,video \$USER)"; fi
  else bad "/dev/kfd or /dev/dri missing (no AMD GPU driver)" "install the amdgpu driver that ships with ROCm and reboot"; fi
fi

NEED=$MIN_DISK_GB; [ "$MODELS" = 0 ] && [ "$IMAGES" = 0 ] && NEED=10
G=$(free_gb "$ROOT")
if [ "$G" -ge "$NEED" ]; then ok "disk: ${G} GB free in $ROOT (need ~${NEED} GB for this run)"; else warn "disk: only ${G} GB free in $ROOT, ~${NEED} GB recommended for this run"; fi
if [ "$MODELS" = 1 ]; then
  G=$(free_gb "$MODELS_DIR"); [ "$G" -ge 70 ] && ok "disk: ${G} GB free for MODELS_DIR=$MODELS_DIR (models need ~58 GB)" || bad "only ${G} GB free for MODELS_DIR=$MODELS_DIR (models need ~58 GB)" "set MODELS_DIR to a bigger disk"
fi
RAM=$(awk '/MemTotal/{printf "%d", $2/1024/1024}' /proc/meminfo)
[ "$RAM" -ge 100 ] && ok "RAM ${RAM} GB" || warn "RAM ${RAM} GB: 128 GB+ is recommended (Qwen4 keeps 64 GB of KV cache in CPU RAM; set KV_OFFLOAD_GB=0 to turn that off)"
CORES=$(nproc); [ "$CORES" -ge 20 ] && ok "$CORES CPU cores" || warn "$CORES CPU cores: router/up.sh pins the router to cores 4-19; here it gets 4-$((CORES - 1)); ROUTER_CPUS changes that"

if [ "$FAILS" -gt 0 ]; then
  echo; echo "$FAILS prerequisite(s) failed. Fix them (see the 'fix:' lines) and run ./install.sh again."
  [ "$CHECK" = 1 ] || exit 1
fi

# ---------------------------------------------------------------- state / install
state() { # label, path
  if [ -e "$2" ]; then ok "$1 ($2)"; else printf '  todo  %s (%s missing)\n' "$1" "$2"; fi
}

step "Python environments"
if [ "$CHECK" = 1 ]; then
  state "main venv" .venv/bin/python; state "vLLM-SR CLI venv" .venv-sr/bin/vllm-sr
else
  [ -d .venv ] || "$PYTHON" -m venv .venv
  .venv/bin/pip install -q --upgrade pip
  .venv/bin/pip install -q --require-hashes -r requirements.lock      # exact versions of the live game; `make lock` updates them
  ok "main venv: requirements.lock installed"
  [ -d .venv-sr ] || "$PYTHON" -m venv .venv-sr          # the vLLM-SR CLI keeps its own venv (its pins clash with ours)
  .venv-sr/bin/pip install -q --upgrade pip
  .venv-sr/bin/pip install -q --require-hashes -r requirements-sr.lock
  ok "vLLM-SR CLI 0.5.0 in .venv-sr"
fi

step "Hermes agent $HERMES_TAG (NPC brains)"
PATCH=$ROOT/patches/hermes-v1.0.0-compress-workers.patch
if [ "$CHECK" = 1 ]; then
  state "Hermes checkout" hermes/hermes-agent/.git; state "Hermes venv" hermes/venv/bin/hermes; state "NPC profiles" hermes/home
else
  mkdir -p hermes data logs; chmod 700 data logs
  [ -d hermes/hermes-agent ] || git clone -q --branch "$HERMES_TAG" --depth 1 https://github.com/NousResearch/hermes-agent hermes/hermes-agent
  (cd hermes/hermes-agent && { git apply --reverse --check "$PATCH" 2>/dev/null || git apply "$PATCH"; })
  ok "Hermes checked out and patched (compression worker count from HERMES_COMPRESS_WORKERS)"
  UV=uv; have uv || { .venv/bin/pip install -q uv; UV=$ROOT/.venv/bin/uv; }
  (cd hermes/hermes-agent && UV_PROJECT_ENVIRONMENT=../venv "$UV" sync --frozen --python 3.14 -q "${HERMES_EXTRA[@]}")   # uv fetches Python 3.14 itself
  ok "Hermes venv built (Python 3.14 via uv), villager tools: $([ "${HERMES_TOOLS:-0}" = 1 ] && echo on || echo "off (HERMES_TOOLS=1 turns them on)")"
  .venv/bin/python -m town.hermes_home
  .venv/bin/python -m town.profiles --jobs 6 | tail -1     # one Hermes profile per resident (~10 min the first time)
  ok "Hermes home and NPC profiles"
fi

step "UI (React + three.js -> web/)"
if [ "$CHECK" = 1 ]; then
  state "node_modules" ui/node_modules; state "built UI" web/index.html
else
  (cd ui && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)
  ok "UI built into web/"
fi

step "Owner access key"
if [ -f ui/.access-key ]; then ok "ui/.access-key exists (not shown; it is the owner key, keep it private)"
elif [ "$CHECK" = 1 ]; then echo "  todo  ui/.access-key will be generated"
else
  ( umask 077; python3 -c 'import secrets; print(secrets.token_urlsafe(18))' > ui/.access-key )
  ok "generated ui/.access-key (mode 600). Read it with: cat ui/.access-key   (it is never printed here)"
fi

if [ "$SKIP_DOCKER" != 1 ]; then
  step "Docker images"
  if [ "$IMAGES" = 1 ] || [ "$CHECK" = 1 ]; then
    if [ "$CHECK" = 1 ]; then scripts/pull_images.sh --check | sed 's/^/  /' || true
    else scripts/pull_images.sh || bad "some images differ from deploy/images.lock or could not be pulled (see above)" "docker pull them again, or keep yours knowingly"; fi
    if docker image inspect fleet-vela3:latest >/dev/null 2>&1; then ok "image fleet-vela3:latest present"
    elif [ "$CHECK" = 1 ]; then echo "  todo  image fleet-vela3:latest (build with ./install.sh --images)"
    else
      docker image inspect fc-vela3 >/dev/null 2>&1 || docker build -q -t fc-vela3 deploy/vela3
      docker build -q -t fleet-vela3 -f deploy/vela3/Dockerfile.fleet deploy/vela3 >/dev/null; ok "built fleet-vela3"
    fi
  else
    echo "  skipped (add --images to build the pico image and pull the vLLM image; the router pulls its own images on first start)"
  fi
fi

step "Models (Hugging Face -> $MODELS_DIR)"
snap() { [ -d "$MODELS_DIR/hub/models--${1//\//--}/snapshots/$2" ]; }
if [ "$CHECK" = 1 ]; then
  snap "$QWEN_REPO" "$QWEN_REV" && ok "$QWEN_REPO present" || echo "  todo  $QWEN_REPO (~57 GB): ./install.sh --models"
  snap "$PICO_REPO" "$PICO_REV" && ok "$PICO_REPO present" || echo "  todo  $PICO_REPO (~0.8 GB): ./install.sh --models"
  [ -d router/models/model-runtime ] && ok "router guard model cache present" || echo "  note  the CPU guard model (vllm-sr/vela3.1-fast) downloads by itself on the first router start"
elif [ "$MODELS" = 1 ]; then
  mkdir -p "$MODELS_DIR"
  HF=$ROOT/.venv/bin/hf
  for pair in "$QWEN_REPO $QWEN_REV" "$PICO_REPO $PICO_REV"; do
    set -- $pair
    if snap "$1" "$2"; then ok "$1 already downloaded"; else echo "  downloading $1@${2:0:8} ..."; HF_HOME="$MODELS_DIR" "$HF" download "$1" --revision "$2" >/dev/null; ok "$1 downloaded"; fi
  done
else
  echo "  skipped (add --models, or run scripts/download_models.sh). The router fetches the CPU guard model itself on first start."
fi

step "Result"
if [ "$CHECK" = 1 ]; then echo "check finished ($FAILS failure(s), $WARNS warning(s)). Nothing was changed."; [ "$FAILS" -eq 0 ]; exit; fi
cat <<MSG
Install finished ($WARNS warning(s)).
Next:
  export HF_HOME="$MODELS_DIR"        # same models dir for the containers
  export ESCAPE_I_OWN_THE_GPU=1       # standalone host: start our own Qwen4 + pico (leave unset to share existing ones)
  ./up.sh                             # first start 10-15 min
Then open http://127.0.0.1:8690 and enter the key from ui/.access-key (docs/HOSTING.md has the details).
MSG
