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
import random
random.seed(7)
CX, CY = BX + BW / 2, mid
# Glass-crack rays from the impact point: jagged, of uneven length, plus a few short cross-links.
cracks = []
for k in range(9):
    a = (k / 9) * 2 * math.pi + random.uniform(-0.25, 0.25)
    ln = random.uniform(45, 120) * (1.6 if abs(math.cos(a)) > 0.8 else 1)
    pts, r = [(CX, CY)], 0
    while r < ln:
        r += random.uniform(14, 28)
        aa = a + random.uniform(-0.22, 0.22)
        pts.append((CX + math.cos(aa) * r * 1.35, CY + math.sin(aa) * r * 0.75))
    cracks.append('M' + ' L'.join(f'{r1(x)} {r1(y)}' for x, y in pts))
for k in range(5):
    a = random.uniform(0, 2 * math.pi); r = random.uniform(22, 40)
    x1, y1 = CX + math.cos(a) * r * 1.35, CY + math.sin(a) * r * 0.75
    x2, y2 = CX + math.cos(a + 0.6) * r * 1.35, CY + math.sin(a + 0.6) * r * 0.75
    cracks.append(f'M{r1(x1)} {r1(y1)} L{r1((x1+x2)/2 + random.uniform(-4,4))} {r1((y1+y2)/2 + random.uniform(-4,4))} L{r1(x2)} {r1(y2)}')

L = len(letters)
ts = f"""// Generated by tools/logo-gen.py (Target Lock direction). Rajdhani Bold outlined, so no font load is needed.
// logoSvg(true) adds the one-time sniper-shot intro: the reticle hunts in, a held breath while the aim laser settles on
// the target, then the shot (tracer, impact flash, shockwave, glass crack, screen kick) slams the word in.
// Every logo then keeps a live idle loop: reticle sway, a laser sweep, re-lock and a smaller shot. CSS: .sf-logo in style.css.

const BRACKETS: [string, string][] = {[list(p) for p in brk]};
const TICKS = {ticks};
const LETTERS: [string, number][] = {[[d, round(b[0], 1)] for d, b in letters]};
const RANGE: [number, number][] = {[[round(x, 1), w] for x, w in rng]};
const CRACKS = {cracks};

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';

/** intro: the small in-place lock-on intro. cine: extras for the full-screen reveal (render/logoIntro.ts), a shine clipped to the letters. */
export function logoSvg(intro: boolean, cine = false): string {{
  const w = {r1(VW)};
  const brk = BRACKETS.map(([n, d]) => `<path class="b b-${{n}}" d="${{d}}"/>`).join('');
  const ticks = TICKS.map((d) => `<path class="t" d="${{d}}"/>`).join('');
  // --x (0..1 across the word) staggers the idle laser shimmer so it follows the sweep.
  const letters = LETTERS.map(([d, x]) => `<path class="l" style="--x:${{(x / w).toFixed(3)}}" d="${{d}}"/>`).join('');
  const range = RANGE.map(([x, rw]) => `<rect class="r" x="${{x}}" y="{r1(RANGE_Y)}" width="${{rw}}" height="6"/>`).join('');
  const cracks = CRACKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('');
  const shine = cine
    ? `<defs><clipPath id="sf-letters">${{LETTERS.map(([d]) => `<path d="${{d}}"/>`).join('')}}</clipPath>`
      + `<linearGradient id="sf-shine" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`
      + `<g clip-path="url(#sf-letters)"><rect class="shine" x="0" y="0" width="140" height="{r1(VH)}" fill="url(#sf-shine)" transform="translate(-260 0)"/></g>`
    : '';
  return `<svg class="sf-logo${{intro ? ' intro' : ''}}${{cine ? ' cine' : ''}}" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight">`
    + `<g class="crack">${{cracks}}</g>`
    + `<g class="word">${{letters}}</g>${{shine}}${{range}}`
    + `<line class="aim" x1="{r1(BX)}" y1="{r1(CY)}" x2="{r1(CX)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<line class="laser" x1="{r1(BX)}" y1="{r1(CY)}" x2="{r1(BX+BW)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<g class="brk">${{brk}}${{ticks}}<circle class="dot" cx="{r1(CX)}" cy="{r1(CY)}" r="5"/></g>`
    + `<line class="tracer" x1="{r1(BX-160)}" y1="{r1(CY+3)}" x2="{r1(CX)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<circle class="ring" cx="{r1(CX)}" cy="{r1(CY)}" r="30"/>`
    + `<circle class="burst" cx="{r1(CX)}" cy="{r1(CY)}" r="34"/>`
    + `<rect class="flash" x="{r1(BX)}" y="{r1(BY)}" width="{r1(BW)}" height="{r1(BH)}"/></svg>`;
}}
"""
open(f'{REPO}/src/render/logo.ts', 'w').write(ts)
print('viewBox', VW, VH, 'letters', L)
