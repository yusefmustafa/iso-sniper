# Sound effect credits

Most of the game's sound effects are synthesized in code (src/render/audio.ts). Recorded ones:

- zombie/*.mp3 (Haunted Manor zombie voices): from "Zombies Sound Pack" by artisticdude, CC0 1.0 (public domain),
  https://opengameart.org/content/zombies-sound-pack (made for the open-source RPG Summoning Wars).
  Trimmed, levelled to -16 LUFS, mono 64 kbps MP3. Source files (zombie-N.wav in the pack) behind each one:
  - groan-1..6: zombie-16, 17, 18, 19, 21, 1
  - snarl-1..6: zombie-3, 5, 6, 11, 13, 24
  - death-1..4: zombie-7, 9, 20, 22
- rifle/shot-1..4.mp3 (the rifle shot, 2026-12-18): four Mosin Nagant shots from "Gunshot Sounds" by TabascoFriday,
  CC0 1.0 (public domain), https://opengameart.org/content/gunshot-sounds (sounds/mosin.wav, shots at 0.39, 3.53,
  5.93 and 8.43 s). Mono, low shelf +7 dB at 70 Hz, +3 dB at 3.5 kHz, compressed, 1.25 s with a fade, -14 LUFS, 96 kbps.
- rifle/reload.mp3 (the magazine reload): gunreload1.wav from "Gun Reload Sounds" by SpringySpringo, CC0 1.0,
  https://opengameart.org/content/gun-reload-sounds. Mono, high-passed at 60 Hz, -18 LUFS.
