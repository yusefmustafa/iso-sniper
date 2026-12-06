#!/usr/bin/env bash
# Prints each screenshot in $OUT into the job log as base64 JPEG lines ("SHOT <name> <part>"), so
# they can be pulled with the job-logs API where artifact downloads are not reachable.
# Rebuild locally with tools/mobile-ci/shots-from-log.cjs.
set -uo pipefail
for f in "$OUT"/*.png; do
  [ -e "$f" ] || continue
  name=$(basename "$f" .png)
  tmp="$OUT/$name.small.jpg"
  # iOS simulator screenshots come out in portrait framebuffer order: turn landscape games upright.
  if command -v sips >/dev/null && [[ $name == ios-* ]]; then
    w=$(sips -g pixelWidth "$f" | awk '/pixelWidth/{print $2}'); h=$(sips -g pixelHeight "$f" | awk '/pixelHeight/{print $2}')
    [ "$h" -gt "$w" ] && sips -r 270 "$f" >/dev/null
  fi
  if command -v sips >/dev/null; then sips -s format jpeg -s formatOptions 70 -Z 1400 "$f" --out "$tmp" >/dev/null
  elif command -v convert >/dev/null; then convert "$f" -resize '1400x1400>' -quality 70 "$tmp"
  else cp "$f" "$tmp"; fi
  base64 < "$tmp" | tr -d '\n' | fold -w 8000 | sed "s/^/SHOT $name /"
  echo
  rm -f "$tmp"
done
