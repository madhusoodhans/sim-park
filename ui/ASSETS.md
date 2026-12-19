# Third-party assets

All bundled models are **CC0 (Creative Commons Zero)**. Licence texts are kept in `public/assets/licenses/`.

| Folder | Pack | Official source | Licence file |
|---|---|---|---|
| `public/assets/characters/{avatars,anim,portraits}/**`, `cast.json` | 68 Microsoft Rocketbox avatars, shared animation clips (Rocketbox animation library) and portraits rendered from them | https://github.com/microsoft/Microsoft-Rocketbox (MIT, Microsoft Corporation) | `Rocketbox-MIT-LICENSE.txt` |
| `public/assets/city/{commercial,suburban,roads,cars}/*.glb` + `Textures/colormap.png` | Kenney City Kit (Commercial) 2.1, City Kit (Suburban) 2.0, City Kit (Roads) 2.2 and Car Kit 3.1 by Kenney (45 models selected) | https://kenney.nl/assets (zips mirrored by the Kenney account on https://opengameart.org) | `city/<kit>/LICENSE.txt` (CC0 1.0) |

What was changed:

- Rocketbox avatars: `scripts/art/fetch_rocketbox.py` (download), `scripts/art/build_avatars.sh` (Blender FBX -> GLB, WebP textures, meshopt), `scripts/art/rb_anim.py` + `rb_anim_post.mjs` (clips), `scripts/art/cast.py` (casting), `scripts/art/portraits/render_portraits.py`. Sources live in the git-ignored `art-src/rocketbox/`.
- The player's backpack is a simple shape made in code and attached to the torso bone. Characters wear no hats.
- Kenney GLBs are copied unchanged (only the models used are kept, plus the shared `colormap.png` and the licence per kit). Roads, sidewalks, crosswalks, lawns and signs are drawn in code.

Everything is data only (glTF/GLB, binary buffers, PNG textures, text licences); nothing executable and no external URIs. Total size of `public/assets` is about 11 MB (characters 5.4 MB, city kits 5.6 MB).
