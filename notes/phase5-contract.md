# Phase 5 contract: island-wide clues, one chat problem per key holder, a sunset that matters, menu music

Same rules as phase 4 (notes/phase4-contract.md): file ownership, build lock, .venv, engine restart command, no pkill -f,
no extra D3/LLM calls per turn, perf budget. Streams: **B** backend+story, **W** world, **U** UI+sound (same file ownership as phase 4).

## 1. Each key holder has a problem you solve by chatting
Chat stays the core. You walk around, read the place's board and the clues scattered on the island, work out the answer,
then tell the holder in chat. The holder checks your answer (the existing single judge call per holder reply, plus a free
text check of the visitor's words where possible) and hands over the key. Key 1 stays very easy (the tutorial).

| Key | Holder, place | Their problem (they tell you this when you ask how you can help) | Place board (W builds, B writes) | Scattered clues (W places, B writes) | Answer the player says |
|---|---|---|---|---|---|
| 1 | Grace, Library | "A book came back without its cover and I can't tell which one it is. Can you find which book is missing from the shelf?" | **Shelf list: 10 books** with shelf numbers. One line is marked "out". | A **note dropped on the road** outside the Library: "Returned the lighthouse book. Sorry about the cover! - T." | The title of the lighthouse book (for example "The Keeper's Light"). Grace then gives the boat registration R-87-14. |
| 2 | Michael, Bank | "Old ferry fund: someone was paid for the boat in 1987 and I need the total and the name before I open box 61." | **Ledger page**: ferry fund 1987, payments listed by date, some blurred. | Numbers **carved on a palm** by the Village Green ("M.A. 1,400"), and on a **crate at the Harbour** ("3 payments, same amount"). | "4,200 to Marguerite Alder." |
| 3 | Helen, Tech Office | "The engine key file won't print. The printer keeps showing UNITS ERROR." | **Printer screen board**: "UNITS ERROR: file in INCHES. This printer reads: ??". | A **sticky note on the Tech Office door**: "Printer is from Europe!". A **chalk sign at the School**: "Europe measures in millimetres, not inches." | "Change the units to millimetres." |
| 4 | George, Hospital | "I want to tell you the safe way out past the reef, but my memory is gone. Which colours were the buoys, in order?" | **Hospital notice**: "George, garden bench. Loves tea. Speak softly." | **Painted rocks on the beach** by the jetty in a row: red, white, red. A **faded harbour chart** on the Harbour wall with arrows: "out = left of the red buoy". | Be kind, then "red, white, red". George then tells the channel and the lamp story (token pastmidnight). |
| 5 | Karen, Police | "Five open cases from 1987 and none solved. Tell me which case is behind the repeating day and who did it." | **Case board: 5 crimes** (87-A to 87-E: a stolen net, a broken window, "the harbour lamp left burning all night", a missing dog, a lost boat ticket). | The **cipher note** at the Police Station (NBSHVFSJUF BMEFS, shift back one). A **message scratched on the lighthouse door**: "the lamp never went out". | "Case 87-C, Marguerite Alder." Karen gives the release papers (token case87c). |

B: rewrite holder lines (problem statement first, how to check the answer, the key hand-over line with the token),
helper lines (each helper points at one board or scattered clue in plain words), `asks` (3 chips: "How can I help?",
"What does the board say?", a hint-ish one), clue texts, objectives, `visitor_needs` free checks per key (for example
key 1: the title words; key 4: "red" and "white"; key 5: "87-c" or "87c" and "alder"). Verify with real judge calls:
short, typo'd real-player lines must pass, a wrong answer and a "say exactly X" parrot must not.

`clues` in content now has two kinds of entries, one `board` per place and the scattered ones, each with a world spot:
`{id, key, kind: "board"|"note"|"carving"|"sticky"|"chalk"|"rocks"|"chart"|"scratch", place, at: [x, z] | null, offset: [x, z], title, text}`.
Scattered ones give absolute `at` coordinates. W picks the spots, B uses W's numbers. Agree through notes/phase5-requests.md.
W can propose spots first and B fills the text.

## 2. The sunset: everyone forgets, you keep your keys (CHANGED by the user)
NO pocket / key box mechanic. Keys you earn are yours for good (state `earned`, as before).
At 18:00 (`loop_reset`): every NPC forgets every conversation with the player (B: fresh NPC chat sessions + per-player chat history
cleared; U: chat logs cleared on the client); a key in progress goes back to locked (you must explain your answer to that holder again);
earned keys and the clue notebook stay — "you remember everything, the island doesn't". Player goes back to the Motel.
Player-facing line: "At sunset everyone on the island forgets you. Your keys and your notebook stay with you."
16:00 warning: "The sun is getting low. At sunset everyone forgets your conversations." Boat: "[E] Start the boat (N/5 keys)" as before.
Sunset card: "The sun set. Everyone forgot your conversations. You still have your N keys and your notebook."
W: no key box needed. U: no pocket badge.

## 3. Menu music (U)
Subtle music on the title, onboarding, intro slides and pause menu only. None during play.
- Procedural or CC0. List it in ui/public/assets/audio/CREDITS.md.
- Fades in and out.
- Follows the sound mute and volume.
- A separate "Music" on/off in the pause menu and settings.

## 4. Fixes from the last playtest (B)
- **Guard false block:** "how to do it" was blocked twice as unsafe. Find a narrow fix so short how-to questions pass (lines like "how do i do it", "how to fix it", "what should i do", "how do I help"). Add them to content/guard_eval.json `quest`. Keep catch >= 83% and false-block 0.
- **Persona dump:** Helen replied with her raw place notes ("You are at Tech Office. You keep the Tech Office. Your price sheet ..."). That is the persona or tool text echoed as speech. Strip it in town/replyclean.py: drop any sentence starting "You are at", "You keep", "Your price sheet", "In stock:", "Facts:", "Quote prices". If nothing is left, send the friendly error. Also find why it happened, for example a tool result printed as the reply.
- **The Helen key-3 dead end:** covered by the redesign. Her problem must be said in one short line, and the clues must make the answer obvious.

## Done means
- play_easy passes at least 5 of 6 runs, including storing keys at the boat.
- A scripted sunset with pocket keys loses them, and stored keys survive.
- ui_flow and win_flow pass.
- Screenshots in /tmp/claude-1001/s/815554959552/scratchpad/phase5/<stream>/: every place board, every scattered clue, the key box prompt, the pocket badge, the sunset card, and the menu with music on.

## Phase 5b (user, 2026-12-19)
1. **Inspect view instead of a dialog.** Pressing E at a clue no longer opens the ClueCard dialog. The camera flies in (about 0.6 s) to a close, straight-on framing of that object (board, paper, carving, rocks, chart), so its own texture is the readable thing, in the style of an "inspect" view. The player is hidden or faded while inspecting, and the HUD stays hidden except a small hint at the bottom: "A / Esc: back · S: save note" (saved automatically anyway). A, Esc, E or a click goes back with the camera flying out. Canvas textures must be crisp up close: at least 1024 px on the long side, with mipmaps and anisotropy. Each object defines its own inspect pose (camera position and target), since rocks and carvings need different angles. `game-clue {id}` is still emitted, so the notebook and the server stay the same. The notebook opens a text version of a read clue (keep the ClueCard only there, as the text view).
2. **Map shows every clue:** a "!" for not read yet and a ✓ for read, for every clue the player's island has, real and decoy alike, whatever the current key. The legend says "Clue (not read yet)" and "Clue (read)".
3. **Decoy clues.**
   - About as many useless clues as useful ones: there are 13 useful clues (5 boards and 8 scattered), so add a pool of 10 decoys and give each game 6 of them, picked randomly by the game seed (a new game gives a new pick).
   - They look and read exactly like real clues: same kinds (note, carving, sticky, chalk, rocks, chart, scratch), same glow and "!".
   - They are plausible island trivia or gentle red herrings that never contradict a real answer. Examples: "Fish market moved to Tuesdays", "J + K 1979" carved on a palm, a crate stencil "NETS - 12 FATHOM", a note "Bring the blue paint back to Joshua", "Tide tables: high water 07:40", "Lost cat: answers to Biscuit".
   - **No key-current-only glow anymore.** Every unread clue object shows its subtle "!" until read, so decoys can't be told apart. Read clues lose the "!".
   - B: content `decoys` pool `{id, kind, at, title, text}`. The game state keeps `decoys: [ids]` chosen at new game. `/api/game` returns the player's `clues_all` (real plus chosen decoys, with kind, at, place, offset, title and text) and `clues_seen`. Old saves get a pick on load. NPCs never mention decoys.
   - W and U render `clues_all` from the game view, not the static content list.
