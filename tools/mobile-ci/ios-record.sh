#!/usr/bin/env bash
# Screen recordings of the iPhone app on the simulator, with the game's sound (task=record in ios.yml).
#   bash tools/mobile-ci/ios-record.sh walkthrough   every screen, driven with real taps
#   bash tools/mobile-ci/ios-record.sh gameplay      Play vs bots: a whole Blitz series to the results and highlight reel
#   bash tools/mobile-ci/ios-record.sh finish        mixes in the sound, makes small MP4s ($OUT/video/*.mp4)
# Run after `ios-test.sh boot` (simulator up, app installed, touch driver running).
# Sound: the simulator's recorder has none, so the app (?recaudio, src/recAudio.ts) prints its audio
# output into the console log and `finish` lays it under the video by wall-clock time.
set -uo pipefail
source tools/mobile-ci/ios-lib.sh
PART="${1:?part}"
UDID=$(cat "$OUT/udid"); export UDID
TOUCH_PID=$(cat "$OUT/touch.pid" 2>/dev/null); TOUCH_N=$(wc -l < "$TOUCH_DIR/commands.txt" 2>/dev/null | tr -d ' ')
t() { touch_cmd "$@" || true; }
stamp() { echo "== $(date +%H:%M:%S) $*"; }
now_ms() { python3 -c 'import time; print(int(time.time()*1000))'; }
# The game's on-screen buttons that aren't in the accessibility tree, as fractions of the landscape screen.
SHOOT="0.746 0.807"; ROLL="0.857 0.79"; AIM="0.855 0.543"; PAUSE="0.11 0.08"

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
# A bit of fighting with real thumbs: move, shoot, aim, roll.
# fresh_driver: (re)starts the touch driver. Installing the app copy (start_at) under a running driver kills its
# test session, so each part installs first, then starts the driver.
fresh_driver() {
  pkill -f 'xcodebuild test-without-building' 2>/dev/null; TOUCH_PID=; sleep 3
  touch_start || echo "TOUCH DRIVER DID NOT START"
}
fight() {
  for _ in $(seq 1 "$1"); do
    t drag 0.22 0.65 0.32 0.55 1.5; t tap $SHOOT; t tap $SHOOT; t drag 0.22 0.65 0.14 0.72 1.5; t hold $AIM 1.5; t tap $ROLL
  done
}

case "$PART" in
walkthrough)
  start_at "applog&noupdate&recaudio" ""
  fresh_driver
  L="$OUT/ios-console-walkthrough.txt"
  rec_start walkthrough
  launch "$L"
  stamp "logo intro and menu"; sleep 16; t tap 0.5 0.3; sleep 4
  stamp name; t text "Type a name"; sleep 1; t type Yusef; sleep 1; t tap 0.5 0.04; sleep 2
  stamp "character picker"
  touch_cmd text "Recon ▾" || t text Recon; sleep 3
  for c in Highlander Ghost Trench Santa Fishbot Recon; do t text "$c"; sleep 2.5; done
  t text Blue; sleep 2; t text Red; sleep 2; t text Done; sleep 2
  stamp settings
  t text Settings; sleep 3
  for tab in Controls Video Gameplay Accessibility Audio; do t text "$tab"; sleep 3.5; done
  t text "Privacy policy"; sleep 8; t shot w-privacy; t activate; sleep 4
  t text Done; sleep 2
  stamp controls; t text Controls; sleep 8; t shot w-controls; t tap 0.5 0.04; sleep 1; t text Done; t text Back; sleep 2
  stamp "join with code"; t text "Join with code"; sleep 2; t text "ABCD EFGH"; t type QZXW7K2P; sleep 1; t text Join; sleep 6; t shot w-join
  t text Back; t text Cancel; t text Leave; sleep 3
  stamp tutorial; t text Tutorial; sleep 6
  t drag 0.22 0.65 0.29 0.62 3; t drag 0.22 0.65 0.29 0.68 3; sleep 1
  t drag 0.20 0.65 0.40 0.65 4; t drag 0.20 0.65 0.40 0.60 4; sleep 1
  for _ in 1 2 3; do t tap $ROLL; sleep 1.5; done
  t text Continue; sleep 2
  for _ in 1 2 3 4; do t tap $SHOOT; sleep 1.5; done
  t hold $AIM 2.5; sleep 1; t text Continue; sleep 2
  for _ in 1 2 3; do t hold $AIM 2; t tap $SHOOT; sleep 1.5; done
  t text Continue; sleep 3; t shot w-tutorial
  t tap $PAUSE; sleep 2; t text "Skip tutorial"; t text "Leave match"; sleep 4
  stamp "firing range"; t text "Firing Range"; sleep 10; fight 4; t shot w-range
  t tap $PAUSE; sleep 2; t text Settings; sleep 3; t text Done; sleep 1; t tap $PAUSE; sleep 1; t text "Leave match"; t text Leave; sleep 4
  stamp "create match"; t text "Create match"; sleep 7; t shot w-room
  t text Customize; sleep 3; t shot w-customize; t text "Choose the map"; sleep 4; t shot w-mappicker
  t text Sakura; sleep 2; t text Done; sleep 2; t text Done; sleep 2
  t text "+ Add a bot"; sleep 4; t shot w-room-bot; t text Leave; sleep 4
  stamp "play vs bots"; touch_cmd text "Play vs bots" || t tap 0.41 0.68; sleep 25; fight 6; t shot w-match
  t tap $PAUSE; sleep 3; t shot w-pause; t text "Leave match"; t text Leave; sleep 5; t shot w-end
  rec_stop walkthrough
  touch_shots
  grep -c 'SNIPEFIGHT_REC a ' "$L" | sed 's/^/audio chunks: /'
  grep -o 'SNIPEFIGHT_REC start.*' "$L" | head
  ;;
gameplay)
  # The app's own seat is driven by the bot AI (?selfplay, native app only): a whole series a player would see.
  start_at "selfplay=hard&applog&noupdate&recaudio" ""
  fresh_driver
  L="$OUT/ios-console-gameplay.txt"
  launch "$L"; sleep 18; t tap 0.5 0.3; sleep 2
  rec_start gameplay
  touch_cmd text "Play vs bots" || t tap 0.41 0.68; sleep 2
  for i in $(seq 1 20); do
    sleep 60; applog_last "$L"
    # still on the menu (the tap didn't land): tap again
    applog_last "$L" | grep -q 'lobby=menu' && applog_last "$L" | grep -q 'mode=lobby' && { touch_cmd text "Play vs bots" || t tap 0.41 0.68; }
    grep -q 'seriesDone=true' "$L" && break
  done
  stamp "series over; results and highlight reel"; sleep 75; t shot g-results
  rec_stop gameplay
  touch_shots
  grep -q 'seriesDone=true' "$L" && echo "SERIES DONE" || echo "SERIES NOT DONE"
  grep -c 'SNIPEFIGHT_REC a ' "$L" | sed 's/^/audio chunks: /'
  ;;
finish)
  stop_all
  command -v ffmpeg >/dev/null || brew install ffmpeg > "$OUT/brew.log" 2>&1 || tail -20 "$OUT/brew.log"
  mkdir -p "$OUT/video"
  for name in walkthrough gameplay; do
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
