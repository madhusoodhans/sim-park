# Third-party assets

All bundled models are **CC0 (Creative Commons Zero)**. Licence texts are kept in `public/assets/licenses/`.

| Folder | Pack | Official source | Licence file |
|---|---|---|---|
| `public/assets/characters/*.glb` | Quaternius "Animated Men" (Male_Casual, Male_LongSleeve, Male_Shirt, Male_Suit) and "Animated Women" (Female_Alternative, Female_Casual, Female_Dress, Female_TankTop), Feb 2019, by Quaternius | https://quaternius.com/packs/animatedmen.html and https://quaternius.com/packs/animatedwomen.html (public Google Drive folders linked from those pages) | `Quaternius-Animated-Men-LICENSE.txt`, `Quaternius-Animated-Women-LICENSE.txt` |
| `public/assets/city/{commercial,suburban,roads,cars}/*.glb` + `Textures/colormap.png` | Kenney City Kit (Commercial) 2.1, City Kit (Suburban) 2.0, City Kit (Roads) 2.2 and Car Kit 3.1 by Kenney (45 models selected) | https://kenney.nl/assets (zips mirrored by the Kenney account on https://opengameart.org) | `city/<kit>/LICENSE.txt` (CC0 1.0) |

What was changed:

- The Quaternius characters were converted from the original FBX files to GLB with three.js (`FBXLoader` then `GLTFExporter`) and trimmed to the clips Walk, Run, Idle, Standing and Clapping. Rig and skin weights are untouched. The FBX materials export with alpha 0, so the viewer sets them opaque and recolours skin, hair, shirt and pants per person.
- The player's backpack is a simple shape made in code and attached to the torso bone. Characters wear no hats.
- Kenney GLBs are copied unchanged (only the models used are kept, plus the shared `colormap.png` and the licence per kit). Roads, sidewalks, crosswalks, lawns and signs are drawn in code.

Everything is data only (glTF/GLB, binary buffers, PNG textures, text licences); nothing executable and no external URIs. Total size of `public/assets` is about 11 MB (characters 5.4 MB, city kits 5.6 MB).
