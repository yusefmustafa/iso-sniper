#!/usr/bin/env python3
"""
Snipefight's music: original lofi loops, synthesized from scratch (no samples, no outside recordings).

Every sound here is made by this script (FM piano, a mellow electric-piano lead, a plucked string, a saw string pad, sine bass,
synthesized drums, vinyl hiss and crackle, tape wobble), from fixed seeds, so the tracks are ours and the same on every run.

  pip install numpy scipy        (and ffmpeg with libmp3lame on the PATH)
  python3 tools/lofi.py          -> src/assets/music/*.mp3

Each track is a seamless loop: the reverb tail and the tape wobble wrap around to the start.
"""
import os
import subprocess
import sys
import numpy as np
from scipy.signal import lfilter, butter, sosfilt, fftconvolve

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'music')  # imported by render/music.ts, so builds get hashed names

NOTE = {'F#': 6, 'C': 0, 'Db': 1, 'D': 2, 'Eb': 3, 'E': 4, 'F': 5, 'Gb': 6, 'G': 7, 'Ab': 8, 'A': 9, 'Bb': 10, 'B': 11}


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def chord(root, kind, octave=3):
    """A lofi voicing (rootless-ish, 7ths and 9ths) in MIDI notes, plus the bass root."""
    r = NOTE[root] + 12 * (octave + 1)
    shapes = {
        'maj9': [4, 7, 11, 14], 'maj7': [4, 7, 11, 16], 'm9': [3, 7, 10, 14], 'm7': [3, 7, 10, 15], 'm11': [3, 10, 14, 17],
        '9': [4, 10, 14, 19], '13': [4, 10, 14, 21], '7b9': [4, 10, 13, 16], 'm7b5': [3, 6, 10, 15], 'sus9': [5, 10, 14, 19],
        '6/9': [4, 9, 14, 19], '7': [4, 7, 10, 14], 'add9': [4, 7, 14, 16],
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


def pluck(f, dur, vel, rng, bright=0.5, decay=0.996, tone=3800):
    """A nylon-ish plucked string (Karplus-Strong)."""
    n = int((dur + 0.9) * SR)
    period = SR / f
    N = int(period)
    burst = rng.uniform(-1, 1, N) * vel
    burst = lfilter([bright, 1 - bright], [1], burst)
    x = np.zeros(n)
    x[:N] = burst
    a = np.zeros(N + 2)
    a[0] = 1
    a[N] = -0.5 * decay
    a[N + 1] = -0.5 * decay
    y = lfilter([1], a, x)
    rel_at = int(dur * SR)
    if rel_at < n:
        y[rel_at:] *= np.exp(-np.arange(n - rel_at) / (0.12 * SR))
    return highpass(lowpass(y, tone), 80) * 1.6


def bass(f, dur, vel):
    n = int((dur + 0.3) * SR)
    t = np.arange(n) / SR
    x = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    e = env(n, 0.015, 2.5, 0.15, dur)  # a rounder, smoother fingered bass
    return np.tanh(1.1 * x * e) * vel * 0.85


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


def piano(f, dur, vel, rng):
    """The chord keys: a warm, round piano (low FM, no ringing upper partial, so nothing sounds like a bell)."""
    n = int((dur + 1.4) * SR)
    t = np.arange(n) / SR
    det = 1 + rng.uniform(-0.001, 0.001)
    idx = 0.6 * vel * np.exp(-t / 0.08) + 0.1
    body = np.sin(2 * np.pi * f * det * t + idx * np.sin(2 * np.pi * f * det * t))
    part = 0.08 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.3)
    hammer = bandpass(rng.uniform(-1, 1, n), 400, 2500) * np.exp(-t / 0.005) * 0.15 * vel
    a = env(n, 0.002, 1.3 if f < 400 else 0.8, 0.22, dur)
    return (body + part) * a * (0.4 + 0.6 * vel) + hammer


def soft_lead(f, dur, vel):
    """The lead: a mellow, warm electric piano (almost no FM bite, no tine), rounded off so it sits back."""
    n = int((dur + 1.0) * SR)
    t = np.arange(n) / SR
    idx = 0.45 * vel * np.exp(-t / 0.12) + 0.06
    x = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * t))
    x += 0.12 * np.sin(2 * np.pi * f * 0.5 * t)  # a little warmth an octave under
    x *= 1 + 0.08 * np.sin(2 * np.pi * 4.5 * t)  # gentle tremolo
    return lowpass(x * env(n, 0.008, 1.0, 0.2, dur) * vel, 2000)


def guitar(f, dur, vel, rng):
    """A smooth, clean electric guitar: a soft thumb-picked string with a long, warm ring (replaces the piano)."""
    return pluck(f, dur, vel, rng, bright=0.25, decay=0.998, tone=2600) * 3.1  # (about as loud as the old piano note for note)


def muted_pluck(f, dur, vel, rng):
    """A palm-muted pluck: short, dark, no ring."""
    x = pluck(f, min(dur, 0.18), vel, rng, bright=0.2)
    return lowpass(x, 1600)


def pad(freqs, dur, rng):
    """A soft string pad: detuned saws, filtered, slow attack and release."""
    n = int((dur + 0.8) * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for f in freqs:
        for d in (-0.004, 0.0, 0.0045):
            ph = rng.uniform(0, 1)
            x += 2 * ((f * (1 + d) * t + ph) % 1) - 1
    x = lowpass(x / (3 * len(freqs)), 1800, 2)
    a = np.minimum(1, t / 0.45)
    rel = int(dur * SR)
    if rel < n:
        a[rel:] *= np.exp(-(t[rel:] - t[rel]) / 0.35)
    return x * a


def clap(vel, rng):
    n = int(0.35 * SR)  # the same length as the snare it layers on
    t = np.arange(n) / SR
    e = np.zeros(n)
    for k, off in enumerate((0, 0.009, 0.019)):
        i = int(off * SR)
        e[i:] += np.exp(-(t[i:] - off) / (0.006 if k < 2 else 0.07)) * (0.7 if k < 2 else 1)
    return bandpass(rng.uniform(-1, 1, n), 900, 4500) * e * vel * 0.9


def punch_kick(vel):
    """A tighter, harder kick than the dusty one: fast pitch drop, a bright click, more drive."""
    n = int(0.4 * SR)
    t = np.arange(n) / SR
    fr = 50 + 170 * np.exp(-t / 0.022)
    x = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t / 0.25)
    click = lowpass(np.random.default_rng(2).uniform(-1, 1, n) * np.exp(-t / 0.002), 6000) * 0.7
    return np.tanh(2.4 * (x + click)) * vel


def riser(dur, rng):
    """A noise swell into the next section."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = highpass(rng.uniform(-1, 1, n), 2500) * (t / dur) ** 2.5
    return x * 0.35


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


def tape(st, loop_s, rng, depth=1.0):
    """Wow and flutter (a slow wobbling delay), with whole cycles over the loop so it stays seamless."""
    n = st.shape[1]
    t = np.arange(n) / SR
    wow_f = max(1, round(0.35 * loop_s)) / loop_s
    flut_f = max(1, round(5.5 * loop_s)) / loop_s
    d = 0.0035 + depth * 0.0016 * np.sin(2 * np.pi * wow_f * t) + depth * 0.00012 * np.sin(2 * np.pi * flut_f * t + 1.3)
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
    """
    Anime-style punchy lofi (yusef, 2026-12-02): bright major-key chord moves (the "royal road" IV-V-iii-vi and friends),
    a mellow electric-piano lead doubled by a muted pluck, a soft pluck arpeggio, string pad swells, and a hard kick, clap-snare and
    sidechain pump under it all. Light tape and vinyl, so it's lofi but not muddy.
    """
    rng = np.random.default_rng(spec['seed'])
    bpm = spec['bpm']
    beat = 60 / bpm
    bar = beat * 4
    swing = spec.get('swing', 0.54)
    sections = spec['sections']
    prog = [chord(*c) for c in spec['chords']]
    bars = sum(s[1] for s in sections)
    loop_s = bars * bar
    loop_n = int(round(loop_s * SR))
    total = loop_n + int(4 * SR)

    keys, lead, arp, pads, bs, drums, fx_send = (Bus(total) for _ in range(7))
    kick_env = np.zeros(total)

    def step_time(b, s):
        """Bar b, 16th s, with swing on the off 16ths."""
        base = b * bar + (s // 2) * (beat / 2)
        return base + swing * (beat / 2) if s % 2 else base

    def humanize(t, ms=8):
        return max(0, t + rng.normal(0, ms / 1000))

    scale = spec['scale']
    root_pc = spec['mel_root'] % 12

    def make_motif(density):
        """2 bars of (16th step, scale degree, length in 16ths): mostly 8ths, a few 16th pickups, one long note."""
        grid = [s for s in range(32) if s % 2 == 0 or rng.random() < 0.25]
        k = min(len(grid), int(rng.integers(density - 2, density + 2)))
        steps = sorted(rng.choice(grid, size=k, replace=False))
        deg = int(rng.choice([2, 4]))
        out = []
        for i, s in enumerate(steps):
            nxt = steps[i + 1] if i + 1 < len(steps) else 32
            deg += int(rng.choice([-2, -1, -1, 1, 1, 2, 3, -3]))
            deg = max(0, min(9, deg))
            out.append((int(s), deg, int(max(1, min(8, nxt - s)))))
        return out

    motifs = [make_motif(spec.get('density', 9)), make_motif(spec.get('density', 9))]

    def mel_note(deg, chord_notes, strong):
        octv, idx = divmod(deg, len(scale))
        m = spec['mel_root'] + scale[idx] + 12 * octv
        if strong:  # land on a chord tone on the beat, so the lead never rubs against the keys
            pcs = {c % 12 for c in chord_notes}
            for d in (0, -1, 1, -2, 2):
                if (m + d) % 12 in pcs:
                    return m + d
        else:  # off the beat a passing note is fine, but not a half step against the chord (a minor 9th rub)
            pcs = {c % 12 for c in chord_notes}
            if m % 12 not in pcs:
                for d in (-1, 1):
                    if (m + d) % 12 in pcs:
                        return m + d
        return m

    b0 = 0
    for si, (name, length) in enumerate(sections):
        nxt_name = sections[(si + 1) % len(sections)][0]
        for bi in range(length):
            b = b0 + bi
            notes, root = prog[b % len(prog)]
            last_bar = bi == length - 1
            full = name in ('A', 'B', 'B2')
            # chords on a smooth guitar (yusef 2026-12-02: replace the piano): a slow strum on 1, a lighter one on the "and" of 2
            hits = [(0, 1.0, beat * 1.8), (6, 0.65, beat * 1.0)]
            if full and rng.random() < 0.5:
                hits.append((10, 0.6, beat * 0.5))
            for s, v, d in hits:
                t0 = step_time(b, s)
                for k, m in enumerate(notes):
                    at = humanize(t0 + k * rng.uniform(0.014, 0.026), 3)  # a strum, low string to high
                    keys.add(guitar(hz(m), d, v * rng.uniform(0.8, 1), rng), at, 0.14, pan=(k - 1.5) * 0.3)
            # pad: string swells under the B sections and the break
            if name in ('B', 'B2', 'break', 'intro'):
                pads.add(pad([hz(m) for m in notes[:3]], bar * 0.95, rng), b * bar, 0.16)
            # a soft muted-pluck arpeggio up the chord in the B sections (and soft in the intro)
            if spec.get('arp_on', False) and name in ('B', 'B2', 'intro'):  # off: yusef found high sparkly parts bell-like
                arp_notes = [m + 12 for m in notes]
                pattern = spec.get('arp', [0, 1, 2, 3, 2, 1, 2, 3])
                for j, idx in enumerate(pattern):
                    at = humanize(step_time(b, j * 2), 3)
                    arp.add(muted_pluck(hz(arp_notes[idx % len(arp_notes)]), beat * 0.4, 0.6 if name != 'intro' else 0.45, rng), at, 0.12, pan=0.35 * (1 if j % 2 else -1))
            # bass: a punchy, short sub line
            if full:
                for s, interval, d16, v in spec['bass']:
                    if interval == 'r':
                        m = root
                    elif interval == 'o':
                        m = root + 12
                    elif interval == '5':
                        m = root + 7
                    else:  # an approach note into the next bar's root
                        m = prog[(b + 1) % len(prog)][1] + (1 if rng.random() < 0.5 else -1)
                    bs.add(bass(hz(m), d16 * 1.4 * beat / 4, v), humanize(step_time(b, s), 2), 0.5)
            # drums: hard kick, clap-snare on 2 and 4, 16th hats with accents, a fill into each new section
            if full:
                kp = spec['kick'][b % len(spec['kick'])]
                for s, v in kp:
                    at = humanize(step_time(b, s), 2)
                    drums.add(punch_kick(v), at, 0.6)
                    i = int(at * SR)
                    seg = np.exp(-np.arange(int(0.3 * SR)) / (0.1 * SR))
                    kick_env[i: i + len(seg)] = np.maximum(kick_env[i: i + len(seg)], seg[: total - i] * v)
                fill = last_bar and nxt_name != name
                for s in ((4, 12) if not fill else (4,)):
                    at = humanize(step_time(b, s), 3)
                    x = snare(rng.uniform(0.9, 1), rng) * 0.8 + clap(1, rng)
                    drums.add(x, at, 0.4)
                    fx_send.add(x, at, 0.15)
                if fill:  # a snare run into the next section
                    for s in (10, 12, 13, 14, 15):
                        v = 0.45 + 0.1 * (s - 10)
                        drums.add(snare(v, rng), humanize(step_time(b, s), 2), 0.4)
                    drums.add(riser(bar, rng), b * bar, 0.6)
                for s in range(16):
                    v = (0.8 if s % 4 == 2 else 0.5 if s % 2 == 0 else 0.28) * rng.uniform(0.8, 1)
                    open_ = s == 14 and b % 2 == 1 and not fill
                    drums.add(hat(v, rng, open_), humanize(step_time(b, s), 3), 0.38, pan=0.25)
                if spec.get('shaker'):
                    for s in range(2, 16, 4):
                        drums.add(shaker(rng.uniform(0.6, 1), rng), humanize(step_time(b, s), 4), 0.4, pan=-0.3)
            elif name == 'break':
                for s in (4, 12):
                    drums.add(rim(rng.uniform(0.7, 0.9), rng), humanize(step_time(b, s), 4), 0.35, pan=-0.1)
                for s in range(0, 16, 2):
                    drums.add(hat(0.3, rng), humanize(step_time(b, s), 4), 0.3, pan=0.25)
                if last_bar:
                    drums.add(riser(bar, rng), b * bar, 0.7)
            # the lead: a smooth guitar doubled by a muted pluck, call (A) and answer (B), sitting back in the mix
            if full or name == 'break':
                which = 0 if name == 'A' else 1
                if name == 'break':
                    which = 0
                motif = motifs[which]
                half = bi % 2
                shift = 0
                gain = 0.18 if name == 'break' else 0.26  # (yusef 2026-12-02: the old bell lead was too loud and piercing)
                for s, deg, ln in motif:
                    if (s >= 16) != bool(half):
                        continue
                    sd = s % 16
                    m = mel_note(deg, notes, sd % 4 == 0) + shift
                    at = humanize(step_time(b, sd), 5)
                    dur = ln * beat / 4 * 0.9
                    v = rng.uniform(0.75, 0.95)
                    x = guitar(hz(m), dur, v, rng)  # the melody on the same smooth guitar
                    lead.add(x, at, gain, pan=0.1)
                    if name != 'break':
                        lead.add(muted_pluck(hz(m), dur, v * 0.7, rng), at, gain * 0.5, pan=-0.15)
                    fx_send.add(x, at, 0.12)
        b0 += length

    # the pump: keys, pad, arp and bass duck under the kick
    k = lowpass(kick_env, 40)
    duck = 1 - spec.get('pump', 0.45) * k
    keys_st = lowpass(keys.st * duck, spec.get('keys_lp', 3500))
    pad_st = pads.st * (1 - 0.6 * k)
    bs_st = bs.st * (1 - 0.55 * k)
    ir = reverb_ir(2.4, rng, tone=7000)
    wet = convolve(keys_st * 0.4 + fx_send.st + arp.st * 0.8 + pad_st * 0.5 + lead.st * 0.5, ir)
    mix = keys_st + lead.st + arp.st * duck + pad_st + bs_st + drums.st + wet * spec.get('wet', 0.45)
    mix = wrap(mix, loop_n)
    mix = tape(mix, loop_s, rng, spec.get('wow', 0.4))
    mix = highpass(mix, 30)
    mix = lowpass(mix, spec.get('master_lp', 13000))
    mix += vinyl(loop_n, rng, spec.get('vinyl', 0.6))
    mix = np.tanh(mix * 1.5) / np.tanh(1.5)
    # loudness: about -14 dBFS RMS (punchier than before), peaks under -1 dB
    rms = np.sqrt((mix ** 2).mean())
    mix *= 10 ** (-14 / 20) / rms
    peak = np.abs(mix).max()
    if peak > 0.89:
        mix = np.tanh(mix / 0.89 * 1.2) / np.tanh(1.2) * 0.89
    return mix, loop_s


TRACKS = [
    {
        # Menu: "Sakura Rooftops", D major, vi-IV-I-V (the emotional anime loop), a gentle bounce.
        'name': 'menu-rooftops', 'seed': 11, 'bpm': 84,
        'chords': [('B', 'm9'), ('G', 'maj9'), ('D', 'add9'), ('A', 'sus9'), ('B', 'm9'), ('G', 'maj9'), ('E', 'm9'), ('A', '7')],  # vi-IV-I-V, into ii-V
        'sections': [('intro', 2), ('A', 8), ('B', 8), ('break', 4), ('B2', 8)],
        'bass': [(0, 'r', 3, 1.0), (6, 'r', 2, 0.7), (10, 'o', 2, 0.7), (14, 'a', 2, 0.6)],
        'kick': [[(0, 1.0), (10, 0.85)], [(0, 1.0), (7, 0.6), (10, 0.85)]],
        'scale': [0, 2, 4, 5, 7, 9, 11], 'mel_root': NOTE['D'] + 60, 'density': 8, 'pump': 0.4,
    },
    {
        # Match 1: "Night Shift", Eb major, driving: a ii-V-I that falls to vi.
        'name': 'match-night-shift', 'seed': 23, 'bpm': 92, 'shaker': True,
        'chords': [('F', 'm9'), ('Bb', '9'), ('Eb', 'maj9'), ('C', 'm9'), ('Ab', 'maj9'), ('G', 'm7'), ('C', 'm7'), ('Bb', 'sus9')],  # ii-V-I-vi, IV-iii-vi-V
        'sections': [('A', 8), ('B', 8), ('A', 8), ('break', 4), ('B2', 8)],
        'bass': [(0, 'r', 2, 1.0), (3, 'r', 1, 0.6), (6, 'o', 2, 0.7), (10, 'r', 2, 0.9), (12, '5', 2, 0.7), (14, 'a', 2, 0.6)],
        'kick': [[(0, 1.0), (3, 0.6), (10, 0.9)], [(0, 1.0), (8, 0.7), (10, 0.9), (15, 0.5)]],
        'scale': [0, 2, 4, 5, 7, 9, 11], 'mel_root': NOTE['Eb'] + 60, 'density': 10, 'arp': [0, 2, 1, 3, 0, 2, 1, 3],
    },
    {
        # Match 2: "Static", F major, vi-IV-I-V then a ii-V turnaround, bright and bouncy.
        'name': 'match-static', 'seed': 37, 'bpm': 96,
        'chords': [('D', 'm9'), ('Bb', 'maj9'), ('F', 'add9'), ('C', 'sus9'), ('G', 'm9'), ('C', '9'), ('A', 'm7'), ('D', 'm9')],  # vi-IV-I-V, ii-V-iii-vi
        'sections': [('A', 8), ('B', 8), ('break', 4), ('A', 8), ('B2', 8)],
        'bass': [(0, 'r', 3, 1.0), (6, 'r', 2, 0.7), (8, 'o', 2, 0.7), (11, '5', 2, 0.7), (14, 'a', 2, 0.6)],
        'kick': [[(0, 1.0), (7, 0.6), (10, 0.9)], [(0, 1.0), (10, 0.9), (13, 0.5)]],
        'scale': [0, 2, 4, 5, 7, 9, 11], 'mel_root': NOTE['F'] + 60, 'density': 10, 'arp': [0, 1, 2, 3, 3, 2, 1, 0],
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
