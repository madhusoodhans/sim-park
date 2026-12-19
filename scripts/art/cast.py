#!/usr/bin/env python3
"""Casting table: person id -> Rocketbox avatar + variation. Writes ui/public/assets/characters/cast.json and notes/phase3-cast.md.
   Variation keys: h (height m), cloth {hue deg, sat, mul hex} (applied to non-skin texels of the body atlas), hair hex (re-colours hair, keeps its shading),
   acc list of small added meshes: beanie cap glasses scarf apron guitar backpack tie trolley bandana headset."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
npcs = {n["id"]: n for n in json.load(open(f"{ROOT}/content/npcs.json"))}
GREY, WHITE = "#8e8e96", "#b9b9c0"
C = {  # id: (avatar, extras)
 # women
 "anna": ("Female_Adult_09", {}), "cathy": ("Chef_Female_01", {}), "diane": ("Female_Adult_01", {"hair": GREY, "cloth": {"col": "#4a86c9"}}),
 "grace": ("Female_Adult_14", {"cloth": {"mul": "#4a4a50"}, "acc": ["glasses"]}), "karen": ("Security_Female_01", {}), "lucy": ("Female_Party_01", {}),
 "donna": ("Female_Adult_07", {"cloth": {"hue": 40}}), "julie": ("Female_Adult_01", {}), "laura": ("Business_Female_04", {"acc": ["scarf:#c8312b"]}),
 "lily": ("Female_Adult_17", {"acc": ["apron:#2f3a4a"]}), "olivia": ("Medical_Female_03", {"hair": GREY, "h": 1.58}), "emma": ("Female_Adult_15", {}),
 "helen": ("Business_Female_02", {"hair": GREY, "acc": ["glasses"]}), "monica": ("Medical_Female_01", {"h": 1.74}), "nina": ("Female_Adult_13", {}),
 "susan": ("Business_Female_03", {"hair": GREY}), "alice": ("Female_Adult_03", {"cloth": {"hue": 150}}), "amber": ("Female_Party_02", {}),
 "chloe": ("Female_Adult_08", {"h": 1.62, "acc": ["apron:#8a5a3a"]}), "diana": ("Business_Female_01", {}), "hannah": ("Construction_Female_01", {}),
 "holly": ("Female_Adult_12", {"h": 1.66}), "janet": ("Female_Adult_11", {}), "jessica": ("Sports_Female_02", {"cloth": {"mul": "#ff9a7a"}}),
 "katie": ("Pilot_Female_02", {}), "linda": ("Female_Adult_15", {"cloth": {"hue": 110}, "hair": "#3a2418"}), "maria": ("Female_Adult_09", {"cloth": {"hue": 100}, "hair": "#1b120c"}),
 "mia": ("Female_Child_01", {"h": 1.5}), "nancy": ("Female_Adult_17", {"cloth": {"hue": 200}, "hair": "#6b4429"}), "rachel": ("Female_Adult_13", {"cloth": {"hue": 120}, "hair": "#4a3020", "acc": ["glasses"]}),
 "rebecca": ("Female_Adult_07", {"cloth": {"hue": -60}, "hair": "#a9a9ae", "acc": ["glasses"]}), "sarah": ("Medical_Female_02", {}), "zoe": ("Female_Adult_03", {"cloth": {"hue": -40}, "hair": "#2a1a12", "acc": ["bandana:#d1453b"]}),
 # men
 "aaron": ("Gardener_Male_01", {"h": 1.78}), "adam": ("Male_Adult_08", {}), "andrew": ("Police_Male_03", {}), "craig": ("Male_Adult_17", {"acc": ["headset"]}),
 "dennis": ("Male_Adult_14", {"h": 1.74}), "richard": ("Male_Adult_03", {"h": 1.86, "hair": WHITE}), "ryan": ("Wood_Male_01", {"hair": WHITE, "acc": ["cap:#4f7a3a"]}),
 "steve": ("Male_Adult_05", {}), "tyler": ("Male_Child_01", {"h": 1.58, "cloth": {"hue": 50}}), "ben": ("Male_Adult_20", {"h": 1.74}), "carl": ("Business_Male_06", {"acc": ["apron:#f2f0ea"]}),
 "chris": ("Male_Adult_04", {}), "danny": ("Sports_Male_04", {"h": 1.82}), "eric": ("Police_Male_06", {}), "frank": ("Male_Adult_11", {"acc": ["apron:#e9e4dc"]}),
 "george": ("Male_Adult_13", {"hair": GREY, "h": 1.7}), "jake": ("Male_Adult_06", {}), "john": ("Business_Male_07", {"hair": WHITE, "acc": ["tie:#8c2f3a"]}),
 "kevin": ("Business_Male_02", {"h": 1.78}), "leo": ("Male_Adult_09", {"acc": ["guitar"]}), "mark": ("Male_Adult_02", {"hair": GREY}), "oliver": ("Business_Male_01", {"hair": GREY, "acc": ["glasses"]}),
 "tim": ("Male_Adult_01", {"h": 1.84}), "tony": ("Business_Male_05", {}), "walter": ("Police_Male_01", {}), "michael": ("Business_Male_03", {}), "paul": ("Male_Adult_07", {"acc": ["apron:#d8d2c4"]}),
 "robert": ("Male_Adult_18", {"hair": GREY}), "greg": ("Medical_Male_03", {"h": 1.8}), "joshua": ("Construction_Male_03", {"h": 1.84}), "nick": ("Male_Adult_10", {"h": 1.88, "acc": ["glasses"]}),
 # villains: each with a clear tell
 "gideon": ("Business_Male_04", {"hair": "#7e7e86", "acc": ["tie:#d6a21a", "lanyard"]}),
 "dolly": ("Female_Adult_05", {"cloth": {"col": "#1f9a98"}, "hair": "#a89c86", "h": 1.62, "acc": ["trolley"]}),
 "pip": ("Male_Adult_12", {"acc": ["beanie:#f2c21b"], "h": 1.76}),
 "marguerite": ("Female_Adult_02", {"cloth": {"col": "#8a55cf"}, "hair": WHITE, "h": 1.58, "acc": ["torch", "pin:#f4f1e8"]}),
 # the player: a neutral traveller with a backpack
 "traveller-you": ("Male_Adult_16", {"acc": ["backpack:#c9772b"]}),
 "traveller-you-f": ("Female_Adult_04", {"h": 1.66, "acc": ["backpack:#c9772b"]}),   # phase 6: the female player (game.gender == "female")
}
# unseen director + any person without an entry
DIRECTOR = ("Business_Male_03", {"cloth": {"mul": "#3a4468"}, "hair": GREY})
# visitors / unknown ids: hash-picked from this pool (island tourists and day-trippers), tints derived from the hash at runtime
POOL_F = ["Female_Adult_01", "Female_Adult_12", "Female_Adult_17", "Female_Party_01", "Sports_Female_01", "Female_Adult_05", "Female_Adult_08", "Female_Adult_13"]
POOL_M = ["Male_Adult_01", "Male_Adult_09", "Male_Adult_16", "Sports_Male_01", "Sports_Male_02", "Delivery_Male_01", "Male_Adult_06", "Male_Adult_20", "Male_Child_02"]
JOB_AV = {}
if __name__ == "__main__":
    people = {}
    for i, (av, ex) in C.items():
        people[i] = {"avatar": av, **ex}
    people["director"] = {"avatar": DIRECTOR[0], **DIRECTOR[1]}
    missing = [i for i in npcs if i not in people]
    assert not missing, missing
    out = {"people": people, "pool": {"f": POOL_F, "m": POOL_M}}
    d = f"{ROOT}/ui/public/assets/characters"; os.makedirs(d, exist_ok=True)
    json.dump(out, open(f"{d}/cast.json", "w"), indent=1)
    avs = sorted({p["avatar"] for p in people.values()} | set(POOL_F) | set(POOL_M))
    json.dump(avs, open(f"{ROOT}/art-src/rocketbox/needed.json", "w"))
    json.dump(sorted({p["avatar"] for p in people.values() if "cloth" in p or "hair" in p} | set(POOL_F) | set(POOL_M)), open(f"{ROOT}/art-src/rocketbox/tinted.json", "w"))
    print(len(people), "people,", len(avs), "avatars")
    from collections import defaultdict
    by = defaultdict(list)
    for i, p in people.items(): by[p["avatar"]].append(i)
    for a, l in by.items():
        if len(l) > 1: print("reused", a, l, [npcs.get(x, {}).get("work") for x in l])
    rows = ["# Phase 3 cast (generated by scripts/art/cast.py)", "", "Rocketbox avatars (MIT). Variation: h = height m, cloth = hue/colour of non-skin texels, hair = hair re-colour, acc = added meshes.", "",
            "| id | name | role / place | avatar | variation |", "|---|---|---|---|---|"]
    for i, p in people.items():
        n = npcs.get(i, {}); v = ", ".join(f"{k}={json.dumps(p[k]) if not isinstance(p[k], list) else '+'.join(p[k])}" for k in ("h", "cloth", "hair", "acc") if k in p)
        rows.append(f"| {i} | {n.get('name', '')} | {n.get('role', '')} / {n.get('work', '')} | {p['avatar']} | {v} |")
    rows += ["", f"Visitors and uncast ids: hash-picked from pool F {POOL_F} / M {POOL_M}, clothes hue and hair derived from the id.", "",
             "Villain tells: gideon grey vest + mustard tie + lanyard with rubber stamp; dolly teal quilted coat + red trolley; pip yellow beanie + denim; marguerite violet cardigan + white hair + pearl pin + torch on a ribbon."]
    open(f"{ROOT}/notes/phase3-cast.md", "w").write("\n".join(rows) + "\n")
