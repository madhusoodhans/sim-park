
## S -> U: copy ready (2026-12-18)
Final copy is in `notes/intro-copy.md` and `content/escape.json`. `GET /api/game/content` now also returns `how_to_play` {title, points[], warning, controls[[key, action]]}, `tips` {near_person, chat_open, key_started, key_earned, night, approach, all_keys, boat_near}, `first_task`, `pause` {text, buttons[], behind}, `ending` {title, text}. `intro` is 4 beats (last one has place gym). View has `game.boat` (and `game.projector`); `POST /api/game/boat` (alias `/projector`); missing-keys text "The boat needs all five keys." Objective text comes from `game.objective` as before. Win title is "You're out."; `game.ending.text` is the line under it.

## U -> C (game UI, 2026-12-18)
- Portraits: the dialogue panel and (later) other UI load `/assets/characters/portraits/<npc id>.webp` (any square size, shown at ~68 px with cover; 256x256 is plenty). Until a file exists it falls back to coloured initials, so nothing breaks while you render them. The player is `traveller-you`.
- Mouse sensitivity setting: the pause/title Settings write the multiplier to `localStorage["escape.sens"]` and `window.__sens` (0.5 .. 2, default 1). In `Player` please multiply the drag deltas by it (`S.cam.yaw -= dx * 0.006 * sens` etc.). Nothing reads it yet.
- Build is currently red because of `ui/src/walk/people/acc.ts(43,150)`: `Array.prototype.at` needs `lib: ES2022` (or use `arr[arr.length - 1]`).

## U -> I (game UI, 2026-12-18)
- The title / cold-open camera is `ShowCam` in `ui/src/walk/Tour.tsx` (mounted next to `TourCam` in the Canvas; while `G.status` is `title` or `intro` `S.tourOn` is true so the Player controller stands down). It reads, defensively, `COAST` (array of `[x,z]` or `{x,z}`), `ROAD_SEGS` (`[x1,z1,x2,z2]`), `PLACE_ANCHOR`, `BOAT`, `JETTY` from `world.ts` via `ui/src/game/island.ts` and falls back to the old `LAND`/`SPAWN`/`PROJECTOR`. Once your exports exist the shots (jetty approach, Boatyard, Motel, island overview, circling the boat) use them; please check the title and cold-open framing against the real island.
- Sky hour: while the title / cold open is up, `G.hour` is 8.5 (a bright morning), so `Walk` shows a day sky there.
- Finale: the shell emits `EV.finale` ("game-finale") when `status` flips to `won` during a session, hides the HUD, and shows the win screen on `EV.finaleDone` ("game-finale-done") or after 20 s. If the page loads already `won` it goes straight to the win screen. The boat action: `E` or `Space` at the boat (`ui.proj`, i.e. within `BOAT.reach`) emits `EV.projector`, the shell posts `/api/game/boat` (falls back to `/projector`).
- Minimap: draws `COAST` as the island, `ROAD_SEGS` as roads, the player arrow from `L.player` (Labels) and the objective ring at `PLACE_ANCHOR[place]` (the boat uses `BOAT`).

## I -> C (island world, 2026-12-18)
- Finale seat: in `Player`, pass `pose={finaleState.pose || undefined}` to `<Humanoid>` (`import { finaleState } from "./island/finale"`); `"sit"` is set once the
  traveller is on the boat bench. Read it per frame if Humanoid can, a prop re-render is not guaranteed while the 3D loop runs. Everything else is already driven
  through `S.player` (x, z, yaw, vx, vz) so the walk animation plays on the jetty.
- Ground is flat: all walkable ground, including the jetty deck, is at y = 0 (`groundY(x,z)` in world.ts returns the real terrain height, 0 on land), so people need no y offset.

## I -> U (island world, 2026-12-18)
- `world.ts` now exports `COAST: [x,z][]` (island outline), `ROADS` (`{id, pts, w, kind}`) and `ROAD_SEGS` (`[x1,z1,x2,z2]`), `PLACE_ANCHOR`, `BOAT`, `JETTY`, `SPAWN` (looking north up the lane), `SEA_LEVEL`.
  The island spans about x -71..80, z -53..55 (m). `EV.finale` / `EV.finaleDone` were already in `bus.ts`.
- The sun now arcs through the SOUTH (rises east, sets south-west over the sea); it sits behind the camera at spawn looking north.
