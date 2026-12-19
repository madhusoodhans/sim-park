# Escape Sim Park: story bible (island version)

Short on purpose. Easy is the only mode. Medium / Hard ideas are parked at the bottom.

## Easy (what is built)
- **Premise.** You sailed to Sim Park, a small island village, in your own little boat. The engine died at the jetty. Joshua at the **Boatyard** says the part comes tomorrow. You sleep at the **Motel** (room 6) and wake up on the same day. Every time you sail out, the sea brings you back to the jetty.
- **Goal.** The old motor boat in the **Harbour** boathouse (the village's former ferry) can take you off the island, but it needs **5 keys**. Get all 5, go to the boat and use it (Space near it). A short film shows you sailing away, then the win screen: "You're out."
- **Loop.** 8 real minutes (06:00 to 24:00). At midnight the day restarts at the Motel. Earned keys persist; a quest in progress resets. No loop limit, no fail ending.
- **How a key is earned.** Talk to the holder; helpers (always open, they tell you what to do) point the way. The holder's reply is checked by ONE D3 question. Holders never say the answer for you.
- **Villains lie in conversation only.** Gideon (records "lost in a flood", forged copy), Dolly (fake brass boat key), Pip (wrong directions), Marguerite (stay one more night, the old boat is not safe). No stealing.
- **UI.** Top bar: Day, clock, keys 0/5, objective. Copy: `notes/intro-copy.md`, `content/escape.json`.

## Backstory (original, PG)
On 14 June 1987 the last ferry left Sim Park. The old ferry boat was sold to the village for 4,200 dollars (paid through the bank to **Marguerite Alder**, the harbour keeper), and the whole island came to the jetty to say goodbye. Marguerite loved that night: lanterns, music, everyone together. She did not want it to end, so she kept the harbour lamp lit past midnight and never put it out. The night never ended. Every midnight since, the tide turns and the island replays the same day. Visitors cannot sail away: the sea returns them to the jetty.
- Who benefits: Marguerite (she relives the best night of her life) and a few residents who dread change: Gideon the Clerk (his records stay perfect), Dolly the Dealer (a day's stock sells again), Pip the Pickpocket (a free day). They call themselves the Stay Committee.
- Ending the loop: the old ferry boat is the one boat the lamp does not hold. It needs its registration number, its ignition key, a replacement engine key, a witness who knows the safe channel, and the harbour's release papers (a confession). The five keys.
- Lore stays consistent: the Harbour opened in 1931 as the ferry landing, and the village bought the ferry in 1987 (`content/lore/08_theatre.md`; the file name is old, the book is the Harbour history).

## The 5 keys (holders, places, earn conditions and tokens are unchanged; only the story meaning is new)
| # | Key (what the boat needs) | Holder (id) | Place | Item | Token | Earn condition |
|---|---|---|---|---|---|---|
| 1 | Boat registration number | Grace Hall (grace) | Library | the boat's registration number R-87-14 | r8714 | Polite AND honest about why. Helpers: richard, emma |
| 2 | Ignition key | Michael Price (michael) | Bank | the key to deposit box 61 (ignition key inside) | box61 | Says the 1987 payment: 4,200 dollars, to Marguerite Alder, for the old ferry boat. Helpers: diana, tony, oliver |
| 3 | Engine key | Helen Brooks (helen) | Tech Office | printed engine key PK-31 | pk31 | Tells her the file's units are inches, must be millimetres. Helpers: rachel, ben, nick |
| 4 | Witness (safe channel) | George Allen (george) | Hospital | George's account of the last ferry night and the safe channel | pastmidnight | Gentle first (tea, breathing), then asks about the last ferry. He says Alder kept the lamp lit past midnight, and to keep to the channel by the red buoy. Helpers: monica, sarah, olivia |
| 5 | Release papers (confession) | Karen Walsh (karen) | Police Station | release papers, case 87-C | case87c | Names Marguerite Alder AND gives one proof (the payment, George's account or the registration number). Helpers: andrew, holly, walter |

(Key ids in the JSON stay `reel, deposit, printed, witness, confession`.)

## Places (ids never change; names come from `content/town.json`)
Cafe (cafe), General Store (supermarket), Town Hall (city_hall), Library, Hospital, **Motel (gym)**, **Boatyard (garage)**, Tech Office, Bank, Diner (restaurant), School, Cottages (homes), Police Station, Village Green (park), **Harbour (theatre)**. No highways, cars or tall buildings: people walk, boats go to the mainland.

## Cast
Villains: **Gideon Marsh** (gideon, Town Hall clerk), **Dolly Vance** (dolly, General Store and Village Green), **Pip Calloway** (pip, Cafe, yellow beanie), **Marguerite Alder** (marguerite, Harbour; violet cardigan, pearl pin, lantern on a ribbon; calls everyone "dear"; never gives her age).
Loop-aware helpers: george (saw it all), olivia (midwife, tally), walter (night officer, logs the midnight resets).
Others: **cathy** (Cafe, tutorial: welcomes you, warns about the yellow beanie, "everyone says tomorrow, but today never ends"), **joshua** and **hannah** (Boatyard), **tim** (Motel), **katie** (launch skipper), **adam** (reporter).

## Objectives (top bar)
Start: Ask around: why does the day keep repeating? | Key 1: ask Grace at the Library about the old harbour boat | Key 2: ask Michael at the Bank about the 1987 payment | Key 3: ask Helen about the boat's engine key file | Key 4: visit George at the Hospital, he worked on the last ferry | Key 5: tell Karen who is behind the loop, with proof | All keys: go to the boat at the Harbour.

## Parked for Medium / Hard (not built)
Keys and clues that move each loop; fake keys from Dolly; Pip stealing a carried key; a suspicion meter; loop-aware helper memories; a "free the island" true ending (expose Marguerite first); a "stay" ending and a loop limit; side cases from the five old mysteries; hidden epilogue ("Frame 1: Sim Park is a simulation").
