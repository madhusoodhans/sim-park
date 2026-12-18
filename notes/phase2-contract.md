# Phase 2 contract: looks, graphics, conversations

Builds on Phase 1 (Easy is playable: `notes/phase1-contract.md` still applies, including ALL its ground rules: never touch `~/agent-fleet`, `~/sim-park`, `fleet-*` containers or the live ports; no git commits; UI builds only through the `flock` command; screenshots with `scripts/shot.py`). Medium/Hard mechanics (moving keys, fake keys, stealing) are NOT part of Phase 2.

Shared GPU: the dev town runs at `n_active` 3 with `turn_pause_s` 8. Keep it there. Any new LLM feature must be rate limited (see G) and use the dev meter `http://127.0.0.1:8693/a/<agent>/v1/...` through the router (`town/npc`), never Qwen4 :8680 directly.

## File ownership
| Workstream | Owns |
|---|---|
| **E characters** | `ui/src/walk/Humanoid.tsx`, `ui/src/avatar.tsx`, `ui/public/assets/characters/**`, `ui/public/assets/licenses/**`, `ui/public/assets/manifest.json`, new files `ui/src/walk/people/**`; in `Walk.tsx` only the `Npc` and `Player` components |
| **F graphics** | `ui/src/walk/Sky.tsx`, `Scenery.tsx`, `Props.tsx`, `Kit.tsx`, `Inst.tsx`, `textures.ts`, `quality.ts`, `Landmarks.tsx`, `cityDims.ts`, `world.ts`, `walk.css`, `ui/public/assets/city/**`, new files `ui/src/walk/gfx/**`; in `Walk.tsx` only `Lighting`, `Post`, `LowMaterials`, `AutoQuality` and the `<Canvas>` setup |
| **G conversations** | `town/**`, `content/**` (except the guard/routing eval files), `ui/src/walk/Chat.tsx`, `ui/src/walk/Labels.tsx`, `ui/src/walk/Radar.tsx`, new files `ui/src/walk/talk/**`; in `Walk.tsx` only the chat/near/inbox wiring; engine/gateway restarts (`town/up.sh`, wait for the old engine pid to exit first) |

`Walk.tsx` is shared: make small, separate edits to your own parts only, and always re-read the file right before editing it (another workstream may have changed it). Never reformat or reorder the file.

## Performance budget (software WebGL in screenshots is NOT representative; measure with `renderer.info`)
Expose `window.__gfx = () => ({ calls, triangles, textures, geometries, quality })` (F creates it; E and G read it). Targets at the default ("medium") preset, camera at the spawn point looking down the high street: draw calls <= 450, triangles <= 1.5 M, new downloaded assets <= 20 MB in total for Phase 2. "low" stays as light as today. Use instancing / merged geometry / LODs for anything repeated.

## Art rules
Original look only: no imitation of any existing game, film or brand (names, logos, characters, map, UI). Assets must be CC0 (or written by us); put each pack's license file in `ui/public/assets/licenses/` and list it in `ui/public/assets/licenses/README.md` (source URL, author, license).

## G API (conversations)
All per player (`X-Player`; the UI proxy adds it). Code: `town/talk.py`, endpoint in `town/api.py`, UI in `ui/src/walk/talk/`, check script `scripts/talk_check.py`.

**`POST /api/player/near`** (extended; the old body `{"npc": id}` still only warms that NPC). Ambient body: `{"npcs": [{"id": "gideon", "d": 8.0}, ...]}` = the people the client renders within about 50 m with their distance in metres. The UI sends it every 4 s while `playing`, not paused, no chat open, and no approach under way. Response (never blocks on the model):
```json
{"scene": null, "approach": null, "pending": false, "quiet": null}
```
- `pending: true`: a scene or an approach is being generated (one model call); the next poll returns it once (kept 30 s). `quiet` is a reason string when nothing can happen (`"not playing"`, `"chatting"`).
- `scene`: `{"id", "place", "place_name", "kind": "hint|villain|chatter", "lines": [{"npc", "name", "text"}, ...3-5], "cached": bool, "ms"}`. Trigger: 2+ people of one place within 20 m of the player. `hint` points toward the player's current key (helper present), `villain` shows a villain misleading someone, else small talk. One LLM call (`/a/scene/v1/chat/completions` on the meter, model `town/npc`, thinking off, max_tokens 250, JSON), cached per (place, key stage, up to 2 variants), so repeats and other players cost nothing. Limits: 1 scene per player per 60 s and per (player, place) per 180 s. The scene is logged as a town event `kind: "scene"` (text `Name: line | Name: line`).
- `approach`: `{"id", "npc", "name", "kind": "helper|villain", "line", "stay_s": 20, "ms"}`. Needs 30 s of play, 120 s since the last approach, a candidate 7-50 m away: a helper of the current key (or a companion at the key's place), every third approach a villain. The opening `line` is one turn in that NPC's per-player visitor session (Hermes visitor gateway), so `POST /api/player/say` to the same NPC continues it. Logged as event `kind: "approach"`. The NPC is NOT moved in the shared town: the client walks it to ~2.4 m from the player (`Npc` target override in `Walk.tsx`), shows the line as a bubble, seeds the chat thread (`seedThread` in `Chat.tsx`) and sends it back to its place after `stay_s` (or 4 s after the chat ends).
- A global cap of `TALK_GEN_PER_MIN` (8) generations per minute for the whole town; env overrides `TALK_SCENE_PLAYER_GAP`, `TALK_SCENE_PLACE_GAP`, `TALK_APPROACH_GAP`, `TALK_APPROACH_FIRST`.

**`GET /api/talk/stats`**: counters (`scenes_generated`, `scenes_cached`, `scenes_delivered`, `approaches`, `errors`, p50 ms).

```
curl -s -X POST localhost:8691/api/player/near -H 'X-Player: p1' -H 'content-type: application/json' \
  -d '{"npcs":[{"id":"gideon","d":8},{"id":"laura","d":9.5}]}'
```

**Overheard**: no server work. The UI shows NPC to NPC `say` events (speaker within 20 m) and scene lines in an "Overheard" card (last 6) and as speech bubbles that fade after a few seconds.

**Content changes (for E and F):** `content/escape.json` has `companions` (cathy at the Cafe, laura City Hall, monica Hospital, richard Library, diana Bank, nick Tech Office, andrew Police Station): stationed like key holders (always at their place, out of the agent loop), so every key place has 2+ people. That is 7 more people rendered in town at all times (16 stationed in total). `tutorial.beats` drives Cathy's first reply (all beats, 3-4 sentences, the yellow beanie stranger is Pip). `Npc` position overrides for an approaching NPC live in the `targets` memo of `Walk.tsx` (`talk.spot`).
