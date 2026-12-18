# Phase 2 graphics (workstream F): API and budget notes

## Quality API (for the game shell / Settings screen)
- `window.__setQuality("low" | "medium" | "high")` fixes the preset: saved in `localStorage["escape.quality"]` and written to the URL as `?q=`. Takes effect at once (no reload).
- `window.__setQuality("auto")` clears the choice: AutoQuality (fps based, starts at medium) takes over again.
- `window.__getQuality()` returns `{ quality, manual }` (`manual` is the fixed preset or `null`).
- URL `?q=low|medium|high` also fixes the preset for that load. A fixed preset disables AutoQuality and PerformanceMonitor.
- Code: `ui/src/walk/quality.ts` (`setQuality`, `useQuality`, `PRESETS`). The functions exist once the 3D walk view has mounted (`installQualityApi`); the saved choice is read at page load.
- `window.__gfx()` returns `{ calls, triangles, textures, geometries, quality }` for the last whole frame (shadow, scene and post passes are counted).

## What each preset does
| | low | medium (default) | high |
|---|---|---|---|
| shadows | off | 2048 map, 60 m box follows the player (texel snapped) | 4096 map |
| post | none | bloom, time-of-day grade, vignette, ACES, SMAA | + N8AO ambient occlusion |
| environment light | off | procedural sky PMREM | same |
| lamp lights | glow sprites | + 2 real point lights | + 4, neon colour lights |
| trees / street furniture | off (kerbs on) | on | on |
| particles | off | 120 dust/leaves, moths, fireflies | 300 |

Windows: each pane of the Kenney buildings is lit at random after dark (shader, per-pane random from `tagPanes` in `Kit.tsx`); glass is smooth by day.
Debug: `?hour=` is the SUN hour (about 18.5 sunset on the 20:00 game clock, 22.5 is night).
