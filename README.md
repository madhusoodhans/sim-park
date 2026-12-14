# Sim Park

An NPC town on one AMD MI300X. Persistent Hermes agents live in Sim Park, a modern suburb: they talk to each other and to visitors, keep shops, do real work (ledgers, lore questions, small Python jobs) and a director agent keeps the story on track. Everything runs locally through vLLM-SR.

The town, its names and its art are original. 3D models are CC0 (see `ui/ASSETS.md`).

## What runs where

| Piece | Port | Notes |
|---|---|---|
| Qwen4-35B-A3B FP8 + MTP (vLLM nightly, `fleet-qwen4`) | :8680 | All NPC, director and visitor turns. Prefix caching, optional CPU KV offload |
| vela3.1-pico-150m on GPU (`fleet-pico`) | :8682 | D3 routing signals and the `town/judge` questions (~20 ms) |
| vLLM-SR v0.5 stack `fleet` (offset 3000) | :11899 listener, :11700 dashboard | Routes `town/npc`, `town/judge`, `town/guard`. Vela guard (vela3.1-fast) runs on CPU inside the router |
| Metering proxy (`meter/`) | :8683 | `/a/<agent>/v1` per-agent request log |
| Telemetry (`telemetry/`) | :8684 | GPU, per-NPC speed, cache, routing, capacity |
| Town MCP server (`town/mcp_server.py`) | :8685 | NPC tools: look, move, say, trade, read, run_python, submit_work, shop_info |
| Town engine + API (`town/engine.py`) | :8686 | NPC loop, director, visitors, guard, mysteries, accuracy checks |
| Hermes gateways | :8642 NPCs, :8643 visitor chats | Hermes v1.0.0 with `patches/` applied |
| UI (`ui/` -> `web/`, `ui/serve.py`) | :8687 | Town map, 3D walk mode, NPCs, machine, routing, D3, director, capacity tabs. Behind an access key |

Only Qwen4 and the pico encoder may share the GPU: any other GPU process deadlocked the MI300X VF under load (see `PLAN.md`).

## Setup

Needs Docker with ROCm, `uv`, Python 3.14 (for Hermes), Node 18+, and a `vllm-sr` 0.5.0 CLI.

1. Models in the Hugging Face cache: `Qwen/Qwen4-35B-A3B-FP8` and `vllm-sr/vela3.1-pico-150m` (snapshot hashes are pinned in `deploy/serve_*.sh`).
2. Pico image: `docker build -t fc-vela3 deploy/vela3 && docker build -t fleet-vela3 -f deploy/vela3/Dockerfile.fleet deploy/vela3`.
3. `scripts/setup.sh`: Python venv, Hermes v1.0.0 + patch, NPC profiles, UI build, access key.

## Start

```bash
deploy/up.sh                 # pico, then Qwen4 (order matters: the KV cache takes what is left)
router/up.sh                 # vLLM-SR stack "fleet"
meter/run.sh && telemetry/run.sh
town/up.sh                   # MCP -> Hermes gateways -> engine
ui/run.sh                    # http://127.0.0.1:8687 ; key in ui/.access-key
ui/tunnel.sh                 # optional public Cloudflare quick tunnel (needs cloudflared in bin/)
```

Stop the town with `town/stop.sh`. Town size: 16 active NPCs by default, 32 at most (`TOWN_MAX_ACTIVE`).

## Layout

- `content/`: town, NPCs, keepers and price sheets, mysteries, lore books, ledgers, code tasks, guard eval set, and the generators in `content/tools/`.
- `town/`: engine, MCP tools, director, judge, grading, Hermes profile generator.
- `router/`: `config.base.yaml` + `make_town_recipes.py` -> `config.yaml`.
- `calib/`: calibration sweep (`python -m calib.run --levels 8,16,24,32`); reports in `results/calib/`.
- `scripts/`: `status.py` (town status without sqlite3), `gpu_stress.py` (GPU deadlock reproducer).
- `PLAN.md`, `CONTRACT.md`, `notes/`: design, API contract, decisions.
