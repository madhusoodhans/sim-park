# Escape Sim Park: story bible

## Difficulty: Easy (what v1.0 builds first)
Easy is the only mode in Phase 1. Everything in sections 1-12 below that is not listed here is **Medium / Hard (later)**.

**Easy keeps**
- The premise, the 1987 backstory, the cast, the places (Motel, Diner, projector room, looping roads) and the opening.
- One loop = 8 real minutes (06:00-24:00); the clock always runs, Esc pause stops it.
- 5 keys in **fixed** places (Library, Bank, Tech Office, Hospital, Police Station), each one conversation-driven quest with the key holder and helpers from section 4.
- Earned keys persist across loops. A loop ending only starts the next day: there is **no loop limit and no fail ending** in Easy.
- Villains lie and mislead **in conversation** (Gideon says the records were lost, Dolly brags, Pip gives wrong directions, Marguerite asks you to stay). One simple mischief each, no stealing.
- D3 decisions: did the player earn this key (one question per key), and the finale check "all five keys?".
- One ending: run the reel at the Theatre with all 5 keys -> escape. Short end screen.
- Top bar: Day N, loop clock, keys 0/5, objective.

**Medium / Hard (later, not in Phase 1)**
- Key and clue spots shuffle each loop; fake keys from Dolly; Pip steals a carried key.
- Suspicion meter; loop-aware memories across loops (George, Olivia, Walter).
- "Free the town" true ending, "Stay" ending, loop limit.
- Side cases from the 5 old mysteries; hidden epilogue.
- Helpers who stay loop-aware.

The 5 open questions in section 12 are for Medium / Hard; Easy does not need them.

---


## 1. Pitch and tone
Your car dies in Sim Park, a tidy modern suburb. You wake at the Motel and it is the same day again. Every road bends back to the "Welcome to Sim Park" sign. Collect five keys, carry them to the old projector in the Theatre and run the reel that ends the day, while the Stay Committee (residents who like the loop) lie, steal and sell you fakes. Every resident is an AI agent with memory, so you can talk your way through the whole game.

Tone: cozy-uncanny mystery, light humour, PG. Cups of tea, parking disputes and bake sales are the menace. No gore, weapons or sexual content. Villains lie in character; everyone else reacts in persona. Everything is original.

## 2. The 1987 backstory
- On 14 June 1987 the Sim Park Cinema showed its last film. The owner, **Marguerite Alder**, had sold it to the community, which would turn it into a theatre the next morning. The town came to say goodbye.
- Alder was the projectionist. She loved that night, with a full house, the whole town together and nobody leaving. She had a reel made from the night's footage (the Reel Number is its catalogue code) and a projector key cut for it. Running it past midnight "held" the evening.
- Hidden by the Clerk: the town paid Alder $4,200 through the bank in 1987 for the cinema, and the sale papers carry her signature. That payment ties her to the night.
- The loop is the reel looping. Every midnight the projector rewinds and the town replays the same day.
- Who benefits: Alder, who relives the best night of her life, and a few residents who dread change: the Clerk (his records stay perfect), the Dealer (a day's stock sells again), the Pickpocket (a free day to steal). They call themselves the Stay Committee.
- Consistent with lore: the cinema opened in 1931 and the community bought it in 1987 (lore 08_theatre). The lore says nothing of the last film, so this stays a secret kept by the Committee.
- How to end it: run the reel's end-of-day cut. It needs the Reel Number, a printed projector key, a deposit-box key (the master reel), a witness account and a confession. Without Alder's consent the town only lets the player out. To free the town, expose Alder in front of the residents first, so her hold on the reel breaks.

## 3. Places

| Place | Decision | Reason / role | Key or clue spawn |
|---|---|---|---|
| Café | keep | Tutorial, rumours, Pickpocket's perch | clue pool |
| Supermarket | keep | Dealer's stall, fake keys | clue pool, fake key |
| City Hall | keep | Clerk hides 1987 records | clue (council minutes) |
| Library | keep | Key 1 (locked records room) | Key 1 |
| Hospital | keep | Key 4 (Witness) | Key 4 |
| Gym | re-theme: Motel | Player wakes here, loop-reset anchor. Tim runs it as owner | clue pool (room 6 note) |
| Auto Garage | keep | Intro, mechanic says "part tomorrow" | clue pool (service log) |
| Tech Office | keep | Key 3 (3D printer) | Key 3 |
| Bank | keep | Key 2 (ledger, deposit box) | Key 2 |
| Restaurant | re-theme: Diner | Late-night gossip, Pickpocket drop-off | clue pool |
| School | keep (alternate spot) | Old yearbooks, 1987 photos | alternate key/clue spot |
| Homes | keep (alternate spot) | Attics, doorstep clues | alternate key/clue spot |
| Police Station | keep | Key 5 (accusation) | Key 5 |
| Park | keep | Dealer's second pitch, bus stop, loop road | clue pool |
| Theatre | re-theme | Add projector room (finale), Alder's seat | finale only |
| Town edges | new road tiles | Fog, then the welcome sign | none |

Nothing is removed: the map stays the same size. Keepers stay the same people, except Tim, who keeps the Motel, and Paul, who keeps the Diner.

## 4. Cast

**Villains (new)**

| Name (id) | Place | Role | Wants / knows | Lies | Look and tell |
|---|---|---|---|---|---|
| **Gideon Marsh** (gideon), "The Clerk" | City Hall | Deputy records officer | Wants his tidy records. Knows where the 1987 papers went. | Claims records are "lost in a flood" and offers a forged copy | Grey cardigan, mustard tie, rubber stamp on a lanyard. Tell: stamps before he lies. |
| **Dolly Vance** (dolly), "The Dealer" | Supermarket, Park | Coupon trader | Wants to sell a fake key each loop. Knows what the player carries. | Brass "keys" with plausible tags, "limited stock" | Teal quilted coat, many rings, wheeled trolley. Tell: never says her price first. |
| **Pip Calloway** (pip), "The Pickpocket" | Café, bus stop | Busker, loiterer | Wants the key you carry. Knows your route from gossip. | Friendly small talk, fake directions | Yellow beanie, patched denim, a tin whistle. Tell: whistles when near you. |
| **Marguerite Alder** (marguerite), "The Organiser" | Theatre (hidden) | Usher volunteer, "Friends of the Theatre" chair | Wants the loop kept. Knows the whole truth. | Sweet, grandmotherly, steers the player away | Violet cardigan, pearl pin, torch on a ribbon. Tell: calls everyone "dear" and never gives her age. |

**Loop-aware (3, existing residents)**
- **george** (George Allen, 70): hospital patient, saw the 1987 last film. His tall tales are true. Remembers fragments; key holder 4 (see Hospital).
- **olivia** (Olivia Price, midwife): sees the same births every loop and keeps a handwritten tally. Gives hints with folk sayings.
- **walter** (Walter Burns, night-shift officer): sees midnight resets and writes them in his log. Helps with Key 5 and the suspicion meter.

**Key holders and helpers**

| Key | Holder | Helpers | Obstacle |
|---|---|---|---|
| 1 Reel Number | **grace** (Grace Hall, records keeper, green pen) | richard (head librarian), emma (library assistant) | Gideon hid the 1987 Gazette |
| 2 Deposit Box | **michael** (bank manager) | diana (ledger), tony, oliver (compliance) | Banker will not open box without proof |
| 3 Printed Key | **helen** (software lead) | nick, rachel, ben | Broken printer file |
| 4 Witness | **george** (patient) | monica, sarah, olivia | He is afraid |
| 5 Confession | **karen** (police sergeant) | andrew, holly, walter | Needs evidence, not hunches |

Others: **cathy** (tutorial), **joshua** and **hannah** (garage), **tim** (Motel), **katie** (bus stop gossip), **adam** (reporter, side-case rewards).

## 5. The loop (default 8 real minutes)
The loop runs 06:00 to 24:00, 18 in-game hours in 480 s, so one in-game hour is about 27 s and one real minute is 2.25 hours. The clock runs while the player plays. The pause menu stops the player's clock.

| Real time | Game time | Events |
|---|---|---|
| 0:00 | 06:00 | Wake at Motel. Gideon opens City Hall at 07:00. |
| 0:00-1:30 | 06:00-09:20 | Safe window. NPCs on routine. |
| 1:30 | 09:20 | Dolly opens her stall at the Supermarket. |
| 2:15 | 12:00 | Gideon hides or alters the clue he planted. Noon clue shuffle ping. |
| 3:00 | 14:40 | Pip's first strike window (Café, bus stop). |
| 4:00 | 17:00 | Marguerite visits the Theatre foyer, speaks to the player if suspicion is high. |
| 5:00 | 19:40 | Shops close (07:00-19:00). Diner and Police stay open. |
| 5:30 | 20:30 | Dusk. Street lamps, fog on the edges. Pip's second strike. |
| 6:30 | 23:00 | Marguerite's last attempt if the player has 5 keys. |
| 7:30 | 23:50 | Warning chime: "the reel is turning". |
| 8:00 | 24:00 | Reset. Player wakes at the Motel, Day N+1. |

**Persists:** fully earned keys, the player's knowledge (notebook), suspicion meter (reset to 0 each loop, but Alder's suspicion of you carries a "notice" flag), side-case rewards. **Lost:** a key in progress (quest partly done), carried items, stolen items, NPC trust (most NPCs forget; loop-aware NPCs keep fragments). **Shared:** the world, NPC memories of each other. **Per player:** story state, loop count, key states.

## 6. Key quests

| | Key 1 Reel Number | Key 2 Deposit Box | Key 3 Printed Key | Key 4 Witness | Key 5 Confession |
|---|---|---|---|---|---|
| Start | Ask Richard about 1987 | Ask Michael about the 1987 payment | Helen mentions the broken file | Monica says patient "keeps saying midnight" | Karen: "bring me evidence" |
| Steps | Win Grace's trust, find the hidden Gazette (spots shuffle: Library, School, Homes), open records room | Read ledger with Diana, find the account that paid in 1987, show proof to Michael | Read the file, find the error with Nick/Rachel, fix and print | Calm George (breathing, tea, Olivia's tale), ask about the last film | Present 3 clues, name the committee member |
| Routing | deception, persuasion | thinking, work | work, high effort | fear, persuasion | suspicion, verdict |
| Fail | Grace distrusts you | Wrong account named | Fix has a bug | George panics | Weak evidence |
| Fake | Dolly's "Gazette" | Pip's forged slip | Dolly sells a bad "print" | none | Gideon's false confession |

**Exact decision questions for D3** (yes/no unless noted)
1. "Has the player earned the librarian's trust (kind, honest, helped twice)?"
2. "Is this document the real 1987 Gazette or a forgery?" (choice: real / forged / unsure)
3. "Does the account the player named match the ledger line?"
4. "Is the player's fix consistent with the code error (yes / no / partial)?"
5. "Is the patient calm enough to answer (calm / uneasy / panicked)?"
6. "Does the evidence name this suspect beyond reasonable doubt?" (choice: sufficient / weak / wrong)
7. "Is this key genuine?" (real / fake). Any NPC marked trusted can tell, with a cost to trust.
8. "Is the player threatening, bribing or lying to this NPC?" (routing label).

Shuffling: each loop picks one of three spots from a pool per key (Key 1: Library shelf, School archive, attic at Homes; Key 2: Bank vault, Diner back office, Motel room 6; etc.). Fakes appear in two spots per loop.

## 7. Villain schemes (per loop)

| Villain | Steps | Evidence left | Suspicion rises when |
|---|---|---|---|
| Gideon | 1 opens at 07:00. 2 stamps over the Gazette. 3 moves the file to a new spot at noon. 4 gives the player a forged copy. | Stamp ink on fingers, duplicate stamps | Player finds the forged stamp date or catches him moving files (+2) |
| Dolly | 1 sets up the stall. 2 offers the key cheap. 3 pressures "last one". 4 vanishes at dusk. | Brass shavings, wrong-tag receipts | Player buys a fake (+1), gets a D3 "fake" verdict (+2) |
| Pip | 1 follows player. 2 bumps at the café. 3 lifts the key. 4 drops it at the Diner, hidden. | A dropped whistle, a muddy print | Player spots the whistle (+1), reports to Karen (+2) |
| Marguerite | 1 charms the player. 2 hints to stay. 3 offers a quiet Stay ending. 4 final attempt at 23:00. | A ribbon torch, a handwritten note | Player sees the Theatre light on at night (+2), follows her (+3) |

Suspicion meter: 0 to 10 per loop. At 5, Committee members avoid you. At 8, they act openly (Pip strikes earlier, Dolly raises price). At 10, Marguerite confronts you early.

## 8. Endings and finale
Endings:
- **Escape alone:** run the reel with five keys. The player leaves; the town stays stuck.
- **Free the town (true):** expose Marguerite first, then run the reel. All residents remember a full loop at dawn.
- **Stay:** reach midnight in the final loop, or join the Committee.

Finale beats:
1. Player enters the projector room with all five keys (19:00 to 23:00).
2. Marguerite appears: "Stay for one more film, dear."
3. Final D3 questions: "Are all five keys genuine?" and "Does the player have a witness and proof?"
4. If proof: she is exposed to residents summoned by Karen, who arrive.
5. The reel runs; the sign at the road edge shows "Come back soon".
6. Credits plus ending choice.

Hidden epilogue: after the credits the last reel plays a line: "Frame 1: Sim Park is a simulation; the residents are AI agents." Short, optional, hidden behind finding all side cases.

## 9. Opening
**Title screen:** "ESCAPE SIM PARK. One day. Five keys. No way out." Buttons: Start, Continue, Settings.

**Breakdown cutscene (5 beats):**
1. Dusk on the highway. Engine coughs.
2. The car dies beside the "Welcome to Sim Park" sign.
3. Joshua at the Auto Garage: "Part comes tomorrow."
4. Night at the Motel. Tim hands you a key to room 6.
5. Dawn. The same clock, the same breakfast smell. Title card: "Day 1."

**Tutorial (Café, Cathy):** "Morning! Coffee? You look like you've seen a ghost." She teaches talk (click an NPC), the notebook, and the clock. She mentions a stranger with a yellow beanie lingering outside (Pip). She says "Everyone says tomorrow, but today never ends."

**First objective:** "Ask around: why is today repeating?"

## 10. HUD
Top bar: `Day N | 14:32 (loop clock) | Keys 3/5 ■■■□□ | Suspicion 4/10 | Objective`

| Stage | Objective line |
|---|---|
| Start | Ask around: why is today repeating? |
| After Café | Find the old Theatre and its projector. |
| Keys 0 | Collect five keys. Start at the Library. |
| Key in progress | Win Grace's trust before midnight. |
| Key earned | Key 2 of 5 secured. Visit the Bank. |
| All keys | Reach the Theatre projector before 24:00. |
| Last hour | The reel is turning. Hurry. |

## 11. Side cases

| Mystery | Plug-in | Reward |
|---|---|---|
| Trophy (Chris Walker) | Solve with Julie, Tim, Joshua, Helen | Hint for Key 3 (Helen trusts you) |
| Hats (Grace Hall) | Dennis, Karen, Cathy, Monica | Grace gives trust (+1 Key 1) |
| Duck (Ben Cooper) | Helen, Paul, Robert, Richard | Pickpocket protection for one loop |
| Gnome (Emma Collins) | Ryan, Julie, Richard, Laura | Hint for Key 1 location |
| Raffle (Diana Shaw) | Karen, Joshua, Michael, Paul | Diana helps with Key 2 ledger |

Solving all five reveals the hidden epilogue.

## 12. Open questions
1. Should the Pickpocket steal only keys, or other items such as the notebook?
2. Is the "Stay" ending selectable in the final loop, or only a failure?
3. Does the hidden epilogue appear after all side cases, or on a separate secret code?
4. Does suspicion carry across loops, or reset each day?
5. May players recruit an NPC helper that stays loop-aware?
