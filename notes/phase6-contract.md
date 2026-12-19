# Phase 6 contract: days and leaderboard, male or female player, notebook view, puzzle clues, logos

Same rules as phases 4 and 5:
- File ownership, the build lock, `.venv` for Python.
- The engine restart command from notes/phase4-contract.md. Never run the engine under a foreground `timeout`; never use `pkill -f`.
- No extra LLM calls per turn.
- The perf budget.

Streams: **B** (backend and content), **W** (world), **U** (game UI), with the same file ownership as before. Coordinate through notes/phase6-requests.md.

Already fixed by the lead, not your job: the free word check now allows one typo for words of 5 or more letters ("M Aider" counts as "M Alder"), through `_near` in town/game.py.

## 1. Days and leaderboard
- Days are counted again, and the HUD shows them: "Day 2 · 12:51 · 2:08 left".
- **Score:** time on the island in game time. `score_hours = resets * 12 + (hour_at_win - 6)`, shown as **"Nd Hh"** (for example "0d 6h", "2d 3h"; round the hours to whole numbers).
- **Leaderboard (B):**
  - Table `leaderboard(player, name, gender, score_hours, play_seconds, ts)`. Only a player's best run counts.
  - `GET /api/leaderboard?limit=20` returns `[{rank, name, score_text, score_hours, play_seconds, date}]` plus `me: {rank, score_text}`.
  - Ties are broken by real play_seconds.
  - Test players (names or player ids starting with "test", "tester" or "talk") never appear on the board.
- The game view and the ending carry `day` (resets + 1), `island_time_text` ("1d 4h" so far) and `score_text`.
- **Screens (U):**
  - The win screen shows "Your time: 1d 4h", your rank, and the top 10.
  - A "Leaderboard" button on the title screen and in the pause menu (inside Instructions, or its own item, keeping 7 or fewer top items).

## 2. Male or female player
- The access form gets a required choice: **Male / Female**, two cards with small avatar portraits (U). `POST /w/api/access {name, email, key, gender}`.
- B stores the gender with the player, `game.gender`. Old players default to male, and can change it in Settings ("Character: Male / Female").
- W adds a female player avatar: a Rocketbox Female_Adult in casual clothes with the same backpack style, whose look fits the male player's. It is chosen by `game.gender`, with the same animation set, running, feet and finale/arrival poses.

## 3. Notebook you can open any time
- The **N** key, and a small notebook button in the HUD, open **your notebook**: a paper notebook view that fills most of the screen.
  - Cream paper, ruled lines, a handwriting font bundled locally (for example Caveat or Patrick Hand, OFL), a slight tilt, page edges.
  - One page per key, with a short handwritten line per clue read ("Library shelf list: The Keeper's Light is OUT"), plus an "Other notes" page for clues with no key (the decoys).
  - ←/→ or A/D flips pages with a page-turn sound. A, Esc or N closes it.
  - Opening it pauses the clock like the pause menu does.
- The text comes from each clue's `note` field (B: a short first-person note for every clue and decoy). Fall back to the title.
- In How to play and in Controls: "N: your notebook".

## 4. More puzzle clues, easy mode (B content, W objects)
The user liked the cipher and the clues lying on the ground. Add one short **puzzle note lying on the ground** per key (5 new real clues). Each gives or confirms the answer in an easy way:

| Key | Puzzle note |
|---|---|
| 1 | A dated library slip: "Borrowed 2 June 1987. Returned 14 June 1987 without its cover: The K _ _ _ _ R's Light". |
| 2 | Arithmetic: "1,400 + 1,400 + 1,400 = ?  Paid to M. Alder". |
| 3 | A word puzzle: "Not inches. Starts with M, ends with S, 11 letters". |
| 4 | A colour rebus or prime puzzle, for example "Buoy 1 = colour of a stop sign, buoy 2 = colour of snow, buoy 3 = same as buoy 1". |
| 5 | A prime or number puzzle for the case: "The case number is 87 and the 3rd letter of the alphabet". |

Also:
- Key 1's existing clues mention dates (borrowed and returned), and Key 1 stays the easiest.
- Add 2 puzzle-style decoys to the pool: a prime riddle and a cipher whose answers are irrelevant (for example "the 5th prime is the bus stop number" = 11).
- B writes the text and W proposes the ground spots: on paths, visible, about 5–15 m from each key's place, not overlapping other clues. Kind `note` (paper on the ground), and the inspect pose looks down at it.

## 5. Tutorial overlap (U)
In the guided first key, the bottom guide card and the "Space / E: talk" interaction prompt overlap.
- When the guide card is visible, the prompt moves above it.
- U sets a CSS variable such as `--guide-h` on `<html>`, and the prompt's bottom offset uses it. The prompt lives in Walk.tsx (W's file); U may add only the class or variable hook there.
- This applies to every bottom card: guide, tip and busy banner.

## 6. Logos (U)
- AMD logo top-right and vLLM-SR logo top-left, small (about 28 px tall), on every screen: onboarding, title, HUD and menus.
- HUD items move inward so nothing overlaps: the clock panel top-left sits below or beside the logo, and the pause button top-right sits below the AMD logo.
- Assets:
  - vLLM-SR: copy `/home/madhu/neurips-demos/agent-watch/app/src/assets/vllm-sr-logo-white.png` (white, 2166x696) into `ui/public/assets/brand/`.
  - AMD: download the official AMD logo SVG from Wikimedia Commons (`File:AMD_Logo.svg`) into `ui/public/assets/brand/`. Use the white version (fill white) on dark panels. If it can't be fetched, leave a placeholder and say so.
- Wrap each logo in a slightly dark, rounded backdrop so it reads on a bright sky.

## 7. World cleanups (W)
- Remove the green wreckage heap on the beach beside the Police Station and the black shard by the lighthouse door.
- Clear the dark pole out of the rocks inspect view.
- Raise the harbour chart to eye height and make it readable.

## Done means
- ui_flow and win_flow pass, updated for the gender field, N notebook, leaderboard and logos.
- play_easy passes at least 5 of 6 runs.
- Screenshots in /tmp/claude-1001/s/815554959552/scratchpad/phase6/<stream>/.
