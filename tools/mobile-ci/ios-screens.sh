#!/usr/bin/env bash
# Screenshots on one simulator model (DEVICE): menu, Firing Range with the touch controls, and an
# online Blitz match vs a bot. For checking notches / rounded corners / iPad, and as App Store
# screenshot candidates (full device resolution, in $OUT/store/).
set -uo pipefail
source tools/mobile-ci/ios-lib.sh
: "${ROOM:=sc$RANDOM$RANDOM}"
TAG=$(echo "${DEVICE:-iPhone}" | tr -c 'A-Za-z0-9' '-' | sed 's/-*$//')
boot_sim
launch "$OUT/ios-console-screens.txt"
sleep 22; shot "$TAG-1-menu"
if touch_start; then
  touch_cmd text "Type a name"; touch_cmd type Tester; touch_cmd tap 0.5 0.04
  touch_cmd text "Firing Range"; sleep 6; touch_cmd text "Skip tutorial"; sleep 3
  touch_cmd shot "$TAG-2-firing-range"
  touch_cmd drag 0.22 0.65 0.32 0.58 2; touch_cmd tap 0.746 0.807; touch_cmd shot "$TAG-2-firing-range-2"
  touch_stop; touch_shots
fi
servers_up
host_bot "$ROOM" 6
start_at "bot&watch&name=Raptor&applog&noupdate&attract=off&relay=ws://localhost:7777" "$ROOM"
launch "$OUT/ios-console-screens-match.txt"
sleep 40
for i in 1 2 3 4 5 6; do shot "$TAG-3-match-$i"; sleep 20; done
grep -o 'SNIPEFIGHT_APPLOG.*' "$OUT/ios-console-screens-match.txt" | grep -v platform= | head
grep -o 'SNIPEFIGHT_APPLOG platform=.*' "$OUT/ios-console-screens-match.txt" | tail -4
tail -25 "$OUT"/host-bot-*.log
# Full-size copies for the App Store (turned upright), before dump-shots shrinks the log copies.
mkdir -p "$OUT/store"
for f in "$OUT"/ios-*.png; do
  g="$OUT/store/$(basename "$f")"; cp "$f" "$g"
  w=$(sips -g pixelWidth "$g" | awk '/pixelWidth/{print $2}'); h=$(sips -g pixelHeight "$g" | awk '/pixelHeight/{print $2}')
  [ "$h" -gt "$w" ] && sips -r 270 "$g" >/dev/null
  echo "store size $(basename "$g"): $(sips -g pixelWidth -g pixelHeight "$g" | awk '/pixel/{printf $2" "}')"
done
stop_all
OUT="$OUT" bash tools/mobile-ci/dump-shots.sh
