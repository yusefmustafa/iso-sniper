#!/usr/bin/env python3
"""Rebuilds the game's sound from an app console log (src/recAudio.ts lines) as a WAV that starts at the
video's first frame. Usage: rec-audio.py CONSOLE_LOG VIDEO_START_MS OUT.wav
Chunks are laid out by the audio clock (seamless) but pinned to wall time: the simulator's audio clock drifts
and stops while the context is suspended, so the audio->wall offset is a running median over nearby chunks."""
import array, base64, re, sys, wave
from statistics import median
log, t0, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
rate, chunks = None, []
for line in open(log, errors='replace'):
    m = re.search(r'SNIPEFIGHT_REC start id=\d+ rate=([\d.]+)', line)
    if m: rate = rate or int(float(m[1])); continue
    m = re.search(r'SNIPEFIGHT_REC a id=(\d+) t=([\d.]+) w=(\d+) ([A-Za-z0-9+/=]+)', line)
    if m:
        try: chunks.append((m[1], float(m[2]), int(m[3]), base64.b64decode(m[4])))
        except Exception: pass
if not chunks or not rate:
    print('no audio in', log); sys.exit(0)
placed, end = [], 0
by_ctx = {}
for c in chunks: by_ctx.setdefault(c[0], []).append(c)
for cid, cs in by_ctx.items():
    cs.sort(key=lambda c: c[1])
    # wall ms of the chunk's first sample = w - (one buffer of latency); offset = that - t*1000
    offs = [c[2] - len(c[3]) / 4 / rate * 1000 - c[1] * 1000 for c in cs]
    for i, (_, t, w, data) in enumerate(cs):
        off = median(offs[max(0, i - 25): i + 26])
        sec = (t * 1000 + off - t0) / 1000
        f0 = int(round(sec * rate)); n = len(data) // 4
        if f0 + n <= 0: continue
        placed.append((f0, data)); end = max(end, f0 + n)
mix = array.array('i', bytes(4 * 2 * end))
for f0, data in placed:
    s = array.array('h'); s.frombytes(data[: len(data) // 4 * 4])
    base = f0 * 2
    for i in range(len(s)):
        j = base + i
        if j >= 0: mix[j] += s[i]
pcm = array.array('h', (max(-32768, min(32767, v)) for v in mix))
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm.tobytes())
print(f'audio: {len(placed)} chunks, {end / rate:.1f} s, {len(by_ctx)} audio context(s) -> {out}')
