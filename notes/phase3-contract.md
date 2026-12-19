# Phase 3 contract: the island overhaul

The user approved the realistic direction of the art sample (Rocketbox people, ambientCG/Poly Haven materials, HDRI sky, SSAO/bloom, AgX).
Sample code and assets: `/tmp/claude-1001/s/815554959552/scratchpad/sample-a/` (public/*.js shows the procedural buildings, props, people
loading and post stack; ATTRIBUTION.md lists sources; shots/ has the approved screenshots). Tools: portable Blender 4.5 at
`/tmp/claude-1001/s/815554959552/scratchpad/assets-research/blender/blender` (headless works), `npx fbx2gltf`, `npx @gltf-transform/cli@3.10.1`
(newer versions fail on node 18). Rocketbox download notes: `.../assets-research/rb`, `.../assets-research/rb_tree.json`.

**What the user asked for (verbatim intent):** keep the approved realistic look, but the town is now a small **island**:
- small buildings only (1-2 storeys: cottages, huts, painted plaster, timber, tiled/tin/thatch roofs, porches). No tall blocks.
- surrounded by **sea** past the roads and boundaries; open **blue sky** with a visible **sun**.
- **narrow roads, no lane markings**; island feel throughout: grass, sand, palms and shrubs, huts, fences, a harbour.
- the escape is by **boat**: the boat at the harbour needs the **5 keys** to start. When the player has them, an **animation**: the player
  boards the boat and sails away.
- drop Arc UI for the game; use game layouts. A brand-new player must understand everything (intro, what to do, how).

Ground rules from `notes/phase1-contract.md` still apply: never touch `~/agent-fleet`, `~/sim-park`, `fleet-*` containers or live ports
(8680-8687, 8642, 8643, 11899); never `pkill -f`/`pgrep -f` (use pid files in `data/`); no git commits (the lead commits); UI builds only through
`cd ~/escape-sim-park/ui && flock ../data/ui-build.lock npm run build`; the dev UI is http://127.0.0.1:8690 (access key in `ui/.access-key`,
`scripts/shot.py` and `scripts/ui_flow.py` know how to log in). Shared GPU: dev town stays at n_active 3, turn_pause_s 8.
Original look only: no imitation of any existing game, film or brand. Assets CC0 or MIT (Rocketbox) or our own code; every pack gets a line in
`ui/public/assets/licenses/README.md` (source URL, author, license) and its license file next to it.
Downloads go to `~/escape-sim-park/art-src/` (git-ignored); only processed, compressed files go to `ui/public/assets/`.

## Story frame (S writes the words; everyone else uses these ids and facts)
- The town is still called **Sim Park**; it is a small island. Game title stays **Escape Sim Park**.
- You came over in your own small boat; it broke down; Joshua at the **Boatyard** (place id `garage`) says the part comes tomorrow. You wake at the
  **Motel** (`gym`). The day repeats; the sea always brings you back to the jetty.
- The way out is the old motor boat at the **Harbour** (place id `theatre`, Marguerite's place). It needs 5 keys (the same 5 quests, same holders,
  same places, same tokens; S rewords the items so they make sense for a boat). With all 5, the player uses the boat -> win.
- Place ids NEVER change (server, NPC homes/work, events use them). Display names come from `content/town.json` (S).

## File ownership
| Workstream | Owns |
|---|---|
| **I island world** | `ui/src/walk/world.ts`, `cityDims.ts`, `Sky.tsx`, `Scenery.tsx`, `Props.tsx`, `Kit.tsx`, `Inst.tsx`, `textures.ts`, `quality.ts`, `Landmarks.tsx`, `ui/src/walk/gfx/**`, new `ui/src/walk/island/**`, `ui/public/assets/world/**` (new; old `assets/city/**` may be deleted once unused); in `Walk.tsx` only `Lighting`, `Post`, `LowMaterials`, `AutoQuality`, the `<Canvas>` setup and the world components it mounts; the finale scene `ui/src/walk/island/Finale.tsx` |
| **C characters** | `ui/src/walk/Humanoid.tsx`, `ui/src/walk/people/**`, `ui/src/avatar.tsx`, `ui/public/assets/characters/**`, `ui/public/assets/manifest.json`; in `Walk.tsx` only the `Npc` and `Player` components |
| **U game UI** | `ui/src/game/**`, `ui/src/App.tsx`, `ui/src/main.tsx`, `ui/src/index.css`, `ui/src/walk/Chat.tsx`, `Labels.tsx`, `Radar.tsx`, `Mystery.tsx`, `Tour.tsx`, `walk.css`, `ui/src/walk/talk/**`, `ui/src/views/**` (restyle only); in `Walk.tsx` the DOM overlay JSX (everything outside `<Canvas>`) |
| **S story** | `content/**` (keep the guard/routing eval sets valid), `notes/escape-story.md`, `notes/intro-copy.md`, `town/**` (game logic, prompts), `router/**` prompts if a place name appears there; engine restarts via `town/up.sh` (wait for the old engine pid to exit first; `RESTART_GATEWAY=0`) |

`Walk.tsx` is shared: small separate edits to your own parts only, re-read the file right before each edit, never reformat or reorder it.
If you need something in another workstream's file, write it in `notes/phase3-requests.md` (who, what, why) and work around it meanwhile.

## Shared API (all four must follow)
**Places and positions (I exports from `world.ts`, same names as today so C and U keep compiling):** `SPAWN`, `SPOTS3` (all 16 ids:
cafe bank supermarket city_hall theatre office garage police gym library restaurant hospital school park homes market), `spotOf`, `zoneOf`,
`layoutPlace`, `resolve`, `route`, `onLand`, `pastEdge`, `edgeFog`, `clearAlong`, `camBlocked`, `PROJECTOR` (kept as an alias of `BOAT`), and new:
```ts
export const BOAT: { x: number; z: number; ry: number; useX: number; useZ: number; reach: number };   // the escape boat moored at the harbour jetty, and where the player stands to use it
export const JETTY: { x: number; z: number };      // where the player arrives / respawns (replaces the welcome sign)
export const PLACE_ANCHOR: Record<string, { x: number; z: number }>;   // a door/marker point per place id, for the radar, labels and the first-task arrow
```
`pastEdge` now means "in the sea": the player cannot walk into deep water (resolve stops at the shoreline); `edgeFog` returns 0 (no fog wall).
The game's `EV.edge` (walk-off-the-edge loop) is no longer triggered by walking; keep the event name for compatibility.

**Using the boat (game API, S):** `POST /api/game/boat` (body `{}`), same response shape as today's `POST /api/game/projector`, which stays as an
alias. View field `game.boat = {"place": "theatre"}` (keep `game.projector` too). Missing keys text: "The boat needs all five keys." The UI's
existing projector action (Space/E near `PROJECTOR`/`BOAT`) calls it.

**The finale (I + C + U):** when the game view says `status: "won"` (and the win happened in this session), U hides the HUD and emits
`EV.finale` (`"game-finale"`, detail `{}`). I's `<Finale>` (mounted in the Canvas) takes over the camera for about 15 s: the player walks along the jetty,
steps into the boat, the engine starts (wake + spray particles), the boat pulls away and heads out to sea while the camera rises and the island
falls behind in the sun. I drives the player's position and boat through refs; C exposes on the player's `Anim` ref the states `walk`, `idle`, `wave`
and `sit` (seated pose for the boat; falls back to idle if missing). When it ends I emits `EV.finaleDone` (`"game-finale-done"`), and U shows the
win screen. Esc or click skips to the end. Add both names to `EV` in `ui/src/game/bus.ts` (U owns the file; I and C may rely on them).

**Characters (C -> everyone):** `<Humanoid id role kind anim />` keeps its props and the `Anim` ref shape (`walk`, `speed`, `talk`, `paused`, `greet`)
plus a new optional `pose?: "sit"`. Characters stream in: load the avatar only when the person is within ~70 m and keep at most ~28 loaded; until then
show nothing or a cheap placeholder (never a pop of a T-pose). `window.__people = () => ({ loaded, drawn, bytes })`.

**Perf (I owns, everyone respects):** `window.__gfx = () => ({ calls, triangles, textures, geometries, quality })`. At "medium", camera at `SPAWN`:
draw calls <= 500, triangles <= 2 M. Downloads before the title screen can start the game: <= 30 MB; all assets in total <= 120 MB. Avatars
<= 700 KB each (512-1024 px WebP textures, meshopt, shared animation clips loaded once). "low" must run on an integrated GPU.
Screenshots in this sandbox use software WebGL (slow); measure with `renderer.info`, not fps.

## Done means
Each workstream: builds clean (`npm run build` via flock), `scripts/ui_flow.py` still passes, screenshots in
`/tmp/claude-1001/s/815554959552/scratchpad/phase3/<workstream>/` (absolute paths in the report), a short report of what changed, budgets
measured, and anything left undone. The lead reviews the screenshots before anything is shown to the user.

## Finale wiring (I, 2026-12-18)
`ui/src/walk/island/Finale.tsx` is mounted inside `<Scenery>` (so inside the Canvas). It starts on `EV.finale` (`"game-finale"`) or from the console with
`window.__finale()` (`window.__finale(8)` starts 8 s in, for screenshots), runs 16.5 s and then emits `EV.finaleDone` (`"game-finale-done"`).
Esc or a click ends it early (same event). How it drives the other parts:
- **Player position**: it writes `window.__walk.player.{x,z,yaw}` (the `S` object in Walk.tsx) every frame before `Player` runs, and sets `p.vx/p.vz` so
  that Player's own walk animation plays while the traveller jogs down the jetty. It sets `S.edge = 99` so the "walked into the sea" respawn cannot fire
  while the boat is out at sea (the HUD is hidden by U anyway). While seated it keeps the player on the boat's bench by writing x/z each frame.
- **Camera**: it only changes `S.cam.yaw/pitch/dist` (the orbit around the player), so Player's existing camera code does the rest.
- **Pose for C**: `import { finaleState } from "./island/finale"`; `finaleState.active` is true while the finale runs and `finaleState.pose` is `"sit"` once
  the traveller is on the bench (otherwise `""`). `Player` should pass `pose={finaleState.pose || undefined}` to `<Humanoid>`; until then the traveller
  stands in the boat (it is a one-line change in Player, see notes/phase3-requests.md).
- **Boat**: `finaleRefs.boat` (a `THREE.Group`, bow along local +z, waterline at y = 0) is registered by `<Boats>` in `Scenery.tsx`; the finale moves it,
  with a wake and bow spray (one `THREE.Points`). Heading is out to sea, a little west of south, towards the sun (the sun arcs through the southern sky).
