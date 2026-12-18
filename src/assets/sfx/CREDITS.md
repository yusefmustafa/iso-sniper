# Sound effect credits

Most of the game's sound effects are synthesized in code (src/render/audio.ts). Recorded ones:

- zombie/*.mp3 (Haunted Manor zombie voices): from "Zombies Sound Pack" by artisticdude, CC0 1.0 (public domain),
  https://opengameart.org/content/zombies-sound-pack (made for the open-source RPG Summoning Wars).
  Trimmed, levelled to -16 LUFS, mono 64 kbps MP3. Source files (zombie-N.wav in the pack) behind each one:
  - groan-1..6: zombie-16, 17, 18, 19, 21, 1
  - snarl-1..6: zombie-3, 5, 6, 11, 13, 24
  - death-1..4: zombie-7, 9, 20, 22
- rifle/{tikka,arisaka,savage,mosin}-1..2.mp3 (the rifle shot, 2026-12-18): "near distance" gunshots from The Free Firearm
  Sound Library (Ben Jaszczak et al.), CC0 1.0 (public domain), https://opengameart.org/content/the-free-firearm-sound-library
  (Prepared SFX Library: Tikka W_29P, Arisaka E_25P, Savage 10 .300 Blackout T_27P, Mosin Nagant M_21P; both shots in each
  file). Mono, EQ'd and compressed per gun, cut to 0.6-0.95 s with a fade, -14 LUFS, 112 kbps.
- rifle/reload.mp3 (the magazine reload): gunreload1.wav from "Gun Reload Sounds" by SpringySpringo, CC0 1.0,
  https://opengameart.org/content/gun-reload-sounds. Mono, high-passed at 60 Hz, -18 LUFS.

- `rifle/power-*`, `wave-*`, `plasma-*`, `charge-*`, `reloadsci.mp3`: sci-fi shots and reload made for Snipefight with `tools/sfx/metroid.py` (synthesized, no samples).
- `rifle/pulse-*`, `heavy-*`, `snap-*`, `double-*`: the recorded Free Firearm Sound Library cracks above layered with synthesized pulses by `tools/sfx/punch.py`.
