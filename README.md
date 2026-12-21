# Escape Sim Park v0.9.1

[![Platform: AMD MI300X / ROCm](https://img.shields.io/badge/platform-AMD%20MI300X%20%2F%20ROCm-ED1C24?logo=amd&logoColor=white)](docs/REQUIREMENTS.md)
[![vLLM](https://img.shields.io/badge/serving-vLLM-30A2FF)](docs/HOSTING.md)
[![vLLM Semantic Router](https://img.shields.io/badge/router-vLLM--SR%200.5-30A2FF)](router/README.md)
[![React 19](https://img.shields.io/badge/UI-React%2019-61DAFB?logo=react&logoColor=black)](ui/)
[![three.js](https://img.shields.io/badge/3D-three.js-000000?logo=threedotjs&logoColor=white)](ui/)
[![Python 3.12](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)](docs/REQUIREMENTS.md)
[![License: not yet chosen](https://img.shields.io/badge/license-not%20yet%20chosen-lightgrey)](#license-and-credits)
[![Plays in any browser](https://img.shields.io/badge/plays%20in-any%20browser-brightgreen)](#play-it)

![Walking the island](docs/media/walk.gif)

**Five keys. Five minutes a day. Find the way off the island.**

> Version 0.9.1. The original NPC town it is built on, Sim Park v0.1, is on the [`v0.1`](https://github.com/madhusoodhans/sim-park/tree/v0.1) branch.

You sailed to Sim Park, a small island village, and your engine died at the jetty. Every night at sunset the day starts over, and the only boat that can take you home needs five keys. The islanders hold them. Each one has a problem to solve, and not all of them want you to leave.

Everyone you meet is an AI. Each islander is a [Hermes](https://github.com/NousResearch/hermes-agent) agent with their own memory and personality, thinking with a language model that runs on a single AMD MI300X, with no cloud API. You win by talking to them, reading the clues scattered around the island, and telling the right person the right thing.

## Play it

You need a **modern browser with WebGL2** (Chrome, Edge, Firefox or Safari) on Windows, macOS or Linux, a **keyboard**, and an **access key** from whoever hosts the game. Nothing to install.

- **Download:** 61 MB the first time (measured), mostly 3D models and textures. The browser caches them. All sound is generated in the page.
- **Hardware:** any laptop with integrated graphics from about the last 6 years. 4 GB of RAM should be enough (a guideline, not measured). Add `?q=low` to the address on a weak machine.
- **Not for phones or tablets:** there are no touch controls and the game needs a keyboard.

| Key | Action |
|---|---|
| Arrow keys or `WASD` | Walk (keep a key held to break into a run) |
| `E` or `Space` | Talk to a person, read a clue |
| `M` | Big map |
| `N` | Your notebook (every clue you have read) |
| `Esc` | Pause menu (Instructions, Controls, Settings, Behind the scenes) |
| `Enter` | Send your chat message |
| In menus | Arrows move, `S` selects, `A` goes back |

Full details are in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## How the game plays

1. Enter your name, pick a character and paste your access key.
2. Walk the island and look for glowing **!** marks and scraps of paper. Press `E` to read a clue up close; it is saved in your notebook.
3. Talk to people. Five of them hold a key and each has a problem. Ask "How can I help?", read the board in their place, and ask other islanders. Suggested questions help, and you can type your own.
4. Tell the holder the answer in chat. If you are right, you get the key. Keys come in order, starting with key 1.
5. A day lasts five minutes, 06:00 to 18:00. At sunset everyone forgets your conversations, and you wake at the Motel. Your keys and your notebook stay with you.
6. With all five keys, go to the boat in the Harbour. Some people will lie to you, so ask more than one person.

| Title and onboarding | Inspecting a clue |
|---|---|
| ![Onboarding](docs/media/onboarding.gif) | ![Inspecting a clue](docs/media/inspect.gif) |

| Map and notebook |
|---|
| ![Map and notebook](docs/media/map-notebook.gif) |

## Architecture

```mermaid
flowchart LR
  B["Player browser<br/>React + three.js"] -->|":8690 login + UI"| UI["ui/serve.py"]
  UI -->|":8691"| E["Town engine + game API<br/>town/engine.py"]
  E -->|":8696 player chats"| GV["Hermes gateway (visitor)"]
  E -->|":8695 villager turns"| GN["Hermes gateway (NPCs)"]
  GN <-->|":8692 tools"| M["Town MCP server"]
  GV --> MP
  GN --> MP["Metering proxy :8693"]
  E -->|"judge + guard questions"| MP
  MP --> R["vLLM-SR v0.5 router<br/>:15899, CPU"]
  R -->|"chat, :8680"| Q["Qwen4-35B-A3B FP8<br/>vLLM on MI300X"]
  R -->|"decisions, :8682"| P["vela3.1-pico-150m<br/>on MI300X"]
  R --- G["vela3.1-fast guard<br/>on CPU, inside the router"]
  T["Telemetry :8694"] -.-> MP
```

Every villager turn goes through the router. The small pico model decides, in about 20 ms, whether a turn needs thinking and answers the judge's yes/no questions (did the player earn the key?). A CPU guard model screens player messages. Qwen4 writes every reply.

| Port | Service | Runs on |
|---|---|---|
| 8690 | Web UI and login (the only port players use) | CPU |
| 8691 | Town engine and game API | CPU |
| 8692 | Town MCP server (villager tools) | CPU |
| 8693 | Metering proxy | CPU |
| 8694 | Telemetry | CPU |
| 8695 / 8696 | Hermes gateways: villagers / player chats | CPU |
| 8680 | Qwen4-35B-A3B FP8 on vLLM | GPU |
| 8682 | vela3.1-pico-150m | GPU |
| 15899 / 15700 | vLLM-SR router listener / dashboard | CPU (Docker) |

Everything binds to 127.0.0.1 except the router listener.

## Host it

### What you need

| | |
|---|---|
| GPU | 1x AMD Instinct **MI300X (192 GB)**. Qwen4 uses about 130 GB with its KV cache; pico under 1 GB |
| Software | Ubuntu 22.04 or 24.04 (24.04 tested), ROCm driver (`amd-smi` or `rocm-smi`, `/dev/kfd`, `/dev/dri`), **Docker**, git, curl, Python 3.10+ (3.12 tested), Node 18+ (20 LTS recommended) |
| RAM / CPU | 128 GB+ RAM (64 GB of it is Qwen4's CPU KV-cache tier; `KV_OFFLOAD_GB=0` turns that off), 16-20 CPU cores |
| Disk | about **200 GB free**: models 58 GB (Qwen4 FP8 57 GB, pico 0.8 GB), Docker images about 81 GB, router model cache 7 GB, the rest about 10 GB |
| Internet | for the first setup only (GitHub, Hugging Face, Docker registries, npm, PyPI) |

### Steps

```bash
git clone https://github.com/madhusoodhans/sim-park.git escape-sim-park && cd escape-sim-park
git checkout escape-v1

./install.sh --check                    # read-only: report what is missing and how to fix it
export MODELS_DIR=/data/models          # optional, default ~/.cache/huggingface
./install.sh --images --models          # venvs, vLLM-SR CLI, Hermes + profiles, UI build, owner key, Docker images, models

export HF_HOME="$MODELS_DIR"
export ESCAPE_I_OWN_THE_GPU=1           # start our own Qwen4 + pico (see "Shared GPU" below)
export TOWN_MAX_ACTIVE=32
./up.sh                                 # first start takes 10-15 minutes; ends with a smoke test
```

The models, pinned to the revisions the scripts serve:

| Hugging Face repo | Revision | Size | Where |
|---|---|---|---|
| `Qwen/Qwen4-35B-A3B-FP8` | `aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c` | 57 GB | GPU, :8680 |
| `vllm-sr/vela3.1-pico-150m` | `8d64b784777d2cf7d5527a0edab769bc323c84c1` | 0.8 GB | GPU, :8682 |
| `vllm-sr/vela3.1-fast` | fetched by the router on first start | in the 7 GB router cache | CPU guard |

Open **http://127.0.0.1:8690** (from your laptop: `ssh -L 8690:localhost:8690 user@server`). The login asks for a name, an optional email and an **access key**:

- The owner key is generated by `install.sh` into `ui/.access-key` (mode 600, never printed; `cat ui/.access-key`). It always works.
- Give players their own keys: add them to `keys` in `content/access.json` (re-read on every login, no restart needed). `ttl_hours` is in the file but not enforced yet.

**Public link.** Put the `cloudflared` binary at `bin/cloudflared-dl/cloudflared`, then run `ui/tunnel.sh`. It prints a `https://….trycloudflare.com` address (also saved in `data/tunnel.url`) that changes on every restart. Only the login-protected UI is exposed.

**Stop.** `./down.sh` stops the UI, town, meter, telemetry, tunnel and router. In standalone mode it also removes the two model containers; `KEEP_GPU=1 ./down.sh` leaves them loaded so the next start is quick.

**Configuration.** Most things are environment variables read by `./up.sh`:

| Setting | Default | Meaning |
|---|---|---|
| `TOWN_MAX_ACTIVE` | 8 (dev cap in code), 32 measured | Most villagers awake at once (players change the count in Settings). Fewer = faster replies |
| `ESCAPE_LOOP_SECONDS` | 300 | Length of one island day in real seconds |
| `UTIL`, `KV_OFFLOAD_GB`, `MAX_SEQS`, `MAX_LEN` | 0.68, 64, 64, 131072 | Qwen4 memory share, CPU KV tier, batch size, context length |
| `HF_HOME` | `~/.cache/huggingface` | Where the models live |

Game text, villagers and places are JSON files in `content/` (`escape.json`, `npcs.json`, `town.json`, `access.json`). The full list is in [docs/HOSTING.md](docs/HOSTING.md).

### Shared GPU

On the development machine this copy runs next to another live demo and uses **its** model containers (`fleet-qwen4`, `fleet-pico`). That is the default: without `ESCAPE_I_OWN_THE_GPU=1`, `deploy/up.sh` only checks that the models answer, `down.sh` never stops them and `deploy/serve_*.sh` refuse to run. Set `ESCAPE_I_OWN_THE_GPU=1` only on a host that has no models of its own running. Only Qwen4 and the pico model may share one GPU; a third large GPU process hung the card in our tests.

### Troubleshooting

`./scripts/smoke.sh` checks every service and runs one request end to end. Common problems (GPU memory, ports, keys, slow replies) are in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

### Testing

```bash
.venv/bin/python scripts/guard_eval.py -v    # visitor guard eval
.venv/bin/python scripts/play_easy.py        # LLM test player plays through the API until it wins
.venv/bin/pip install playwright && .venv/bin/playwright install chromium
.venv/bin/python scripts/ui_flow.py /tmp/shots   # browser flow: onboarding, menus, notebook, map, inspect
.venv/bin/python scripts/win_flow.py             # browser flow through the boat finale
```

CI (`.github/workflows/ci.yml`) compiles the Python and type-checks and builds the UI; it needs no GPU. `make dist` builds a release tarball. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the developer notes and the original dev README.

## Docs

[Requirements](docs/REQUIREMENTS.md) · [Hosting](docs/HOSTING.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Development](docs/DEVELOPMENT.md) · [Changelog](CHANGELOG.md) · [Story](notes/escape-story.md) · [Router routes](router/README.md)

## License and credits

**The project's own license has not been chosen yet**, so no license file is included; until one is added all rights are reserved by the authors. Third-party material is listed in [NOTICE](NOTICE):

- 3D art is CC0 or MIT (Kenney city and car kits, ambientCG textures and Poly Haven props are CC0; Microsoft Rocketbox avatars are MIT) and the fonts are SIL OFL. Sources, changes and license texts: [ui/ASSETS.md](ui/ASSETS.md) and `ui/public/assets/licenses/`. All sound is generated in the browser.
- Villagers run on [Hermes Agent](https://github.com/NousResearch/hermes-agent) v1.0.0 (MIT), served by [vLLM](https://github.com/vllm-project/vllm) and routed by [vLLM Semantic Router](https://github.com/vllm-project/semantic-router) on AMD ROCm. Models: Qwen4-35B-A3B-FP8 (Qwen) and vela3.1 (vllm-sr).
- The story, town and characters are original and fictional.
