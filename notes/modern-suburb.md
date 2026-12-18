# Re-theme: Saltmere (fishing town) -> Sim Park (modern suburb)

User request, 2026-12-11: popular, easy names with surnames; modern places; a modern suburb overall; longer days;
clicking the map opens the map tab; mark my position clearly; make the mystery easy to understand.

## Town
- Name: **Sim Park**. Today, modern suburb. Money is dollars ($), not coppers.
- Game clock: `hour_seconds` 120 -> **300** (one game day = 2 real hours).

## Places (ids are fixed: both the backend and UI use them)
| id | name shown | keeper role | replaces |
|---|---|---|---|
| cafe | Café | café owner / barista | bakery |
| supermarket | Supermarket | store manager | market |
| city_hall | City Hall | city clerk | town_hall |
| library | Library | librarian | library |
| hospital | Hospital | nurse | clinic |
| gym | Gym | fitness coach | mill |
| garage | Auto Garage | mechanic | smithy |
| restaurant | Restaurant | restaurant owner | inn |
| park | Park | park ranger | harbour |
| bank | Bank | bank manager | counting_house |
| office | Tech Office | software lead | clockworks |
| theatre | Theatre | theatre manager | lighthouse |
| police | Police Station | police officer | watch_house |
| school | School | teacher | farms |
| homes | Homes (houses) | none | cottages |

Plain names only, no invented proper names for places ("Café", not "Bean & Bun").

## People
- 65 NPCs, each with a popular English first name and a common surname: John Carter, Joshua Reed, Tim Baker,
  Cathy Morgan, Monica Hayes, Ryan Stark, Emma Collins, ...
- First names unique (the NPC id is the lowercased first name).
- No famous real or fictional person combos (no Tony Stark, Monica Geller, John Wick...).
- Modern jobs and personalities that fit the places above, plus residents (students, retirees, remote workers...).
- Mapping old id -> new id is in `content/rename_map.json` (written by the backend agent).
