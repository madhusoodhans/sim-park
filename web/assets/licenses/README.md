# Asset licenses

| Asset | Where | Source | Author | License |
|---|---|---|---|---|
| City Kit (Commercial, Suburban, Roads) and Car Kit | `assets/city/**` (license file in each folder) | https://kenney.nl/assets | Kenney | CC0 1.0 |
| Animated Men / Animated Women characters (the 8 base rigs; primitives merged per material by `scripts/prep_characters.mjs`, same meshes and clips) | `assets/characters/**`, `licenses/Quaternius-*.txt` | https://quaternius.com/packs/animatedmen.html, https://quaternius.com/packs/animatedwomen.html | Quaternius | CC0 1.0 |
| Faces (canvas decals), hats, hair extras, glasses, bags, aprons and other accessories, per-person colours | generated in code (`ui/src/walk/people/**`) | written for this project | this project | original, no downloads |
| Street furniture, trees, kerbs, drains, bicycles, bus shelters, particles, textures (asphalt, pavement, grass), the sky, the environment light | generated in code (`ui/src/walk/gfx/**`, `ui/src/walk/textures.ts`, `ui/src/walk/Sky.tsx`) | written for this project | this project | original, no downloads |

The environment light for reflections is baked at run time from the procedural sky (no HDR file is shipped).
