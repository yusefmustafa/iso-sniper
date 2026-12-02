"""Builds the logo intro's Ronin flipbook from frames filmed with the dev page duelsprite.html (window.film).

usage: python3 tools/logo-frames.py <film dir>   (the dir holds 000.png.. and meta.json from window.film)
Writes public/logo/ronin-sheet.webp and tools/logo-frames.json (read by tools/logo-gen.py).

The film is the real sim + Character at 120 fps (window.film with sub = 2, colour 0xe8202a, the brand red), camera following the player: a sprint, a Phase blink right with the
skate stop, a turn to face left, the Rail Gun kneel and charge, the shot, then a Phase blink out to the right.
"""
import json, os, sys
from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = sys.argv[1]
meta = json.load(open(f'{src}/meta.json'))
SCALE = 1.0                         # sheet px per film px (full film resolution: the intro plays full-screen)
COLS = 10
PX_PER_M = 600 / (2 * 8 * 0.23087)  # film: 600 px tall view, camera 8 m away, fov 26 (tan 13 deg)
MUZZLE = (20, 293)                 # kneel muzzle in film px
GROUND = 466                       # feet line in film px
# The film is 120 fps (two renders per sim tick): index i shows the end of half-tick i.
# (film index, seconds into the intro, on the intro's own clock) for every frame the flipbook shows
seq = []
seq += [(f, 0.10 + (f - 9) * 0.08 / 15) for f in range(9, 24)]         # sprint in
seq += [(f, 0.18 + (f - 25) / 120) for f in range(25, 71)]             # blink lands, skate stop, and straight from the
                                                                       # skid it turns through the camera into the kneel
seq += [(f, 0.565 + k * (1.3 - 0.565) / 32) for k, f in enumerate(range(72, 167, 3))]  # kneel, a long charge (the scope glints)
seq += [(f, 1.3 + (f - 168) * 0.27 / 30) for f in range(168, 198)]    # the shot, held in the kneel; it blinks out from it
PRE = 23
frames = sorted({f for f, _ in seq})
rows = (len(frames) + COLS - 1) // COLS
boxes = [Image.open(f'{src}/{f:03d}.png').getchannel('A').point(lambda a: 255 if a > 30 else 0).getbbox() for f in frames]
CROP = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
cw, ch = round((CROP[2] - CROP[0]) * SCALE), round((CROP[3] - CROP[1]) * SCALE)
sheet = Image.new('RGBA', (cw * COLS, ch * rows), (0, 0, 0, 0))
for k, f in enumerate(frames):
    im = Image.open(f'{src}/{f:03d}.png').convert('RGBA').crop(CROP).resize((cw, ch), Image.LANCZOS)
    sheet.alpha_composite(im, ((k % COLS) * cw, (k // COLS) * ch))
os.makedirs(f'{REPO}/public/logo', exist_ok=True)
sheet.save(f'{REPO}/public/logo/ronin-sheet.webp', 'WEBP', quality=62, method=6, alpha_quality=70)
xs = {m['i']: m['x'] for m in meta}
out = {
    'cell': [cw, ch], 'cols': COLS, 'sheet': list(sheet.size), 'scale': SCALE, 'px_per_m': PX_PER_M,
    'muzzle': [(MUZZLE[0] - CROP[0]) * SCALE, (MUZZLE[1] - CROP[1]) * SCALE], 'ground': (GROUND - CROP[1]) * SCALE,
    'seq': [[frames.index(f), round(t, 4), xs[f]] for f, t in seq],
    'land_x': xs[25], 'kneel_x': xs[130], 'pre_x': xs[PRE], 'pre_cell': frames.index(PRE),
}
json.dump(out, open(f'{REPO}/tools/logo-frames.json', 'w'))
print('frames', len(frames), 'sheet', sheet.size, os.path.getsize(f'{REPO}/public/logo/ronin-sheet.webp') // 1024, 'KB')
