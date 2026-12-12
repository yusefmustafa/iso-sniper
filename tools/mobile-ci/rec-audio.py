#!/usr/bin/env python3
"""Rebuilds the game's sound from an app console log (src/recAudio.ts lines) as a WAV that starts at the
video's first frame. Usage: rec-audio.py CONSOLE_LOG VIDEO_START_MS OUT.wav"""
import base64, re, struct, sys, wave
log, t0, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
starts, chunks = {}, []
for line in open(log, errors='replace'):
    m = re.search(r'SNIPEFIGHT_REC start id=(\d+) rate=([\d.]+) ch=2 wall=(\d+) at=([\d.]+)', line)
    if m:
        starts[m[1]] = (int(float(m[2])), int(m[3]), float(m[4]))
        continue
    m = re.search(r'SNIPEFIGHT_REC a id=(\d+) t=([\d.]+) ([A-Za-z0-9+/=]+)', line)
    if m and m[1] in starts:
        try: chunks.append((m[1], float(m[2]), base64.b64decode(m[3])))
        except Exception: pass
if not chunks:
    print('no audio in', log); sys.exit(0)
rate = next(iter(starts.values()))[0]
buf = {}  # sample frame -> mixed in a float list built at the end
end = 0
placed = []
for cid, t, data in chunks:
    r, wall, at = starts[cid]
    sec = (wall - t0) / 1000 + (t - at)   # chunk start on the video's clock
    f0 = int(round(sec * rate))
    n = len(data) // 4
    if f0 + n <= 0: continue
    placed.append((f0, data)); end = max(end, f0 + n)
import array
mix = array.array('i', bytes(4 * 2 * end))
for f0, data in placed:
    s = array.array('h'); s.frombytes(data[: len(data) // 4 * 4])
    for i in range(len(s)):
        j = f0 * 2 + i
        if j >= 0: mix[j] += s[i]
pcm = array.array('h', (max(-32768, min(32767, v)) for v in mix))
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm.tobytes())
print(f'audio: {len(placed)} chunks, {end / rate:.1f} s, from {len(starts)} audio context(s) -> {out}')
