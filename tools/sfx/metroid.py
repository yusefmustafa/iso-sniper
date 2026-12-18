# Makes the sci-fi "metroid-y" shot + reload sounds in src/assets/sfx/rifle/ (yusef 2026-12-18). numpy + ffmpeg.
# Run: python3 tools/sfx/metroid.py src/assets/sfx/rifle   (writes WAVs to /tmp/sci first)
import numpy as np, wave, subprocess, os, sys
SR = 44100
out = sys.argv[1]
rng = np.random.default_rng(7)
def t(d): return np.arange(int(SR * d)) / SR
def sweep(f0, f1, d, curve=3.0):
    x = t(d); k = (x / d) ** (1 / curve)
    f = f0 * (f1 / f0) ** k
    return np.cumsum(f) / SR * 2 * np.pi
def env(d, a=0.002, decay=6.0):
    x = t(d); e = np.minimum(1, x / a) * np.exp(-x * decay / d * 3)
    return e
def sq(ph, duty=0.5): return np.where((ph / (2 * np.pi)) % 1 < duty, 1.0, -1.0)
def saw(ph): return 2 * ((ph / (2 * np.pi)) % 1) - 1
def crush(x, bits=6, hold=3):
    x = np.repeat(x[::hold], hold)[:len(x)]
    q = 2 ** (bits - 1); return np.round(x * q) / q
def lp(x, a):  # one-pole lowpass
    y = np.empty_like(x); s = 0.0
    for i, v in enumerate(x): s += a * (v - s); y[i] = s
    return y
def echo(x, delay, fb, n=3):
    y = np.concatenate([x, np.zeros(int(SR * delay * n))])
    for k in range(1, n + 1):
        o = int(SR * delay * k); y[o:o + len(x)] += x * fb ** k
    return y
def pad(a, n): return np.concatenate([a, np.zeros(max(0, n - len(a)))])
def mix(*xs):
    n = max(len(x) for x in xs); return sum(pad(x, n) for x in xs)
def norm(x, peak=0.89):
    x = x / (np.max(np.abs(x)) + 1e-9) * peak
    fade = int(SR * 0.01); x[-fade:] *= np.linspace(1, 0, fade); return x
def save(name, x):
    x = norm(x)
    os.makedirs('/tmp/sci', exist_ok=True); path = f'/tmp/sci/{name}.wav'
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', path, '-codec:a', 'libmp3lame', '-q:a', '3', f'{out}/{name}.mp3'], check=True)

def power(p):  # arm-cannon pew: square zap dropping fast, bitcrushed, small thump + short echo
    d = 0.16
    z = sq(sweep(1900 * p, 260 * p, d, 2.2), 0.35) * env(d, 0.001, 2.2) * 0.6
    body = np.sin(sweep(190 * p, 55, d, 1.5)) * env(d, 0.002, 2.5)
    n = rng.standard_normal(int(SR * 0.03)) * env(0.03, 0.0005, 2) * 0.5
    x = mix(crush(z, 6, 2), body, lp(n, 0.5))
    return echo(x, 0.07, 0.28, 2)
def wave_(p):  # wobbly beam: detuned saws with fast vibrato, falling
    d = 0.22; x0 = t(d)
    vib = 1 + 0.06 * np.sin(2 * np.pi * 38 * x0)
    ph1 = np.cumsum(1400 * p * (180 / 1400) ** ((x0 / d) ** 0.5) * vib) / SR * 2 * np.pi
    a = (saw(ph1) + saw(ph1 * 1.012)) * 0.4 * env(d, 0.002, 2.0)
    body = np.sin(sweep(150 * p, 50, d)) * env(d, 0.003, 2.4) * 0.9
    s = np.sin(sweep(5200 * p, 2400, 0.05)) * env(0.05, 0.0005, 2) * 0.25
    return echo(mix(lp(a, 0.35), body, s), 0.08, 0.25, 2)
def plasma(p):  # FM zap with a crisp front and a deep body
    d = 0.2; x0 = t(d)
    mod = np.sin(sweep(620 * p, 90, d)) * 5 * env(d, 0.001, 2)
    car = np.sin(sweep(1100 * p, 120 * p, d, 2.5) + mod) * env(d, 0.001, 1.8) * 0.7
    crack = lp(rng.standard_normal(int(SR * 0.012)), 0.8) * 0.9
    body = np.sin(sweep(110 * p, 42, 0.25)) * env(0.25, 0.002, 2.2)
    return echo(mix(car, crack, body), 0.09, 0.22, 3)
def charge(p):  # heavy charged shot: boom + bright descending sizzle
    d = 0.3
    boom = np.sin(sweep(130 * p, 38, d, 1.2)) * env(d, 0.002, 1.8) * 1.1
    siz = sq(sweep(2600 * p, 400 * p, 0.18, 2.5), 0.25) * env(0.18, 0.001, 2) * 0.35
    n = lp(rng.standard_normal(int(SR * 0.2)), 0.25) * env(0.2, 0.001, 2.5) * 0.5
    return echo(mix(boom, crush(siz, 5, 3), n), 0.1, 0.2, 2)

styles = {'power': power, 'wave': wave_, 'plasma': plasma, 'charge': charge}
for name, f in styles.items():
    for k, p in enumerate([1.0, 0.95]):
        save(f'{name}-{k + 1}', f(p))

# Reload (sci-fi): the action opening = a rising charge-up whir with tremolo, ending in a soft lock blip.
d = 0.6; x0 = t(d)
whir = sq(sweep(180, 900, d, 0.8), 0.5) * (0.55 + 0.45 * np.sin(2 * np.pi * 22 * x0)) * np.minimum(1, x0 / 0.05) * 0.25
hum = np.sin(sweep(90, 220, d, 0.8)) * 0.4 * np.minimum(1, x0 / 0.05)
lock = np.sin(sweep(1300, 2100, 0.05)) * env(0.05, 0.001, 2) * 0.7
r = np.concatenate([lp(crush(whir, 7, 2), 0.4) + hum, np.zeros(0)])
r[-1:] = 0
save('reloadsci', mix(r, np.concatenate([np.zeros(len(r) - 200), lock])))
