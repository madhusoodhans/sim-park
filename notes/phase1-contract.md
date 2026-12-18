# Phase 1 (Easy) contract

Shared by the four Phase 1 workstreams. Story: `notes/escape-story.md` (build ONLY the "Difficulty: Easy" section at its top).
If you need to change this contract, keep it backward compatible and write the change at the bottom under "Changes".

## Ground rules (all workstreams)
- Work ONLY in `/home/madhu/escape-sim-park`. Never touch `~/agent-fleet`, `~/sim-park`, any process or container whose name does not start with `escape-`, or ports outside 8690-8697 / 15899 / 15700. **Never** run `deploy/serve_*.sh`, `docker stop/rm/restart` on `fleet-*` containers, or anything that restarts the GPU models (`fleet-qwen4` :8680, `fleet-pico` :8682). The live Sim Park demo runs on the same machine and must not be disturbed.
- Do not git commit; the lead merges and commits.
- Edit only the files your workstream owns (table below). If you need a change in someone else's file, write it in your final report instead.
- Dev town load: keep `n_active` at 3 (turn_pause_s 8). Don't run load tests.
- UI builds: always `flock /home/madhu/escape-sim-park/data/ui-build.lock -c 'cd /home/madhu/escape-sim-park/ui && npm run build'` (two workstreams build into the same `web/`). Then `ui/run.sh` restarts the dev UI server on :8690 (safe).
- Screenshots: `.venv/bin/python scripts/shot.py OUT.png "/" --wait 20 [--keys ...] [--js ...]` (logs in with the dev key; WebGL is software, so wait long enough). Save screenshots under `/tmp/claude-1001/s/815554959552/scratchpad/`.
- UI copy: sentence case, no em dashes, original names and art only (no references to existing games). Arc components are in `ui/src/components/arc/`; use the semantic CSS tokens.

## File ownership
| Workstream | Owns |
|---|---|
| **A game shell (UI)** | `ui/src/**` EXCEPT `ui/src/walk/**`, `ui/src/names.ts`, `ui/src/townart.tsx`, `ui/src/avatar.tsx`; plus `ui/serve.py`, `ui/index.html`, `ui/src/game/**` (`bus.ts` exists: keep its exports) |
| **B story engine + content** | `town/**` EXCEPT `town/guard.py`; `content/**` EXCEPT `content/guard_eval*.json`, `content/routing_eval*.json`; Hermes profile rebuilds; restarts of the dev engine/gateways (`town/up.sh`); new `scripts/play_easy.py` |
| **C routing + guard** | `router/**`, `town/guard.py`, `content/guard_eval*.json`, `content/routing_eval*.json`, new `scripts/guard_eval.py`, `scripts/routing_eval.py`; restarts of the `escape` router stack only (`router/up.sh`) |
| **D map + 3D** | `ui/src/walk/**`, `ui/src/names.ts`, `ui/src/townart.tsx`, `ui/src/avatar.tsx`, `ui/public/assets/**` |

## Player identity
`ui/serve.py` (A) adds header `X-Player: <escape_vid cookie>` to every request it proxies to the engine (`/w/*`). The engine (B) reads it; missing header = player `"local"`. All game state is per player.

## Game API (engine :8691, reached from the browser as `/w/api/...`)
`GET /api/game` (cheap; the UI polls it every 1 s while playing):
```json
{
  "player": "a1b2c3", "difficulty": "easy",
  "status": "title | intro | playing | paused | won",
  "day": 1, "loop_seconds": 480, "elapsed_s": 123.4, "remaining_s": 356.6,
  "clock": {"hour": 9.69, "text": "09:41"},
  "keys": [{"id": "reel", "n": 1, "name": "The reel number", "place": "library", "place_name": "Library",
            "holder": "grace", "holder_name": "Grace Hall", "status": "locked | in_progress | earned", "hint": "Ask Grace about 1987."}],
  "keys_earned": 0,
  "objective": "Ask around: why is today repeating?",
  "projector": {"place": "theatre"},
  "events": [{"id": 7, "ts": 1797600000.0, "kind": "key_started | key_earned | loop_reset | won | note", "text": "Key 2 of 5: the deposit box."}],
  "ending": null
}
```
- Loop clock: 06:00 at `elapsed_s = 0` to 24:00 at `elapsed_s = loop_seconds` (default 480). `elapsed_s` only advances while `status == "playing"`.
- When `elapsed_s >= loop_seconds` (checked lazily on any call): `day += 1`, clock back to 06:00, keys `in_progress` -> `locked`, event `loop_reset`. Earned keys stay. Easy has no loop limit.
- `events`: the last 20, ids increasing; the UI toasts ids it has not seen.
- `ending` when won: `{"id": "escape", "title": "...", "text": "...", "days": 2, "play_seconds": 811}`.

`GET /api/game/content` (static): `{"title": "Escape Sim Park", "tagline": "...", "intro": [{"text": "...", "place": "garage"}], "controls": [["Arrow keys", "walk"], ...], "difficulties": [{"id": "easy", "name": "Easy", "available": true}, {"id": "medium", "available": false}, {"id": "hard", "available": false}]}`

`POST` (all return the `GET /api/game` body, or `{"ok": false, "error": "..."}`):
- `/api/game/new` `{"difficulty": "easy"}`: fresh state, status `intro`.
- `/api/game/start`: intro done, status `playing`, clock starts at 06:00.
- `/api/game/pause`, `/api/game/resume`: stops / restarts this player's clock (the shared town keeps running).
- `/api/game/restart_loop`: back to 06:00, `day += 1`, in-progress keys reset.
- `/api/game/quit`: status `title` (state kept, so the title screen offers Continue when `day > 1 or keys_earned > 0 or elapsed_s > 0`).
- `/api/game/projector`: with all 5 keys earned -> status `won` + `ending`; otherwise `{"ok": false, "missing": ["reel", ...], "text": "The projector needs all five keys."}` (plus the game body under `"game"`).

Chat (existing `POST /api/player/say`, stream and non-stream): unchanged request. NPC sessions are per player. The final event / response gains `"game": {"key_started": "<id>|null", "key_earned": "<id>|null"}`. The walk view emits `EV.refresh` after each finished reply.

## NPCs
- New villains (hidden role; the API must NOT expose "villain"): `gideon` (City Hall), `dolly` (Supermarket), `pip` (Café), `marguerite` (Theatre). Key holders: `grace` (Library), `michael` (Bank), `helen` (Tech Office), `george` (Hospital, patient), `karen` (Police Station). They and the villains are "stationed": always at their place in `/api/npcs` during a loop, even when not in the active agent loop.
- Place ids do not change. Display names change in content: `gym` -> "Motel", `restaurant` -> "Diner".

## UI events (`ui/src/game/bus.ts`)
`G` = {status, hour, paused, game}, written by A, read by D. Events: `game-pause` (A->D), `game-projector` (D->A), `game-edge` (D->A), `game-toast` (any->A), `game-refresh` (any->A), `game-state` (A->D).
- Esc: A owns it. If a text input/textarea is focused, A ignores Esc (the walk chat uses it to release focus). Otherwise Esc opens/closes the pause menu.
- D removes the old world pause (P key, `/api/control` paused) from the walk view; pause is per player now.

## Changes
**B (story engine), implemented:**
- `GET /api/game` for a player with no game returns `status: "title"` (not persisted). `POST /api/game/new` creates it (status `intro`). `start` also acts as resume when status is `paused`/`title`; `resume` works from `paused`/`title`. `restart_loop` needs a started game. `projector` when not `playing` returns `{"ok": false, "error": "not playing"}`.
- Earned keys carry an extra field `item` in `keys[]` (e.g. "the reel number R-87-14"); unearned keys have none.
- Test-only override: `POST /api/game/new {"difficulty":"easy","loop_seconds":20}` (min 5) or env `ESCAPE_LOOP_SECONDS` for the default. Used to test rollover/pause; the UI never sends it.
- Chat: the final stream event is `{"type":"done","reply":...,"game":{"key_started":id|null,"key_earned":id|null},"meta":{...,"game_d3":{"d3":p,"key":id}|null}}`; the non-stream response has the same `game` and `meta.game_d3`. Blocked replies also carry `"game"` with nulls. Nothing is tracked unless the player's status is `playing`.
- X-Player is sanitised to `[A-Za-z0-9_-]`, max 40 chars. NPC sessions are per player and per game day (a loop rollover gives holders a fresh memory).
- Stationed NPCs (key holders + villains, see `content/escape.json` and `content.stations()`) are NOT in the agent loop any more: they stand at their place all game long (`active: 1`, a working `activity`). `/api/world` `active` lists only agent-loop NPCs. No villain role is exposed anywhere in the API.
- Content: gym -> "Motel", restaurant -> "Diner" in all content text (ids unchanged); `content/escape.json` holds the intro, keys, holder/helper/villain quest lines and ending. `scripts/play_easy.py` is the automated Easy playthrough.
- Operational: after killing the dev engine wait until the pid is gone (it can take ~30 s to stop) before `town/up.sh`, otherwise up.sh sees the old pid as alive and starts nothing.
