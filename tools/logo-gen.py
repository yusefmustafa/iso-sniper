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
# Style "ronin": renders of the game's Ronin (public/logo/duel-*.webp, made with src/dev/duelsprite.ts): the
# bottom-left one seen from behind, the top-right one from the front. Style "sniper": detailed vector snipers.
SPR_L = dict(w=245, h=260, mx=0.9957, my=0.1646)   # muzzle as a fraction of the sprite
SPR_R = dict(w=329, h=260, mx=0.0015, my=0.344)
HL, HR = 180, 150
LW = SPR_L['w'] * HL / SPR_L['h']; RW = SPR_R['w'] * HR / SPR_R['h']
# The bullets leave along each barrel (slopes measured from the renders) and meet at (CX, CY_R), a bit above the
# word's middle; the sprites are placed so both barrels point there.
SLOPE_L, SLOPE_R = -0.117, 0.05    # dy per unit x, left one going right, right one going left
CY_R = 60
_lx = -40; _mxl = _lx + SPR_L['mx'] * LW; _myl = CY_R - SLOPE_L * (CX - _mxl)
IMG_L = (_lx, _myl - SPR_L['my'] * HL, LW, HL)
_rx = VW - RW + 40; _mxr = _rx + SPR_R['mx'] * RW; _myr = CY_R - SLOPE_R * (_mxr - CX)
IMG_R = (_rx, _myr - SPR_R['my'] * HR, RW, HR)
ML_RONIN = (_mxl, _myl)
MR_RONIN = (_mxr, _myr)

# Vector sniper, side profile facing right, kneeling, ground at y=110. P = rifle pivot at the shoulder, M = muzzle.
FIG = (
    # legs: rear knee down on the ground, front knee up
    '<path class="k" d="M34 64C27 74 25 90 27 104L20 108C10 108 4 108 2 104 2 100 8 99 14 99L18 98C17 86 19 72 24 62Z"/>'
    '<path class="k" d="M40 62C52 60 66 62 74 68 77 72 76 80 74 90L73 101 82 103C85 104 86 108 84 110H62L64 100 66 78C58 76 48 74 40 72Z"/>'
    # torso with plate carrier, leaning into the rifle
    '<path d="M22 66C20 54 24 40 32 32L46 28C52 30 56 36 56 44L54 64C46 70 30 70 22 66Z"/>'
    '<path class="a" d="M27 50 52 46 52 52 26 56Z"/>'
    # head: helmet, goggles, neck
    '<path d="M44 26C42 18 46 10 54 9 62 8 68 14 68 21L64 23 60 30 48 31Z"/>'
    '<path class="a" d="M45 15C49 10 58 9 64 12L65 15C58 13 51 13 46 18Z"/>'
    '<path class="g" d="M60 18H68V23H61Z"/>'
    # arms: rear hand on the grip, front hand on the handguard
    '<path class="k" d="M34 34C30 40 30 46 36 50L48 46 50 41 40 43 42 36Z"/>'
    '<path class="k" d="M44 32C52 34 62 38 74 36L78 38 76 42 62 44C54 44 46 42 40 38Z"/>'
    '<path class="a" d="M38 46 44 44 45 47 39 49Z"/>'
    # rifle: stock, receiver, magazine, bipod, barrel, suppressor, scope
    '<path class="k" d="M24 30 46 29 47 37 38 38 30 43 22 41 20 34Z"/>'
    '<path class="k" d="M46 28H88L90 31V36H70L66 38H46Z"/>'
    '<path class="k" d="M62 37H70L71 45 64 46Z"/>'
    '<path class="k" d="M90 31H132V34H90Z"/>'
    '<path class="k" d="M130 30H150V35H130Z"/>'
    '<path class="k" d="M96 35 98 34 106 47 103 48ZM92 35 94 34 98 48 95 48Z"/>'
    '<path class="k" d="M50 22H58L60 20H80L82 22V27H50Z"/>'
    '<path class="k" d="M66 17H70V21H66Z"/>'
    '<path class="g" d="M81 21.5H84V27.5H81Z"/>'
)
PX, PY, MX, MY = 46, 32, 150, 32.5
FS = 1.4


def sniper(px, py, mirror):
    dx, dy = CX - px, CY - py
    lvx, lvy = (-(MX - PX) if mirror else MX - PX), MY - PY
    th = math.atan2(dy, dx) - math.atan2(lvy, lvx)
    ln = math.hypot(lvx, lvy) * FS
    mx, my = px + math.cos(math.atan2(dy, dx)) * ln, py + math.sin(math.atan2(dy, dx)) * ln
    tf = f'translate({r1(px)} {r1(py)}) rotate({math.degrees(th):.2f}) scale({"-" if mirror else ""}{FS} {FS}) translate(-{PX} -{PY})'
    return tf, (mx, my)


TF_L, ML_VEC = sniper(BX + 60, BY + BH - 40, False)
TF_R, MR_VEC = sniper(BX + BW - 60, BY + 20, True)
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
const M_RONIN = [[{r1(ML_RONIN[0])}, {r1(ML_RONIN[1])}], [{r1(MR_RONIN[0])}, {r1(MR_RONIN[1])}]];
const M_VEC = [[{r1(ML_VEC[0])}, {r1(ML_VEC[1])}], [{r1(MR_VEC[0])}, {r1(MR_VEC[1])}]];

export const LOGO_VIEWBOX = '0 0 {r1(VW)} {r1(VH)}';

/** style: 'ronin' (renders of the game's character) or 'sniper' (vector snipers); dev setting Logo intro. */
export type DuelStyle = 'ronin' | 'sniper';

export function logoSvg(intro: boolean, style: DuelStyle = 'ronin'): string {{
  const brk = BRACKETS.map(([n, d]) => `<path class="b b-${{n}}" d="${{d}}"/>`).join('');
  const ticks = TICKS.map((d) => `<path class="t" d="${{d}}"/>`).join('');
  // --x staggers the idle shimmer along the word; --o is how far the letter flies out from the impact.
  const letters = LETTERS.map(([d, x, o]) => `<path class="l" style="--x:${{x}};--o:${{o}}px" d="${{d}}"/>`).join('');
  const range = RANGE.map(([x, rw]) => `<rect class="r" x="${{x}}" y="{r1(RANGE_Y)}" width="${{rw}}" height="6"/>`).join('');
  const ronin = style === 'ronin';
  const mL = ronin ? M_RONIN[0] : M_VEC[0], mR = ronin ? M_RONIN[1] : M_VEC[1];
  const cy = ronin ? {CY_R} : {r1(CY)}; // where the bullets meet
  const snipers = ronin
    ? `<g class="sniper s-l" style="--back:-1"><image href="logo/duel-l.webp" x="{r1(IMG_L[0])}" y="{r1(IMG_L[1])}" width="{r1(LW)}" height="{r1(HL)}"/></g>`
      + `<g class="sniper s-r" style="--back:1"><image href="logo/duel-r.webp" x="{r1(IMG_R[0])}" y="{r1(IMG_R[1])}" width="{r1(RW)}" height="{r1(HR)}"/></g>`
    : `<g transform="{TF_L}"><g class="sniper vec s-l">${{FIG}}</g></g><g transform="{TF_R}"><g class="sniper vec s-r">${{FIG}}</g></g>`;
  const line = (cls: string, [x, y]: number[]) => `<line class="${{cls}}" x1="${{x}}" y1="${{y}}" x2="{r1(CX)}" y2="${{cy}}" pathLength="1"/>`;
  const duel = intro
    ? snipers + line('sight', mL) + line('sight', mR) + line('shot', mL) + line('shot', mR)
      + `<circle class="muzzle" cx="${{mL[0]}}" cy="${{mL[1]}}" r="14"/><circle class="muzzle" cx="${{mR[0]}}" cy="${{mR[1]}}" r="14"/>`
      + `<g class="sparks" transform="translate(0 ${{(cy - {r1(CY)}).toFixed(1)}})">${{SPARKS.map((d) => `<path d="${{d}}" pathLength="1"/>`).join('')}}</g>`
      + `<circle class="burst" cx="{r1(CX)}" cy="${{cy}}" r="30"/>`
      + `<circle class="wave" cx="{r1(CX)}" cy="${{cy}}" r="30"/>`
    : '';
  return `<svg class="sf-logo${{intro ? ' intro' : ''}}" style="--oy:${{intro ? (cy - {r1(CY)}).toFixed(1) : 0}}px" viewBox="${{LOGO_VIEWBOX}}" role="img" aria-label="Snipefight">`
    + `<g class="word">${{letters}}</g>${{range}}`
    + `<line class="laser" x1="{r1(BX)}" y1="{r1(CY)}" x2="{r1(BX+BW)}" y2="{r1(CY)}" pathLength="1"/>`
    + `<g class="brk">${{brk}}${{ticks}}<circle class="dot" cx="{r1(CX)}" cy="{r1(CY)}" r="5"/></g>`
    + duel
    + `<circle class="ring" cx="{r1(CX)}" cy="{r1(CY)}" r="30"/>`
    + `<rect class="flash" x="{r1(BX)}" y="{r1(BY)}" width="{r1(BW)}" height="{r1(BH)}"/></svg>`;
}}
"""
open(f'{REPO}/src/render/logo.ts', 'w').write(ts)
print('viewBox', VW, VH, 'muzzles', ML_RONIN, MR_RONIN, ML_VEC, MR_VEC)
