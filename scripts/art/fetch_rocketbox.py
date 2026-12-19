#!/usr/bin/env python3
"""Download the Rocketbox avatars listed in art-src/rocketbox/needed.json (FBX + *_color textures + normal maps of the head only) and the
   animation FBXs used for the shared clips. Needs art-src/rocketbox/rb_tree.json (GitHub tree listing of microsoft/Microsoft-Rocketbox)."""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = f"{ROOT}/art-src/rocketbox"; RAW = "https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/"
tree = json.load(open(f"{SRC}/rb_tree.json"))["tree"]; paths = {x["path"] for x in tree}
need = json.load(open(f"{SRC}/needed.json")); grp = json.load(open(f"{SRC}/avatars.json"))
jobs = []
for n in need:
    g = grp[n]; base = f"Assets/Avatars/{g}/{n}"
    for p in sorted(paths):
        if not p.startswith(base + "/"): continue
        if (p.startswith(base + "/Export/") and p.endswith(f"/{n}.fbx")) or (p.startswith(base + "/Textures/") and "_color" in p.lower() and p.endswith(".tga")):
            jobs.append((p, f"{SRC}/avatars/{n}/{os.path.basename(p)}"))
ANIM = json.load(open(f"{SRC}/anims.json")) if os.path.exists(f"{SRC}/anims.json") else []
for a in ANIM:
    p = next(q for q in (f"Assets/Animations/all_animations_max_motextr_{d}/{a}.max.fbx" for d in ("static", "xy")) if q in paths)   # walk/run live in the _xy set (root motion on Bip01)
    jobs.append((p, f"{SRC}/anim/{a}.fbx"))
def get(j):
    p, o = j
    if os.path.exists(o) and os.path.getsize(o) > 0: return
    os.makedirs(os.path.dirname(o), exist_ok=True)
    url = RAW + p.replace(" ", "%20")
    for _ in range(3):
        if subprocess.run(["curl", "-sf", "-o", o + ".part", url]).returncode == 0: os.rename(o + ".part", o); return
    print("FAILED", p, file=sys.stderr)
with ThreadPoolExecutor(8) as ex: list(ex.map(get, jobs))
print(len(jobs), "files")
