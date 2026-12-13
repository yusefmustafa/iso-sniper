#!/usr/bin/env bash
# Screen recordings of the iPhone app on the simulator, with the game's sound (task=record in ios.yml).
#   bash tools/mobile-ci/ios-record.sh walkthrough   every screen, the app tapping its own buttons (?tour)
#   bash tools/mobile-ci/ios-record.sh gameplay      Play vs bots: a whole Blitz series to the results and highlight reel
#   bash tools/mobile-ci/ios-record.sh finish [part] mixes in the sound, makes small MP4s ($OUT/video/*.mp4)
# Run after `ios-test.sh boot` (simulator up, app installed).
# Sound: the simulator's recorder has none, so the app (?recaudio, src/recAudio.ts) prints its audio
# output into the console log and `finish` lays it under the video by wall-clock time.
set -uo pipefail
source tools/mobile-ci/ios-lib.sh
PART="${1:?part}"
UDID=$(cat "$OUT/udid"); export UDID
stamp() { echo "== $(date +%H:%M:%S) $*"; }
now_ms() { python3 -c 'import time; print(int(time.time()*1000))'; }

rec_start() {
  nohup xcrun simctl io "$UDID" recordVideo --codec=h264 --force "$OUT/rec-$1.mov" < /dev/null > "$OUT/rec-$1.log" 2>&1 &
  echo $! >> "$OUT/bg.pids"
  for _ in $(seq 1 40); do grep -qi 'recording started' "$OUT/rec-$1.log" && break; sleep 0.5; done
  now_ms > "$OUT/rec-$1.t0"; echo "recording $1 ($(cat "$OUT/rec-$1.log" | tr '\n' ' '))"
}
rec_stop() {
  pkill -INT -f "recordVideo.*rec-$1.mov"
  for _ in $(seq 1 120); do pgrep -f "recordVideo.*rec-$1.mov" >/dev/null || break; sleep 1; done
  pkill -KILL -f "recordVideo.*rec-$1.mov" 2>/dev/null
  ls -l "$OUT/rec-$1.mov" 2>/dev/null || echo "no video for $1"
}

case "$PART" in
walkthrough)
  # The app taps its own buttons (?tour, src/appTour.ts; Apple's UI-test tap driver keeps dying on these
  # Macs) and plays its matches with the bot AI (?selfplay).
  start_at "selfplay=hard&tour&applog&noupdate&recaudio" ""
  L="$OUT/ios-console-walkthrough.txt"
  rec_start walkthrough
  launch "$L"
  wait_log "$L" 'APPLOG tour done' 900 || echo "TOUR DID NOT FINISH"
  sleep 3
  rec_stop walkthrough
  grep -o 'SNIPEFIGHT_APPLOG tour.*' "$L"
  grep -c 'SNIPEFIGHT_REC a ' "$L" | sed 's/^/audio chunks: /'
  ;;
gameplay)
  # Play vs bots, the app's own seat played by the bot AI: a whole series as a player sees and hears it.
  start_at "selfplay=hard&tour=play&applog&noupdate&recaudio" ""
  L="$OUT/ios-console-gameplay.txt"
  rec_start gameplay
  launch "$L"
  for i in $(seq 1 22); do
    sleep 60; applog_last "$L"
    grep -q 'seriesDone=true' "$L" && break
  done
  stamp "series over; results and highlight reel"
  # Wait for the highlight reel (up to 5 minutes), then let it play a little.
  for _ in $(seq 1 20); do sleep 15; applog_last "$L" | grep -o 'reel=[^ ]*'; applog_last "$L" | grep -q 'reel=done' && break; done
  sleep 30; shot g-results
  rec_stop gameplay
  grep -o 'SNIPEFIGHT_APPLOG tour.*' "$L"
  grep -iE 'highlight reel' "$L" | head -5
  grep -q 'seriesDone=true' "$L" && echo "SERIES DONE" || echo "SERIES NOT DONE"
  grep -c 'SNIPEFIGHT_REC a ' "$L" | sed 's/^/audio chunks: /'
  ;;
finish)
  stop_all
  command -v ffmpeg >/dev/null || brew install ffmpeg > "$OUT/brew.log" 2>&1 || tail -20 "$OUT/brew.log"
  mkdir -p "$OUT/video"
  for name in ${2:-walkthrough gameplay}; do
    [ -s "$OUT/rec-$name.mov" ] || { echo "no $name video"; continue; }
    python3 tools/mobile-ci/rec-audio.py "$OUT/ios-console-$name.txt" "$(cat "$OUT/rec-$name.t0")" "$OUT/rec-$name.wav"
    dims=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "$OUT/rec-$name.mov"); echo "$name video $dims"
    w=${dims%,*}; h=${dims#*,}
    vf="scale=-2:720"; [ "$h" -gt "$w" ] && vf="transpose=2,scale=-2:720"
    a=(); [ -s "$OUT/rec-$name.wav" ] && a=(-i "$OUT/rec-$name.wav" -map 0:v -map 1:a -c:a aac -b:a 128k -af apad -shortest)
    ffmpeg -hide_banner -loglevel error -y -i "$OUT/rec-$name.mov" "${a[@]}" -vf "$vf,fps=30" -c:v libx264 -preset veryfast -crf 27 \
      -pix_fmt yuv420p -movflags +faststart "$OUT/video/snipefight-iphone-$name.mp4" && ls -l "$OUT/video/snipefight-iphone-$name.mp4"
  done
  ;;
esac
exit 0
