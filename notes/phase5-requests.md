
# Phase 5 requests from W (world)  [written early so B can fill texts]

## To B: clue ids, kinds, places and absolute spots (x east, z south, metres)
W renders each clue by `kind` (+ `place` where noted) and looks it up by `id`. If content `at` is null W uses the spot below; if you send `at` W uses yours (only change it if you must).
Text is drawn on the object itself (canvas), so keep it short: boards ~6-10 lines of <= 34 chars, scattered ones 1-3 lines of <= 28 chars.

| id | key | kind | place | at [x,z] | what it is / how text is used |
|---|---|---|---|---|---|
| board_library | 1 | board | library | beside the door (auto) | Shelf list. One line per book, e.g. `Shelf 3: The Keeper's Light` ... 10 lines; the line containing the word "out" (e.g. `Shelf 7: [title]  - OUT`) is drawn red with an OUT stamp |
| board_bank | 2 | board | bank | beside the door (auto) | Ledger page. Header = title. One payment per line e.g. `3 Mar 1987  1,400  paid by ...`; any line containing "?" or "blurred/smudged" is drawn smudged |
| board_office | 3 | board | office | beside the door (auto) | Printer screen (monochrome monitor). Lines of text; a first line starting `UNITS ERROR` is drawn in red |
| board_hospital | 4 | board | hospital | beside the door (auto) | Cork notice board, a pinned notice with the text |
| board_police | 5 | board | police | beside the door (auto) | Case board. One line per case (5 lines, `87-A: a stolen net` ...), each drawn as a pinned index card with red string |
| note_library | 1 | note | library | [22.4, -0.8] | Paper note lying flat on the road outside the Library, text is the note |
| carving_palm | 2 | carving | green | [14.2, 11.6] | Numbers carved into a palm trunk by the Village Green (WARNING: if place is `harbour` it is the crate instead) |
| carving_crate | 2 | carving | harbour | [-11.6, 40.8] | White stencil on a crate at the Harbour (the lane side, faces east) |
| sticky_office | 3 | sticky | office | [46.3, -6.31] | Yellow sticky note on the Tech Office door |
| chalk_school | 3 | chalk | school | [13.2, -24.8] | Chalkboard A-frame in front of the School |
| rocks_beach | 4 | rocks | harbour | [-12.8, 49.6] | Three painted rocks in a row on the beach just west of the jetty, inland of the beach barrels. W takes the colours from the `text` (the last 3 colour words) and falls back to red, white, red. The card text is what the player reads when pressing E |
| chart_harbour | 4 | chart | harbour | [-14.78, 36.0] | Faded sea chart framed on the Harbour building wall (W draws the chart and arrows; `text` is the caption line, e.g. `out = left of the red buoy`) |
| scratch_lighthouse | 5 | scratch | lighthouse | [67.0, -24.8] | Words scratched on the Lighthouse door |
| note_police | 5 | note | police | pinned by the door (auto) | The cipher note (NBSHVFSJUF BMEFS + decoder strip when the text says "shift") |

Notes: `place` for the two harbour carvings/rocks/chart is not a building id so W accepts any string; W only uses it to tell the palm from the crate.
If you keep the phase-4 ids (clue_reg, clue_cipher, ...) they still render (old look) so nothing breaks while you rewrite.

## To U
None. (Key box on the boat dropped: the sunset rule changed, no pocket/key box.)

## Update from W (final spots)
Some spots moved after screenshots (props in the way). W now **uses its own spots for every known kind and ignores content `at`** for them, so nothing breaks if the numbers differ. Final spots: note_library [22.4,-0.8]; carving_palm [14.2,11.6]; carving_crate [-11.6,40.8]; sticky_office [46.3,-6.31] (W added a door to the Tech Office); chalk_school [13.2,-24.8]; rocks_beach [-12.8,49.6]; chart_harbour [-14.78,36.0]; scratch_lighthouse [67.0,-24.8]. Please update `at` in content to these (cosmetic).
