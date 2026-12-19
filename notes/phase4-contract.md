# Phase 4 contract: onboarding, clues, guided first key, 5-minute days, sound, menus

Three parallel workstreams. Own only your files; ask through notes/phase4-requests.md.
Rules from earlier phases still hold:
- Never touch ~/agent-fleet, ~/sim-park or the fleet-* containers. Dev ports 8690-8696 only.
- Build the UI only with `cd ~/escape-sim-park/ui && flock ../data/ui-build.lock npm run build`.
- Run Python with `.venv/bin/python`.
- Never use pkill -f; use the pid files in data/. Engine restart: `kill $(cat data/engine.pid)`, wait for it to exit, then
  `setsid -f bash -c 'cd ~/escape-sim-park && exec .venv/bin/python -m town.engine > logs/engine.log 2>&1'`.
- No extra D3/LLM calls or tokens per turn (no cost creep).
- Keep the perf budget of phase 3 (about 300 draw calls, about 2.2 M triangles).

## Workstreams and file ownership
- **B (backend + story):** town/**, content/**, router/** wording, the UI server gate (whatever serves :8690 and checks ui/.access-key), scripts/play_easy.py, talk_check.py, guard_eval.py.
- **U (game UI + sound):** ui/src/game/**, ui/src/walk/Chat.tsx, ui/src/walk/Labels.tsx, App.tsx, main.tsx, names.ts, ui/public/assets/audio/**, scripts/ui_flow.py, scripts/win_flow.py.
- **W (world + animation):** ui/src/walk/** except Chat.tsx and Labels.tsx, ui/src/walk/island/**, ui/src/gfx/**, ui/public/assets/world/**.

## 1. Days: one 5-minute day, no night, no day counter
- A day runs 06:00 to 18:00 in game time, over 300 s of play (`loop_seconds` 300, configurable).
- The hour is `6 + 12 * elapsed / loop_seconds`.
- At 16:00 the server logs event `day_warning` ("The sun is getting low. Two hours until sunset."). U shows a warning toast and a pulsing clock.
- At 18:00 the day resets:
  - Event `loop_reset`: "The sun sets and the sea pulls you back. You wake at the Motel. The day starts again."
  - The player goes back to the start spot, the Motel door. This is W's existing spawn; U teleports on loop_reset.
  - Earned keys are kept. A key in progress goes back to locked.
- **The word "day" with a number never appears in the UI or the text.**
  - Drop `day` from the HUD.
  - The HUD shows the clock ("14:20") and the time to sunset ("3:12 left").
  - The win screen shows total play time and keys, not days.
- The server still counts resets internally (`resets`) for stats. That count is never shown as a day.
- `G.hour` while won = 17.5.
- Pause still stops the clock.
- U adds an AFK pause after 3 min with no input; that is already in state.tsx.

## 2. Keys are earned in order (Easy)
- Only the next key is active. The view game.keys gives each key's state: locked | current | in_progress | earned.
- The objective always names the current key.
- Holders of later keys politely say to come back later: "I might help you later; first see <current holder>". This is a holder line, not a new call.
- The HUD highlights key 1 first.
- An old save that already has keys earned out of order keeps them, and "current" = the lowest key not yet earned.

## 3. Clues you can see (one per key) and suggested questions
content/escape.json gets `clues: [{id, key, place, offset:[x,z], kind, title, text, solution_hint}]`.
- kind is one of number | word | sequence | cipher.
- **W** places a clue object at PLACE_ANCHOR[place] + offset:
  - The objects: a framed board or note, a painted sign, a row of coloured buoys.
  - Each has a soft glow and a floating "!" marker while its key is current.
  - Pressing E (or Space) near it emits `window` event `game-clue` with `{id}`.
- **U** shows a ClueCard (a big readable card with the title and text) and keeps it in a "Clues" notebook in the pause menu.
- **B** logs event `clue_seen` through POST /api/game/clue {id}. This makes no model call.

Clue ids, places and kinds are fixed now so W can place them. B writes the final text.

| id | key | place | kind | idea |
|---|---|---|---|---|
| clue_reg | reel (1, Grace) | library | number | Sign on the Library wall: "Last ferry: Reg. R-87-14. Year 87, sailed 14 June". This is the tutorial key. |
| clue_ledger | deposit (2, Michael) | bank | number | Framed ledger page in the Bank: "Ferry fund 1987: 3 payments of 1,400 to M. Alder". The total, 4,200, is what Michael needs. |
| clue_units | printed (3, Helen) | office | word | Note on the Tech Office printer with highlighted letters that spell MILLIMETRES: "file is in inches". |
| clue_buoys | witness (4, George) | hospital | sequence | Hospital notice board: "George Allen, garden bench by the Hospital. Loves tea. Speak softly." Plus a drawing of 3 buoys red-white-red. George's answer mentions the red buoy. |
| clue_cipher | confession (5, Karen) | police | cipher | Note pinned at the Police Station: "NBSHVFSJUF BMEFS". A decoder strip beneath it reads "shift each letter back by one". It decodes to MARGUERITE ALDER. |

The tokens stay r8714, box61, pk31, pastmidnight, case87c, unless B updates both the tokens and play_easy.

**Suggested questions:** each key in content gets `asks: [3 short lines]`. U shows them as clickable chips in the chat with that key's holder (and with helpers), so a new player always knows what to type.

## 4. Guided first key (tutorial)
A first-time player, or anyone who chose "Show me how", is walked through Key 1. U drives this from game state, as a stepper card with an arrow, a beacon and a minimap pin:
1. "This is you. Walk with WASD or the arrow keys."
2. "Grace at the Library holds Key 1. Follow the arrow." The 3D beacon sits over Grace.
3. "Press E to talk to her."
4. "Pick a question or type your own." Chips show the suggested questions.
5. "Grace mentioned a sign. Find the glowing ! on the Library wall and press E."
6. "Tell Grace the registration number." Then "Key 1 earned! The next key is Key 2: Michael at the Bank."

Skippable at any step. game.tutorial = {step, done}, persisted through POST /api/game/tutorial {step|done}.

**Beacon for the current holder:** U, in Labels, draws a tall soft light pillar and a bouncing marker over the current holder, and a pin on the minimap. "Show me" on the objective pans the camera to them; W exposes `window.__focusOn(x,z)`. Holders stay at their place during the day.

## 5. Onboarding: name, email, access key (ONE form, no email sending)
CHANGED by the user: nothing is emailed. First visit, before the title screen, ONE form with 3 fields:
- Name: 2-10 chars, letters/space/- only, trimmed.
- Email: OPTIONAL (may be blank; if filled, check basic format). Stored only to count players. The UI says nothing about what it is for — just the label "Email (optional)".
- Access key: the existing access key (the one in ui/.access-key, plus any extra keys listed in content/access.json "keys": [...]).
Submit -> POST /api/access {name, email, key}: server validates all three, returns {ok, name} or {ok:false, field, reason}; on ok it sets the cookie and stores name+email for the player (table access_log or the game state; never log full emails in public logs). Wrong key -> inline error under the key field "That key is not valid." No mailer, no outbox, no /api/register, no TTL work now (keep it simple; a ttl field may exist in access.json but is unused). The player's name: stored in game state as `name`, replaces the "You" label, shown in HUD, passed to NPCs in the existing visitor-context line (no extra call). The UI server gate must let this form and its API call load unauthenticated. Returning players with a valid cookie skip the form.

## 6. Arrival animation (intro) and restart
The new story opening replaces "your own boat broke":
- A fisherman, Old Pete, agrees to drop you at Sim Park for one day.
- He leaves you at the jetty and promises "I'll be back for you at sunset".
- The day starts again before he returns, and the only way out is the old motor boat that needs 5 keys.

B rewrites the intro slides, the how-to-play text, the Joshua and Tim lines and the ending to match.

W builds the arrival cutscene `island/Arrival.tsx`:
- About 12 s, skippable with Space, Enter or Click.
- Old Pete's small fishing boat comes in from open sea to the jetty, with Pete visible at the helm (a Rocketbox avatar).
- The player steps up onto the jetty. Pete waves, turns the boat and leaves. The camera ends behind the player on the jetty, ready to play.
- Trigger: `window` event `game-arrival` (U emits it once when status goes intro -> playing for a new game). W emits `game-arrival-done`.
- During it the HUD is hidden (U) and the player pose is controlled by W, like the finale.
- Dev hook `window.__arrival()`.

**Restart:** the pause menu "Start over (from the beginning)" asks for confirmation, then calls POST /api/game/new. This replays the slides and the arrival. Keys reset, and the tutorial runs again only if the player picks "Show me how".

## 7. Menus, map, controls, sound, busy banner (U)
- **Keyboard in all menus and overlays:** arrows move the focus and wrap; **S** or Enter selects; **A** or Esc goes back. Show a small legend at the bottom of every menu: "↑↓ move · S select · A back". List the controls in How to play.
- **Map:**
  - **M** toggles a large map overlay at about 80% of the screen. It shows places, the current key holder, clue pins and you.
  - "Map" is also in the pause menu.
  - Clicking the minimap opens it.
- **Sound:** subtle, CC0 or procedural only. Put files in ui/public/assets/audio and list each source and license in CREDITS.
  - UI click and confirm.
  - Footsteps: walk and run, per surface (sand, wood, stone, grass). W emits `window` event `game-step` {surface, run} on each footfall.
  - Ambient: waves, with louder volume near the shore if that's cheap; seagulls and tropical birds now and then; a light wind in the palms.
  - Key earned chime; boat engine in the finale and the arrival.
  - Pause menu: Sound on/off and a volume slider, saved in localStorage. Respect a muted first load: audio starts on the first user gesture.
- **Busy banner:**
  - B adds `load: {busy, wait_s}` to the game view. busy is true when the last 2 min p50 player-reply time is over 8 s, or when there are more than 6 replies in flight.
  - U shows a slim top banner: "Lots of players right now. Replies may take a little longer."
- **Errors:** never show raw JSON in the chat.
  - B retries an upstream 429/5xx once after 2 s.
  - If that also fails, B returns `{type:"error", reply:"George didn't catch that. Try again in a moment."}` (with the person's name). U renders it as a system note.

## 8. World fixes (W)
- **Jetty props:** the jetty crates and pallets are broken, intersecting and floating. Fix them, and check every prop for intersections, broken stacks and missing faces, including the half-sunk beached boats and the odd frame near the blue house by the beach.
- **Running:** make running clearly faster, about 1.6× its current speed, and walking a little brisker. Keep the hold-to-run behaviour.
- **Camera:** `window.__focusOn(x, z, ms)` pans the camera to a point and back for "Show me".

## Done means
- All three builds are green.
- ui_flow.py and win_flow.py pass, updated for the new screens; a dev bypass with the master key is fine.
- play_easy passes at least 5 of 6 runs, with keys in order.
- Each stream sends screenshots to /tmp/claude-1001/s/815554959552/scratchpad/phase4/<stream>/.
