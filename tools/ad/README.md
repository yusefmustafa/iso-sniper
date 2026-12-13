# Reels ad (9:16) from scripted gameplay

Recording only: `tools/ad-clip.cjs` applies footage tweaks to its own page (quicker reload, no hip spread, sprint
hipfire, streak tiers at 2/4/6, quicker respawns, more storm strikes); game defaults are untouched.

Work in a scratch folder (frames are ~1.5 GB per clip), with `npx vite --port 5179` running in the repo:

1. `node <repo>/tools/ad-clip.cjs raw/A` with `MAP=highrise SEED=7 SECS=22 GIVE='{"420":"rocket","800":"railshot"}'`,
   then `MAP=train SEED=3 SECS=16` into raw/B and `MAP=temple SEED=5 SECS=16 GIVE='{"500":"rocket"}'` into raw/C
   (about 15-25 min each in the cloud; they can run in parallel).
2. `node <repo>/tools/ad/logo.cjs` (wordmark + reticle PNGs) and convert the font:
   `python3 -c "from fontTools.ttLib import TTFont; f=TTFont('<repo>/src/assets/fonts/jersey-10-latin-400-normal.woff2'); f.flavor=None; f.save('jersey10.ttf')"`
3. `python3 <repo>/tools/ad/compose.py edl.json cut.mp4 --cues-only`, then
   `node <repo>/tools/ad-audio.cjs cues.json sfx.wav <total s>` (the game's sounds at their edit times),
   then `python3 <repo>/tools/ad/compose.py edl.json cut.mp4` and `<repo>/tools/ad/mix.sh cut.mp4 <total s> ad.mp4`.

edl.json: segments (clip, raw 60 fps start frame, speed, output seconds; cuts land on the beat of "Breath", 107.7 BPM),
captions, end card. The compositor caps how fast the picture can brighten, so lightning never strobes.
Music: "Breath" by HoliznaCC0 (CC0), from 19.34 s.

v2 (yusef 2026-12-13: less hype, just gameplay): `MAP=highrise SEED=11`, `MAP=temple SEED=8`, `MAP=west SEED=4`, all with `N=4 SECS=17 NOPICKUPS=1 TWEAKS='{"hotStreak":0}'` into raw/D, E, F; cut with edl-v2.json (no captions, real-speed takes, logo card).

v3 30 s trailer (yusef 2026-12-13: Phase dash streak, no url): `MAP=highrise SEED=21`, `temple 13`, `west 9`, `train 6` into raw/G-J with `N=4 SECS=26 NOPICKUPS=1 SETTINGS='{"killMarker":"off","killerFlair":"off","killPop":"off"}' TWEAKS='{"hotKills1":3,"hotKills2":6,"hotKills3":99}'`; cut with edl-v3.json.

v4 (yusef: v3 dashed everywhere, "i said just include it"): same G-J footage, mostly pre-dash takes; Phase dashes appear 3 times only, in the last take (edl-v4.json).
