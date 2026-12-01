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

# Two kneeling snipers in a battle face-off: one bottom-left, one top-right, each rifle aimed at the centre.
# Local figure faces right; P is the rifle's pivot (near the shoulder), M the muzzle.
FIG = ('<circle cx="22" cy="15" r="10"/>'
       '<path d="M13 25H34L37 56L11 58Z"/>'
       '<path d="M17 56 13 80H-5M31 56 51 62V84" fill="none" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
       '<path d="M31 31 56 33" fill="none" stroke-width="7" stroke-linecap="round"/>'
       '<path d="M2 37 100 30" fill="none" stroke-width="5" stroke-linecap="round"/>'
       '<rect x="44" y="23" width="20" height="5" rx="2"/>'
       '<rect class="visor" x="24" y="11" width="10" height="4" rx="1"/>')
PX, PY, MX, MY = 24, 35, 100, 30


FS = 1.5  # figure scale


def sniper(px, py, mirror):
    dx, dy = CX - px, CY - py
    lvx, lvy = (-(MX - PX) if mirror else MX - PX), MY - PY
    th = math.atan2(dy, dx) - math.atan2(lvy, lvx)
    ln = math.hypot(lvx, lvy) * FS
    mx, my = px + math.cos(math.atan2(dy, dx)) * ln, py + math.sin(math.atan2(dy, dx)) * ln
    tf = f'translate({r1(px)} {r1(py)}) rotate({math.degrees(th):.2f}) scale({"-" if mirror else ""}{FS} {FS}) translate(-{PX} -{PY})'
    return tf, (mx, my)


TF_L, ML = sniper(BX + 44, BY + BH - 36, False)
TF_R, MR = sniper(BX + BW - 44, BY + 34, True)
# Collision sparks: short dashes that fly out from the centre along these rays.
random_state = 7
SPARKS = []
for k in range(16):
    a = (k / 16) * 2 * math.pi + (math.sin(k * 12.9898) * 0.25)
    r = 120 + (k * 37) % 90
    SPARKS.append(f'M{r1(CX)} {r1(CY)}L{r1(CX + math.cos(a) * r * 1.6)} {r1(CY + math.sin(a) * r * 0.8)}')

ts = f"""// Generated by tools/logo-gen.py (Target Lock direction). Rajdhani Bold outlined, so no font load is needed.
// logoSvg(true) adds the one-time intro: two snipers face off (bottom-left vs top-right), aim, fire at each other,
// the bullets collide in the middle (flash, shockwave, sparks, heavy shake) and SNIPEFIGHT bursts out of the impact.
// Every logo then keeps a live idle loop: reticle sway, a laser sweep, re-lock and a smaller shot. CSS: .sf-logo in style.css.

const BRACKETS: [string, string][] = {[list(p) for p in brk]};
const TICKS = {ticks};
// [path, x position 0..1 across the word, offset from the impact point to the letter's centre]
const LETTERS: [string, number, number][] = {[[d, round((b[0] - BX) / BW, 3), round((b[0] + b[2]) / 2 - CX, 1)] for d, b in letters]};
const RANGE: [number, number][] = {[[round(x, 1), w] for x, w in rng]};
const SPARKS = {SPARKS};
const FIG = '{FIG}';

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';

export function logoSvg(intro: boolean): string {{
  const brk = BRACKETS.map(([n, d]) => `<path class="b b-${{n}}" d="${{d}}"/>`).join('');
  const ticks = TICKS.map((d) => `<path class="t" d="${{d}}"/>`).join('');
  // --x staggers the idle shimmer along the word; --o is how far the letter flies out from the impact.
  const letters = LETTERS.map(([d, x, o]) => `<path class="l" style="--x:${{x}};--o:${{o}}px" d="${{d}}"/>`).join('');
  const range = RANGE.map(([x, rw]) => `<rect class="r" x="${{x}}" y="{r1(RANGE_Y)}" width="${{rw}}" height="6"/>`).join('');
  const duel = intro
    ? `<g transform="{TF_L}"><g class="sniper s-l">${{FIG}}</g></g><g transform="{TF_R}"><g class="sniper s-r">${{FIG}}</g></g>`
      + `<line class="sight s-l" x1="{r1(ML[0])}" y1="{r1(ML[1])}" x2="{r1(CX)}" y2="{r1(CY)}" pathLength="1"/>`
      + `<line class="sight s-r" x1="{r1(MR[0])}" y1="{r1(MR[1])}" x2="{r1(CX)}" y2="{r1(CY)}" pathLength="1"/>`
      + `<line class="shot" x1="{r1(ML[0])}" y1="{r1(ML[1])}" x2="{r1(CX)}" y2="{r1(CY)}" pathLength="1"/>`
      + `<line class="shot" x1="{r1(MR[0])}" y1="{r1(MR[1])}" x2="{r1(CX)}" y2="{r1(CY)}" pathLength="1"/>`
      + `<circle class="muzzle" cx="{r1(ML[0])}" cy="{r1(ML[1])}" r="14"/><circle class="muzzle" cx="{r1(MR[0])}" cy="{r1(MR[1])}" r="14"/>`
      + `<g class="sparks">${{SPARKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('')}}</g>`
      + `<circle class="burst" cx="{r1(CX)}" cy="{r1(CY)}" r="30"/>`
      + `<circle class="wave" cx="{r1(CX)}" cy="{r1(CY)}" r="30"/>`
    : '';
  return `<svg class="sf-logo${{intro ? ' intro' : ''}}" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight">`
    + `<g class="word">${{letters}}</g>${{range}}`
    + `<line class="laser" x1="{r1(BX)}" y1="{r1(CY)}" x2="{r1(BX+BW)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<g class="brk">${{brk}}${{ticks}}<circle class="dot" cx="{r1(CX)}" cy="{r1(CY)}" r="5"/></g>`
    + duel
    + `<circle class="ring" cx="{r1(CX)}" cy="{r1(CY)}" r="30"/>`
    + `<rect class="flash" x="{r1(BX)}" y="{r1(BY)}" width="{r1(BW)}" height="{r1(BH)}"/></svg>`;
}}
"""
open(f'{REPO}/src/render/logo.ts', 'w').write(ts)
print('viewBox', VW, VH, 'muzzles', ML, MR)
