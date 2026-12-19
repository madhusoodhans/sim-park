# Asset licenses

| Asset | Where | Source | Author | License |
|---|---|---|---|---|
| City Kit (Commercial, Suburban, Roads) and Car Kit | `assets/city/**` (license file in each folder) | https://kenney.nl/assets | Kenney | CC0 1.0 |
| People: 68 Rocketbox avatars (FBX -> glTF with Blender, textures to WebP, meshopt; shared walk/run/idle/talk/wave/sit clips; clothes and hair tints and accessories in code; head-and-shoulders portraits rendered from them) via `scripts/art/**` | `assets/characters/{avatars,anim,portraits}/**`, `licenses/Rocketbox-MIT-LICENSE.txt` | https://github.com/microsoft/Microsoft-Rocketbox | Microsoft Corporation | MIT |
| Small accessories (beanie, caps, glasses, scarf, apron, tie, backpack, guitar ...) and per-person colour variation | generated in code (`ui/src/walk/people/**`) | written for this project | this project | original, no downloads |
| Street furniture, trees, kerbs, drains, bicycles, bus shelters, particles, textures (asphalt, pavement, grass), the sky, the environment light | generated in code (`ui/src/walk/gfx/**`, `ui/src/walk/textures.ts`, `ui/src/walk/Sky.tsx`) | written for this project | this project | original, no downloads |

The environment light for reflections is baked at run time from the procedural sky (no HDR file is shipped).

## Game UI

| Asset | Where | Source | Author | License |
|---|---|---|---|---|
| Lilita One (display font for titles, bundled via the `@fontsource/lilita-one` npm package) | `licenses/LilitaOne-OFL.txt` | https://fonts.google.com/specimen/Lilita+One | Juan Montoreano | SIL OFL 1.1 |
| Nunito (UI font, variable, bundled via the `@fontsource-variable/nunito` npm package) | `licenses/Nunito-OFL.txt` | https://fonts.google.com/specimen/Nunito | Vernon Adams, Cyreal | SIL OFL 1.1 |
| Game UI kit: buttons, panels, key and boat icons, minimap, logo (inline SVG and CSS) | `ui/src/game/ui/**` | written for this project | this project | original, no downloads |
| PBR textures (sand, grass, rock, cobbles, plaster, wood, roof tiles, tin, thatch, stone ...) | assets/world/tex/** | https://ambientcg.com (ids in tex/index.json) | ambientCG | CC0 1.0 |
| Island props (palms, plants, rocks, harbour props ...) | assets/world/models/** | https://polyhaven.com (ids in models/index.json) | Poly Haven authors | CC0 1.0 |
| HDRI skies (day_1k, golden_1k: kloofendal_43d_clear_puresky, belfast_sunset_puresky) | assets/world/hdri/** | https://polyhaven.com | Greg Zaal, Jarod Guest, Poly Haven | CC0 1.0 |
| Palm bark (palm_bark, palm_tree_bark), beach debris models (lambis_shell, dead_tree_trunk, tree_stump_01/02, dry_branches_medium_01) | assets/world/tex/palm*, assets/world/models/** | https://polyhaven.com | Poly Haven authors | CC0 1.0 |
| Beach sand Ground097, damp sand Ground094A | assets/world/tex/** | https://ambientcg.com | ambientCG | CC0 1.0 |
| Palm frond atlas PalmFrond_c.webp (leaflets cut from ambientCG LeafSet013, recoloured and composed into fronds with a script) | assets/world/tex/PalmFrond_c.webp | https://ambientcg.com/a/LeafSet013 | ambientCG (derived) | CC0 1.0 |
| Island pass 2: grass clumps (grass_medium_01) and a decimated gazania patch (flower_gazania_lo.glb, simplified from Poly Haven flower_gazania with gltf-transform) | assets/world/models/grass_medium_01.glb, flower_gazania_lo.glb | https://polyhaven.com | Poly Haven authors | CC0 1.0 |
| Island pass 2: palms are now generated in code (leaflet geometry, a luminance leaf texture painted on a canvas, the existing palm_tree_bark texture); no new files. Unused PalmFrond_c.webp stays for reference | ui/src/walk/island/Palms.tsx | our own code | | MIT / project |
