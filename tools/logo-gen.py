"""Snipefight logo: the wordmark "snipefight" in lowercase Jersey 10 (SIL OFL, a chunky pixel face), white, with a red
   sniper reticle as the dot of the first i; plus its one-time intro. Outlines the glyphs so no font load is needed.
   Regenerates src/render/logo.ts and public/favicon.svg.
   Needs: pip install fonttools brotli, and tools/logo-frames.json (from tools/logo-frames.py).
   Usage: python3 tools/logo-gen.py   then re-render the intro video with tools/logo-video.cjs."""
import json, math, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen

REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FONT = TTFont(f'{REPO}/src/assets/fonts/jersey-10-latin-400-normal.woff2')
GS = FONT.getGlyphSet(); CMAP = FONT.getBestCmap()
S = 0.16                                 # viewBox units per font unit: one pixel of the face (75 units) = 12
RED = '#e8202a'
r1 = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')


def contours(ch):
    rec = DecomposingRecordingPen(GS); GS[CMAP[ord(ch)]].draw(rec)
    out, cur = [], []
    for op, args in rec.value:
        cur.append((op, args))
        if op in ('closePath', 'endPath'): out.append(cur); cur = []
    return out


def draw(cs, pen):
    for c in cs:
        for op, args in c: getattr(pen, op)(*args)


def glyph(ch, x, base, drop_dot=False):
    """(path, bounds, dot bounds) of a letter at x on the baseline. drop_dot: an i without its dot."""
    t = (S, 0, 0, -S, x, base)
    cs = contours(ch); dot = None
    if drop_dot:
        def top(c):
            bp = BoundsPen(GS); draw([c], bp); return bp.bounds[1]
        d = max(cs, key=top); cs = [c for c in cs if c is not d]
        bp = BoundsPen(GS); draw([d], TransformPen(bp, t)); dot = bp.bounds
    pen = SVGPathPen(GS, ntos=r1); draw(cs, TransformPen(pen, t))
    bp = BoundsPen(GS); draw(cs, TransformPen(bp, t))
    return pen.getCommands(), bp.bounds, dot


# ---------------------------------------------------------------- wordmark geometry (viewBox units)
TEXT, PAD = 'snipefight', 8
XH = FONT['OS/2'].sxHeight * S            # 96
ASC = 750 * S                             # f h t: 120
DESC = 150 * S                            # p g: 24
RET_R = 28                                # the reticle's radius
RET_SW = RET_R * 0.24                     # its stroke
RET_OUT = RET_R + RET_SW * 0.9            # its ticks poke out to here
# The dot of the first i is the reticle: centred over the dot it replaces, lifted clear of the stem.
_, _, dot0 = glyph('i', 0, 0, True)
_, ib, _ = glyph('i', 0, 0, True)
RET_LIFT = -ib[1] + RET_OUT + 6           # baseline to reticle centre
base = PAD + max(ASC, RET_LIFT + RET_OUT)
letters, dots, x = [], {}, PAD
for k, ch in enumerate(TEXT):
    d, b, dt = glyph(ch, x, base, drop_dot=(k == 2))
    letters.append((d, b))
    if dt: dots[k] = dt
    x += GS[CMAP[ord(ch)]].width * S
# "alpha" (yusef 2026-12-04: the game is officially Snipefight alpha): a small red tag under the right end of the word,
# right-aligned to the t, in the same face. Sits below "ht", clear of the g's descender.
ALPHA_S = S * 0.3
_ax, _ad = 0, []
for ch in 'alpha':
    _ad.append((ch, _ax)); _ax += GS[CMAP[ord(ch)]].width * ALPHA_S
ALPHA_TOP = base + 7                       # just under the baseline
ALPHA_BASE = ALPHA_TOP + 750 * ALPHA_S     # its ascenders (l, h) start at ALPHA_TOP
def _alpha_path():
    x0 = letters[-1][1][2] - _ax           # right edge on the t's right edge
    out = []
    for ch, ox in _ad:
        pen = SVGPathPen(GS, ntos=r1); GS[CMAP[ord(ch)]].draw(TransformPen(pen, (ALPHA_S, 0, 0, -ALPHA_S, x0 + ox, ALPHA_BASE)))
        out.append(pen.getCommands())
    return ''.join(out)
ALPHA_D = _alpha_path()
VW, VH = x + PAD, max(base + DESC, ALPHA_BASE + 150 * ALPHA_S) + PAD
RX = (dots[2][0] + dots[2][2]) / 2       # the reticle's centre
RY = base - RET_LIFT


def reticle_path(cx, cy, r=RET_R):
    """The reticle as one filled path (nonzero, every piece wound the same way): ring, four ticks, centre dot."""
    sw = r * 0.24; ro, ri = r, r - sw
    circ = lambda R, sweep: (f'M{r1(cx + R)} {r1(cy)}A{r1(R)} {r1(R)} 0 1 {sweep} {r1(cx - R)} {r1(cy)}'
                             f'A{r1(R)} {r1(R)} 0 1 {sweep} {r1(cx + R)} {r1(cy)}Z')
    d = circ(ro, 1) + circ(ri, 0)
    tw, a, b = sw * 0.9, r + sw * 0.9, r - sw * 0.6 - r * 0.62   # tick width, outer and inner reach
    rect = lambda x0, y0, x1, y1: f'M{r1(x0)} {r1(y0)}H{r1(x1)}V{r1(y1)}H{r1(x0)}Z'
    d += rect(cx + b, cy - tw / 2, cx + a, cy + tw / 2) + rect(cx - a, cy - tw / 2, cx - b, cy + tw / 2)
    d += rect(cx - tw / 2, cy - a, cx + tw / 2, cy - b) + rect(cx - tw / 2, cy + b, cx + tw / 2, cy + a)
    d += circ(sw * 0.55, 1)
    return d


L0 = letters[0][1][0]                  # left edge of the s
TX = letters[9][1][2]                  # right edge of the t
BX = L0 - 30                           # where the intro's layout is measured from
# The shot hits the first i's dot directly: the scope reticle locks on there (bigger), and at the hit it shrinks into
# the dot (yusef 2026-12-03).
SX, CY = RX, RY
RET_K = 1.9                            # the reticle's size while it locks on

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

# The reticle: placed at the dot (attribute transform), scaled by CSS in the intro (.ret-mv), spun by CSS (.ret-spin). Drawn in currentColor so the intro can flash it white.
RET_D = reticle_path(0, 0)
RETICLE = (f'<g class="ret" transform="translate({r1(RX)} {r1(RY)})"><g class="ret-mv" '
           f'style="--rk:{RET_K}"><g class="ret-spin"><path d="{RET_D}"/></g></g></g>')

SPARKS = []
for k in range(18):
    a = (k / 18) * 2 * math.pi + (math.sin(k * 12.9898) * 0.25)
    r = 110 + (k * 37) % 100
    SPARKS.append(f'M{r1(SX)} {r1(CY)}L{r1(SX + math.cos(a) * r * 1.6)} {r1(CY + math.sin(a) * r * 0.9)}')

LT = [[d, t] for (d, _), t in zip(letters, times)]
ts = f"""// Generated by tools/logo-gen.py. The wordmark "snipefight" in Jersey 10 (SIL OFL, a chunky pixel face), outlined so no
// font load is needed (fill: currentColor), with a red sniper reticle as the first i's dot. CSS: .sf-logo in style.css.
// logoSvg(true) adds the one-time intro, in two beats, with a flipbook of the real Ronin (public/logo/ronin-sheet.webp,
// filmed from the game by tools/logo-frames.py): it Phase-blinks across past the word (white shell, streak,
// shockwave, skate stop) and SNIPE flashes in; it turns round into the Rail Gun kneel; the kneel shot goes back left,
// FIGHT is left in the bullet's wake and it hits the first i's dot (blast, shockwave, sparks, camera punch-in and heavy shake);
// then it Phase-dashes back out to the left, the way it came. The scope reticle locks onto the first i's dot, and at the
// hit it shrinks into being that dot, where it keeps slowly turning. The menu plays the actors as a pre-rendered video
// (tools/logo-video.cjs) with the word and effects drawn live over it (logoIntro.ts).

// [path, seconds into the intro when it appears]
const LETTERS: [string, number][] = {json.dumps(LT)};
// The reticle that is the first i's dot: [centre x, centre y], and its outline at that spot (for canvases).
export const LOGO_RETICLE = {json.dumps([round(RX, 1), round(RY, 1)])};
const RETICLE = {json.dumps(RETICLE)};
// "alpha", the small red tag under the right end of the word (the game is officially Snipefight alpha).
const ALPHA = {json.dumps(f'<path class="alpha" d="{ALPHA_D}"/>')};
const RETICLE_AT_DOT = {json.dumps(reticle_path(RX, RY))};
const SPARKS = {json.dumps(SPARKS)};
// The flipbook's stepped keyframes (generated from the film's timing).
const FLIP_CSS = {json.dumps(FLIP_CSS)};

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';
/** The intro video's frame in viewBox units [x0, y0, x1, y1]: tools/logo-video.cjs renders it, logoIntro.ts places it. */
export const INTRO_FRAME = {FRAME};
/** The wordmark's outlines (SVG path data, in LOGO_VIEWBOX units) for drawing it on a canvas: the ten letters, then the reticle. */
export const LOGO_PATHS = (): string[] => [...LETTERS.map(([d]) => d), RETICLE_AT_DOT];

/**
 * The wordmark. `intro` adds the one-time intro: true = all of it, live (reference only: tools/logo-video.cjs films
 * from it); 'actors' = only what is under the word (the Ronin flipbook, shells, streaks), which the video holds;
 * 'overlay' = only the word and the effects over it, which the menu draws live (crisp at any size) on top of the video,
 * seeked to the video's clock (logoIntro.ts). Everything sits in one <g class="cam"> so the camera moves both alike.
 */
export function logoSvg(intro: boolean | 'actors' | 'overlay' = false): string {{
  const letter = ([d, t]: [string, number]) => `<path class="l" style="--t:${{t}}s" d="${{d}}"/>`;
  const word = `<g class="snipe">${{LETTERS.slice(0, 5).map(letter).join('')}}</g><g class="fight">${{LETTERS.slice(5).map(letter).join('')}}</g>`;
  if (!intro) return `<svg class="sf-logo" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight alpha"><g class="word">${{word}}</g>${{RETICLE}}${{ALPHA}}</svg>`;
  // Drawn under the word, so the Ronin stands behind the letters.
  const actors = `<style>${{FLIP_CSS}}</style><defs><filter id="sf-shell" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.9 0"/><feGaussianBlur stdDeviation="1"/></filter>`
    + `<filter id="sf-phase" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.75  0 0 0 0 0.97  0 0 0 0 1  0 0 0 0.85 0"/><feGaussianBlur stdDeviation="2 0.6"/></filter></defs>`
    + `<line class="streak" x1="{r1(START_C)}" y1="{r1(CHEST)}" x2="{r1(LAND_C)}" y2="{r1(CHEST)}"/>`
    + `<line class="streak2" x1="{r1(END_X + CWU * 0.5)}" y1="{r1(CHEST)}" x2="{r1(EXIT_TO)}" y2="{r1(CHEST)}" pathLength="1"/>`
    + `{SHELL1}{SHELL2}{SMEAR}{FLIP}`;
  const fx = `<circle class="pwave" cx="{r1(START_C)}" cy="{r1(CHEST)}" r="30"/>`
    + `<circle class="pwave2" cx="{r1(END_X + CWU * 0.5)}" cy="{r1(CHEST)}" r="30"/>`
    + `<line class="sight" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(SX)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<line class="shot" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(SX)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<circle class="charge" cx="{r1(MUZ[0])}" cy="{r1(MUZ[1])}" r="9"/>`
    + `<circle class="muzzle" cx="{r1(MUZ[0])}" cy="{r1(MUZ[1])}" r="18"/>`
    + `<g class="sparks">${{SPARKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('')}}</g>`
    + `<circle class="burst" cx="{r1(SX)}" cy="{r1(CY)}" r="20"/>`
    + `<circle class="wave" cx="{r1(SX)}" cy="{r1(CY)}" r="30"/>`;
  const body = intro === 'actors' ? actors : intro === 'overlay' ? `<g class="word">${{word}}</g>${{fx}}${{RETICLE}}${{ALPHA}}` : `${{actors}}<g class="word">${{word}}</g>${{fx}}${{RETICLE}}${{ALPHA}}`;
  const cls = intro === true ? 'intro' : `intro ${{intro}}`;
  return `<svg class="sf-logo ${{cls}}" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight alpha"><g class="cam">${{body}}</g></svg>`;
}}
"""
open(f'{REPO}/src/render/logo.ts', 'w').write(ts)

# Favicon / app icon: the white reticle on red.
open(f'{REPO}/public/favicon.svg', 'w').write(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="{RED}"/>'
    f'<path fill="#fff" d="{reticle_path(32, 32, 19)}"/></svg>\n')
print('viewBox', r1(VW), r1(VH), 'frame', FRAME, 'muzzle', MUZ, 'reticle', (RX, RY), 'target', (SX, CY), 'times', times)
