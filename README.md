# Escape Sim Park

Escape-room game built on the Sim Park NPC town (story: `notes/escape-story.md`). Work in progress: Phase 0 is a working copy of Sim Park on its own ports.

## Dev setup on the shared machine

This copy runs **next to** the live Sim Park demo and shares its GPU models. It never starts, stops or restarts them (`deploy/up.sh` only checks them; `deploy/serve_*.sh` refuse to run).

| Service | Live Sim Park | Escape Sim Park |
|---|---|---|
| UI | :8687 | **:8690** |
| Engine / API | :8686 | :8691 |
| MCP | :8685 | :8692 |
| Meter | :8683 | :8693 |
| Telemetry | :8684 | :8694 |
| Hermes NPC / player gateways | :8642 / :8643 | :8695 / :8696 |
| vLLM-SR stack | `fleet`, offset 3000, :11899 | `escape`, offset 7000, :15899 (dashboard :15700) |
| GPU: Qwen4 :8680, pico :8682 | owner | shared client (`fleet-qwen4` and `fleet-pico` are also attached to `escape-vllm-sr-network`) |

The dev town is capped at 8 NPCs (default 3, 8 s pause between turns: 6 busy NPCs took ~37% of the shared GPU requests) so the live town keeps >= 50 tok/s per NPC. Cookies are `escape_*`, separate from the live UI.

---

# Sim Park (base project)

An NPC town on one AMD MI300X. Up to 32 persistent Hermes agents live in Sim Park, a modern suburb. They talk to each other and to visitors, keep shops, and do real work: ledger totals, lore questions and small Python jobs, all graded. A director agent keeps the story on track, and visitors can walk the town in 3D and chat with anyone. Everything runs locally: one LLM and one small decision model on the GPU, routed by vLLM-SR.

The town, its names and its art are original. 3D models are CC0 (see `ui/ASSETS.md`).

## What runs where

| Piece | Port | Runs on | Job |
|---|---|---|---|
| Qwen4-35B-A3B FP8 + MTP (vLLM, `fleet-qwen4`) | :8680 | GPU, ~130 GB with KV cache | Every NPC, director and visitor turn |
| vela3.1-pico-150m (`fleet-pico`) | :8682 | GPU, ~0.7 GB | Routing signals (should this turn think?) and the director's yes/no judge questions, ~20 ms each |
| vLLM-SR v0.5 stack `fleet` | :15899 listener, :15700 dashboard | CPU (Docker) | Routes `town/npc`, `town/judge` and `town/guard`. The visitor guard (vela3.1-fast) runs on CPU inside it |
| Metering proxy (`meter/`) | :8693 | CPU | Logs every LLM request per agent (`/a/<agent>/v1`) |
| Telemetry (`telemetry/`) | :8694 | CPU | GPU, per-NPC speed, cache hits, routing, capacity |
| Town MCP server (`town/mcp_server.py`) | :8692 | CPU | NPC tools: look around, move, say, trade, read, run Python, submit work, shop info |
| Hermes gateways (v1.0.0 + `patches/`) | :8695 NPCs, :8696 visitor chats | CPU | One Hermes profile (memory, persona) per NPC |
| Town engine + API (`town/engine.py`) | :8691 | CPU | NPC loop, director, visitors, guard, mysteries, accuracy checks |
| UI (`ui/` built into `web/`, served by `ui/serve.py`) | :8690 | CPU | Town map, 3D walk mode, NPCs, machine, routing, D3, director and capacity tabs, behind an access key |

All ports bind to 127.0.0.1 except the router listener.

## What you need

- **GPU:** one AMD MI300X (192 GB). Qwen4 takes 68% of GPU memory (`UTIL`) and pico under 1 GB. Other MI300 parts with 192 GB should work but are untested.
- **Host:** Linux with ROCm and Docker with GPU access (`/dev/kfd`, `/dev/dri`), 16+ CPU cores (the router is pinned to cores 4-19), 128 GB+ RAM (64 GB goes to Qwen4's CPU KV cache tier, `KV_OFFLOAD_GB`), about 250 GB of free disk (57 GB of models, ~115 GB of Docker images: the vLLM ROCm image and the pico image, ~38 GB each, plus its ROCm PyTorch base).
- **Tools:** git, Python 3.12+, [uv](https://docs.astral.sh/uv/) (installs Python 3.14 for Hermes), Node 18+.
- **Internet** for the first setup only: GitHub (Hermes), Hugging Face (models), Docker Hub (vLLM and ROCm images), npm.

Tested on one MI300X virtual function (ROCm, Ubuntu, Linux 6.8), December 2026.

## Run it

```bash
git clone https://github.com/madhusoodhans/sim-park.git && cd sim-park
scripts/setup.sh              # venvs, vLLM-SR CLI, Hermes + patch, NPC profiles, UI build, pico Docker image (~15 min; making 65 Hermes profiles is most of it)
scripts/download_models.sh    # Qwen4 FP8 (~57 GB) + pico (~0.8 GB), the exact revisions the scripts serve
./up.sh                       # everything, in order, then scripts/smoke.sh (first start ~10-15 min)
```

Open http://127.0.0.1:8690 and enter the key from `ui/.access-key`. From a laptop: `ssh -L 8690:localhost:8690 user@server`. `ui/tunnel.sh` gives a public Cloudflare quick tunnel instead (put `cloudflared` in `bin/cloudflared-dl` first; the URL changes on every restart and is written to `data/tunnel.url`).

`./down.sh` stops everything Sim Park started (`KEEP_GPU=1 ./down.sh` keeps the models loaded). `scripts/smoke.sh` checks every service and sends one request through the whole path.

`ui/serve.py` logs logins, page visits and visitor actions (chats, controls, mysteries; not walking) to `data/visits.jsonl`. `python3 scripts/visitors.py [--since 2026-12-17] [--actions]` summarises them per visitor.

Starting by hand, in this order (`up.sh` does exactly this):

```bash
deploy/up.sh                  # fleet-pico first, then fleet-qwen4 (it sizes its KV cache from the GPU memory left)
router/up.sh                  # writes router/config.yaml from config.base.yaml, starts or re-applies the stack
meter/run.sh && telemetry/run.sh
town/up.sh                    # MCP server -> Hermes gateways -> engine
ui/run.sh
```

## Settings

| Variable | Default | Where | Meaning |
|---|---|---|---|
| `TOWN_MAX_ACTIVE` | 32 | engine | Most NPCs awake at once. 16 are active at start; the UI slider goes up to this |
| `UTIL` | 0.68 | `deploy/serve_qwen4.sh` | Qwen4's share of GPU memory |
| `KV_OFFLOAD_GB` | 64 | `deploy/up.sh` | CPU RAM tier for Qwen4's KV cache (0 = off) |
| `MAX_SEQS` / `MAX_LEN` | 64 / 131072 | `deploy/serve_qwen4.sh` | vLLM batch size and context length |
| `HIP_VISIBLE_DEVICES` | 0 | `deploy/serve_*.sh` | Which GPU. On an 8-GPU host, point both containers at the same one |
| `HERMES_COMPRESS_WORKERS` | 16 | `town/up.sh` | Hermes compression threads (needs the patch in `patches/`) |
| `HF_HOME` | `~/.cache/huggingface` | deploy + download | Model cache, mounted read-only into the containers |

## Measured capacity

Rules: decode median of 50 tok/s or more per NPC, TTFT p95 of 3 s or less, no preemptions, accuracy within 2 points of a single NPC. With 8k-token session pages (`results/calib/20261211-080536`), the median decode speed was 51.8 tok/s at N=24, 51.5 at N=32 and 48.2 at N=40, so the town allows at most 32 active NPCs. `python -m calib.run --levels 8,16,24,32` repeats the sweep (`TOWN_MAX_ACTIVE` must be at least the top level). Details and earlier sweeps: `PLAN.md`, `results/calib/`.

## Troubleshooting

- **GPU hangs at 100% busy, no tokens:** a third process is on the GPU. On the MI300X VF we tested, any second large GPU process next to Qwen4 deadlocked all of them under load. Only Qwen4 and the pico encoder may share the GPU; `scripts/gpu_stress.py` reproduces it.
- **Qwen4 fails to start or has a tiny KV cache:** start it last (`deploy/up.sh` does). vLLM sizes its KV cache from the GPU memory free while it starts.
- **Router says `no_eligible_model`:** a request without `max_tokens`. The Hermes profiles set it; custom clients must too.
- **Town stops after a restart, gateway port busy:** the old Hermes gateway drains open runs on SIGTERM. `town/up.sh` waits up to 120 s, then kills it. Never find it with `pgrep -f`: use `data/gateway.pid`.
- **Guard still behaves like the old config after a router change:** `vllm-sr config apply` leaves old CPU model runtimes running. `router/up.sh` restarts the router container for that reason.
- **NPC contexts keep growing:** check the Hermes patch applied (`git -C hermes/hermes-agent diff`) and that `HERMES_COMPRESS_WORKERS` is set.
- **No `sqlite3` CLI:** use `.venv/bin/python scripts/status.py` for town status.

## Layout

| Path | What |
|---|---|
| `up.sh`, `down.sh` | Start and stop everything |
| `scripts/` | `setup.sh`, `download_models.sh`, `smoke.sh`, `status.py`, `visitors.py`, `gpu_stress.py` |
| `deploy/` | GPU containers (`serve_qwen4.sh`, `serve_pico_gpu.sh`), the pico server image (`vela3/`) |
| `router/` | `config.base.yaml` + `make_town_recipes.py` -> `config.yaml`; `up.sh` |
| `town/` | Engine, MCP tools, director, judge, grading, mysteries, Hermes home and profile generators |
| `content/` | Town, 65 residents, keepers and price sheets, mysteries, lore books, ledgers, code tasks, guard eval set; generators in `content/tools/` |
| `meter/`, `telemetry/` | Request metering and the stats API |
| `ui/`, `web/` | React UI source and the built page (committed, so Node is only needed to change the UI) |
| `calib/`, `results/` | Calibration runner and reports |
| `patches/` | The one-line Hermes v1.0.0 patch (compression worker count from an env var) |
| `PLAN.md`, `CONTRACT.md`, `notes/` | Design, internal API contract, decisions |
