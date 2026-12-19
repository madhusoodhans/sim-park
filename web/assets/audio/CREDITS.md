# Audio credits

All sound is generated at runtime with the Web Audio API (oscillators and filtered noise) in `ui/src/game/audio.ts`.
There are no sample files, so there are no third-party sources or licenses to list, and this folder adds 0 bytes of audio.

Sounds: UI click / confirm / back, key-earned chime, sunset warning bell, footsteps per surface (sand, wood, stone, grass),
ambient waves + palm wind, occasional gulls and tropical birds, boat engine (finale and arrival).

Menu music (phase 5): a procedural 72 bpm loop (soft triangle pad, guitar-like bass plucks, marimba arpeggio over
Cmaj7 / Am7 / Fmaj7 / G6). Plays on the onboarding, title, intro slides and pause menu only, fades in and out, and follows
the Sound mute and volume plus its own Music switch. Original, so nothing to license.
Mute, volume and music are saved in localStorage (`escape.sound`).
