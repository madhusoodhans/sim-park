# Intro and onboarding copy (Easy, island version)

Plain words, short lines, second person. Every screen answers one question: what is going on, what do I do, how do I do it.
The same text lives in `content/escape.json` (`intro`, `how_to_play`, `tips`, `first_task`, `pause`, `ending`, key objectives) and is served by `GET /api/game/content` (and `GET /api/game` for the objective).

## Title screen
**ESCAPE SIM PARK**
Every day on this island is the same day. Find a way off.
[ Play ]  [ Continue ]  [ Settings ]

Small print under the buttons: Every person here is an AI character. Talk to them like you would to a real person.

## Cold open (camera flies over the island while these lines appear, one at a time; Space or click skips)
1. You sailed to Sim Park, a small island, in your own little boat. The engine died as you reached the jetty.
2. At the Boatyard, Joshua wipes his hands. "Part comes tomorrow."
3. You sleep at the Motel. Tim hands you the key to room 6.
4. You wake up and it is the same day again. Every time you sail out, the sea brings you back to the jetty. Day 1.

## How to play (one card: title, four points, one warning, controls, then the first task)
**How to get off the island**
- The old motor boat at the Harbour is your way out. It needs **5 keys** to start.
- Five people on the island each hold one key. They will not just hand it over. Talk to them, ask questions and work out what each one needs.
- When you have all 5 keys, go to the boat at the Harbour and use it.
- A day lasts 8 minutes. At midnight the day starts again at the Motel. Keys you have earned stay with you.

Not everyone wants you to leave. Some people will lie to you. Ask more than one person.

**Controls:** Arrow keys or W A S D: walk · Space: talk to the nearest person (E picks the next one) · Enter: send your message · Esc: pause menu

[ Start the day ]

## First task (pinned under the top bar, with an arrow on the radar)
Go to the Cafe and talk to Cathy. She has been here longer than anyone.

## One-time tips (shown the first time each thing happens; keys in `tips`)
- near_person: "Press Space to talk to the person in front of you."
- chat_open: "Just type. Ask anything: what is going on, who to see, what they know."
- key_started: "This person holds a key. Find out what they want before they will give it."
- key_earned: "One key earned. The objective at the top shows your next lead."
- night (21:00 first time): "Night is falling. At midnight the day starts again. Keys you have earned stay with you."
- approach (someone walks up to you): "Someone wants a word. Press Space to answer, or just walk away."
- all_keys: "You have all five keys. Go to the boat at the Harbour and press Space."
- boat_near (near the boat without 5 keys): "This is the boat. It needs all five keys."

## Objective lines (top of screen)
- Ask around: why does the day keep repeating? (start; Cathy at the Cafe comes first)
- Key 1: ask Grace Hall at the Library about the old harbour boat.
- Key 2: ask Michael Price at the Bank about the 1987 payment and deposit box 61.
- Key 3: ask Helen Brooks at the Tech Office about the boat's engine key file.
- Key 4: visit George Allen in the Hospital. He worked on the last ferry.
- Key 5: tell Karen Walsh at the Police Station who is behind the loop, with proof.
- You have all five keys. Go to the boat at the Harbour.
- Boat without keys: "The boat needs all five keys."

## Pause menu
Paused. The clock has stopped. (Resume / Restart the day / Settings / How to play / Quit to title / Behind the scenes)
"Behind the scenes": "See the AI behind the island: the characters, the models and how each conversation was routed."

## Win screen (after the boat sails away)
**You're out.**
You put the five keys in the old motor boat. The engine coughs, catches and runs. You cast off from the Harbour jetty and this time the sea lets you go. Sim Park gets smaller behind you, and the sun is still up. Tomorrow is a different day.
Days: N · Time: mm:ss · Keys: 5/5
[ Play again ]  [ Back to title ]
