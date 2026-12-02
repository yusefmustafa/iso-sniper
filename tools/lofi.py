#!/usr/bin/env python3
"""
Snipefight's music: original lofi loops, synthesized from scratch (no samples, no outside recordings).

Every sound here is made by this script (FM electric piano, a plucked string, sine bass, synthesized drums,
vinyl hiss and crackle, tape wobble), from fixed seeds, so the tracks are ours and the same on every run.

  pip install numpy scipy        (and ffmpeg with libmp3lame on the PATH)
  python3 tools/lofi.py          -> public/music/*.mp3

Each track is a seamless loop: the reverb tail and the tape wobble wrap around to the start.
"""
import os
import subprocess
import sys
import numpy as np
from scipy.signal import lfilter, butter, sosfilt, fftconvolve

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'music')

NOTE = {'C': 0, 'Db': 1, 'D': 2, 'Eb': 3, 'E': 4, 'F': 5, 'Gb': 6, 'G': 7, 'Ab': 8, 'A': 9, 'Bb': 10, 'B': 11}


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def chord(root, kind, octave=3):
    """A lofi voicing (rootless-ish, 7ths and 9ths) in MIDI notes, plus the bass root."""
    r = NOTE[root] + 12 * (octave + 1)
    shapes = {
        'maj9': [4, 7, 11, 14], 'maj7': [4, 7, 11, 16], 'm9': [3, 7, 10, 14], 'm7': [3, 7, 10, 15], 'm11': [3, 10, 14, 17],
        '9': [4, 10, 14, 19], '13': [4, 10, 14, 21], '7b9': [4, 10, 13, 16], 'm7b5': [3, 6, 10, 15], 'sus9': [5, 10, 14, 19],
        '6/9': [4, 9, 14, 19],
    }
    return [r + 12 + i for i in shapes[kind]], r - 12


# ---------------------------------------------------------------- filters

def lowpass(x, f, order=2):
    return sosfilt(butter(order, f / (SR / 2), 'low', output='sos'), x, axis=-1)


def highpass(x, f, order=2):
    return sosfilt(butter(order, f / (SR / 2), 'high', output='sos'), x, axis=-1)


def bandpass(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo / (SR / 2), hi / (SR / 2)], 'band', output='sos'), x, axis=-1)


# ---------------------------------------------------------------- instruments (mono, numpy arrays)

def env(n, a, d, r, sus_len):
    """Attack, exponential decay while held, then a release."""
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)
    rel_at = int(sus_len * SR)
    if rel_at < n:
        e[rel_at:] *= np.exp(-(t[rel_at:] - t[rel_at]) / r)
    return e


def epiano(f, dur, vel, rng):
    """A soft FM electric piano (Rhodes-like): bell-ish tine on the attack, warm body after."""
    n = int((dur + 1.2) * SR)
    t = np.arange(n) / SR
    det = 1 + rng.uniform(-0.0015, 0.0015)
    idx = (1.0 * vel) * np.exp(-t / 0.18) + 0.12
    body = np.sin(2 * np.pi * f * det * t + idx * np.sin(2 * np.pi * f * det * t))
    tine = 0.08 * vel * np.sin(2 * np.pi * f * 7.02 * t) * np.exp(-t / 0.04)
    a = env(n, 0.004, 1.6 if f < 300 else 1.1, 0.18, dur)
    return (body + tine) * a * (0.45 + 0.55 * vel)


def pluck(f, dur, vel, rng, bright=0.5):
    """A nylon-ish plucked string (Karplus-Strong)."""
    n = int((dur + 0.9) * SR)
    period = SR / f
    N = int(period)
    burst = rng.uniform(-1, 1, N) * vel
    burst = lfilter([bright, 1 - bright], [1], burst)
    x = np.zeros(n)
    x[:N] = burst
    decay = 0.996
    a = np.zeros(N + 2)
    a[0] = 1
    a[N] = -0.5 * decay
    a[N + 1] = -0.5 * decay
    y = lfilter([1], a, x)
    rel_at = int(dur * SR)
    if rel_at < n:
        y[rel_at:] *= np.exp(-np.arange(n - rel_at) / (0.12 * SR))
    return highpass(lowpass(y, 3800), 80) * 1.6


def bass(f, dur, vel):
    n = int((dur + 0.3) * SR)
    t = np.arange(n) / SR
    x = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    e = env(n, 0.012, 2.5, 0.08, dur)
    return np.tanh(1.4 * x * e) * vel * 0.8


def kick(vel):
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    fr = 48 + 95 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(fr) / SR
    x = np.sin(ph) * np.exp(-t / 0.22)
    click = lowpass(np.random.default_rng(1).uniform(-1, 1, n) * np.exp(-t / 0.003), 2500) * 0.4
    return np.tanh(1.8 * (x + click)) * vel


def snare(vel, rng):
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    noise = bandpass(rng.uniform(-1, 1, n), 900, 6000) * np.exp(-t / 0.09)
    body = np.sin(2 * np.pi * 185 * t) * np.exp(-t / 0.05) * 0.7
    x = noise * 1.3 + body
    # lo-fi: hold every 3rd sample (a gentle sample-rate crunch)
    x = np.repeat(x[::3], 3)[:n]
    return lowpass(x, 7000) * vel * 0.8


def rim(vel, rng):
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    x = (np.sin(2 * np.pi * 820 * t) * 0.6 + bandpass(rng.uniform(-1, 1, n), 1500, 5000)) * np.exp(-t / 0.018)
    return x * vel * 0.6


def hat(vel, rng, open_=False):
    n = int((0.35 if open_ else 0.08) * SR)
    t = np.arange(n) / SR
    x = highpass(rng.uniform(-1, 1, n), 7000) * np.exp(-t / (0.12 if open_ else 0.022))
    return lowpass(x, 11000) * vel * 0.45


def shaker(vel, rng):
    n = int(0.09 * SR)
    t = np.arange(n) / SR
    x = bandpass(rng.uniform(-1, 1, n), 4000, 9000) * np.minimum(1, t / 0.015) * np.exp(-t / 0.03)
    return x * vel * 0.3


# ---------------------------------------------------------------- mixing helpers

class Bus:
    def __init__(self, n):
        self.l = np.zeros(n)
        self.r = np.zeros(n)

    def add(self, x, at, gain=1.0, pan=0.0):
        i = int(at * SR)
        if i >= len(self.l):
            return
        x = x[: len(self.l) - i]
        gl = gain * np.sqrt(0.5 * (1 - pan))
        gr = gain * np.sqrt(0.5 * (1 + pan))
        self.l[i: i + len(x)] += x * gl
        self.r[i: i + len(x)] += x * gr

    @property
    def st(self):
        return np.stack([self.l, self.r])


def reverb_ir(seconds, rng, tone=5000):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = rng.uniform(-1, 1, (2, n)) * np.exp(-t / (seconds / 5))
    ir = lowpass(ir, tone)
    ir[:, : int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True)) * 0.5


def convolve(st, ir):
    return np.stack([fftconvolve(st[0], ir[0])[: st.shape[1]], fftconvolve(st[1], ir[1])[: st.shape[1]]])


def wrap(st, loop_n):
    """Fold everything past the loop point back onto the start, so the loop is seamless."""
    out = st[:, :loop_n].copy()
    tail = st[:, loop_n:]
    while tail.shape[1]:
        k = min(loop_n, tail.shape[1])
        out[:, :k] += tail[:, :k]
        tail = tail[:, k:]
    return out


def tape(st, loop_s, rng):
    """Wow and flutter (a slow wobbling delay), with whole cycles over the loop so it stays seamless."""
    n = st.shape[1]
    t = np.arange(n) / SR
    wow_f = max(1, round(0.35 * loop_s)) / loop_s
    flut_f = max(1, round(5.5 * loop_s)) / loop_s
    d = 0.0035 + 0.0016 * np.sin(2 * np.pi * wow_f * t) + 0.00012 * np.sin(2 * np.pi * flut_f * t + 1.3)
    src = np.arange(n) - d * SR
    out = np.empty_like(st)
    for c in range(2):
        out[c] = np.interp(src % n, np.arange(n), st[c])
    return out


def vinyl(n, rng, level):
    hiss = lowpass(highpass(rng.normal(0, 1, (2, n)), 300), 6000) * 0.012
    crackle = np.zeros((2, n))
    k = int(n / SR * 9)
    pos = rng.integers(0, n - 200, k)
    amp = rng.uniform(0.1, 1, k) ** 3
    for p, a in zip(pos, amp):
        c = rng.integers(0, 2)
        crackle[c, p: p + 40] += a * rng.uniform(-1, 1, 40) * np.exp(-np.arange(40) / 6)
    crackle = bandpass(crackle, 800, 7000) * 0.6
    # a slow, quiet rumble of the record turning
    t = np.arange(n) / SR
    rumble = lowpass(rng.normal(0, 1, (2, n)), 60) * 0.02 * (1 + 0.3 * np.sin(2 * np.pi * 0.555 * t))
    return (hiss + crackle + rumble) * level


# ---------------------------------------------------------------- arrangement

def render(spec):
    rng = np.random.default_rng(spec['seed'])
    bpm = spec['bpm']
    beat = 60 / bpm
    bar = beat * 4
    swing = spec.get('swing', 0.58)
    sections = spec['sections']
    prog = [chord(*c) for c in spec['chords']]
    bars = sum(s[1] for s in sections)
    loop_s = bars * bar
    loop_n = int(round(loop_s * SR))
    total = loop_n + int(4 * SR)

    keys, gtr, bs, drums, fx_send = (Bus(total) for _ in range(5))
    kick_env = np.zeros(total)

    def step_time(b, s):
        """Bar b, 16th s, with swing on the off 16ths."""
        base = b * bar + (s // 2) * (beat / 2)
        return base + swing * (beat / 2) if s % 2 else base

    def humanize(t, ms=8):
        return max(0, t + rng.normal(0, ms / 1000))

    # a melody motif for the track: 2 bars of (16th step, scale degree offset, length in 16ths)
    scale = spec['scale']

    def make_motif():
        steps = sorted(rng.choice(range(0, 32), size=rng.integers(5, 8), replace=False))
        deg = 0
        out = []
        for s in steps:
            deg += int(rng.choice([-2, -1, -1, 0, 1, 1, 2, 3]))
            deg = max(-3, min(7, deg))
            out.append((s, deg, int(rng.choice([2, 3, 4, 6]))))
        return out

    motifs = [make_motif(), make_motif()]

    b0 = 0
    for name, length in sections:
        for bi in range(length):
            b = b0 + bi
            notes, root = prog[b % len(prog)]
            vel = 0.8 if name != 'intro' else 0.65
            # keys: a soft strum on 1, a lighter stab on the "and" of 2 (or 3) on some bars
            hits = [(0, 1.0, bar * 0.55)]
            if spec.get('comp', 1) and rng.random() < 0.7:
                hits.append((rng.choice([6, 7, 10]), 0.55, beat * 1.2))
            if name in ('A', 'B') and rng.random() < 0.35:
                hits.append((14, 0.4, beat * 0.6))
            for s, v, d in hits:
                t0 = step_time(b, s)
                for k, m in enumerate(notes):
                    at = humanize(t0 + k * rng.uniform(0.008, 0.02), 4)
                    x = epiano(hz(m), d, v * vel * rng.uniform(0.85, 1), rng)
                    keys.add(x, at, 0.16, pan=(k - 1.5) * 0.25)
            # bass
            if name not in ('intro', 'break'):
                pattern = spec['bass']
                for s, interval, d16, v in pattern:
                    if interval == 'r':
                        m = root
                    elif interval == 'o':
                        m = root + 12
                    elif interval == '5':
                        m = root + 7
                    else:  # an approach note into the next bar's root
                        nm = prog[(b + 1) % len(prog)][1]
                        m = nm + (1 if rng.random() < 0.5 else -1)
                    bs.add(bass(hz(m), d16 * beat / 4, v), humanize(step_time(b, s), 3), 0.4)
            # drums
            if name not in ('intro', 'break'):
                kp = spec['kick'][b % len(spec['kick'])]
                for s, v in kp:
                    at = humanize(step_time(b, s), 3)
                    drums.add(kick(v), at, 0.62)
                    i = int(at * SR)
                    seg = np.exp(-np.arange(int(0.3 * SR)) / (0.09 * SR))
                    kick_env[i: i + len(seg)] = np.maximum(kick_env[i: i + len(seg)], seg[: total - i] * v)
                for s in (4, 12):
                    at = humanize(step_time(b, s), 6)
                    x = snare(rng.uniform(0.85, 1), rng)
                    drums.add(x, at, 0.38)
                    fx_send.add(x, at, 0.12)
                if rng.random() < 0.3:  # a ghost note
                    drums.add(snare(0.25, rng), humanize(step_time(b, rng.choice([7, 9, 15])), 6), 0.3)
                hat_steps = range(0, 16, 1 if spec.get('hat16') else 2)
                for s in hat_steps:
                    v = (0.75 if s % 4 == 0 else 0.5 if s % 2 == 0 else 0.3) * rng.uniform(0.7, 1)
                    open_ = s == 14 and b % 4 == 3
                    drums.add(hat(v, rng, open_), humanize(step_time(b, s), 5), 0.35, pan=0.25)
                if spec.get('shaker'):
                    for s in range(2, 16, 4):
                        drums.add(shaker(rng.uniform(0.6, 1), rng), humanize(step_time(b, s), 6), 0.4, pan=-0.3)
            elif name == 'break':
                for s in (4, 12):
                    drums.add(rim(rng.uniform(0.6, 0.8), rng), humanize(step_time(b, s), 5), 0.3, pan=-0.1)
                for s in range(0, 16, 4):
                    drums.add(hat(0.35, rng), humanize(step_time(b, s + 2), 5), 0.3, pan=0.25)
            # melody (a plucked string) in the B sections, call and answer from the track's motifs
            if name in ('B', 'B2') and spec.get('melody', True):
                motif = motifs[(bi // 2) % 2 if name == 'B' else ((bi // 2) + 1) % 2]
                half = bi % 2
                for s, deg, ln in motif:
                    if (s >= 16) != bool(half):
                        continue
                    sd = s % 16
                    octv, idx = divmod(deg, len(scale))
                    m = spec['mel_root'] + scale[idx] + 12 * octv
                    at = humanize(step_time(b, sd), 10)
                    x = pluck(hz(m), ln * beat / 4, rng.uniform(0.6, 0.9), rng, bright=0.45)
                    gtr.add(x, at, 0.32, pan=0.15)
                    fx_send.add(x, at, 0.12)
        b0 += length

    # duck the keys and bass a little under the kick (the lofi "pump")
    duck = 1 - 0.35 * lowpass(kick_env, 40)
    keys_st = keys.st * duck
    bs_st = bs.st * (1 - 0.5 * lowpass(kick_env, 40))
    keys_st = lowpass(keys_st, spec.get('keys_lp', 4200))
    ir = reverb_ir(2.2, rng)
    wet = convolve(keys_st * 0.55 + fx_send.st + gtr.st * 0.4, ir)
    mix = keys_st + gtr.st + bs_st + drums.st + wet * spec.get('wet', 0.5)
    mix = wrap(mix, loop_n)
    mix = tape(mix, loop_s, rng)
    mix = highpass(mix, 30)
    mix = lowpass(mix, spec.get('master_lp', 9000))
    mix += vinyl(loop_n, rng, spec.get('vinyl', 1.0))
    mix = np.tanh(mix * 1.15) / np.tanh(1.15)
    # loudness: about -16 dBFS RMS, peaks under -1 dB
    rms = np.sqrt((mix ** 2).mean())
    mix *= 10 ** (-16 / 20) / rms
    peak = np.abs(mix).max()
    if peak > 0.89:
        mix *= 0.89 / peak
    return mix, loop_s


TRACKS = [
    {
        # Menu: slow and warm, keys up front, no rush.
        'name': 'menu-rooftops', 'seed': 7, 'bpm': 72, 'swing': 0.6,
        'chords': [('G', 'm9'), ('C', '9'), ('F', 'maj9'), ('Bb', 'maj7'), ('E', 'm7b5'), ('A', '7b9'), ('D', 'm9'), ('D', 'm11')],
        'sections': [('intro', 4), ('A', 8), ('B', 8), ('break', 4), ('B2', 8)],
        'bass': [(0, 'r', 6, 0.9), (7, '5', 2, 0.5), (10, 'o', 3, 0.6), (14, 'a', 2, 0.5)],
        'kick': [[(0, 1.0), (10, 0.8)], [(0, 1.0), (7, 0.5), (10, 0.8)]],
        'scale': [0, 2, 3, 5, 7, 9, 10], 'mel_root': NOTE['D'] + 60, 'wet': 0.6, 'keys_lp': 3800, 'master_lp': 8000,
    },
    {
        # Match 1: a steadier head-nod, shaker and 16th hats to keep the energy up.
        'name': 'match-night-shift', 'seed': 21, 'bpm': 86, 'swing': 0.57, 'hat16': True, 'shaker': True,
        'chords': [('C', 'm9'), ('Ab', 'maj7'), ('Bb', 'sus9'), ('G', 'm7'), ('C', 'm9'), ('Ab', 'maj9'), ('F', 'm9'), ('G', '7b9')],
        'sections': [('A', 8), ('B', 8), ('A', 8), ('break', 4), ('B2', 8)],
        'bass': [(0, 'r', 3, 1.0), (3, 'r', 2, 0.6), (8, 'o', 2, 0.7), (10, '5', 3, 0.8), (14, 'a', 2, 0.6)],
        'kick': [[(0, 1.0), (3, 0.6), (10, 0.9)], [(0, 1.0), (8, 0.7), (10, 0.9), (15, 0.5)]],
        'scale': [0, 2, 3, 5, 7, 8, 10], 'mel_root': NOTE['C'] + 60, 'wet': 0.45, 'keys_lp': 4500, 'master_lp': 9500,
    },
    {
        # Match 2: brighter major-key bounce.
        'name': 'match-static', 'seed': 33, 'bpm': 90, 'swing': 0.56, 'hat16': True,
        'chords': [('Eb', 'maj9'), ('D', 'm7'), ('C', 'm9'), ('F', '13'), ('Eb', 'maj9'), ('G', 'm7'), ('Ab', 'maj7'), ('Bb', '13')],
        'sections': [('A', 8), ('B', 8), ('break', 4), ('A', 8), ('B2', 8)],
        'bass': [(0, 'r', 4, 1.0), (6, 'r', 2, 0.6), (10, 'o', 2, 0.7), (12, '5', 2, 0.7), (14, 'a', 2, 0.6)],
        'kick': [[(0, 1.0), (7, 0.6), (10, 0.9)], [(0, 1.0), (10, 0.9), (13, 0.5)]],
        'scale': [0, 2, 4, 5, 7, 9, 11], 'mel_root': NOTE['Eb'] + 60, 'wet': 0.45, 'keys_lp': 4800, 'master_lp': 10000,
    },
]


def main():
    os.makedirs(OUT, exist_ok=True)
    only = set(sys.argv[1:])
    for spec in TRACKS:
        if only and spec['name'] not in only:
            continue
        mix, loop_s = render(spec)
        pcm = (np.clip(mix.T, -1, 1) * 32767).astype('<i2').tobytes()
        path = os.path.join(OUT, spec['name'] + '.mp3')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-',
                        '-c:a', 'libmp3lame', '-b:a', '112k', path], input=pcm, check=True)
        if os.environ.get('LOFI_WAV'):
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', path[:-4] + '.wav'], input=pcm, check=True)
        print(f"{spec['name']}: {loop_s:.1f} s -> {path}")


if __name__ == '__main__':
    main()
