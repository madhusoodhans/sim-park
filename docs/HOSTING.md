# Hosting Escape Sim Park

Everything runs on one AMD MI300X server. Players only open a web page. See [REQUIREMENTS.md](REQUIREMENTS.md) for the hardware and [TROUBLESHOOTING.md](TROUBLESHOOTING.md) if something fails.

## 1. Two modes for the GPU models

| | Standalone (your own host) | Shared (the dev setup) |
|---|---|---|
| Who starts Qwen4 and the pico model | `./up.sh` does, from `deploy/serve_*.sh` | someone else; the containers `fleet-qwen4` (:8680) and `fleet-pico` (:8682) already run |
| What `deploy/up.sh` does | starts `fleet-pico`, then `fleet-qwen4`, waits until both answer | only checks that both answer |
| Switch | `export ESCAPE_I_OWN_THE_GPU=1` | nothing (this is the **default**, so existing setups behave as before) |
| `./down.sh` | removes both model containers (`KEEP_GPU=1` keeps them) | never touches them |

Shared mode exists because the development copy runs next to a live demo on the same GPU. The router finds the models by container name (`fleet-qwen4:8000`, `fleet-pico:8000`, set in `router/config.base.yaml`) on Docker networks; `router/up.sh` attaches both containers to the router's network. To use models you run yourself, name your containers `fleet-qwen4` and `fleet-pico` (listening on 8000 inside), publish them on 127.0.0.1:8680 and :8682, and leave `ESCAPE_I_OWN_THE_GPU` unset. Only Qwen4 and the pico encoder may share the GPU: any other large GPU process deadlocked the MI300X we tested.

## 2. Standalone install, step by step

```bash
# 1. get the code
git clone https://github.com/madhusoodhans/sim-park.git escape-sim-park
cd escape-sim-park && git checkout escape-v1

# 2. check the host (read-only), then install
./install.sh --check
export MODELS_DIR=/data/models          # optional; default ~/.cache/huggingface
./install.sh --images --models          # venvs, Hermes, NPC profiles, UI build, owner key, Docker images, model download

# 3. start everything (first start 10-15 minutes: Qwen4 loads and captures graphs)
export HF_HOME="$MODELS_DIR"            # the containers mount this read-only
export ESCAPE_I_OWN_THE_GPU=1           # start our own Qwen4 + pico
export TOWN_MAX_ACTIVE=32               # most villagers awake at once (the code default is a dev cap of 8)
./up.sh
```

What `install.sh` does (re-run it any time; every step skips finished work, and `--check` changes nothing):

1. checks git, Python 3.10+, Node 18+, curl, Docker (daemon reachable), ROCm tools, `/dev/kfd`, free disk, RAM and cores, with a fix for each failure;
2. `.venv` with `requirements.txt`, and `.venv-sr` with the `vllm-sr==0.5.0` CLI;
3. Hermes Agent v1.0.0 cloned into `hermes/hermes-agent`, patched with `patches/hermes-v1.0.0-compress-workers.patch`, its own venv built with `uv` (Python 3.14), then the Hermes home and one profile per resident (about 10 minutes);
4. `npm ci` and `npm run build` in `ui/` (writes `web/`);
5. the owner access key `ui/.access-key` (random, mode 600, never printed);
6. with `--images`: builds `fleet-vela3` (the pico server image, from `deploy/vela3/`) and pulls `vllm/vllm-openai-rocm:nightly-c0e35334b8c4c904f45bd41eea3035a6634377d4` (about 81 GB of layers in total);
7. with `--models`: downloads, pinned to the exact revisions the deploy scripts serve:
   - `Qwen/Qwen4-35B-A3B-FP8` @ `aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c` (57 GB)
   - `vllm-sr/vela3.1-pico-150m` @ `8d64b784777d2cf7d5527a0edab769bc323c84c1` (0.8 GB)

   The CPU guard model `vllm-sr/vela3.1-fast` is fetched by the router into `router/models` on its first start (about 7 GB cache). The router also pulls its own images (`vllm-sr`, dashboard, Grafana, Prometheus, Jaeger, Redis) then.

`./up.sh` runs, in order: `deploy/up.sh` (models) -> `router/up.sh` (vLLM-SR stack `escape`, listener :15899, dashboard :15700) -> `meter/run.sh` -> `telemetry/run.sh` -> `town/up.sh` (MCP server, Hermes gateways, engine) -> `ui/run.sh` -> `scripts/smoke.sh`. Run the steps by hand if you want to see each one.

## 3. Open the game and access keys

Open `http://127.0.0.1:8690` on the server, or from your laptop `ssh -L 8690:localhost:8690 user@server` and open `http://localhost:8690`. The page asks for a name, an optional email address and an **access key**.

- **Owner key:** `ui/.access-key` (read it with `cat ui/.access-key`; it never appears in logs or in `install.sh` output). It always works. Do not commit or share it.
- **Extra keys:** add strings to the `keys` list in `content/access.json`, for example `{"keys": ["maple-otter-41", "friend-key-2"], "ttl_hours": 48}`. The file is re-read on every login attempt, so you can add or remove keys while the game runs. `ttl_hours` is stored but **not enforced yet**: a key works until you delete it from the file. Give each group of players their own key so you can revoke it.
- Login attempts are limited to 10 wrong keys per address per 10 minutes. `ui/serve.py` logs logins and visits to `data/visits.jsonl` (`python3 scripts/visitors.py --since 2026-12-17` summarises them).

## 4. Share it publicly (Cloudflare quick tunnel)

```bash
mkdir -p bin/cloudflared-dl
# put the cloudflared binary at bin/cloudflared-dl/cloudflared (download for linux-amd64 from https://github.com/cloudflare/cloudflared/releases), then:
chmod +x bin/cloudflared-dl/cloudflared
ui/tunnel.sh        # prints https://<random>.trycloudflare.com, also saved to data/tunnel.url
```

Players need that URL and a key. The URL changes every time the tunnel restarts, and the tunnel is stopped by `./down.sh`. Only the login-protected UI port (8690) is exposed. For a fixed address use a named Cloudflare tunnel or your own reverse proxy in front of 127.0.0.1:8690 (keep response streaming on: chat replies are server-sent events).

## 5. Stopping

```bash
./down.sh                 # stops UI, meter, telemetry, town (MCP + gateways + engine), tunnel and the router stack; standalone: also removes fleet-qwen4 and fleet-pico
KEEP_GPU=1 ./down.sh      # standalone: leave the two model containers loaded, so the next ./up.sh is fast
```

Game data (players, saves, leaderboard) lives in `data/` and survives restarts. Hermes gateways drain open runs when stopped, so `down.sh` can wait up to two minutes.

## 6. Configuration

| Setting | Default | Where | Effect |
|---|---|---|---|
| `TOWN_MAX_ACTIVE` | 8 in code (dev cap); the measured limit is 32 | environment of `./up.sh` / `town/up.sh` | Most villagers awake at once; also the top of the in-game "Villagers out and about" slider |
| Villagers awake at start | 3 | `DEFAULTS["n_active"]` in `town/world.py`; players change it in Settings | Fewer means faster replies. The count is shared by everyone on the server |
| `ESCAPE_LOOP_SECONDS` | 300 (from `content/escape.json` `loop_seconds`) | environment | Length of one island day (06:00-18:00) in real seconds |
| `ESCAPE_EARN_P` | 0.5 | environment | Probability the judge must reach to hand over a key |
| `UTIL` | 0.68 | `deploy/serve_qwen4.sh` | Qwen4's share of GPU memory |
| `KV_OFFLOAD_GB` | 64 (standalone `deploy/up.sh`) | environment | CPU RAM tier for Qwen4's KV cache; `0` = off (needs less RAM) |
| `MAX_SEQS`, `MAX_LEN` | 64, 131072 | `deploy/serve_qwen4.sh` | vLLM batch size and context length |
| `HIP_VISIBLE_DEVICES` | 0 | `deploy/serve_*.sh` | Which GPU. On an 8-GPU host point both containers at the same one |
| `HF_HOME` | `~/.cache/huggingface` | deploy scripts and downloads | Model cache, mounted read-only into the containers |
| `HERMES_COMPRESS_WORKERS` | 16 | `town/up.sh` | Hermes compression threads (needs the patch in `patches/`) |

Content you can edit (restart the town after changes): `content/escape.json` (all game text, day length), `content/npcs.json` (residents), `content/town.json` (places), `content/access.json` (keys), `content/guard_eval.json` (guard test set). Many of these are generated by seeded scripts in `content/tools/`; see `content/README.md` before editing generated files by hand.

Sharing a measured GPU: with 32 villagers awake the decode speed per villager was at or above 50 tokens per second on one MI300X (details in `PLAN.md` and `results/calib/`). Each extra player adds chat load, so start with the default 3 awake and raise the slider while watching the Capacity tab ("Behind the scenes" in the pause menu).

## 7. Running on a shared GPU

If the GPU already serves Qwen4 and the pico model for another demo (as on the development machine), do **not** set `ESCAPE_I_OWN_THE_GPU`. Then `./up.sh` only checks the models, `./down.sh` never touches them, and `deploy/serve_*.sh` refuse to run. Keep `TOWN_MAX_ACTIVE` low (the dev default is 8, 3 awake, 8 s between turns): in our tests six busy villagers used about 37% of the shared Qwen4 requests. This copy also uses its own ports (UI :8690, API :8691, router stack `escape` on :15899) so that it can run next to another copy that has its own.

## 8. Ports

| Port | Service | Binding |
|---|---|---|
| 8690 | Web UI + login (`ui/serve.py`) | 127.0.0.1 (the only one players or a tunnel use) |
| 8691 | Town engine and game API | 127.0.0.1 |
| 8692 | Town MCP server (villager tools) | 127.0.0.1 |
| 8693 | Metering proxy (`meter/`) | 127.0.0.1 |
| 8694 | Telemetry API (`telemetry/`) | 127.0.0.1 |
| 8695 / 8696 | Hermes gateways: villagers / player chats | 127.0.0.1 |
| 8680 | Qwen4-35B-A3B FP8 (vLLM, GPU) | 127.0.0.1 |
| 8682 | vela3.1-pico-150m (GPU) | 127.0.0.1 |
| 15899 | vLLM-SR router listener (stack `escape`) | all interfaces |
| 15700 | vLLM-SR dashboard | see `vllm-sr` (published by the CLI) |

Firewall 15899 and 15700 if the host is on a public network.

## 9. Testing a deployment

```bash
./scripts/smoke.sh                         # every service answers + one NPC request end to end
.venv/bin/python scripts/guard_eval.py -v  # visitor guard on content/guard_eval.json (catch >= 85%, false blocks <= 3%)
.venv/bin/python scripts/play_easy.py      # an LLM test player plays Easy through the API until it wins
.venv/bin/pip install playwright && .venv/bin/playwright install chromium
.venv/bin/python scripts/ui_flow.py /tmp/shots   # browser walk-through: onboarding, menus, notebook, map, inspect, chat
.venv/bin/python scripts/win_flow.py             # browser run through the boat finale
```

The browser tests start a fresh player each time and read the owner key from `ui/.access-key` without printing it. `scripts/record_gifs.py` makes the README GIFs the same way (needs ffmpeg).

## 10. Packaging a release

`make dist` writes `dist/escape-sim-park-<version>.tar.gz` from the committed tree plus a freshly built UI: no keys, `data/`, `logs/`, venvs, models, `hermes/` or `node_modules`.
