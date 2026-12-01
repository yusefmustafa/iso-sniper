"""Snipefight logo (Target Lock). Writes static SVGs + favicon to OUT and regenerates src/render/logo.ts.
   Needs: pip install fonttools brotli. Usage: python3 tools/logo-gen.py [out-dir]"""
import math, os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FONT = TTFont(f'{REPO}/src/assets/fonts/rajdhani-latin-700-normal.woff2')
GS = FONT.getGlyphSet(); CMAP = FONT.getBestCmap(); CAP = 643
OUT = sys.argv[1] if len(sys.argv) > 1 else 'logo-out'; os.makedirs(OUT, exist_ok=True)

BG = '#0e1015'; INK = '#f4f6fa'; DARK = '#12151c'; RED = '#ff3b3b'
SKEW = 10
K = math.tan(math.radians(SKEW))
r1 = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')


def glyph(ch, cap_px, x, base):
    s = cap_px / CAP
    pen = SVGPathPen(GS, ntos=r1)
    GS[CMAP[ord(ch)]].draw(TransformPen(pen, (s, 0, s * K, -s, x, base)))
    bp = BoundsPen(GS); GS[CMAP[ord(ch)]].draw(TransformPen(bp, (s, 0, s * K, -s, x, base)))
    return pen.getCommands(), FONT['hmtx'][CMAP[ord(ch)]][0] * s, bp.bounds


def word(text, cap_px, x0, base, tracking):
    out, x = [], x0
    for ch in text:
        d, adv, b = glyph(ch, cap_px, x, base)
        out.append((d, b)); x += adv + tracking * cap_px
    return out


def bracket_paths(x, y, w, h, arm):
    ps = []
    for (px, py, sx, sy, n) in [(x, y, 1, 1, 'tl'), (x + w, y, -1, 1, 'tr'), (x, y + h, 1, -1, 'bl'), (x + w, y + h, -1, -1, 'br')]:
        ps.append((n, f'M{r1(px + sx*arm)} {r1(py)}H{r1(px)}V{r1(py + sy*arm)}'))
    return ps


# ---------------------------------------------------------------- wordmark geometry (viewBox units)
CAPW = 100
TR = 0.07
PADX, PADY = 30, 26
STROKE = 7
ARM = 28
letters0 = word('SNIPEFIGHT', CAPW, 0, 0, TR)
minx = min(b[0] for _, b in letters0); maxx = max(b[2] for _, b in letters0)
M = STROKE  # margin so strokes aren't clipped
BX, BY = M, M
BW = (maxx - minx) + 2 * PADX
BH = CAPW + 2 * PADY
x0 = BX + PADX - minx
base = BY + PADY + CAPW
letters = word('SNIPEFIGHT', CAPW, x0, base, TR)
VW = BW + 2 * M
RANGE_Y = BY + BH + 12
VH = RANGE_Y + 6 + 2
mid = BY + BH / 2
TICK = 14  # mid-side reticle ticks
brk = bracket_paths(BX, BY, BW, BH, ARM)
ticks = [f'M{r1(BX)} {r1(mid)}h{TICK}', f'M{r1(BX+BW)} {r1(mid)}h-{TICK}']
rng = [(BX + BW - 62, 52), (BX + BW - 92, 22)]  # bottom-right "range" dashes (x, width)


def wordmark_svg(ink, bg=None, title=True):
    b = f'<rect width="{r1(VW)}" height="{r1(VH)}" fill="{bg}"/>' if bg else ''
    s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {r1(VW)} {r1(VH)}">{b}'
    s += f'<g fill="none" stroke="{RED}" stroke-width="{STROKE}">' + ''.join(f'<path d="{d}"/>' for _, d in brk)
    s += ''.join(f'<path d="{d}" stroke-width="4"/>' for d in ticks) + '</g>'
    s += f'<g fill="{ink}">' + ''.join(f'<path d="{d}"/>' for d, _ in letters) + '</g>'
    s += ''.join(f'<rect x="{r1(x)}" y="{r1(RANGE_Y)}" width="{w}" height="6" fill="{RED}" opacity="0.65"/>' for x, w in rng)
    return s + '</svg>\n'


open(f'{OUT}/target-lock-wordmark.svg', 'w').write(wordmark_svg(INK))
open(f'{OUT}/target-lock-wordmark-light.svg', 'w').write(wordmark_svg(DARK))
open(f'{OUT}/target-lock-wordmark-on-dark.svg', 'w').write(wordmark_svg(INK, BG))


# ---------------------------------------------------------------- icon (SF) and favicon (S)
def icon_svg(text, S, cap, inset, arm, stroke, tick, rx, tick_w):
    lt = word(text, cap, 0, 0, 0.03)
    mnx = min(b[0] for _, b in lt); mxx = max(b[2] for _, b in lt)
    xo = (S - (mxx - mnx)) / 2 - mnx
    bs = (S + cap) / 2
    lt = word(text, cap, xo, bs, 0.03)
    s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {S} {S}"><rect width="{S}" height="{S}" rx="{rx}" fill="{BG}"/>'
    s += f'<g fill="none" stroke="{RED}" stroke-width="{stroke}">' + ''.join(
        f'<path d="{d}"/>' for _, d in bracket_paths(inset, inset, S - 2 * inset, S - 2 * inset, arm))
    if tick:
        s += f'<path d="M{inset} {S/2}h{tick}M{S-inset} {S/2}h-{tick}" stroke-width="{tick_w}"/>'
    s += '</g>' + f'<g fill="{INK}">' + ''.join(f'<path d="{d}"/>' for d, _ in lt) + '</g></svg>\n'
    return s


ICON = icon_svg('SF', 512, 200, 76, 92, 28, 0, 104, 16)
open(f'{OUT}/target-lock-icon.svg', 'w').write(ICON)
# maskable/touch icon: full-bleed square (OS rounds corners itself), more inset safe zone
open(f'{OUT}/target-lock-icon-square.svg', 'w').write(icon_svg('SF', 512, 170, 104, 80, 24, 0, 0, 14))
FAV = icon_svg('S', 64, 40, 7, 16, 6, 0, 12, 0)
open(f'{OUT}/favicon.svg', 'w').write(FAV)

# ---------------------------------------------------------------- game module: animated inline SVG
CX, CY = BX + BW / 2, mid
L = len(letters)
# Intro, two beats, with a flipbook of the real Ronin (tools/logo-frames.py: the sim + Character filmed at 60 fps).
# Beat 1: it Phase-blinks left to right (white shell left behind, streak, shockwave) clean past the word, skate-stops,
# and SNIPE flashes in along the streak. It turns round and drops into the Rail Gun kneel; the scope glints.
# Beat 2: the kneel shot, fired back left: FIGHT is left in the bullet's wake and the shot hits SNIPE. Then it
# Phase-dashes out to the right.
import json
FR = json.load(open(f'{REPO}/tools/logo-frames.json'))
CW, CH = FR['cell']; COLS = FR['cols']; SW, SH = FR['sheet']
RON_H = 145                                    # standing height in viewBox units
U = RON_H / (293 * FR['scale'])                # viewBox units per sheet px
UPM = FR['px_per_m'] * FR['scale'] * U         # viewBox units per metre of sim movement
CWU, CHU = CW * U, CH * U
JX = (letters[4][1][2] + letters[5][1][0]) / 2  # the E|F seam
SX = (letters[0][1][0] + letters[4][1][2]) / 2  # SNIPE's centre: the crosshair, and where the shot hits
TX = letters[9][1][2]                          # right edge of the T
FEET_U = base + 16                             # a little in front of the baseline so the shot runs through FIGHT
CELL_Y = FEET_U - FR['ground'] * U
MUZ = (TX + 6, CELL_Y + FR['muzzle'][1] * U)
# Cell left edge for a frame at sim x: after the blink, anchored so the kneel muzzle sits just past the T.
POST0 = MUZ[0] - FR['muzzle'][0] * U - (FR['kneel_x'] - FR['land_x']) * UPM
PRE0 = BX - 250                                # before the blink: left of the S
def cell_x(t, x):
    return PRE0 + (x - FR['pre_x']) * UPM if t < 0.18 else POST0 + (x - FR['land_x']) * UPM
T_PRE, T_BLINK, T_SHOT, TRAVEL, T_EXIT = 0.10, 0.18, 0.85, 0.08, 1.12
T_HIT = T_SHOT + TRAVEL
DUR = 1.8                                      # the camera keyframes and the flipbook share this length
CHEST = CELL_Y + CH * U * 0.42
START_C = cell_x(0, FR['pre_x']) + CWU * 0.5
LAND_C = cell_x(T_BLINK, FR['land_x']) + CWU * 0.5
LAST = FR['seq'][-1]
END_X = cell_x(T_EXIT, LAST[2])
EXIT_TO = BX + BW + 420

lt = []
for k, (d, b) in enumerate(letters):
    if k < 5:
        t = T_BLINK + 0.03 * (b[0] - BX) / (LAND_C - BX)
    else:
        t = T_SHOT + TRAVEL * max(0.0, (MUZ[0] - b[2]) / (MUZ[0] - SX))
    lt.append([d, round((b[0] - BX) / BW, 3), round(t, 3)])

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
PRE_IDX = FR['pre_cell']                       # last sprint frame: the shell left at the blink
SHELL1 = cell_svg('shell', cell_x(0, FR['pre_x']), cell_img(PRE_IDX))
SHELL2 = cell_svg('shell2', END_X, cell_img(LAST[0]))
SMEAR = cell_svg('smear', END_X, cell_img(LAST[0]))  # the exit dash's motion smear, stretched off to the right
FLIP = (f'<g class="ronin">' + cell_svg('', 0, f'<image class="sheet" href="logo/ronin-sheet.webp" width="{SW}" height="{SH}"/>') + '</g>')

# The scope crosshair on SNIPE while the kneel shot lines up.
XR = 40
XHAIR = (f'<g class="xhair"><circle cx="{r1(SX)}" cy="{r1(CY)}" r="{XR}"/><circle cx="{r1(SX)}" cy="{r1(CY)}" r="{XR * 0.55}" class="xi"/>'
    + ''.join(f'<path d="M{r1(SX + dx * XR * 0.3)} {r1(CY + dy * XR * 0.3)}L{r1(SX + dx * XR * 1.35)} {r1(CY + dy * XR * 1.35)}"/>' for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)])
    + f'<circle cx="{r1(SX)}" cy="{r1(CY)}" r="3.5" class="xd"/></g>')

SPARKS = []
for k in range(18):
    a = (k / 18) * 2 * math.pi + (math.sin(k * 12.9898) * 0.25)
    r = 110 + (k * 37) % 100
    SPARKS.append(f'M{r1(SX)} {r1(CY)}L{r1(SX + math.cos(a) * r * 1.6)} {r1(CY + math.sin(a) * r * 0.9)}')

ts = f"""// Generated by tools/logo-gen.py (Target Lock direction). Rajdhani Bold outlined, so no font load is needed.
// logoSvg(true) adds the one-time intro, in two beats, with a flipbook of the real Ronin (public/logo/ronin-sheet.webp,
// filmed from the game by tools/logo-frames.py): it Phase-blinks across past the word (white shell, streak,
// shockwave, skate stop) and SNIPE flashes in; it turns round into the Rail Gun kneel; the kneel shot goes back left,
// FIGHT is left in the bullet's wake and it hits SNIPE (blast, shockwave, sparks, camera punch-in and heavy shake);
// then it Phase-dashes out to the right.
// Every logo then keeps a live idle loop: reticle sway, a laser sweep, re-lock and a smaller shot. CSS: .sf-logo in style.css.

const BRACKETS: [string, string][] = {[list(p) for p in brk]};
const TICKS = {ticks};
// [path, x position 0..1 across the word (idle shimmer), seconds into the intro when it appears]
const LETTERS: [string, number, number][] = {lt};
const RANGE: [number, number][] = {[[round(x, 1), w] for x, w in rng]};
const SPARKS = {SPARKS};
// The flipbook's stepped keyframes (generated from the film's timing).
const FLIP_CSS = {json.dumps(FLIP_CSS)};

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';

export function logoSvg(intro: boolean): string {{
  const brk = BRACKETS.map(([n, d]) => `<path class="b b-${{n}}" d="${{d}}"/>`).join('');
  const ticks = TICKS.map((d) => `<path class="t" d="${{d}}"/>`).join('');
  const letter = ([d, x, t]: [string, number, number]) => `<path class="l" style="--x:${{x}};--t:${{t}}s" d="${{d}}"/>`;
  const word = `<g class="snipe">${{LETTERS.slice(0, 5).map(letter).join('')}}</g><g class="fight">${{LETTERS.slice(5).map(letter).join('')}}</g>`;
  const range = RANGE.map(([x, rw]) => `<rect class="r" x="${{x}}" y="{r1(RANGE_Y)}" width="${{rw}}" height="6"/>`).join('');
  // Drawn under the word, so the Ronin stands behind the letters.
  const actors = intro
    ? `<style>${{FLIP_CSS}}</style><defs><filter id="sf-shell" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.9 0"/><feGaussianBlur stdDeviation="1"/></filter>`
      + `<filter id="sf-phase" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.75  0 0 0 0 0.97  0 0 0 0 1  0 0 0 0.85 0"/><feGaussianBlur stdDeviation="2 0.6"/></filter></defs>`
      + `<line class="streak" x1="{r1(START_C)}" y1="{r1(CHEST)}" x2="{r1(LAND_C)}" y2="{r1(CHEST)}"/>`
      + `<line class="streak2" x1="{r1(END_X + CWU * 0.5)}" y1="{r1(CHEST)}" x2="{r1(EXIT_TO)}" y2="{r1(CHEST)}" pathLength="1"/>`
      + `{SHELL1}{SHELL2}{SMEAR}{FLIP}`
    : '';
  const fx = intro
    ? `<circle class="pwave" cx="{r1(START_C)}" cy="{r1(CHEST)}" r="30"/>`
      + `<circle class="pwave2" cx="{r1(END_X + CWU * 0.5)}" cy="{r1(CHEST)}" r="30"/>`
      + `{XHAIR}`
      + `<line class="sight" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(SX)}" y2="{r1(CY)}" pathLength="1"/>`
      + `<line class="shot" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(SX)}" y2="{r1(CY)}" pathLength="1"/>`
      + `<circle class="muzzle" cx="{r1(MUZ[0])}" cy="{r1(MUZ[1])}" r="18"/>`
      + `<g class="sparks">${{SPARKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('')}}</g>`
      + `<circle class="burst" cx="{r1(SX)}" cy="{r1(CY)}" r="20"/>`
      + `<circle class="wave" cx="{r1(SX)}" cy="{r1(CY)}" r="30"/>`
    : '';
  return `<svg class="sf-logo${{intro ? ' intro' : ''}}" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight">`
    + actors + `<g class="word">${{word}}</g>${{range}}`
    + `<line class="laser" x1="{r1(BX)}" y1="{r1(CY)}" x2="{r1(BX+BW)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<g class="brk">${{brk}}${{ticks}}<circle class="dot" cx="{r1(CX)}" cy="{r1(CY)}" r="5"/></g>`
    + fx
    + `<circle class="ring" cx="{r1(CX)}" cy="{r1(CY)}" r="30"/>`
    + `<rect class="flash" x="{r1(BX)}" y="{r1(BY)}" width="{r1(BW)}" height="{r1(BH)}"/></svg>`;
}}
"""
open(f'{REPO}/src/render/logo.ts', 'w').write(ts)
print('muzzle', MUZ, 'land', LAND_C, 'end', END_X, 'post0', POST0, 'cell', CWU, CHU, 'times', [l[2] for l in lt])
