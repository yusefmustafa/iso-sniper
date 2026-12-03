"""Snipefight logo: the console wordmark SNIPEFIGHT in JetBrains Mono ExtraBold (SIL OFL), white, plus its one-time intro.
   Outlines the glyphs so no font load is needed. Regenerates src/render/logo.ts and public/favicon.svg.
   Needs: pip install fonttools brotli, and tools/logo-frames.json (from tools/logo-frames.py).
   Usage: python3 tools/logo-gen.py   then re-render the intro video with tools/logo-video.cjs."""
import json, math, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FONT = TTFont(f'{REPO}/src/assets/fonts/jetbrains-mono-latin-800-normal.woff2')
GS = FONT.getGlyphSet(); CMAP = FONT.getBestCmap()
CAP = FONT['OS/2'].sCapHeight            # 730 units
ADV = FONT['hmtx'][CMAP[ord('S')]][0]   # monospaced: 600 units
RED = '#e8202a'
r1 = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')


def glyph(ch, s, x, base):
    t = (s, 0, 0, -s, x, base)
    pen = SVGPathPen(GS, ntos=r1); GS[CMAP[ord(ch)]].draw(TransformPen(pen, t))
    bp = BoundsPen(GS); GS[CMAP[ord(ch)]].draw(TransformPen(bp, t))
    return pen.getCommands(), bp.bounds


def wordmark(text, cap_px, pad, tracking=-0.02):
    """[(path, bounds)] per letter, and the box (width, height) with `pad` all round."""
    s = cap_px / CAP; em = 1000 * s; step = ADV * s + tracking * em
    base = pad + cap_px
    letters = [glyph(ch, s, pad + i * step, base) for i, ch in enumerate(text)]
    return letters, pad + len(text) * step - tracking * em + pad, base + pad


# ---------------------------------------------------------------- wordmark geometry (viewBox units)
PAD, CAPW = 8, 100
letters, VW, VH = wordmark('SNIPEFIGHT', CAPW, PAD)
base = PAD + CAPW
CY = PAD + CAPW / 2
L0 = letters[0][1][0]                  # left edge of the S
TX = letters[9][1][2]                  # right edge of the T
BX = L0 - 30                           # where the intro's layout is measured from (it was the old bracket's edge)

# ---------------------------------------------------------------- intro
# Two beats, with a flipbook of the real Ronin (tools/logo-frames.py: the sim + Character filmed at 120 fps).
# Beat 1: it Phase-blinks left to right (white shell left behind, streak, shockwave) clean past the word, skate-stops,
# and SNIPE flashes in along the streak. It turns round and drops into the Rail Gun kneel; the crosshair lands on SNIPE.
# Beat 2: the kneel shot, fired back left: FIGHT is left in the bullet's wake and the shot hits SNIPE. Then it
# Phase-dashes back out to the left, the way it came.
FR = json.load(open(f'{REPO}/tools/logo-frames.json'))
CW, CH = FR['cell']; COLS = FR['cols']; SW, SH = FR['sheet']
RON_H = 185                                    # standing height in viewBox units
U = RON_H / (293 * FR['scale'])                # viewBox units per sheet px
UPM = FR['px_per_m'] * FR['scale'] * U         # viewBox units per metre of sim movement
CWU, CHU = CW * U, CH * U
SX = (letters[0][1][0] + letters[4][1][2]) / 2  # SNIPE's centre: the crosshair, and where the shot hits
FEET_U = base + 16                             # a little in front of the baseline so the shot runs through FIGHT
CELL_Y = FEET_U - FR['ground'] * U
MUZ = (TX + 6, CELL_Y + FR['muzzle'][1] * U)
# Cell left edge for a frame at sim x: after the blink, anchored so the kneel muzzle sits just past the T.
POST0 = MUZ[0] - FR['muzzle'][0] * U - (FR['kneel_x'] - FR['land_x']) * UPM
PRE0 = L0 - 280                                # before the blink: left of the S
def cell_x(t, x):
    return PRE0 + (x - FR['pre_x']) * UPM if t < 0.18 else POST0 + (x - FR['land_x']) * UPM
T_BLINK, T_SHOT, TRAVEL, T_EXIT = 0.18, 1.3, 0.08, 1.57
DUR = 2.25                                     # the camera keyframes and the flipbook share this length
CHEST = CELL_Y + CH * U * 0.42
START_C = cell_x(0, FR['pre_x']) + CWU * 0.5
LAND_C = cell_x(T_BLINK, FR['land_x']) + CWU * 0.5
LAST = FR['seq'][-1]
END_X = cell_x(T_EXIT, LAST[2])
EXIT_TO = L0 - 330                             # the exit blink goes back left, the way it came, off past the S
# The video frame (viewBox units): room for the Ronin past both ends and the camera shake.
FRAME = [round(L0 - 327, 1), round(base - 203, 1), round(TX + 330, 1), round(base + 117, 1)]

times = []
for k, (d, b) in enumerate(letters):
    if k < 5:
        t = T_BLINK + 0.03 * (b[0] - BX) / (LAND_C - BX)
    else:
        t = T_SHOT + TRAVEL * max(0.0, (MUZ[0] - b[2]) / (MUZ[0] - SX))
    times.append(round(t, 3))

# Flipbook keyframes: which sheet cell shows (inner image offset) and where the cell stands (outer x), stepped.
pct = lambda t: f'{t / DUR * 100:.3f}'.rstrip('0').rstrip('.') + '%'
kf_cell, kf_pos = [], []
for idx, t, x in FR['seq']:
    cx, cy = (idx % COLS) * CW, (idx // COLS) * CH
    kf_cell.append(f'{pct(t)}{{transform:translate(-{cx}px,-{cy}px)}}')
    dx = cell_x(t, x)
    if T_SHOT <= t < T_SHOT + 0.12:            # recoil kick on the kneel shot
        dx += 9 * (1 - (t - T_SHOT) / 0.12)
    kf_pos.append(f'{pct(t)}{{transform:translateX({dx:.1f}px)}}')
kf_pos.append(f'{pct(T_EXIT - 0.001)}{{transform:translateX({END_X:.1f}px)}}')
FLIP_CSS = ('@keyframes sf-ron-cell{' + ''.join(kf_cell) + '}@keyframes sf-ron-pos{' + ''.join(kf_pos) + '}')
def cell_img(idx):
    return f'<image href="logo/ronin-sheet.webp" x="-{(idx % COLS) * CW}" y="-{(idx // COLS) * CH}" width="{SW}" height="{SH}"/>'
def cell_svg(cls, x, inner):
    svg = f'<svg x="{r1(x)}" y="{r1(CELL_Y)}" width="{r1(CWU)}" height="{r1(CHU)}" viewBox="0 0 {CW} {CH}" overflow="hidden">{inner}</svg>'
    return f'<g class="{cls}">{svg}</g>' if cls else svg
SHELL1 = cell_svg('shell', cell_x(0, FR['pre_x']), cell_img(FR['pre_cell']))  # the shell left at the blink
SHELL2 = cell_svg('shell2', END_X, cell_img(LAST[0]))
SMEAR = cell_svg('smear', END_X, cell_img(LAST[0]))  # the exit dash's motion smear, stretched off back to the left
FLIP = (f'<g class="ronin">' + cell_svg('', 0, f'<image class="sheet" href="logo/ronin-sheet.webp" width="{SW}" height="{SH}"/>') + '</g>')

# The scope crosshair on SNIPE while the kneel shot lines up.
XR = 62
XHAIR = (f'<g class="xhair"><circle cx="{r1(SX)}" cy="{r1(CY)}" r="{XR}"/><circle cx="{r1(SX)}" cy="{r1(CY)}" r="{XR * 0.55}" class="xi"/>'
    + ''.join(f'<path d="M{r1(SX + dx * XR * 0.3)} {r1(CY + dy * XR * 0.3)}L{r1(SX + dx * XR * 1.35)} {r1(CY + dy * XR * 1.35)}"/>' for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)])
    + f'<circle cx="{r1(SX)}" cy="{r1(CY)}" r="3.5" class="xd"/></g>')

SPARKS = []
for k in range(18):
    a = (k / 18) * 2 * math.pi + (math.sin(k * 12.9898) * 0.25)
    r = 110 + (k * 37) % 100
    SPARKS.append(f'M{r1(SX)} {r1(CY)}L{r1(SX + math.cos(a) * r * 1.6)} {r1(CY + math.sin(a) * r * 0.9)}')

LT = [[d, t] for (d, _), t in zip(letters, times)]
ts = f"""// Generated by tools/logo-gen.py. The console wordmark SNIPEFIGHT in JetBrains Mono ExtraBold (SIL OFL), outlined so
// no font load is needed (fill: currentColor). CSS: .sf-logo in style.css.
// logoSvg(true) adds the one-time intro, in two beats, with a flipbook of the real Ronin (public/logo/ronin-sheet.webp,
// filmed from the game by tools/logo-frames.py): it Phase-blinks across past the word (white shell, streak,
// shockwave, skate stop) and SNIPE flashes in; it turns round into the Rail Gun kneel; the kneel shot goes back left,
// FIGHT is left in the bullet's wake and it hits SNIPE (blast, shockwave, sparks, camera punch-in and heavy shake);
// then it Phase-dashes back out to the left, the way it came. The menu plays the actors as a pre-rendered video
// (tools/logo-video.cjs) with the word and effects drawn live over it (logoIntro.ts).

// [path, seconds into the intro when it appears]
const LETTERS: [string, number][] = {json.dumps(LT)};
const SPARKS = {json.dumps(SPARKS)};
// The flipbook's stepped keyframes (generated from the film's timing).
const FLIP_CSS = {json.dumps(FLIP_CSS)};

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';
/** The intro video's frame in viewBox units [x0, y0, x1, y1]: tools/logo-video.cjs renders it, logoIntro.ts places it. */
export const INTRO_FRAME = {FRAME};

/**
 * The wordmark. `intro` adds the one-time intro: true = all of it, live (reference only: tools/logo-video.cjs films
 * from it); 'actors' = only what is under the word (the Ronin flipbook, shells, streaks), which the video holds;
 * 'overlay' = only the word and the effects over it, which the menu draws live (crisp at any size) on top of the video,
 * seeked to the video's clock (logoIntro.ts). Everything sits in one <g class="cam"> so the camera moves both alike.
 */
export function logoSvg(intro: boolean | 'actors' | 'overlay' = false): string {{
  const letter = ([d, t]: [string, number]) => `<path class="l" style="--t:${{t}}s" d="${{d}}"/>`;
  const word = `<g class="snipe">${{LETTERS.slice(0, 5).map(letter).join('')}}</g><g class="fight">${{LETTERS.slice(5).map(letter).join('')}}</g>`;
  if (!intro) return `<svg class="sf-logo" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight"><g class="word">${{word}}</g></svg>`;
  // Drawn under the word, so the Ronin stands behind the letters.
  const actors = `<style>${{FLIP_CSS}}</style><defs><filter id="sf-shell" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.9 0"/><feGaussianBlur stdDeviation="1"/></filter>`
    + `<filter id="sf-phase" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.75  0 0 0 0 0.97  0 0 0 0 1  0 0 0 0.85 0"/><feGaussianBlur stdDeviation="2 0.6"/></filter></defs>`
    + `<line class="streak" x1="{r1(START_C)}" y1="{r1(CHEST)}" x2="{r1(LAND_C)}" y2="{r1(CHEST)}"/>`
    + `<line class="streak2" x1="{r1(END_X + CWU * 0.5)}" y1="{r1(CHEST)}" x2="{r1(EXIT_TO)}" y2="{r1(CHEST)}" pathLength="1"/>`
    + `{SHELL1}{SHELL2}{SMEAR}{FLIP}`;
  const fx = `<circle class="pwave" cx="{r1(START_C)}" cy="{r1(CHEST)}" r="30"/>`
    + `<circle class="pwave2" cx="{r1(END_X + CWU * 0.5)}" cy="{r1(CHEST)}" r="30"/>`
    + `{XHAIR}`
    + `<line class="sight" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(SX)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<line class="shot" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(SX)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<circle class="charge" cx="{r1(MUZ[0])}" cy="{r1(MUZ[1])}" r="9"/>`
    + `<circle class="muzzle" cx="{r1(MUZ[0])}" cy="{r1(MUZ[1])}" r="18"/>`
    + `<g class="sparks">${{SPARKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('')}}</g>`
    + `<circle class="burst" cx="{r1(SX)}" cy="{r1(CY)}" r="20"/>`
    + `<circle class="wave" cx="{r1(SX)}" cy="{r1(CY)}" r="30"/>`;
  const body = intro === 'actors' ? actors : intro === 'overlay' ? `<g class="word">${{word}}</g>${{fx}}` : `${{actors}}<g class="word">${{word}}</g>${{fx}}`;
  const cls = intro === true ? 'intro' : `intro ${{intro}}`;
  return `<svg class="sf-logo ${{cls}}" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight"><g class="cam">${{body}}</g></svg>`;
}}
"""
open(f'{REPO}/src/render/logo.ts', 'w').write(ts)

# Favicon / app icon: a white S on red.
(p, _), = wordmark('S', 36, 0, 0)[0]
sw = wordmark('S', 36, 0, 0)[1]
open(f'{REPO}/public/favicon.svg', 'w').write(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="{RED}"/>'
    f'<path fill="#fff" transform="translate({r1((64 - sw) / 2)} {r1((64 - 36) / 2)})" d="{p}"/></svg>\n')
print('viewBox', r1(VW), r1(VH), 'frame', FRAME, 'muzzle', MUZ, 'times', times)
