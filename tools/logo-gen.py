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
# Intro, two beats. Beat 1: the Ronin Phase-blinks left to right like the game's Phase (instant blink, white shell
# left behind, streak, shockwave, skid) clean past the word, and SNIPE flashes in along the streak. A held beat while
# it turns and the red sight comes up. Beat 2: a stylish shot back LEFT into SNIPE; FIGHT is left behind in the
# bullet's wake, the shot hits SNIPE (blast, shake), then the Ronin blinks away.
# Sprites: public/logo/phase-run.webp / phase-aim.webp (aiming right, mirrored here), rendered with src/dev/duelsprite.ts.
FEET = base + 10
RUN_H = 132; RUN_W = RUN_H * 332 / 280
AIM_H = 122; AIM_W = AIM_H * 244 / 280
AIM_MX, AIM_MY = 0.9978, 0.2446               # muzzle as a fraction of the (right-facing) aim sprite
JX = (letters[4][1][2] + letters[5][1][0]) / 2  # the E|F seam: where the shot hits SNIPE
TX = letters[9][1][2]                          # right edge of the T
MUZ_X = TX + 4                                 # muzzle just past the T
AIM_X = MUZ_X - (1 - AIM_MX) * AIM_W           # mirrored: the muzzle is at the sprite's left edge
AIM_Y = FEET + 16 - AIM_H  # stands a little in front of the baseline so the shot runs through FIGHT
MUZ = (MUZ_X, AIM_Y + AIM_MY * AIM_H)
MIRROR = f'matrix(-1 0 0 1 {r1(2 * AIM_X + AIM_W)} 0)'
RUN_Y = FEET - RUN_H
END_C = AIM_X + AIM_W / 2                      # where the skid stops (centre)
SKID = 46
LAND_C = END_C - SKID                          # where the blink lands
START_C = BX - 40                              # where it starts, left of the S
T_BLINK, T_SHOT, TRAVEL = 0.18, 0.72, 0.08     # the bullet reaches SNIPE at T_SHOT + TRAVEL

lt = []
for k, (d, b) in enumerate(letters):
    if k < 5:
        t = T_BLINK + 0.03 * (b[0] - BX) / (LAND_C - BX)
    else:
        t = T_SHOT + TRAVEL * max(0.0, (MUZ_X - b[2]) / (MUZ_X - JX))
    lt.append([d, round((b[0] - BX) / BW, 3), round(t, 3)])
SPARKS = []
for k in range(18):
    a = (k / 18) * 2 * math.pi + (math.sin(k * 12.9898) * 0.25)
    r = 110 + (k * 37) % 100
    SPARKS.append(f'M{r1(JX)} {r1(CY)}L{r1(JX + math.cos(a) * r * 1.6)} {r1(CY + math.sin(a) * r * 0.9)}')

ts = f"""// Generated by tools/logo-gen.py (Target Lock direction). Rajdhani Bold outlined, so no font load is needed.
// logoSvg(true) adds the one-time intro, in two beats: the Ronin Phase-blinks across past the word (white shell,
// streak, shockwave, skid) and SNIPE flashes in; a held beat as it turns and the red sight comes up; then the snipe,
// fired back left: FIGHT is left in the bullet's wake, it hits SNIPE (blast, shockwave, sparks, camera punch-in and
// heavy shake), and the Ronin blinks away.
// Every logo then keeps a live idle loop: reticle sway, a laser sweep, re-lock and a smaller shot. CSS: .sf-logo in style.css.

const BRACKETS: [string, string][] = {[list(p) for p in brk]};
const TICKS = {ticks};
// [path, x position 0..1 across the word (idle shimmer), seconds into the intro when it appears]
const LETTERS: [string, number, number][] = {lt};
const RANGE: [number, number][] = {[[round(x, 1), w] for x, w in rng]};
const SPARKS = {SPARKS};

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';

export function logoSvg(intro: boolean): string {{
  const brk = BRACKETS.map(([n, d]) => `<path class="b b-${{n}}" d="${{d}}"/>`).join('');
  const ticks = TICKS.map((d) => `<path class="t" d="${{d}}"/>`).join('');
  const letter = ([d, x, t]: [string, number, number]) => `<path class="l" style="--x:${{x}};--t:${{t}}s" d="${{d}}"/>`;
  const word = `<g class="snipe">${{LETTERS.slice(0, 5).map(letter).join('')}}</g><g class="fight">${{LETTERS.slice(5).map(letter).join('')}}</g>`;
  const range = RANGE.map(([x, rw]) => `<rect class="r" x="${{x}}" y="{r1(RANGE_Y)}" width="${{rw}}" height="6"/>`).join('');
  const run = (cls: string, c: number) => `<image class="${{cls}}" href="logo/phase-run.webp" x="${{(c - {r1(RUN_W / 2)}).toFixed(1)}}" y="{r1(RUN_Y)}" width="{r1(RUN_W)}" height="{RUN_H}"/>`;
  // Drawn under the word, so the Ronin stands behind the letters.
  const actors = intro
    ? `<defs><filter id="sf-shell" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.9 0"/><feGaussianBlur stdDeviation="1"/></filter>`
      + `<filter id="sf-phase" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.24  0 0 0 0 0.88  0 0 0 0 1  0 0 0 0.8 0"/><feGaussianBlur stdDeviation="2"/></filter></defs>`
      + `<line class="streak" x1="{r1(START_C)}" y1="{r1(RUN_Y + RUN_H * 0.45)}" x2="{r1(LAND_C)}" y2="{r1(RUN_Y + RUN_H * 0.45)}"/>`
      + run('shell', {r1(START_C)}) + run('pre', {r1(START_C)}) + run('slider', {r1(LAND_C)})
      + `<g transform="{MIRROR}"><image class="shooter" href="logo/phase-aim.webp" x="{r1(AIM_X)}" y="{r1(AIM_Y)}" width="{r1(AIM_W)}" height="{AIM_H}"/>`
      + `<image class="shell2" href="logo/phase-aim.webp" x="{r1(AIM_X)}" y="{r1(AIM_Y)}" width="{r1(AIM_W)}" height="{AIM_H}"/></g>`
    : '';
  const fx = intro
    ? `<circle class="pwave" cx="{r1(START_C)}" cy="{r1(RUN_Y + RUN_H * 0.45)}" r="30"/>`
      + `<line class="sight" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(JX)}" y2="{r1(MUZ[1])}" pathLength="1"/>`
      + `<line class="shot" x1="{r1(MUZ[0])}" y1="{r1(MUZ[1])}" x2="{r1(JX)}" y2="{r1(MUZ[1])}" pathLength="1"/>`
      + `<circle class="muzzle" cx="{r1(MUZ[0])}" cy="{r1(MUZ[1])}" r="18"/>`
      + `<g class="sparks">${{SPARKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('')}}</g>`
      + `<circle class="burst" cx="{r1(JX)}" cy="{r1(CY)}" r="20"/>`
      + `<circle class="wave" cx="{r1(JX)}" cy="{r1(CY)}" r="30"/>`
      + `<circle class="pwave2" cx="{r1(END_C)}" cy="{r1(AIM_Y + AIM_H * 0.5)}" r="30"/>`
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
print('viewBox', VW, VH, 'start', START_C, 'land', LAND_C, 'end', END_C, 'muzzle', MUZ, 'times', [l[2] for l in lt])
