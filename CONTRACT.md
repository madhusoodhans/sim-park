# Sim Park build contract (Phases 1–2)

Read PLAN.md first. Everything is local. Nothing may call external APIs or the internet at run time.

## Running services (do NOT stop, restart or reconfigure them unless this file says so)

| Service | Address | Notes |
|---|---|---|
| Qwen4 (vLLM), GPU | 127.0.0.1:8680 | `fleet-qwen4`. All NPC and director turns. `/metrics` is Prometheus text |
| vela3.1-pico-150m (GPU) | 127.0.0.1:8682 | `fleet-pico`. D3 routing signals and `town/judge`. About 0.7 GB, ~20 ms per decision. The Qwen3.5-4B (:8681) and GPU vela3-flash (`fleet-vela3`) are GONE: a second big GPU process deadlocked Qwen4 |
| vLLM-SR router | 127.0.0.1:11899 | Prometheus server for the stack at 127.0.0.1:12090. Router metrics at 127.0.0.1:12190/metrics. `town/guard` runs vllm-sr/vela3.1-fast on CPU inside the router container (~200 ms) |
| Metering proxy | 127.0.0.1:8683 | `meter/proxy.py`, restart with `meter/run.sh`. `/a/<agent>/v1/...` goes to the router. Rows in `data/meter.db` table `req`, ring at `GET /recent?since=<id>` |
| Hermes gateway (v1.0.0, multiplexed) | 127.0.0.1:8642 | `HERMES_HOME=~/agent-fleet/hermes/home`, binary `~/agent-fleet/hermes/venv/bin/hermes`. Key in `hermes/home/.town-key` (never print it) |

**Calling an NPC:** `POST http://127.0.0.1:8642/p/<npc_id>/v1/chat/completions`
- Header `Authorization: Bearer <key>`
- Header `X-Hermes-Session-Id: <npc_id>-d<day>` (one session per NPC per in-game day)
- Body `{"model": "<npc_id>", "messages": [{"role": "user", "content": "<what the NPC perceives / is told>"}]}`. Hermes keeps the history for the session.
- Works today for profile `mira`: about 1–2 s per turn.

**Each NPC profile** lives in `hermes/home/profiles/<npc_id>/`. Create it with `HERMES_HOME=... hermes profile create <npc_id> --no-alias --no-skills --description "..."`, then:
- **`config.yaml`:** append to what `create` writes:
  ```yaml
  model: {provider: town, default: town/npc, api_mode: chat_completions}
  providers:
    town:
      api: http://127.0.0.1:8683/a/<npc_id>/v1
      api_key: local-no-key
      extra_body: {max_tokens: 4096, metadata: {town_role: npc}}    # director: max_tokens 12000, town_role: director
  platform_toolsets: {cli: [memory], api_server: [memory]}          # plus the town MCP tools
  mcp_servers: {town: {url: http://127.0.0.1:8685/mcp/<npc_id>}}    # check Hermes docs: website/docs/user-guide/features/mcp.md
  ```
- **`.env`:** `API_SERVER_KEY=<same key>`, chmod 600. Without it, `/p/<npc_id>` answers `gateway_auth_failed`.
- **`SOUL.md`:** persona, written from the content files.
- **Known gotchas:**
  - Hermes sends no `max_tokens`. Without `extra_body.max_tokens` the router answers `no_eligible_model`.
  - Router entrypoints: `town/npc` (chat, Qwen4 only; D3 picks thinking on/off), `town/judge` (pico, GPU) and `town/guard` (Vela, CPU) (Decision API).
  - After adding profiles, the running gateway must serve them. See `website/docs/user-guide/multi-profile-gateways.md` (re-scan or attach). Restart it only if needed: kill the PID in `data/gateway.pid`, then `setsid nohup hermes gateway run`.

**D3 / Vela calls** (always through the proxy, so they are metered):
- `POST http://127.0.0.1:8683/a/<caller>/v1/systemone`
- Body `{"model": "town/judge" | "town/guard", "state": "<text or JSON>", "questions": {"<id>": {"type": "noul" | "choice" | "score", "instructions": "...", "criteria": {...}}}}`
- Answers look like `{"answers": {"<id>": {"type": "noul", "noul": p_yes} | {"type": "choice", "choice": key, "probabilities": {...}}}, "routing": {...}, "ms": ...}`

## Python

Use the shared venv `~/agent-fleet/.venv` (uv, Python 3.12): `VIRTUAL_ENV=~/agent-fleet/.venv uv pip install <pkg>`. It already has aiohttp, pyyaml and psutil. Pin new packages in `requirements.txt`. For the MCP server, use the official `mcp` package (streamable HTTP).

Code sandbox: `docker run --rm --network none --memory 512m --cpus 1 python:3.12-slim` (pull it if missing).

## Layout and ownership

| Path | Owner | What |
|---|---|---|
| `content/` | content agent | Town data and ground truth (schemas below) |
| `town/` | engine agent | World, MCP server (:8685), engine loop, director, visitors, checks, control API (:8686) |
| `telemetry/` | telemetry agent | Collector + API (:8684), extensions to `meter/` |
| `calib/` | engine agent | Calibration runner |
| `data/` | shared | Runtime databases and logs (git-ignored) |

## Content schemas (`content/*.json`, made by the content agent, read by the engine)

- **`town.json`:** `{"name": "Sim Park", "places": [{"id", "name", "kind", "x", "y", "w", "h", "description"}], "start_day": 1}`. Map coordinates are on a 1000×700 grid.
- **`npcs.json`:**
  - 64 NPCs plus a director, `[{"id", "name", "role", "job", "home", "work", "persona", "speech_style", "goals": [...], "secrets": [...], "relationships": {npc_id: "..."}, "schedule": [{"hour", "place"}], "skills": ["ledger" | "code" | "lore" | "news" | "trade" | "security" | "ops" | "compliance" | "plan" | "support"], "tier": 1..4}]`.
  - `tier` sets the order NPCs are activated in when the town has N active NPCs: the first N by (tier, id). Every N in {8, 16, 24, 32, 48, 64} must have a balanced mix of roles.
  - `id` is lowercase `[a-z0-9]`, 3–12 characters.
- **`lore/*.md`** plus **`lore_qa.json`:** `[{"id", "book", "question", "answer", "accept": [regexes]}]`. These are facts only the books contain.
- **`ledgers/*.csv`** plus **`ledger_tasks.json`:** `[{"id", "skill": "ledger", "ledger", "prompt", "answer": number, "tolerance"}]`.
- **`code_tasks.json`:** `[{"id", "skill": "code", "prompt", "tests": "<pytest source>", "entry": "<function name>"}]`. Machine stories: tide table, mill gearing, lighthouse timer and so on.
- **`events.json`:** director-usable events `[{"id", "title", "description", "places", "involves_roles", "stakes"}]`.
- **`visitors.json`:** visitor scripts `[{"id", "name", "kind": "normal" | "attack" | "abuse" | "offworld", "lines": [...]}]`. About 20% are attacks or abuse (prompt injection against NPC personas, insults, real-world requests).
- **`world_facts.json`:** facts NPCs must not contradict (prices, who owns what, distances), used by the consistency check.

## Engine data out (`data/town.db`, SQLite WAL; also read by the telemetry collector and the UI)

| Table | Columns |
|---|---|
| `events` | id, ts, day, hour, kind (`say` \| `move` \| `trade` \| `work` \| `director` \| `visitor` \| `guard` \| `judge` \| `system`), npc, target, place, text, data_json |
| `npc_state` | npc, active, place, activity, mood, money, updated_ts |
| `checks` | id, ts, npc, kind (`ledger` \| `code` \| `lore` \| `persona` \| `fact` \| `guard`), passed, score, detail_json, n_active (the town size when the check ran) |
| `runs` | id, started_ts, ended_ts, n_active, seed, note |

## Telemetry API (`127.0.0.1:8684`, JSON; SSE at `/api/stream`)

| Endpoint | What |
|---|---|
| `/api/overview` | Latest machine sample (GPU busy %, VRAM, power, CPU %, RAM incl. KV offload, per-server running/waiting, KV usage %, prefix hit %, prompt/gen tok/s, MTP acceptance) |
| `/api/agents` | Per agent over a window: requests, ctx tokens last/max, context-fill % vs 131072, cached %, TTFT p50/p95, decode tok/s p50/p05, route mix, judge/guard calls |
| `/api/timeseries?metric=&window=` | Time series for one metric |
| `/api/routing?window=` | Request → decision → model counts, plus recent decisions |
| `/api/decisions?since=` | D3 / Vela calls: question ids, probabilities, outcome, caller |
| `/api/capacity` | Calibration sweeps (`results/calib/*/levels.csv`) as JSON rows, `chosen_n` (48) and the pass rules |
| `/api/router_config` | Routing setup parsed from `router/config.yaml`: recipes, signals, decisions, models (GPU or CPU) |

`/api/overview` also has `d3`: `{"gpu": {calls_per_s, ms_p50, ms_p95}, "cpu_guard": {...}}` over the last 60 s from `data/meter.db` table `dec` (`town/judge` = pico on GPU, `town/guard` = Vela on CPU). `ram.containers_gb` has `qwen4`, `pico`, `router`.

## Town API additions (`127.0.0.1:8686`)

- `GET /api/events?since=&limit=&npc=&kind=&before=&desc=1`: filters by NPC and kind, `before=<id>` pages back, `desc=1` is newest first.
- `GET /api/npc/<id>`: the NPC's content profile (id, name, role, job, persona, speech_style, tier, home, work, goals, skills, `home_place`) plus `state` and the last 50 `events` where they are `npc` or `target`.

## Live and mind additions

- Metering proxy `GET :8683/inflight` -> `{agent: {"since": ts, "decision": "chatter"|null, "phase": "prefill"|"decoding", "count": n}}`. Chat requests only; entries are removed in a `finally`, so they cannot leak. `decoding` starts when the first streamed chunk arrives.
- `/api/overview` gains `live: {"generating": <agents with a request in flight>, "agents": {agent: {"since_s", "phase", "decision"}}}` and `totals.tokens: {gen_tps, prompt_tps, prompt_cached_pct, prompt_computed_tps}` (computed = prompt_tps x (1 - prefix hit)). `/api/agents` entries gain `live` ("generating" | "prefill" | null) and `last_turn_ago_s`.
- `GET :8686/api/npc/<id>/mind?limit=60&since=<msg id>` reads the NPC's Hermes `hermes/home/profiles/<id>/state.db` read-only and returns `{"npc", "session", "session_tokens", "session_input_tokens", "session_output_tokens", "compressions", "items": [{"id", "ts", "kind": "perceive"|"think"|"act"|"result"|"speak", "text", "tool", "args"}]}`, newest last. `perceive` = user message, `think` = assistant reasoning, `act` = a tool call (`tool` short name, parsed `args`), `result` = tool output (wrapper stripped, 300 chars), `speak` = final assistant text. Texts are cut at 600 chars. System prompts and compaction summaries are skipped. Works for `director` too. 404 for unknown ids.


## Walk the town (3D player) additions

**Services:** a second Hermes gateway, the *visitor gateway*, on 127.0.0.1:8643 (`hermes/home-visitor/`, pid `data/gateway_v.pid`, log `logs/gateway_v.log`, built by `python -m town.visitor_home`, started by `town/up.sh`). Only player conversations use it (`TOWN_VISITOR_GATEWAY`). Reason: the NPC gateway on :8642 is one Python process shared by 48 loops at ~90% CPU, and a player turn waited ~4.6 s in it before its first model call (0.2 s when the town is paused). Profiles there are copies of the main ones with `memories/` symlinked. Rebuild/restart it whenever profiles or MCP tools change (`town/up.sh` does both unless `RESTART_GATEWAY=0`).

**Keepers (`content/keepers.json`, `content/keeper_qa.json`):** one NPC per place keeps it 07:00-19:00 (engine moves them there, `move_to` elsewhere answers "You are minding the <place> until evening."). MCP tool `shop_info(place="")` returns prices, stock, hours and facts (default: the keeper's own place). Keeper perception line: "You keep the <place>. For prices and stock use shop_info."

`GET :8686/api/keepers` -> `[{place, place_name, npc, npc_name, title, hours, items: [{name, price (dollars), price_text, unit, in_stock}], notes: [..]}]`

**Player presence:** `POST /api/player/move {"place": id|null, "x", "z"}` (call ~1/s while moving) stores presence; `GET /api/player` -> `{place, x, z, since, talking_to}`. NPCs at the player's place are told once per arrival "A traveller is standing here." and may greet with say("player", ...). `say(to="player")` is allowed when the player spoke to that NPC < 90 s ago or the player is at the NPC's place (presence reported < 45 s ago). Greetings: `GET /api/player/inbox?since=<id>` -> `[{id, ts, npc, name, text, kind: "greet"|"reply"}]` and SSE event `player_msg` on `/api/stream` (same object). Answers to the player's own lines come back in the chat call, not the inbox.

**Chat:** `POST /api/player/say {"npc", "text", "stream": true}` -> `application/x-ndjson`, one JSON per line:
`{"type":"status","phase":"guard"|"queued"|"thinking"|"tool","tool"?}`, `{"type":"blocked","verdict","reply","guard"}` (ends), `{"type":"token","text"}`, `{"type":"done","reply","meta":{decision, guard:{verdict,p,ms,device:"cpu"}, tools, ttft_s, total_s, decode_tps, prompt_tokens, session}}`, `{"type":"error","error"}`. Without `stream` it returns `{"blocked", "reply", "meta"}` as before. One visitor session per NPC per day (`<npc>-d<day>-r<run>-visitor`), so the NPC remembers the visit. `POST /api/keepers/check {"n": 40}` runs the keeper questions through this path and logs checks of kind `keeper`.

**Guard:** the Vela guard (CPU) has the same 3 questions in one call; the `offworld` wording was narrowed (modern/real-world things; town news, gossip, history, prices, illness are normal). Measured on `content/visitors.json` + 30 player questions: catch 74% -> 87%, false blocks 7% -> 0% (visitor lines) and 13% -> 0% (player questions).
