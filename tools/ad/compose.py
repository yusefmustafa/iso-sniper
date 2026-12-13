"""Cut the Snipefight Reels ad from tools/ad-clip.cjs footage.
Usage: python3 compose.py edl.json out.mp4   (writes cues.json for tools/ad-audio.cjs, then needs sfx.wav; see run.sh)
"""
import json, math, sys, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance

W, H, FPS = 1080, 1920, 30
RAWFPS = 60
FONT = 'jersey10.ttf'
RED = (232, 32, 42)
WHITE = (255, 255, 255)
fonts = {}
def font(sz):
    if sz not in fonts: fonts[sz] = ImageFont.truetype(FONT, sz)
    return fonts[sz]

def ease_out(x): x = max(0.0, min(1.0, x)); return 1 - (1 - x) ** 3

def text_img(parts, size, stroke=8):
    """parts: [(text, color)] drawn on one line with a black outline and a soft drop shadow."""
    f = font(size)
    widths = [f.getlength(t) for t, _ in parts]
    tw = int(sum(widths)) + stroke * 4 + 20
    th = int(size * 1.25) + stroke * 4 + 20
    img = Image.new('RGBA', (tw, th), (0, 0, 0, 0))
    sh = Image.new('RGBA', (tw, th), (0, 0, 0, 0))
    d, ds = ImageDraw.Draw(img), ImageDraw.Draw(sh)
    x = stroke * 2 + 10
    for (t, c), w in zip(parts, widths):
        ds.text((x + 6, stroke * 2 + 16), t, font=f, fill=(0, 0, 0, 150), stroke_width=stroke, stroke_fill=(0, 0, 0, 150))
        d.text((x, stroke * 2 + 10), t, font=f, fill=c, stroke_width=stroke, stroke_fill=(10, 10, 11))
        x += w
    sh = sh.filter(ImageFilter.GaussianBlur(6))
    sh.alpha_composite(img)
    return sh

def paste_center(base, img, cx, cy, scale=1.0, alpha=1.0):
    if scale != 1.0:
        img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.LANCZOS)
    if alpha < 1.0:
        a = img.getchannel('A').point(lambda v: int(v * alpha)); img = img.copy(); img.putalpha(a)
    base.alpha_composite(img, (int(cx - img.width / 2), int(cy - img.height / 2)))

def caption(frame, parts, size, t, t0, t1, cy):
    if not (t0 <= t < t1): return
    k = (t - t0) / 0.18
    scale = 1.35 - 0.35 * ease_out(k)
    alpha = min(1.0, k * 1.5) * min(1.0, (t1 - t) / 0.12)
    key = (tuple(parts), size)
    if key not in caption.cache: caption.cache[key] = text_img(parts, size)
    paste_center(frame, caption.cache[key], W / 2, cy, scale, alpha)
caption.cache = {}

def parse(spec):
    """'ONE SHOT. *ONE KILL.*' -> red for *...*"""
    out, red = [], False
    for i, chunk in enumerate(spec.split('*')):
        if chunk: out.append((chunk, RED if red else WHITE))
        red = not red
    return out

def main():
    edl = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    logs = {c: json.load(open(f'raw/{c}/log.json')) for c in {s['clip'] for s in edl['segments']}}
    # Output frames, each: (clip, raw frame float, segment)
    frames, cues, t = [], [], 0.0
    for seg in edl['segments']:
        n = round(seg['dur'] * FPS)
        seg['t0'] = t
        for i in range(n):
            raw = seg['start'] + i * seg['speed'] * RAWFPS / FPS
            frames.append((seg['clip'], raw, seg))
        end_raw = seg['start'] + n * seg['speed'] * RAWFPS / FPS
        for s in logs[seg['clip']]['sounds']:
            if seg['start'] <= s['f'] < end_raw and not seg.get('mute'):
                cues.append({**s, 't': t + (s['f'] - seg['start']) / RAWFPS / seg['speed']})
        t += n / FPS
    game_secs = t
    endcard = edl['endcard']
    total = game_secs + endcard['dur']
    cues.sort(key=lambda c: c['t'])
    json.dump(cues, open('cues.json', 'w'))
    json.dump({'game': game_secs, 'total': total}, open('times.json', 'w'))
    print('game', round(game_secs, 2), 's, total', round(total, 2), 's,', len(cues), 'sound cues')
    if '--cues-only' in sys.argv: return

    enc = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                            '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
    counter_cache = {}
    state = {'kills': 0, 'born': 0}
    last = None
    for k, (clip, raw, seg) in enumerate(frames):
        tt = k / FPS
        fi = min(int(round(raw)), len(logs[clip]['frames']) - 1)
        img = Image.open(f'raw/{clip}/frames/{fi:05d}.png').convert('RGBA')
        if img.size != (W, H): img = img.resize((W, H), Image.LANCZOS)
        # A punch-in on each cut: 8% bigger, easing back over 0.2 s.
        into = tt - seg['t0']
        if seg.get('punch', True) and into < 0.2:
            s = 1 + 0.08 * (1 - ease_out(into / 0.2))
            big = img.resize((int(W * s), int(H * s)), Image.BILINEAR)
            img = big.crop(((big.width - W) // 2, (big.height - H) // 2, (big.width - W) // 2 + W, (big.height - H) // 2 + H))
        # Captions (times are edit seconds)
        for c in edl['captions']:
            caption(img, parse(c['text']), c.get('size', 120), tt, c['t0'], c['t1'], c.get('y', 400))
        # Kill counter: the hero's kills in this run since the segment's 'count' base
        if seg.get('count'):
            kf = logs[clip]['frames'][fi]['kills']
            prevk = seg.get('_prev', logs[clip]['frames'][min(int(round(seg['start'])), len(logs[clip]['frames']) - 1)]['kills'])
            if kf > prevk: state['kills'] += kf - prevk; state['born'] = tt
            seg['_prev'] = kf
        if seg.get('count') and state['kills'] > 0:
            kills = state['kills']
            sc = 1.5 - 0.5 * ease_out((tt - state['born']) / 0.15)
            if kills not in counter_cache: counter_cache[kills] = text_img([(f'x{kills}', RED)], 190, 10)
            lab = counter_cache.setdefault('lab', text_img([('KILLS', WHITE)], 64, 6))
            paste_center(img, counter_cache[kills], W - 170, 560, sc)
            paste_center(img, lab, W - 170, 655)
        # Flash limiter (no strobing): the picture's average brightness may rise only so fast; a lightning
        # flash that would jump past that is dimmed to fit, then eases back as the flash fades.
        arr = np.asarray(img.convert('RGB')).astype(np.float32)
        L = float(arr.mean())
        cap = state.get('lum', L) + 10
        if L > cap:
            k = cap / L
            arr = arr * k
            L = cap
        state['lum'] = L
        img = Image.fromarray(arr.clip(0, 255).astype(np.uint8)).convert('RGBA')
        last = img
        enc.stdin.write(img.convert('RGB').tobytes())
    # End card
    bg = last.convert('RGB').filter(ImageFilter.GaussianBlur(18))
    bg = ImageEnhance.Brightness(bg).enhance(endcard.get('bg', 0.28)).convert('RGBA')
    letters = Image.open('logo_letters.png'); ret = Image.open('logo_reticle.png').crop((316, 0, 484, 168))  # reticle centered at (400,84)
    LW = 900; ls = LW / letters.width
    lt = letters.resize((LW, int(letters.height * ls)), Image.LANCZOS)
    rt0 = ret.resize((int(ret.width * ls), int(ret.height * ls)), Image.LANCZOS)
    lx, ly = (W - LW) // 2, endcard.get('ly', 470)
    rcx, rcy = lx + 400 * ls, ly + 84 * ls
    lines = [(parse(l['text']), l.get('size', 80), l['y'], l.get('at', 0.3)) for l in endcard['lines']]
    nend = round(endcard['dur'] * FPS)
    for k in range(nend):
        tt = k / FPS
        fr = bg.copy()
        a = ease_out(tt / 0.25)
        lt2 = lt.copy(); lt2.putalpha(lt.getchannel('A').point(lambda v: int(v * a)))
        if endcard.get('ly'): pass
        fr.alpha_composite(lt2, (lx, ly))
        # the reticle snaps into the i's dot, then keeps slowly turning
        ks = (tt - 0.15) / 0.3
        if ks > 0:
            sc = 1 + 2.0 * (1 - ease_out(ks))
            r = rt0.rotate(-(tt * 40 + 180 * (1 - ease_out(ks))), resample=Image.BICUBIC, expand=True)
            paste_center(fr, r, rcx, rcy, sc, min(1, ks * 2))
        for parts, size, y, at in lines:
            if tt >= at:
                kk = (tt - at) / 0.2
                key = (tuple(parts), size)
                if key not in caption.cache: caption.cache[key] = text_img(parts, size, 6)
                paste_center(fr, caption.cache[key], W / 2, y + 30 * (1 - ease_out(kk)), 1.0, min(1, kk))
        # CTA box
        cta = endcard.get('cta')
        if cta and tt >= cta['at']:
            kk = ease_out((tt - cta['at']) / 0.2)
            d = ImageDraw.Draw(fr)
            f = font(cta.get('size', 84))
            tw = f.getlength(cta['text'])
            bw, bh = tw + 90, cta.get('size', 84) * 1.35
            pulse = 1 + 0.03 * math.sin(max(0, tt - cta['at'] - 0.4) * 6) if tt > cta['at'] + 0.4 else 1
            bw2, bh2 = bw * pulse * (0.6 + 0.4 * kk), bh * pulse * (0.6 + 0.4 * kk)
            cy = cta['y']
            box = Image.new('RGBA', (W, H), (0, 0, 0, 0)); bd = ImageDraw.Draw(box)
            bd.rounded_rectangle((W / 2 - bw2 / 2, cy - bh2 / 2, W / 2 + bw2 / 2, cy + bh2 / 2), radius=18, fill=RED + (int(255 * kk),))
            fr.alpha_composite(box)
            if kk > 0.5:
                key = ('cta', cta['text'])
                if key not in caption.cache: caption.cache[key] = text_img([(cta['text'], WHITE)], cta.get('size', 84), 0)
                paste_center(fr, caption.cache[key], W / 2, cy - 4, pulse)
        enc.stdin.write(fr.convert('RGB').tobytes())
    enc.stdin.close(); enc.wait()
    print('wrote', out)

main()
