# Questopia build contract (Phases 1–2)

Read PLAN.md first. Everything is local. Nothing may call external APIs or the internet at run time.

## Running services (do NOT stop, restart or reconfigure them unless this file says so)

| Service | Address | Notes |
|---|---|---|
| Qwen4 (vLLM), GPU | 127.0.0.1:8680 | `fleet-qwen4`. All NPC and director turns. `/metrics` is Prometheus text |
| vela3.1-pico-150m (GPU) | 127.0.0.1:8682 | `fleet-pico`. D3 routing signals and `town/judge`. About 0.7 GB, ~20 ms per decision. The Qwen3.5-4B (:8681) and GPU vela3-flash (`fleet-vela3`) are GONE: a second big GPU process deadlocked Qwen4 |
| vLLM-SR router | 127.0.0.1:15899 | Prometheus server for the stack at 127.0.0.1:16090. Router metrics at 127.0.0.1:16190/metrics (other stacks on the machine answer on other ports; the collector refuses them). `town/guard` runs vllm-sr/vela3.1-fast on CPU inside the router container (~200 ms) |
| Metering proxy | 127.0.0.1:8693 | `meter/proxy.py`, restart with `meter/run.sh`. `/a/<agent>/v1/...` goes to the router. Rows in `data/meter.db` table `req`, ring at `GET /recent?since=<id>` |
| Hermes gateway (v1.0.0, multiplexed) | 127.0.0.1:8695 | Villagers and director: `HERMES_HOME=hermes/home` in this folder. Players' chats go to a second gateway without memory or tools on 127.0.0.1:8696 (`town/visitor_home.py`). Key in `hermes/home/.town-key` (never print it) |

**Calling an NPC:** `POST http://127.0.0.1:8695/p/<npc_id>/v1/chat/completions`
- Header `Authorization: Bearer <key>`
- Header `X-Hermes-Session-Id: <npc_id>-d<day>` (one session per NPC per in-game day). Players' chats use `<npc_id>-d<day>[-r<run>]-visitor[-m<mystery>]-u<player>-...` on the visitor gateway: retention and deletion find them by `-visitor` and `-u<player>-`, so keep both
- Body `{"model": "<npc_id>", "messages": [{"role": "user", "content": "<what the NPC perceives / is told>"}]}`. Hermes keeps the history for the session.
- Works today for profile `mira`: about 1–2 s per turn.

**Each NPC profile** lives in `hermes/home/profiles/<npc_id>/`. Create it with `HERMES_HOME=... hermes profile create <npc_id> --no-alias --no-skills --description "..."`, then:
- **`config.yaml`:** append to what `create` writes:
  ```yaml
  model: {provider: town, default: town/npc, api_mode: chat_completions}
  providers:
    town:
      api: http://127.0.0.1:8693/a/<npc_id>/v1
      api_key: local-no-key
      extra_body: {max_tokens: 4096, metadata: {town_role: npc}}    # director: max_tokens 12000, town_role: director
  platform_toolsets: {cli: [memory], api_server: [memory]}          # plus the town MCP tools
  mcp_servers: {town: {url: http://127.0.0.1:8692/mcp/<npc_id>}}    # check Hermes docs: website/docs/user-guide/features/mcp.md
  ```
- **`.env`:** `API_SERVER_KEY=<same key>`, chmod 600. Without it, `/p/<npc_id>` answers `gateway_auth_failed`.
- **`SOUL.md`:** persona, written from the content files.
- **Known gotchas:**
  - Hermes sends no `max_tokens`. Without `extra_body.max_tokens` the router answers `no_eligible_model`.
  - Router entrypoints: `town/npc` (chat, Qwen4 only; D3 picks thinking on/off), `town/judge` (pico, GPU) and `town/guard` (Vela, CPU) (Decision API).
  - After adding profiles, the running gateway must serve them. See `website/docs/user-guide/multi-profile-gateways.md` (re-scan or attach). Restart it only if needed: kill the PID in `data/gateway.pid`, then `setsid nohup hermes gateway run`.

**D3 / Vela calls** (always through the proxy, so they are metered):
- `POST http://127.0.0.1:8693/a/<caller>/v1/systemone`
- Body `{"model": "town/judge" | "town/guard", "state": "<text or JSON>", "questions": {"<id>": {"type": "noul" | "choice" | "score", "instructions": "...", "criteria": {...}}}}`
- Answers look like `{"answers": {"<id>": {"type": "noul", "noul": p_yes} | {"type": "choice", "choice": key, "probabilities": {...}}}, "routing": {...}, "ms": ...}`

## Python

Use the shared venv `~/agent-fleet/.venv` (uv, Python 3.12): `VIRTUAL_ENV=~/agent-fleet/.venv uv pip install <pkg>`. It already has aiohttp, pyyaml and psutil. Pin new packages in `requirements.txt`. For the MCP server, use the official `mcp` package (streamable HTTP).

Code sandbox: `docker run --rm --network none --memory 512m --cpus 1 python:3.12-slim` (pull it if missing).

## Layout and ownership

| Path | Owner | What |
|---|---|---|
| `content/` | content agent | Town data and ground truth (schemas below) |
| `town/` | engine agent | World, MCP server (:8692), engine loop, director, visitors, checks, control API (:8691) |
| `telemetry/` | telemetry agent | Collector + API (:8694), extensions to `meter/` |
| `calib/` | engine agent | Calibration runner |
| `data/` | shared | Runtime databases and logs (git-ignored) |

## Content schemas (`content/*.json`, made by the content agent, read by the engine)

- **`town.json`:** `{"name": "Questopia", "places": [{"id", "name", "kind", "x", "y", "w", "h", "description"}], "start_day": 1}`. Map coordinates are on a 1000×700 grid.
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
| `events` | id, ts, day, hour, kind (`say` \| `move` \| `trade` \| `work` \| `director` \| `visitor` \| `guard` \| `judge` \| `system`), npc, target, place, text, data_json, player |
| `npc_state` | npc, active, place, activity, mood, money, updated_ts |
| `checks` | id, ts, npc, kind (`ledger` \| `code` \| `lore` \| `persona` \| `fact` \| `guard`), passed, score, detail_json, n_active (the town size when the check ran), player |
| `runs` | id, started_ts, ended_ts, n_active, seed, note |
| `inbox` | id, ts, to_id, from_id, from_name, text, kind, read, player |
| `presence` | player, place, x, z, since, seen, talking_to, talk_ts, mystery (JSON), mystery_k: one row per player |
| `player_turns` | id, ts (epoch, when the line arrived), npc, outcome (`ok` \| `blocked` \| `guard_error` \| `upstream_error` \| `client_gone` \| `rejected`), guard_ms, first_word_s (arrival to first visible reply text, guard and queue included; NULL if none), total_s. One row per player line, no player id. Refused lines (too long, too fast, town full) count as `rejected`, at most one row per second and player |

**Private rows:** `player` in `events`, `checks` and `inbox` is NULL for public rows, else the id of the player the row belongs to. `?` = private but nobody's (rows from before the column existed, and tool queries made in a player's chat): only the owner sees them. Everything a player types or is told is private, and only public rows may go into a prompt (NPC recap, director summary, judge sampler). The id never leaves the engine: responses drop `player` and carry `"mine": true` on the caller's own rows.

**Retention:** rows of `events`, `checks`, `inbox`, `visitors`, `tasks`, `player_turns` (and `presence` rows not seen) older than `ESCAPE_KEEP_DAYS` (30; 0 = for ever) are deleted hourly in small batches. `game`, `access_log` and `leaderboard` are never touched. Player conversations in the visitor gateway (`-visitor...-u<player>-...`) of the same age are deleted daily through its API.

## Telemetry API (`127.0.0.1:8694`, JSON; SSE at `/api/stream`)

| Endpoint | What |
|---|---|
| `/api/overview` | Latest machine sample (GPU busy %, VRAM, power, CPU %, RAM incl. KV offload, per-server running/waiting, KV usage %, prefix hit %, prompt/gen tok/s, MTP acceptance) |
| `/api/agents` | Per agent over a window: requests, ctx tokens last/max, context-fill % vs 131072, cached %, TTFT p50/p95, decode tok/s p50/p05, route mix, judge/guard calls |
| `/api/timeseries?metric=&window=` | Time series for one metric |
| `/api/routing?window=` | Request → decision → model counts, plus recent decisions |
| `/api/decisions?since=` | D3 / Vela calls: question ids, probabilities, outcome, caller |
| `/api/capacity` | `benchmark` (newest file in `results/bench/`), `max_active` (TOWN_MAX_ACTIVE) and `sweeps` (old runs in `results/calib/`, for history only) |
| `/api/router_config` | Routing setup parsed from `router/config.yaml`: recipes, signals, decisions, models (GPU or CPU) |

`/api/overview` also has `d3`: `{"gpu": {calls_per_s, ms_p50, ms_p95}, "cpu_guard": {...}}` over the last 60 s from `data/meter.db` table `dec` (`town/judge` = pico on GPU, `town/guard` = Vela on CPU). `ram.containers_gb` has `qwen4`, `pico`, `router`.

## Town API additions (`127.0.0.1:8691`)

- **Who asks:** `X-Player: <id>` without `X-Role: owner` is a player. `X-Role: owner`, or neither header (a local tool), has full access. Players get 403 `owner_only` on `control`, `run/*`, `director/event`, `keepers/check`, `checks`, `threads` and `npc/<id>/mind`, public rows plus their own everywhere else, and no `check` events on the stream.
- **Errors:** `{"error": code, "message": "<plain sentence>"}`. 400 `bad_request` (malformed JSON, wrong types, NaN, unknown NPC), 400 `too_long` (+ `limit`), 403 `owner_only`, 413 `too_large` (body over 16 KB), 429 `slow_down`. Query integers are clamped (`limit` 1..500).
- `GET /api/events?since=&limit=&npc=&kind=&before=&desc=1`: filters by NPC and kind, `before=<id>` pages back, `desc=1` is newest first.
- `GET /api/npc/<id>`: the NPC's content profile (id, name, role, job, persona, speech_style, tier, home, work, goals, skills, `home_place`) plus `state` and the last 50 `events` where they are `npc` or `target`.

## Live and mind additions

- Metering proxy `GET :8693/inflight` -> `{agent: {"since": ts, "decision": "chatter"|null, "phase": "prefill"|"decoding", "count": n}}`. Chat requests only; entries are removed in a `finally`, so they cannot leak. `decoding` starts when the first streamed chunk arrives.
- `/api/overview` gains `live: {"generating": <agents with a request in flight>, "agents": {agent: {"since_s", "phase", "decision"}}}` and `totals.tokens: {gen_tps, prompt_tps, prompt_cached_pct, prompt_computed_tps}` (computed = prompt_tps x (1 - prefix hit)). `/api/agents` entries gain `live` ("generating" | "prefill" | null) and `last_turn_ago_s`.
- `GET :8691/api/npc/<id>/mind?limit=60&since=<msg id>` reads the NPC's Hermes `hermes/home/profiles/<id>/state.db` read-only and returns `{"npc", "session", "session_tokens", "session_input_tokens", "session_output_tokens", "compressions", "items": [{"id", "ts", "kind": "perceive"|"think"|"act"|"result"|"speak", "text", "tool", "args"}]}`, newest last. `perceive` = user message, `think` = assistant reasoning, `act` = a tool call (`tool` short name, parsed `args`), `result` = tool output (wrapper stripped, 300 chars), `speak` = final assistant text. Texts are cut at 600 chars. System prompts and compaction summaries are skipped. Works for `director` too. 404 for unknown ids.


## Walk the town (3D player) additions

**Services:** a second Hermes gateway, the *visitor gateway*, on 127.0.0.1:8696 (`hermes/home-visitor/`, pid `data/gateway_v.pid`, log `logs/gateway_v.log`, built by `python -m town.visitor_home`, started by `town/up.sh`). Only player conversations use it (`TOWN_VISITOR_GATEWAY`). Reason: the NPC gateway on :8695 is one Python process shared by 48 loops at ~90% CPU, and a player turn waited ~4.6 s in it before its first model call (0.2 s when the town is paused). Profiles there are copies of the main ones **without** the memory tool and folder (one player's words must not reach another), and their MCP address is `/mcp/<npc>/visitor`, so what is looked up in a chat stays private. An older home is repaired: its links to the shared memories are removed, the memories stay. Rebuild/restart it whenever profiles or MCP tools change (`town/up.sh` does both unless `RESTART_GATEWAY=0`).

**Keepers (`content/keepers.json`, `content/keeper_qa.json`):** one NPC per place keeps it 07:00-19:00 (engine moves them there, `move_to` elsewhere answers "You are minding the <place> until evening."). MCP tool `shop_info(place="")` returns prices, stock, hours and facts (default: the keeper's own place). Keeper perception line: "You keep the <place>. For prices and stock use shop_info."

`GET :8691/api/keepers` -> `[{place, place_name, npc, npc_name, title, hours, items: [{name, price (dollars), price_text, unit, in_stock}], notes: [..]}]`

**Player presence (per player):** `POST /api/player/move {"place": id|null, "x", "z"}` (call ~1/s while moving) stores presence; `GET /api/player` -> `{place, x, z, since, talking_to}`. NPCs at the player's place are told once per arrival "A traveller is standing here." and may greet with say("player", ...): each player there gets their own private copy. `say(to="player")` is allowed when the player spoke to that NPC < 90 s ago or the player is at the NPC's place (presence reported < 45 s ago). Greetings (only the caller's): `GET /api/player/inbox?since=<id>` -> `[{id, ts, npc, name, text, kind: "greet"|"reply"}]` and SSE event `player_msg` on `/api/stream` (same object). Answers to the player's own lines come back in the chat call, not the inbox.

**Chat:** `POST /api/player/say {"npc", "text", "stream": true}` -> `application/x-ndjson`, one JSON per line:
`{"type":"status","phase":"guard"|"queued"|"thinking"|"tool","tool"?}`, `{"type":"blocked","verdict","reply","guard"}` (ends), `{"type":"token","text"}`, `{"type":"done","reply","meta":{decision, guard:{verdict,p,ms,device:"cpu"}, tools, ttft_s, total_s, decode_tps, prompt_tokens, session}}`, `{"type":"error","error","reply","code"?}` (`code: "guard_error"`: the safety check gave no usable verdict within 8 s and the line was not sent). `done` may carry `notice`: the answer to a key could not be checked, say it again. An empty line about once a second while waiting keeps the connection honest: skip it. `meta.session` is an opaque tag. Without `stream` it returns `{"blocked", "reply", "meta"}` as before. One session per player, NPC and day (`<npc>-d<day>-r<run>-visitor...-u<player>-...`), so the NPC remembers the visit.

**Limits:** 300 characters per line (after trimming), one line in flight per player (429), `TOWN_LINES_PER_MIN` 20 per player, `TOWN_MAX_REPLIES` 12 player replies in flight in the whole town, `TOWN_TURN_TIMEOUT_S` 90. Two players at one NPC do not wait for each other. When a player closes the chat the reply still ends on the server (a key is kept), and the player can talk to somebody else after about a second.

 `POST /api/keepers/check {"n": 40}` runs the keeper questions through this path and logs checks of kind `keeper`.

**Guard:** fails closed (`TOWN_GUARD_TIMEOUT_S` 8, waiting for a slot included); background judging may use one of the four slots. The Vela guard (CPU) has the same 3 questions in one call; the `offworld` wording was narrowed (modern/real-world things; town news, gossip, history, prices, illness are normal). Measured on `content/visitors.json` + 30 player questions: catch 74% -> 87%, false blocks 7% -> 0% (visitor lines) and 13% -> 0% (player questions).
