# Hosting Questopia

Everything runs on one AMD MI300X server. Players only open a web page. See [REQUIREMENTS.md](REQUIREMENTS.md) for the hardware and [TROUBLESHOOTING.md](TROUBLESHOOTING.md) if something fails.

## 1. Two modes for the GPU models

| | Standalone (your own host) | Shared (the dev setup) |
|---|---|---|
| Who starts Qwen4 and the pico model | `./up.sh` does, from `deploy/serve_*.sh` | someone else; the containers `fleet-qwen4` (:8680) and `fleet-pico` (:8682) already run |
| What `deploy/up.sh` does | starts `fleet-pico`, then `fleet-qwen4`, waits until both answer | only checks that both answer |
| Switch | `export ESCAPE_I_OWN_THE_GPU=1` | nothing (this is the **default**, so existing setups behave as before) |
| `./down.sh` | stops and removes both model containers (running requests get 60 s) (`KEEP_GPU=1` keeps them) | never touches them |

Shared mode exists because the development copy runs next to a live demo on the same GPU. The router finds the models by container name (`fleet-qwen4:8000`, `fleet-pico:8000`, set in `router/config.base.yaml`) on Docker networks; `router/up.sh` attaches both containers to the router's network. To use models you run yourself, name your containers `fleet-qwen4` and `fleet-pico` (listening on 8000 inside), publish them on 127.0.0.1:8680 and :8682, and leave `ESCAPE_I_OWN_THE_GPU` unset. Only Qwen4 and the pico encoder may share the GPU: any other large GPU process deadlocked the MI300X we tested.

## 2. Standalone install, step by step

```bash
# 1. get the code
git clone https://github.com/semantic-router/questopia.git
cd questopia

# 2. check the host (read-only), then install
./install.sh --check
export MODELS_DIR=/data/models          # optional; default ~/.cache/huggingface
./install.sh --images --models          # venvs, Hermes, NPC profiles, UI build, owner key, Docker images, model download

# 3. start everything (first start 10-15 minutes: Qwen4 loads and captures graphs)
export HF_HOME="$MODELS_DIR"            # the containers mount this read-only
export ESCAPE_I_OWN_THE_GPU=1           # start our own Qwen4 + pico
export TOWN_MAX_ACTIVE=8                # most villagers awake at once (8 is the default; more has not been measured on this version)
./up.sh
```

What `install.sh` does (re-run it any time; every step skips finished work, and `--check` changes nothing):

1. checks git, Python 3.11+ (another one: `PYTHON=python3.12 ./install.sh`), Node 18+, curl, Docker (daemon reachable), ROCm tools, `/dev/kfd`, free disk, RAM and cores, with a fix for each failure;
2. `.venv` from `requirements.lock` and `.venv-sr` (the `vllm-sr` 0.5.0 CLI) from `requirements-sr.lock`: exact versions, checked by hash;
3. Hermes Agent v1.0.0 cloned into `hermes/hermes-agent`, patched with `patches/hermes-v1.0.0-compress-workers.patch`, its own venv built with `uv` (Python 3.14), then the Hermes home and one profile per resident (about 10 minutes). Villagers have **no tools** by default. `HERMES_TOOLS=1 ./install.sh` installs the `mcp` extra that gives them tools; it changes how villagers behave and adds GPU load, so try it before you use it for players;
4. `npm ci` and `npm run build` in `ui/` (writes `web/`);
5. the owner access key `ui/.access-key` (random, mode 600, never printed);
6. with `--images`: builds `fleet-vela3` (the pico server image, from `deploy/vela3/`) and pulls the images in `deploy/images.lock` by digest (about 81 GB of layers in total);
7. with `--models`: downloads, pinned to the exact revisions the deploy scripts serve:
   - `Qwen/Qwen4-35B-A3B-FP8` @ `aeea6b313e3ce2b4df043194bcb0aa3a5a25ec9c` (57 GB)
   - `vllm-sr/vela3.1-pico-150m` @ `8d64b784777d2cf7d5527a0edab769bc323c84c1` (0.8 GB)

   The CPU guard model `vllm-sr/vela3.1-fast` is fetched by the router into `router/models` on its first start (about 7 GB cache). The router also pulls its own images (`vllm-sr`, dashboard, Grafana, Prometheus, Jaeger, Redis) then.

`./up.sh` runs, in order: `deploy/up.sh` (models) -> `router/up.sh` (vLLM-SR stack `escape`, listener 127.0.0.1:15899, dashboard :15700) -> `meter/run.sh` -> `telemetry/run.sh` -> `town/up.sh` (MCP server, Hermes gateways, engine) -> `ui/run.sh` -> `scripts/smoke.sh`. Run the steps by hand if you want to see each one. Running `./up.sh` again is safe: what is up, answers and has the present code is left alone, and running model containers are never removed (`RECREATE=1` replaces them after a settings change).

## 3. Open the game and access keys

Open `http://127.0.0.1:8690` on the server, or from your laptop `ssh -L 8690:localhost:8690 user@server` and open `http://localhost:8690`. The page asks for a name, an optional email address and an **access key**.

- **Owner key:** `ui/.access-key` (read it with `cat ui/.access-key`; it never appears in logs or in `install.sh` output). It gives the **owner** role: the game plus everything that changes the shared town (the "Villagers out and about" slider, town controls, the Director tab, villagers' minds, guard and judge decisions). Do not give it to players.
- **Guest keys** give the **player** role: the game, and a read-only "Behind the scenes". Give each group its own key, so that you can revoke one without touching the others:

  ```bash
  .venv/bin/python scripts/guest_keys.py add "Friday demo" --days 7   # prints the key once
  .venv/bin/python scripts/guest_keys.py list
  .venv/bin/python scripts/guest_keys.py revoke <id>
  ```

  Only a hash of each key is kept, in `data/guest-keys.json` (git-ignored). Changes work at once, without a restart: when a key is revoked or expires, its players are signed out and their open streams close within about a second. Do not put keys in `content/access.json`: that file is in git. Keys still listed there work as player keys, and the server logs a warning.
- **Sessions:** each browser gets its own random session cookie; the server keeps only its hash, in `data/sessions.db`, so sessions survive a restart. A guest session lasts `ttl_hours` from `content/access.json` (48), but never longer than its key; an owner session lasts 14 days. Signing in again from the same browser keeps the saved game, also after the session ended (for `ESCAPE_KEEP_DAYS` days). Deleting `data/sessions.db` while the web server is stopped signs everybody out, and players then start a new game.
- **Limits:** 10 wrong keys per address in 10 minutes, 12 live streams per player (about one per open tab), 600 in total, 300 characters per chat line, 16 KB per request. The address used for the wrong-key limit is the `CF-Connecting-IP` header, which Cloudflare sets. A program that reaches port 8690 directly can fake it, which is one more reason to keep that port on 127.0.0.1.
- **Visit log:** `data/visits.jsonl` has logins, visits and actions with a shortened network address (`203.0.113.0`), country and browser. It has no chat text, and lines older than `ESCAPE_KEEP_DAYS` are dropped. `python3 scripts/visitors.py --since 2026-12-17` summarises it.

## 4. Share it publicly (Cloudflare quick tunnel)

```bash
mkdir -p bin/cloudflared-dl
# put the cloudflared binary at bin/cloudflared-dl/cloudflared (download for linux-amd64 from https://github.com/cloudflare/cloudflared/releases), then:
chmod +x bin/cloudflared-dl/cloudflared
ui/tunnel.sh        # prints https://<random>.trycloudflare.com, also saved to data/tunnel.url
```

Players need that URL and a key. The URL changes every time the tunnel restarts, and the tunnel is stopped by `./down.sh`. Only the login-protected UI port (8690) is exposed. For a fixed address use a named Cloudflare tunnel or your own reverse proxy in front of 127.0.0.1:8690 (keep response streaming on: chat replies are server-sent events; and pass the original `Host` header on, because posts from another origin are refused).

## 5. Operations runbook

All commands run in the project folder.

| Task | Command |
|---|---|
| Start, or start what is missing | `./up.sh` |
| Stop everything | `./down.sh` (standalone: `KEEP_GPU=1 ./down.sh` leaves the models loaded, so the next start is fast) |
| What is running | `scripts/svc.sh status`; everything including one test request: `scripts/smoke.sh` |
| Restart one service | `scripts/svc.sh restart ui` (names: `meter telemetry mcp gateway gateway_v engine ui`) |
| Health check and watchdog, once | `.venv/bin/python scripts/health.py --probe` |

**Stopping takes time.** The scripts wait for the real exit: up to 2 minutes for the Hermes gateways (they finish open replies) and for engines up to v0.9.1, about 10 seconds for newer engines. They find processes by command line and folder, not by a process number in a file, so they never stop another program.

**Settings that must survive a restart** (`TOWN_MAX_ACTIVE`, `ESCAPE_I_OWN_THE_GPU`, `HF_HOME`, ...) go into `data/escape.env`, one `KEY=value` per line, no quotes. A variable set in your shell wins.

### Update

```bash
.venv/bin/python scripts/backup.py
git pull                       # or: git checkout <version>
./install.sh                   # new packages and UI build; skips what is done
./up.sh                        # restarts exactly the services whose code changed
```

The MCP server, both gateways and the engine depend on each other's version. If `town/` or `content/` changed, `town/up.sh` stops all four and starts them together; players see "starting up" for 1 to 3 minutes. To go back: check out the old version, restore the backup you made (older code may refuse a newer database, see `town/schema.py`), `./up.sh`.

### Run it with systemd (restart after a crash, start at boot, daily backup)

```bash
./down.sh                              # standalone: KEEP_GPU=1 ./down.sh
scripts/systemd.sh --install           # user units, no root; starts nothing
sudo loginctl enable-linger $USER      # once: start at boot, and keep running after logout
./up.sh
systemctl --user start escape-health.timer escape-daily.timer
```

`up.sh`, `down.sh` and `scripts/svc.sh` then go through systemd. A service that dies comes back after 2 seconds, later up to 60 (one that keeps dying does not spin). Every 2 minutes `scripts/health.py` checks all services, and every 10 minutes it sends one 8-token request and one decision through the router. If Qwen4 has running requests but makes no token for 5 minutes, that is **reported, not repaired**: `systemctl --user --failed`, `logs/health.log`, and `HEALTH_ON_STALL="<command>"` in `data/escape.env` to be told. Restarting a model server that others share is your decision. Look: `systemctl --user list-units 'escape-*'`. Undo: `scripts/systemd.sh --uninstall`. The public tunnel is not a unit, because a quick tunnel gets a new address at every start.

### Backup and restore

`scripts/backup.py` writes `data/backups/<time>/` (daily at 04:30 with systemd, the last 7 are kept; otherwise put it in cron). It is safe while people play. It holds the databases (saves, leaderboard, sessions, meter), the visit log, guest keys, the owner key and the villagers' memory files, readable only by you. It stops without writing if the disk is nearly full. Set `ESCAPE_BACKUP_DIR` to another disk, and copy backups to another machine: they contain names, email addresses and keys, so treat them as secret. The Hermes conversation stores (over 4 GB) are left out: the game forgets those conversations by itself, and saves do not depend on them.

```bash
.venv/bin/python scripts/restore.py                          # list
.venv/bin/python scripts/restore.py data/backups/<time>      # check, change nothing
KEEP_GPU=1 ./down.sh
.venv/bin/python scripts/restore.py data/backups/<time> --yes
./up.sh
```

The files from before go to `data/before-restore-<time>/`. Delete that folder when you are sure: it holds visitor data.

### Delete a player

```bash
.venv/bin/python scripts/delete_player.py --find "ana@example.com"    # player ids
.venv/bin/python scripts/delete_player.py <id>                        # counts only
.venv/bin/python scripts/delete_player.py <id> --yes
```

This removes the save, leaderboard entry, name and email, chats, web sessions, visit log lines and the villagers' conversations with that player. It cannot find chat rows from before v0.9.2, which carry no player id; they expire after 30 days (`ESCAPE_KEEP_DAYS`). `data/meter.db` holds no chat text. Backups lose the player after 7 days, and a restore applies earlier deletions again.

### Logs

`logs/*.log` are rotated at 20 MB (5 compressed copies) at each start and daily with systemd. New containers keep at most 250 MB (models) or 150 MB (router stack). A container made before this version keeps its unlimited log until it is created again.

## 6. Configuration

| Setting | Default | Where | Effect |
|---|---|---|---|
| `TOWN_MAX_ACTIVE` | 8 | environment of `./up.sh` / `town/up.sh` | Most villagers awake at once; also the top of the in-game "Villagers out and about" slider |
| Villagers awake at start | 3 | `DEFAULTS["n_active"]` in `town/world.py`; the owner changes it in Settings | Fewer means faster replies. The count is shared by everyone on the server |
| `ESCAPE_LOOP_SECONDS` | 300 (from `content/escape.json` `loop_seconds`) | environment | Length of one island day (06:00-18:00) in real seconds |
| `ESCAPE_KEEP_DAYS` | 30 | environment of `ui/run.sh` (and of the town) | Days that visits and ended sessions are kept; `0` = for ever. The access form tells players this number |
| `ESCAPE_STREAMS_PER_PLAYER`, `ESCAPE_MAX_STREAMS` | 12, 600 | environment of `ui/run.sh` | Live streams one player, and all players together, can have open |
| `ESCAPE_SESSIONS`, `ESCAPE_GUEST_KEYS`, `ESCAPE_VISITS`, `ESCAPE_KEY_FILE` | files under `data/`, `ui/.access-key` | environment of `ui/run.sh` | Where the web server keeps sessions, guest keys, the visit log and the owner key |
| `ESCAPE_EARN_P` | 0.5 | environment | Probability the judge must reach to hand over a key |
| `ESCAPE_TEST_LOOP` | unset | environment | Tests only: `1` lets a client choose the day length. Never set it on a hosted game, since it decides the leaderboard |
| `UTIL` | 0.68 | `deploy/serve_qwen4.sh` | Qwen4's share of GPU memory |
| `KV_OFFLOAD_GB` | 64 (standalone `deploy/up.sh`) | environment | CPU RAM tier for Qwen4's KV cache; `0` = off (needs less RAM) |
| `MAX_SEQS`, `MAX_LEN` | 64, 131072 | `deploy/serve_qwen4.sh` | vLLM batch size and context length |
| `HIP_VISIBLE_DEVICES` | 0 | `deploy/serve_*.sh` | Which GPU. On an 8-GPU host point both containers at the same one |
| `HF_HOME` | `~/.cache/huggingface` | deploy scripts and downloads | Model cache, mounted read-only into the containers |
| `HERMES_COMPRESS_WORKERS` | 16 | `town/up.sh` | Hermes compression threads (needs the patch in `patches/`) |

Content you can edit (restart the town after changes): `content/escape.json` (all game text, day length), `content/npcs.json` (residents), `content/town.json` (places), `content/access.json` (length of a guest session), `content/guard_eval.json` (guard test set). Many of these are generated by seeded scripts in `content/tools/`; see `content/README.md` before editing generated files by hand.

How many villagers fit: this has not been measured on this version. In a benchmark on one MI300X (2026-12-22), 16 simultaneous game-shaped requests met TTFT ≤ 3 s and 50 tokens per second each; at 32 only 48% did (`docs/METRICS.md`). Villagers pause between requests, so this is not a number of villagers. Each extra player adds chat load, so start with the default 3 awake and raise the slider while watching speed per request and TTFT in the Machine tab ("Behind the scenes" in the pause menu).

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
| 15899 | vLLM-SR router listener (stack `escape`) | 127.0.0.1 (`address` in `router/config.base.yaml`) |
| 15700 | vLLM-SR dashboard | 127.0.0.1 |

No port needs to be open to the network: players come through the tunnel or a reverse proxy. Docker publishes ports past `ufw`, so a firewall rule there does not help; the address itself must be 127.0.0.1. `scripts/smoke.sh --ports` checks that and sends nothing. A stack started before this version stays open until `router/up.sh` runs once: it sees the public address and creates the router container again (under a minute without chat).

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
