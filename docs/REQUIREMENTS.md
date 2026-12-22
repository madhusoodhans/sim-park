# Requirements

Two audiences: **players** (a browser) and **hosts** (one AMD MI300X server). Numbers marked *measured* were taken on the development machine in December 2026; numbers marked *guidance* are not measurements.

## Players

| | |
|---|---|
| Browser | A current Chrome, Edge, Firefox or Safari with **WebGL2**, on Windows, macOS or Linux. Nothing to install. |
| Input | A **keyboard** is required: arrow keys or WASD to walk, `E` / `Space` to talk and read, `N`, `M`, `Esc`. You type your questions to the islanders (suggested questions are clickable). |
| Phones and tablets | Not supported: the game has no touch controls and needs a keyboard. |
| Graphics | Any laptop with integrated graphics from roughly the last 6 years (*guidance*). The island uses plain three.js rendering with no ray tracing. A machine with no WebGL falls back to a message instead of the 3D walk. The same page also works with software WebGL, only slowly (the automated tests run that way at 1-10 fps). |
| Download | The built UI is **61 MB** on disk in 390 files (*measured*: `du -sh web`). Of that, about 0.9 MB is gzipped code (the two main scripts are 548 KB and 312 KB gzipped), 28 MB characters, 25 MB island models and textures, 5.6 MB city kits and 0.4 MB fonts. Models are fetched as the scene needs them and cached by the browser, so later visits download little. All sound is generated in the browser (0 bytes of audio files). |
| RAM | Not measured. As a rule of thumb (*guidance*), 4 GB total with a few tabs open should be enough; close heavy tabs if the island stutters. |
| Network | The page streams chat replies, so keep the connection open. A normal home connection is plenty after the first load. |
| Access | An **access key** from whoever hosts the game, and a name (2-10 letters). An email address is optional. |

Tip: add `?q=low` to the address for the lowest graphics quality on weak machines.

## Hosts

One server runs everything: the language model, the router, the game engine and the web server. Players only need a browser.

| | Minimum | Notes |
|---|---|---|
| GPU | **1x AMD Instinct MI300X, 192 GB** | Qwen4 takes 68% of GPU memory (`UTIL=0.68`, about 130 GB with its KV cache) and the pico model under 1 GB. Other 192 GB MI300-class parts should work but are untested. |
| GPU stack | ROCm with the `amdgpu` driver, `/dev/kfd` and `/dev/dri` | Dev host: Ubuntu 24.04, kernel 6.8, amdgpu driver 6.19.14, one MI300X virtual function (205.8 GB VRAM reported). The GPU containers bring their own ROCm userland, so the host needs the driver and `amd-smi` or `rocm-smi`, not a matching full ROCm install. |
| Docker | Docker Engine with access for your user | 29.7.2 on the dev host. |
| OS | Ubuntu 22.04 or 24.04 | Tested on 24.04. On 22.04 install Python 3.11 or newer first (its own 3.10 is too old for the locked packages) and run `PYTHON=python3.11 ./install.sh`. |
| RAM | 128 GB or more | 235 GB on the dev host. Qwen4 keeps a 64 GB KV-cache tier in CPU RAM (`KV_OFFLOAD_GB=64`); set `KV_OFFLOAD_GB=0` to drop that and run with less. |
| CPU | 16-20 cores | `router/up.sh` pins the router to cores 4-19 (the CPU Vela guard model runs there). With fewer cores it takes what is there from core 4 on (`ROUTER_CPUS` changes that). 20 cores on the dev host. |
| Disk | **about 200 GB free** | Models 58 GB (Qwen4 FP8 57 GB + pico 0.8 GB, *measured*). Docker images about 81 GB (vLLM ROCm image 38.8 GB, pico image 37.8 GB, router and monitoring images about 4.7 GB, *measured* from `docker images`). Router guard model cache 7.2 GB (`router/models`). Repository, venvs, Hermes install and profiles, UI build and `node_modules`: about 10 GB. Image layers need extra room while extracting. |
| Software | git, curl, Python 3.11+ (3.12 and 3.14 tested), Node 18+ (20 LTS recommended; 18.19 builds it), Docker | `uv` is installed into `.venv` by `install.sh` if missing; it fetches Python 3.14 for Hermes. |
| Internet | First setup only | GitHub (Hermes), Hugging Face (models), Docker Hub and ghcr.io (images), PyPI, npm. After setup the game runs offline, except for a public tunnel if you want one. |
| Ports | 8690 (UI) is the only one players use | Everything else binds to 127.0.0.1. See the port table in the README. |

Validate your host without changing anything: `./install.sh --check`.

## Models

| Hugging Face repo | Revision | Size on disk | Runs on |
|---|---|---|---|
| `Qwen/Qwen4-35B-A3B-FP8` | `aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c` | 57 GB | GPU, vLLM, port 8680 (every NPC, director and chat turn) |
| `vllm-sr/vela3.1-pico-150m` | `8d64b784777d2cf7d5527a0edab769bc323c84c1` | 0.8 GB | GPU, port 8682 (routing signals and the judge questions that decide whether you earned a key) |
| `vllm-sr/vela3.1-fast` | fetched by the router | in the 7.2 GB `router/models` cache | CPU, inside the router container (the visitor guard) |

All three are public. Set `HF_TOKEN` only if Hugging Face rate-limits you.
