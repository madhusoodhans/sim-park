# Troubleshooting

First step for anything odd: `./scripts/smoke.sh`. It checks every service and sends one NPC request through the whole path (meter, router, Qwen4). Logs are in `logs/`, pids in `data/`. Inspect containers with `docker ps` and `docker logs fleet-qwen4`.

## Setup

| Symptom | Cause and fix |
|---|---|
| `./install.sh --check` says `/dev/kfd is not accessible` | Add yourself to the groups: `sudo usermod -aG render,video $USER`, then log in again. Docker itself does not need this, host tools like `rocm-smi` do. |
| `docker info` fails for your user | `sudo usermod -aG docker $USER`, log in again, and make sure the daemon runs (`sudo systemctl start docker`). |
| `npm ci` or the UI build fails on an old Node | Use Node 18 or newer (20 LTS recommended). |
| Not enough disk during `--images` or `--models` | Free about 200 GB, or point `MODELS_DIR` at a bigger disk. Docker's data root (`/var/lib/docker`) needs about 90 GB. |
| Hermes install fails | It needs GitHub and `uv`. `install.sh` installs `uv` into `.venv`; rerun it, the step resumes. |
| `hf download` is rate-limited | Set `HF_TOKEN` to any free Hugging Face token. |

## Starting

| Symptom | Cause and fix |
|---|---|
| `deploy/up.sh` says `FAIL fleet-qwen4 ... not answering` | Shared mode is the default and never starts models. On your own host run `ESCAPE_I_OWN_THE_GPU=1 ./up.sh`. |
| `serve_*.sh` prints `refused: fleet GPU containers belong to the live Sim Park` | Same cause: set `ESCAPE_I_OWN_THE_GPU=1`. |
| Qwen4 never becomes ready, or its KV cache is tiny | It sizes the KV cache from the GPU memory free while it starts: start it **last** (`deploy/up.sh` does), and make sure nothing else holds GPU memory (`rocm-smi --showmeminfo vram`). The first start takes 10-15 minutes (weights plus graph capture). Follow `docker logs -f fleet-qwen4`. |
| Container cannot see the model | `HF_HOME` must point at the directory that holds `hub/models--Qwen--...`, the same one the download used. |
| `vllm-sr` stack does not come up | Check `docker ps`; the CLI is `.venv-sr/bin/vllm-sr`. Re-run `router/up.sh`. The router needs ports 15899 and 15700 free. |
| Router says `no_eligible_model` | A request without `max_tokens`. The Hermes profiles set it; custom clients must too. |
| Gateway port 8695/8696 busy after a restart | The old Hermes gateway drains open runs on SIGTERM. `town/up.sh` waits up to 120 s, then kills it. Never find it with `pgrep -f`; use `data/gateway.pid`. |
| Town stops responding after the GPU hangs at 100% busy with no tokens | A third process is on the GPU. On the MI300X virtual function we tested, any second large GPU process next to Qwen4 deadlocked all of them under load. Only Qwen4 and the pico encoder may share the GPU. |
| Guard still behaves like the old config after a router change | `vllm-sr config apply` leaves old CPU model runtimes running. `router/up.sh` restarts the router container for that reason; use it instead of applying by hand. |

## Playing

| Symptom | Cause and fix |
|---|---|
| "That key is not valid" | Use the owner key from `ui/.access-key`, or a key listed in `content/access.json` (`keys`). After 10 wrong keys from one address, login is blocked for 10 minutes. |
| Blank page or "cannot run WebGL" | Use a current Chrome, Edge, Firefox or Safari with hardware acceleration on. Try `?q=low` on the address. |
| Island stutters | Close other tabs, add `?q=low`, or try a machine with a GPU. |
| "Busy" banner or slow replies | Too many villagers awake for the GPU. Open Settings and lower "Villagers out and about", or lower `TOWN_MAX_ACTIVE`. The target is 50 tokens per second per villager. |
| Islanders reply with nothing, or an error | `./scripts/smoke.sh`; look at `logs/engine.log` and `logs/gateway_v.log` (visitor gateway). |
| NPC contexts keep growing | Check that the Hermes patch applied (`git -C hermes/hermes-agent diff`) and that `HERMES_COMPRESS_WORKERS` is set (`town/up.sh` sets 16). |
| Public tunnel URL changed | Quick tunnels get a new random URL on each start. The URL is in `data/tunnel.url`. Use a named Cloudflare tunnel for a fixed address. |
| No `sqlite3` command | Use `.venv/bin/python scripts/status.py`. |

## Stopping

`./down.sh` stops the UI, meter, telemetry, the town, the tunnel and the router stack. In standalone mode it also removes the two model containers unless you set `KEEP_GPU=1`. Never kill Hermes with `pkill -f`; `down.sh` uses the pid files.
