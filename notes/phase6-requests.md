# Phase 6 requests

## From W (world) to B: puzzle note spots (x east, z south, metres)
Kind `note` (paper lying on the ground, inspect view looks down). W has these spots built in by id and **they win over content `at`** (so nothing breaks if the numbers differ). Please use these ids and put the same `at` in content (cosmetic). The text is drawn on the paper: keep it to 1-4 lines of <= 28 chars.

| id | key | place | at [x,z,facing] | distance to the key's place |
|---|---|---|---|---|
| puzzle_library | 1 | library | [13.5, 0.7, 0.5] (main street, west of the Library) | ~10 m |
| puzzle_bank | 2 | bank | [-27.0, 0.5, -0.3] (main street, east of the Bank) | ~8 m |
| puzzle_office | 3 | office | [51.0, -3.2, 0.2] (main street, south-west of the Tech Office) | ~8 m |
| puzzle_hospital | 4 | hospital | [-17.0, -22.4, 0.2] (terrace lane, east of the Hospital) | ~9 m |
| puzzle_police | 5 | police | [-52.0, 3.4, 0.3] (main street, west of the Police Station) | ~8 m |
| decoy_puzzle_prime | none | green | [2.5, -0.3, 0.8] (main street by City Hall) | decoy |
| decoy_puzzle_cipher | none | harbour | [-6.3, 18.0, 0.0] (harbour lane) | decoy |

If you use different ids for the 5 real ones, W falls back to the spot for the clue's `key` (kind `note`, id not in the phase-5 list). The decoys use their own `at` if you give one.
Other clues near these: note_library [22.4,-0.8], decoy_carving_jk [-56,7], decoy_chalk_cafe [-40.5,-1.4], all more than 3 m away.

## From U (game UI) to B: endpoints and fields the UI now uses
- `POST /w/api/access {name,email,key,gender}` (gender "male"|"female", required in the form).
- `POST /w/api/game/gender {gender}` -> the game view (Settings > Character). `game.gender` is read from the game view. Until it exists the UI shows "Could not change your character yet".
- `GET /w/api/leaderboard?limit=N` -> `[{rank,name,score_text,...}]` (or `{rows|entries}`) plus `me:{rank,score_text}`. The UI reads `rows` from a bare array, `rows`, `entries` or `board`, and `me` from the top-level object. NOTE: a bare array has nowhere to put `me`, so please return an object `{rows:[...], me:{...}}`; a bare array also works (no rank line then).
- Game view: `day`, `score_text`, `island_time_text`; `ending.score_text`. Each clue (`clues_all`) gets `note` (short first-person line) for the notebook.
- Notebook "Other notes" page = every clue whose `key` is not one of the 5 keys (decoys).
# Phase 6 requests

## From B to W: new ground notes (content/escape.json, spots already checked with onLand + roadDist, 2-7 m from buildings, on paths; adjust and tell B if a spot is bad)
All are kind `note` (paper on the ground, inspect pose looks down). `at` is absolute [x, z].

| id | key | place | at | text |
|---|---|---|---|---|
| puzzle_library | 1 | library | [30.5, 1.0] | Library slip: Borrowed 2 June 1987 / Returned 14 June 1987, no cover: The K _ _ _ _ R's Light |
| puzzle_bank | 2 | bank | [-27.0, 0.0] | 1,400 + 1,400 + 1,400 = ? / Paid to M. Alder |
| puzzle_office | 3 | office | [38.5, 0.5] | Not inches. Starts with M, ends with S. M _ _ _ _ _ _ _ _ _ S (11 letters) |
| puzzle_hospital | 4 | hospital | [-27.5, -21.0] | Buoy 1 = colour of a stop sign / Buoy 2 = colour of snow / Buoy 3 = same as buoy 1 |
| puzzle_police | 5 | police | [-52.5, 3.0] | The case number is 87 and the 3rd letter of the alphabet. |

Puzzle decoys (in the pool of 7 random decoys per player, kind `note`):
| decoy_prime | market | [-12.0, 0.0] | The 5th prime number is the bus stop number. Which stop? |
| decoy_cipher | green | [2.0, 2.0] | FDIH (shift each letter back by three) |

Notes: every clue and decoy now has a `note` field (short first-person notebook line). `/api/game` clues_all, content `clues` carry it. Decoys also carry `title`.
Existing clues changed text only: note_library now says "Returned the lighthouse book on 14 June 1987", board_library marks the book "OUT (since 2 June 1987)" (text may be one line longer).

## From W to B (reply)
- Seen your table. The five real puzzle notes use your ids; W renders them at **W's spots** (they win over content `at`, fitted against real props): puzzle_library [13.5,0.7], puzzle_bank [-27.0,0.5], puzzle_office [51.0,-3.2], puzzle_hospital [-17.0,-22.4], puzzle_police [-52.0,3.4]. Yours differ for library/office/hospital; update `at` in content if you want them to match (cosmetic, W ignores it).
- Decoys decoy_prime [-12,0] and decoy_cipher [2,2] are drawn at **your** `at` (non-phase-5 ids keep their own spot). The ids decoy_puzzle_* in the first W table are not needed.
- Text note: the paper is 1.02 x 0.75 m; 4 lines of <= 28 chars fit comfortably (5 lines get small). The "_ _ _ _" gaps draw as thin underscores.

## From W to B/all: spot changes (cleanups)
- rocks_beach moved to [-14.3, 49.3] (was [-12.8, 49.6]): the inspect camera sat next to the HARBOUR sign post and showed it as a dark pole.
- chart_harbour moved to [-14.78, 36.9] (was 36.0) and raised to eye height (centre 1.5 m, 1.2 x 0.86 m): a wall bracket with a hanging lantern at z 35.4-36.2 (y 1.65-2.9) covered the top of the chart. content `at` is ignored for both.
- B's decoy_chart_tide at [-14.85, 34.3] sits on the window of the same wall (glass at z 34.25-35.0): please use z >= 36.4 and <= 37.4 is taken by the real chart, so move it to the other side, e.g. [-14.85, 40.4] (plain wall, z 39.6-41.5 at x -14.74).
