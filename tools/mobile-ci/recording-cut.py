#!/usr/bin/env python3
"""Turns the emulator's screenrecord segments (tools/mobile-ci/android-record.cjs) into one watchable video.

    python3 tools/mobile-ci/recording-cut.py mobile-out/rec/walk out.mp4

The software-drawn CI emulator runs the game at ~3 fps and its game clock ~10x slower than real time. Every 3 s
the recorder noted the game's tick (60 per game second), so each stretch is sped back up to game speed (capped at
16x). Loading screens go 8x, menus play as recorded. A caption names each section (the recorder's marks) and the
speed-up. No sound: the emulator runs without audio and screenrecord records none.
"""
import json
import os
import subprocess
import sys
import tempfile

SPEEDS = [1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16]
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def duration(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip()
    try:
        return float(out)
    except ValueError:
        return 0.0


def main(part_dir, out_path):
    data = json.load(open(os.path.join(part_dir, 'timeline.json')))
    segs, tl = data['segs'], data['timeline']
    samples = sorted([x for x in tl if 'mark' not in x], key=lambda x: x['t'])
    marks = sorted([x for x in tl if 'mark' in x], key=lambda x: x['t'])

    # Speed for each sample interval.
    raw = []
    for a, b in zip(samples, samples[1:]):
        wall = (b['t'] - a['t']) / 1000
        f, game = 1.0, False
        if a.get('loading') or b.get('loading'):
            f = 8.0
        elif a.get('mode') not in (None, 'lobby') and a.get('tick') is not None and b.get('tick') is not None and b['tick'] > a['tick'] and a.get('game') == b.get('game'):
            g = (b['tick'] - a['tick']) / 60
            f, game = max(1.0, min(16.0, wall / g)), True
        raw.append({'a': a['t'], 'b': b['t'], 'f': f, 'game': game})
    # Smooth the in-game speeds (median of 5) so the video doesn't lurch, then snap to a few steps.
    for i, r in enumerate(raw):
        if r['game']:
            win = sorted(x['f'] for x in raw[max(0, i - 2):i + 3] if x['game'])
            r['f'] = win[len(win) // 2]
        r['f'] = min(SPEEDS, key=lambda s: abs(s - r['f']))

    def speed_at(t):
        for r in raw:
            if r['a'] <= t < r['b']:
                return r['f']
        return 1.0

    def label_at(t):
        lab = ''
        for m in marks:
            if m['t'] <= t:
                lab = m['mark']
        return lab

    tmp = tempfile.mkdtemp(prefix='cut-')
    pieces = []
    for s in segs:
        path = os.path.join(part_dir, s['file'])
        if not os.path.exists(path):
            continue
        dur = duration(path)
        if dur <= 0.5:
            continue
        # Cut points: every interval edge and mark inside this segment.
        edges = sorted({0.0, dur} | {round((x - s['start']) / 1000, 3) for r in raw for x in (r['a'], r['b']) if 0 < (x - s['start']) / 1000 < dur}
                       | {round((m['t'] - s['start']) / 1000, 3) for m in marks if 0 < (m['t'] - s['start']) / 1000 < dur})
        runs = []
        for x, y in zip(edges, edges[1:]):
            if y - x < 0.05:
                continue
            mid = s['start'] + (x + y) / 2 * 1000
            key = (speed_at(mid), label_at(mid))
            if runs and runs[-1]['key'] == key and abs(runs[-1]['y'] - x) < 0.01:
                runs[-1]['y'] = y
            else:
                runs.append({'x': x, 'y': y, 'key': key})
        for r in runs:
            f, lab = r['key']
            if (r['y'] - r['x']) / f < 0.2:
                continue
            caption = lab + (f'   {f:g}x speed' if f > 1 else '')
            txt = os.path.join(tmp, f'cap{len(pieces)}.txt')
            open(txt, 'w').write(caption)
            draw = f"drawtext=fontfile={FONT}:textfile={txt}:x=(w-tw)/2:y=h-th-10:fontsize=22:fontcolor=white@0.9:box=1:boxcolor=black@0.55:boxborderw=8" if caption else 'null'
            out = os.path.join(tmp, f'p{len(pieces):05d}.mp4')
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f"{r['x']:.3f}", '-t', f"{r['y'] - r['x']:.3f}", '-i', path,
                            '-vf', f"setpts=(PTS-STARTPTS)/{f},fps=30,scale=1200:540:force_original_aspect_ratio=decrease,pad=1200:540:(ow-iw)/2:(oh-ih)/2,{draw},format=yuv420p",
                            '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-r', '30', out], check=False)
            if os.path.exists(out) and os.path.getsize(out) > 0:
                pieces.append(out)
    lst = os.path.join(tmp, 'list.txt')
    open(lst, 'w').write(''.join(f"file '{p}'\n" for p in pieces))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', out_path], check=True)
    total = sum((r['b'] - r['a']) for r in raw) / 1000
    print(f'{out_path}: {len(pieces)} pieces, {duration(out_path):.0f} s of video from {total / 60:.0f} min recorded, {os.path.getsize(out_path) / 1e6:.1f} MB')
    for m in marks:
        print(f"  mark {m['mark']}")


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
