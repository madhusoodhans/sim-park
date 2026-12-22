# Sim Park: an NPC town on one MI300X

Many persistent Hermes agents live in Sim Park, a modern suburb. They talk to each other and to visitors, and they do real work. A director agent keeps the story on track. All of it runs locally on one AMD MI300X through vLLM-SR. The goal is to find and show the largest town that still runs fast enough per NPC (decode at 50 tok/s or more) without losing accuracy.

The town, its names and its art are original. It is not modelled on any existing game.

## Stack (built; updated 2026-12-11)

| Piece | Where | Notes |
|---|---|---|
| Qwen4-35B-A3B FP8 + MTP (3 draft tokens) | vLLM nightly c0e35334, `fleet-qwen4`, :8680 (GPU) | Answers ALL NPC and director turns. Prefix caching, prompt token details, CPU KV offload (`KV_OFFLOAD_GB`, default 64), tool parser `qwen4` |
| vela3.1-pico-150m (D3 on GPU) | `fleet-pico`, :8682 (GPU, ~0.7 GB, ~20 ms per decision) | Router D3 signals (`turn`, `hard`) and the `town/judge` questions |
| Vela guard (CPU) | vllm-sr/vela3.1-fast inside the router container (`model_runtime`, cpuset 4-19), ~200 ms per call | `town/guard` visitor screen. The pico guard was a coin flip (50% catch, 50% false blocks), so the guard stays on CPU |
| vLLM-SR v0.5 | stack `fleet`, offset 3000. Listener :15899, dashboard :15700, Grafana :6000 | `D3_MODEL=vllm-sr/d3-gpu VELA_MODEL=vllm-sr/vela-cpu router/make_town_recipes.py` on top of `router/config.base.yaml` writes `router/config.yaml` |
| Metering proxy | :8693, `meter/` | `/a/<agent>/v1/...` goes to the router. One row per LLM request in `data/meter.db`, also served at `/recent` |
| Hermes v1.0.0 | `hermes/` (lock-file install, Python 3.14), `HERMES_HOME=hermes/home` | One profile per NPC |

Gone: the Qwen3.5-4B (`fleet-qwen4b`) and the GPU vela3-flash (`fleet-vela3`). Running either beside Qwen4 deadlocked the GPU.

Gotchas:
- The GPU systemone route needs the question as a `criteria` dict (`{"<key>": "<description>"}`), not a `choices` list. A `choices` list is answered wrongly or rejected on the pico deployment.
- Any second GPU process, except the small pico encoder, deadlocked with Qwen4 (hang with 100% busy and no tokens). Keep the GPU to Qwen4 + pico.

Start order: `deploy/up.sh`. Pico first, then Qwen4 (the extensible KV cache takes the GPU memory that is left), then the router stack, then `meter/run.sh`.

### Routing (entrypoint `town/npc`; the town never names a model)

| Decision | When | Model |
|---|---|---|
| director | metadata `town_role=director` | Qwen4, thinking on |
| think | D3 `turn=work` or D3 `hard` (noul) p >= 0.7 | Qwen4, thinking on |
| story | D3 `turn` in trade / plan / conflict | Qwen4, thinking off |
| chatter | everything else | Qwen4, thinking off |

D3 only decides thinking on or off; the model is always Qwen4. `turn` and `hard` are answered by pico on the GPU. Two more entrypoints go straight to D3: `town/judge` (recipe `town-judge` -> `vllm-sr/d3-gpu`, pico) for the director's and the engine's questions, and `town/guard` (recipe `town-guard` -> `vllm-sr/vela-cpu`) for the Vela screen of visitor messages.

### Calibration result

| Sweep | Result |
|---|---|
| `results/calib/20261210-125850` (D3 on CPU) | TTFT p95 4-17 s from N=16: fails (the router waits on CPU D3 signals) |
| `results/calib/20261210-161736` (D3 on GPU pico) | TTFT p95 <= 1.1 s at every N; decode passes up to N=48 |
| `results/calib/20261211-043440` (N=48 verify, guard back on CPU vela3.1-fast) | decode median 66.9 tok/s per NPC, slowest-NPC p05 53.8, TTFT p95 0.75 s, zero preemptions, guard catch 83% |

**These sweeps are superseded and support no capacity claim.** `results/calib/20261211-080536` re-ran the sweep with 8k-token session pages: decode median 51.8 tok/s at N=24, 51.5 at N=32, 48.2 at N=40, but the slowest 5% of villagers ran at 46.4 at N=32, and every level above the baseline failed the sweep's rules. One run per level, on an earlier town and routing setup. The code allows 8 active NPCs by default (`TOWN_MAX_ACTIVE`). Current numbers: `docs/METRICS.md`.

## The town (Phases 1–3)

> Written for the first version (Saltmere, a fishing town). The engine, roles and checks are unchanged; the places, people and money were re-themed to Sim Park on 2026-12-11. See `notes/modern-suburb.md` for the place and role mapping.

- **Places:** harbour, market, bakery, mill, smithy, clockmaker's workshop, library, counting house (bank), town hall, inn, clinic, watch house, farms.
- **NPC roles** (each role appears several times so the town can grow):
  - mayor and council clerk (planner)
  - clockmaker / tinker: writes and runs real Python for the town's machines in a sandbox (coder)
  - archivist: answers from local lore books (researcher)
  - guild treasurer and merchants: real ledgers with known totals (finance)
  - watch captain (security)
  - harbour master (ops)
  - gazette editor (writer)
  - market crier (marketing)
  - guild inspector (compliance)
  - innkeeper (support)
  - plus bakers, fishers, farmers and smiths for daily life
- **Director (the chief):** a Hermes profile on Qwen4 with thinking on, and town-admin tools only. Each in-game hour it reads the town state, asks `town/judge` questions (Is the story stalling? Are two NPCs stuck in a loop? Is a feud escalating too far?), then adds events (storm, festival, theft, mill breakdown), nudges NPCs and closes story threads.
- **Engine:** a Python asyncio tick loop.
  - World state lives in SQLite: positions, inventory, money, relationships, open threads.
  - NPCs act through tools from a town MCP server: look around, move, talk to someone, trade, read a book, keep a ledger, run a script, remember.
  - Each NPC turn is a Hermes call through the multiplexing gateway (`/p/<npc>/v1/...`), with one session per NPC per day. Hermes keeps each NPC's memory.
- **Visitors:** simulated travellers, some of them adversarial (prompt attacks and abuse that Vela should stop). A human can also join from the UI and talk to any NPC.

## Accuracy (must not drop as the town grows)

- **Work checks:** ledger totals against the known answers; clockmaker scripts pass their tests; archivist answers against the lore facts; gazette stories against what actually happened in the world log.
- **Consistency:** a D3 persona-fit check on a sample of replies; a world-fact check (Vela span check for claims that contradict the world state).
- **Guard:** catch rate on the planted attacks, and false blocks on normal visitors.

## Calibration (Phase 2, then pause for OK)

- **Sweep:** active NPCs N = 8, 16, 24, 32, 48, 64, each run for a fixed in-game day with the same seeded events.
- **Pass rule:** per-NPC decode median ≥ 50 tok/s; TTFT p95 ≤ 3 s; accuracy within 2 points of the N = 1 baseline; no preemptions.
- **Output:** the highest N that passes becomes the demo size. Curves and a short report go in `results/`.
- **Baseline:** model-bench multiuser, 2026-12-09, FP8 + MTP. At 4k-token prompts each user gets 131 tok/s with 8 users and 48 tok/s with 32.

## UI (Phase 3; React + Arc, like the earlier demos)

1. **Town map:** an original flat 2D map with NPC markers, speech bubbles, and the director's event banner.
2. **NPC cards:** role, where they are, current activity, context fill bar, requests, TTFT, tok/s, cache hit, route mix, tasks passed or failed. Click a card for the NPC's live transcript.
3. **Machine:** GPU busy, VRAM, power, CPU, RAM including the KV tier; total output and prefill tok/s, KV use, prefix-cache hit, running and waiting requests, MTP acceptance.
4. **Routing:** a flow from requests to decisions to models, plus a live log of the router's choices.
5. **D3 and Vela:** each question, p(yes) against its threshold, and the outcome; blocked visitor messages.
6. **Director timeline:** the story threads, events and interventions.
7. **Capacity:** the benchmark of the model server, with its conditions.

## Phase 4

A 1–2 hour soak test, and one-command `up` and `down` scripts.
