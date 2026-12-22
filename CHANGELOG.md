# Changelog

All notable changes, summarised from the git history of branch `escape-v1`. Dates are commit dates (all December 2026).

## v0.9.2 (not released yet): fixes after a technical review

Before updating a running copy read "Updating" in docs/HOSTING.md. Everybody has to log in again, and saves from before this version are not linked to the new logins.

**Access and privacy**
- The owner key and guest keys are separate. `scripts/guest_keys.py` adds, lists and withdraws guest keys; only the owner can change how the town runs.
- Logins are random session numbers kept on the server; they end after a set time, or at once when their key is withdrawn.
- What a player says, and what villagers answer, is only visible to that player and the owner, and never goes into another villager's prompt.
- The access form says what is stored and for how long. Chats, visits and ended sessions are deleted after 30 days (`ESCAPE_KEEP_DAYS`, `METER_KEEP_DAYS`). `scripts/delete_player.py` removes one player.
- The meter no longer stores the text that the safety check and the judge read. Text stored by earlier versions is erased at the first start.
- The router listens on 127.0.0.1 only.
- Limits: 300 characters per line, 20 lines a minute, 16 KB per request, and a limit on open streams per player and in total.

**Game**
- The clock is fair: it stops when the server is down or the browser is gone. Key answers are judged at the time they were sent.
- When a villager cannot answer, the player sees a message and can send the line again. A failed or cut reply never counts as an answer.
- If the safety check fails, the line is refused instead of let through.
- Several players at once no longer change each other's greetings, conversations or quests.
- A clue's text reaches the browser only when the player reads it. Until then boards and notes show scrawls, and rocks and buoys are grey.
- The chat box keeps the focus after a reply, so typing no longer walks the player away. A greeting is shown once.
- Fixed two slow leaks in the browser: status requests that multiplied during play, and graphics memory of villagers who left the view.
- The `window.__*` test hooks need `?hooks=1` on a built game.
- Work tasks for villagers are off by default: without tools no villager could ever finish one. `HERMES_TOOLS=1 ./install.sh` gives them tools; tasks start when the owner sets `work_rate`.

**Metrics**
- Every model request leaves one row with its outcome (ok, upstream error, stream error, timeout, client gone). TPOT ends at the last token. Percentiles are only shown with enough samples: 10 for p90, 20 for p95, 100 for p99.
- The dashboard shows what players wait for their first word, and numbers survive a restart of the model server. Router numbers from another stack are refused.
- Capacity shows a dated benchmark. The old full-game sweeps are marked as history, and claims that were not measured on this version are gone.

**Running it**
- Start, stop and restart find processes by what they are, not by a stored number, and wait for the real end. Services that depend on each other restart together after an update.
- Optional systemd units with a health check, daily backup and log rotation (`scripts/systemd.sh`). `scripts/backup.py` and `scripts/restore.py`.
- Locked Python packages, Docker images pinned by digest, a test suite, and CI that runs it. Python 3.11 or newer is needed.

### v0.9.2: renamed to Questopia
- The game and its island village are now called **Questopia** (was Escape Sim Park, village Sim Park): title screen, sign-up form, intro, islanders' personas and lore, town sign, map, browser tab, README and docs. The original NPC town stays Sim Park v0.1 on its own branch.
- The access key field on the sign-up form shows dots instead of the key.
- Code now lives at github.com/semantic-router/questopia.

### v0.9.2: serving metrics
- Every LLM serving number now follows the vLLM `bench serve` / NVIDIA GenAI-Perf definitions and one 60 s window. See docs/METRICS.md.
- Meter proxy: TTFT runs to the first chunk that carries a generated token; TPOT = (E2E − TTFT) / (output tokens − 1); also records the number of chunks, the max inter-chunk gap and the time to first byte. Non-streamed requests no longer get a made-up speed.
- Telemetry: `/api/serving` (and `serving` in the overview) gives throughput (requests, output, input, total), prefix cache hit, prefill computed, TTFT/TPOT/E2E percentiles, output speed per request and per user, mean concurrency, goodput and tokens per chunk. vLLM server metrics are now also given over 60 s (TPOT, time per decode step, MTP acceptance, prompt tokens cached). GPU use and power are 60 s means.
- UI: the header, the Machine tab (new "Serving metrics" table with definitions), the Scale charts and the per-NPC cards all use these numbers, and each value states its scope (this game or the whole shared GPU server). The Capacity tab notes that its older sweeps used the earlier definition.

## v0.9.1 (2026-12-21)
- Fix: a blue screen (sky only) at the start of the first game. The loading screen now stays up until the island is really on screen, not just until the downloads report 100%. A prop model that fails to download is left out instead of blocking the island, and each villager loads on its own.
- Fix: place names on the big map sat far from their pins. Each name is now a small label right next to its own pin (with a leader line when it has to move out), at a fixed readable size; the Harbour is named too.
- Fix: "Skip intro" overlapped the "Next" button on the intro.

## Phase 6 (2026-12-19)
- Days and a leaderboard (time on the island shown as `Nd Hh`).
- Choose a male or female player (new female avatar).
- The notebook (`N`) is written in handwriting; puzzle notes lie on the ground; key 1 clues are dated; puzzle decoys.
- Typo-tolerant answer check.
- The interaction prompt never sits under the bottom cards.
- AMD and vLLM-SR logos on the onboarding, title and menus; world cleanups.

## Phase 5 and 5b (2026-12-19)
- One chat problem per key holder, with place boards and island-wide clues; sunset makes everyone forget conversations (keys and notebook are kept).
- Inspect camera for clues (no dialog), crisp clue textures, every clue pinned on the map; a pool of 10 decoys with 6 picked per game; unread clues glow.
- Manual-advance instructions, menu music, vertical pause menu (Instructions / Controls / Settings / Exit), arrow-key menu sound, a villagers setting.
- Key 5 accepts any spelling of "Alder"; filters for tool names and persona dumps; how-to guard fix.

## Phase 4 (2026-12-19)
- Access form (name, optional email, key).
- 5-minute day from 06:00 to 18:00 with no day numbers; keys earned in order; guided key 1; Old Pete's arrival and "start over".
- Visible clues with suggested questions; keyboard menus; big map; procedural island sound; busy banner and friendly errors; prop fixes; faster runs; cleaner for leaked reasoning text.

## Easy fixes (2026-12-19)
- Key 4 check no longer re-judges gentleness (the holder gates it) and a parrot guard was added.
- The guard lets "where can I get the keys" through; plain blocked-message text; AFK auto-pause after 3 minutes.

## Phase 3 (2026-12-18 to 2026-12-19)
- The island world, Microsoft Rocketbox characters, the game UI without Arc, the island/boat story, the boat finale and the `win_flow` test.
- Hero escape boat, wall lighting fix, warm sunset, feet stand on decks, grass kept off paths.

## Phase 2 (2026-12-18)
- Characters, graphics and conversations. Fixes for held-key run stopping, the clock running while away, NPC crowd jumps; new intro copy.

## Phase 1 (2026-12-18)
- Playable Easy mode: five keys, five holders, villains who lie, a boat finale. Guard questions in `town/guard.py`, the game bus, screenshot tool.
- Story bible (Easy scope first; Medium and Hard later).

## Phase 0 (2026-12-18)
- Working copy of Sim Park on its own ports (UI :8690, API :8691), sharing the GPU models of the live town.

## Unreleased (docs and packaging)
- New README, `install.sh`, `docs/` (requirements, hosting, troubleshooting, development), `scripts/record_gifs.py`, `scripts/package.sh` + `make dist`, GitHub Actions CI, NOTICE.
- Standalone GPU mode: `ESCAPE_I_OWN_THE_GPU=1 ./up.sh` starts and stops its own Qwen4 and pico containers (default behaviour, shared mode, is unchanged).
