# Punchy "pulse" sniper shots (yusef 2026-12-18: "more... intervention from MW2... punchy, pulsey"): a recorded
# rifle crack (Free Firearm Sound Library, CC0, already in the game) layered over a saturated low pulse and a
# compressed tail. numpy + ffmpeg. Usage: python3 punch.py <dir with arisaka/savage/tikka-N.wav> <out dir>
import numpy as np, wave, subprocess, sys, os
SR = 44100
src, out = sys.argv[1], sys.argv[2]
def rd(n):
    w = wave.open(os.path.join(src, n + '.wav')); return np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32767
def t(d): return np.arange(int(SR * d)) / SR
def lp(x, a):
    y = np.empty_like(x); s = 0.0
    for i, v in enumerate(x): s += a * (v - s); y[i] = s
    return y
def hp(x, a): return x - lp(x, a)
def pad(a, n): return np.concatenate([a, np.zeros(max(0, n - len(a)))])
def mix(*xs):
    n = max(len(x) for x in xs); return sum(pad(x, n) for x in xs)
def pulse(f0, f1, d, drive, curve=2.0):
    x = t(d); f = f0 * (f1 / f0) ** ((x / d) ** (1 / curve))
    ph = np.cumsum(f) / SR * 2 * np.pi
    e = np.minimum(1, x / 0.002) * np.exp(-x / d * 4)
    return np.tanh(np.sin(ph) * drive) / np.tanh(drive) * e
def noise_band(d, a_lp, a_hp, decay=5, seed=1):
    n = np.random.default_rng(seed).standard_normal(int(SR * d))
    return hp(lp(n, a_lp), a_hp) * np.exp(-t(d) / d * decay)
def comp(x, drive=2.2):
    return np.tanh(x * drive) / np.tanh(drive)
def echo(x, delay, fb, n, a=0.25):
    y = np.concatenate([x, np.zeros(int(SR * delay * n))])
    for k in range(1, n + 1):
        o = int(SR * delay * k); y[o:o + len(x)] += lp(x, a) * fb ** k
    return y
def save(name, x):
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.9
    f = int(SR * 0.02); x[-f:] *= np.linspace(1, 0, f)
    w = f'/tmp/mw/{name}.wav'
    with wave.open(w, 'wb') as o:
        o.setnchannels(1); o.setsampwidth(2); o.setframerate(SR); o.writeframes((x * 32767).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', w, '-codec:a', 'libmp3lame', '-q:a', '2', f'{out}/{name}.mp3'], check=True)
def crack(n, keep=0.06):
    x = rd(n); k = int(SR * keep); c = hp(x[:k], 0.08); c[-200:] *= np.linspace(1, 0, 200); return c
def tail(n, a=0.12):
    x = rd(n); return lp(x, a)

for k in (1, 2):
    p = 1.0 if k == 1 else 0.96
    # A Pulse: crisp crack + a saturated 95->42 Hz pulse + a mid thump, squeezed hard, short tail.
    a = mix(crack(f'arisaka-{k}') * 1.0, pulse(95 * p, 42, 0.2, 3.5) * 0.9, noise_band(0.09, 0.08, 0.02, 7, k) * 0.6, tail(f'arisaka-{k}') * 0.35)
    save(f'pulse-{k}', comp(a, 2.4))
    # B Heavy (Barrett-ish): deeper, longer pulse and a rolling distant echo.
    b = mix(crack(f'savage-{k}', 0.05) * 0.9, pulse(75 * p, 34, 0.32, 4.0, 1.6) * 1.0, noise_band(0.14, 0.05, 0.01, 5, k + 4) * 0.55)
    save(f'heavy-{k}', echo(comp(b, 2.6), 0.13, 0.35, 3, 0.12))
    # C Snap: tight bright crack + a short hard 125->55 Hz punch, almost no tail.
    c = mix(crack(f'tikka-{k}', 0.05) * 1.1, pulse(125 * p, 55, 0.11, 5.0) * 0.85, noise_band(0.05, 0.15, 0.03, 8, k + 8) * 0.5)
    save(f'snap-{k}', comp(c, 2.8))
    # D Double: a pulsing double thump (two hits 28 ms apart) under the crack, slight slapback.
    pl = pulse(90 * p, 40, 0.22, 3.8)
    dbl = mix(pl, np.concatenate([np.zeros(int(SR * 0.028)), pl * 0.7]))
    d = mix(crack(f'arisaka-{k}') * 0.95, dbl * 0.9, noise_band(0.1, 0.07, 0.02, 6, k + 12) * 0.5, tail(f'arisaka-{k}', 0.1) * 0.3)
    save(f'double-{k}', echo(comp(d, 2.5), 0.09, 0.22, 2, 0.15))
