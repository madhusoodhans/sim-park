# Development notes

Developer-facing details for working on Questopia (was Escape Sim Park). For playing and hosting see the [README](../README.md) and [HOSTING.md](HOSTING.md).

This page keeps the original dev README (written when the project was a working copy of Sim Park). It is accurate for the **shared-GPU dev setup**: a copy that runs next to a live Sim Park and shares its model containers. On your own host you start your own models instead (`ESCAPE_I_OWN_THE_GPU=1`, see HOSTING.md); everything else below still applies.

## Quick dev loop

| Task | Command |
|---|---|
| Rebuild the served UI | `cd ui && npm run build` (writes `web/`, which is committed; `ui/serve.py` serves it, so reload the page. There is no Vite dev proxy: the `/w` and `/t` APIs come from `ui/serve.py`) |
| Type-check only | `cd ui && npx tsc --noEmit` |
| Python compile check | `make check` |
| Tests | `make test` (fast ones), `make test ARGS="-m slow"` (10-minute leak test, systemd test; nightly in CI). `ESCAPE_SOAK_SECONDS=75` shortens the leak test |
| Shell scripts and tracked secrets | `make lint` (fails on ShellCheck warnings). Once per clone: `git config core.hooksPath .githooks` refuses commits with keys, databases or router state |
| Change a Python dependency | edit `requirements*.txt`, then `make lock`; `install.sh` and CI install only from the `.lock` files |
| Change a Docker image | edit `deploy/images.lock` (tag and digest) and, for vLLM, `deploy/serve_qwen4.sh` |
| Change the database layout so that older code would be wrong on it | raise the number in `town/schema.py` |
| End-to-end browser test | `.venv/bin/python scripts/ui_flow.py /tmp/shots` (Playwright, see below) |
| Full-win browser test | `.venv/bin/python scripts/win_flow.py` |
| API playthrough with an LLM player | `.venv/bin/python scripts/play_easy.py --runs 1` |
| Guard and routing evals | `.venv/bin/python scripts/guard_eval.py -v`, `scripts/routing_eval.py -v` |
| README GIFs | `.venv/bin/python scripts/record_gifs.py` (needs ffmpeg, Playwright) |
| Release tarball | `make dist` (`scripts/package.sh --build-ui`) |

The browser tests need Playwright, which is not in `requirements.txt` (players and hosts do not need it): `.venv/bin/pip install playwright && .venv/bin/playwright install chromium`. They use software WebGL (SwiftShader), so no GPU is needed on the machine that runs them. They read the owner key from `ui/.access-key` and never print it.

## Layout of the Questopia game on top of Sim Park

- `content/escape.json`: all game copy (title, intro, controls, how to play, tips, day length `loop_seconds` = 300).
- `town/game.py`: the game state machine (title, intro, playing, paused, won), the day clock, keys, leaderboard.
- `town/guard.py`, `town/judge.py`: the visitor guard and the yes/no judge questions that decide whether a key is earned.
- `ui/src/game/`: game UI (onboarding, HUD, notebook, map, menus); `ui/src/walk/`: the three.js island.
- `CONTRACT.md`: the API contract between the UI and the engine. `notes/escape-story.md`: the story bible. `PLAN.md`: design and calibration history.

Environment knobs the game itself reads: `ESCAPE_LOOP_SECONDS` (day length in seconds, default from `content/escape.json`), `ESCAPE_EARN_P` (probability threshold for earning a key, default 0.5), `ESCAPE_TEST_LOOP=1` (tests only: `/api/game/new` accepts a `loop_seconds` from the client, which `scripts/play_easy.py` uses for short days; never set it on a hosted game), `TOWN_MAX_ACTIVE` (engine cap on awake villagers; the code default is 8, a dev cap), `TOWN_ROTATE_TOKENS`, `TOWN_GATEWAY`, `TOWN_VISITOR_GATEWAY`.

---

# Original dev README (Phase 0, kept for reference)

Escape-room game built on the Sim Park NPC town (story: `notes/escape-story.md`). Work in progress: Phase 0 is a working copy of Sim Park on its own ports.

## Dev setup on the shared machine

This copy runs **next to** the live Sim Park demo and shares its GPU models. It never starts, stops or restarts them (`deploy/up.sh` only checks them; `deploy/serve_*.sh` refuse to run).

| Service | Live Sim Park | Questopia |
|---|---|---|
| UI | :8687 | **:8690** |
| Engine / API | :8686 | :8691 |
| MCP | :8685 | :8692 |
| Meter | :8683 | :8693 |
| Telemetry | :8684 | :8694 |
| Hermes NPC / player gateways | :8642 / :8643 | :8695 / :8696 |
| vLLM-SR stack | `fleet`, offset 3000, :11899 | `escape`, offset 7000, :15899 (dashboard :15700) |
| GPU: Qwen4 :8680, pico :8682 | owner | shared client (`fleet-qwen4` and `fleet-pico` are also attached to `escape-vllm-sr-network`) |

The dev town is capped at 8 NPCs (default 3, 8 s pause between turns: 6 busy NPCs took ~37% of the shared GPU requests) to leave room for the live town. Cookies are `escape_*`, separate from the live UI.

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

All ports bind to 127.0.0.1.

## What you need

- **GPU:** one AMD MI300X (192 GB). Qwen4 takes 68% of GPU memory (`UTIL`) and pico under 1 GB. Other MI300 parts with 192 GB should work but are untested.
- **Host:** Linux with ROCm and Docker with GPU access (`/dev/kfd`, `/dev/dri`), 16+ CPU cores (the router is pinned to cores 4-19), 128 GB+ RAM (64 GB goes to Qwen4's CPU KV cache tier, `KV_OFFLOAD_GB`), about 250 GB of free disk (57 GB of models, ~115 GB of Docker images: the vLLM ROCm image and the pico image, ~38 GB each, plus its ROCm PyTorch base).
- **Tools:** git, Python 3.12+, [uv](https://docs.astral.sh/uv/) (installs Python 3.14 for Hermes), Node 18+.
- **Internet** for the first setup only: GitHub (Hermes), Hugging Face (models), Docker Hub (vLLM and ROCm images), npm.

Tested on one MI300X virtual function (ROCm, Ubuntu, Linux 6.8), December 2026.

## Run it

```bash
git clone https://github.com/semantic-router/questopia.git && cd questopia
scripts/setup.sh              # venvs, vLLM-SR CLI, Hermes + patch, NPC profiles, UI build, pico Docker image (~15 min; making 65 Hermes profiles is most of it)
scripts/download_models.sh    # Qwen4 FP8 (~57 GB) + pico (~0.8 GB), the exact revisions the scripts serve
./up.sh                       # everything, in order, then scripts/smoke.sh (first start ~10-15 min)
```

Open http://127.0.0.1:8690 and enter the key from `ui/.access-key`. From a laptop: `ssh -L 8690:localhost:8690 user@server`. `ui/tunnel.sh` gives a public Cloudflare quick tunnel instead (put `cloudflared` in `bin/cloudflared-dl` first; the URL changes on every restart and is written to `data/tunnel.url`).

`./down.sh` stops everything Sim Park started (`KEEP_GPU=1 ./down.sh` keeps the models loaded). `scripts/smoke.sh` checks every service and sends one request through the whole path.

`ui/serve.py` logs logins, page visits and visitor actions (who spoke to which villager, controls; no chat text, not walking) to `data/visits.jsonl`. `python3 scripts/visitors.py [--since 2026-12-17] [--actions]` summarises them per visitor.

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
| `TOWN_MAX_ACTIVE` | 8 | engine | Most NPCs awake at once. 3 are active at start; the slider goes up to this |
| `METER_KEEP_DAYS` | 30 | meter | Days to keep request and decision rows in `data/meter.db` (0 = for ever) |
| `METER_TIMEOUT` | 900 | meter | Seconds until a request counts as timed out |
| `ROUTER_METRICS` | `http://127.0.0.1:16190/metrics` | telemetry | Prometheus address of this game's own router |
| `UTIL` | 0.68 | `deploy/serve_qwen4.sh` | Qwen4's share of GPU memory |
| `KV_OFFLOAD_GB` | 64 | `deploy/up.sh` | CPU RAM tier for Qwen4's KV cache (0 = off) |
| `MAX_SEQS` / `MAX_LEN` | 64 / 131072 | `deploy/serve_qwen4.sh` | vLLM batch size and context length |
| `HIP_VISIBLE_DEVICES` | 0 | `deploy/serve_*.sh` | Which GPU. On an 8-GPU host, point both containers at the same one |
| `HERMES_COMPRESS_WORKERS` | 16 | `town/up.sh` | Hermes compression threads (needs the patch in `patches/`) |
| `HF_HOME` | `~/.cache/huggingface` | deploy + download | Model cache, mounted read-only into the containers |

## Measured capacity

Benchmark of the model server alone, 2026-12-22: 16 simultaneous game-shaped requests met TTFT ≤ 3 s and TPOT ≤ 20 ms; at 32 only 48% of requests did. Definitions, conditions and limits: `docs/METRICS.md`.

How many villagers or players the full game can serve is **not measured** on this version. The sweeps in `results/calib/` ran on an earlier town and routing setup, and every level above the baseline of the last one (`20261211-080536`) failed its own rules. `python -m calib.run --levels 8,16,24,32` runs a new sweep (`TOWN_MAX_ACTIVE` must be at least the top level).

## Troubleshooting

- **GPU hangs at 100% busy, no tokens:** a third process is on the GPU. On the MI300X VF we tested, any second large GPU process next to Qwen4 deadlocked all of them under load. Only Qwen4 and the pico encoder may share the GPU; `scripts/gpu_stress.py` tests for it (never next to a live game).
- **Qwen4 fails to start or has a tiny KV cache:** start it last (`deploy/up.sh` does). vLLM sizes its KV cache from the GPU memory free while it starts.
- **Router says `no_eligible_model`:** a request without `max_tokens`. The Hermes profiles set it; custom clients must too.
- **Town stops after a restart, gateway port busy:** the old Hermes gateway drains open runs on SIGTERM. `scripts/svc.sh` waits up to 120 s, then kills it.
- **Guard still behaves like the old config after a router change:** `vllm-sr config apply` leaves old CPU model runtimes running. `router/up.sh` restarts the router container for that reason.
- **NPC contexts keep growing:** check the Hermes patch applied (`git -C hermes/hermes-agent diff`) and that `HERMES_COMPRESS_WORKERS` is set.
- **No `sqlite3` CLI:** use `.venv/bin/python scripts/status.py` for town status.

## Layout

| Path | What |
|---|---|
| `up.sh`, `down.sh` | Start and stop everything |
| `scripts/` | `svc.sh` (start, stop, status), `systemd.sh`, `health.py`, `backup.py`, `restore.py`, `delete_player.py`, `setup.sh`, `download_models.sh`, `smoke.sh`, `status.py`, `visitors.py`, `gpu_stress.py` |
| `deploy/` | GPU containers (`serve_qwen4.sh`, `serve_pico_gpu.sh`), the pico server image (`vela3/`) |
| `router/` | `config.base.yaml` + `make_town_recipes.py` -> `config.yaml`; `up.sh` |
| `town/` | Engine, MCP tools, director, judge, grading, mysteries, Hermes home and profile generators |
| `content/` | Town, 65 residents, keepers and price sheets, mysteries, lore books, ledgers, code tasks, guard eval set; generators in `content/tools/` |
| `meter/`, `telemetry/` | Request metering and the stats API |
| `ui/`, `web/` | React UI source and the built page (committed, so Node is only needed to change the UI) |
| `calib/`, `results/` | Calibration runner and reports |
| `patches/` | The one-line Hermes v1.0.0 patch (compression worker count from an env var) |
| `PLAN.md`, `CONTRACT.md`, `notes/` | Design, internal API contract, decisions |
