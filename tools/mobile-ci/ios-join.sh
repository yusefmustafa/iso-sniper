#!/usr/bin/env bash
# Puts the iPhone app (simulator) into a given room for MINUTES minutes: the iOS seat in the
# cross-platform stress test. Uses the real public signaling relays (or RELAY) and the real
# network, so it can meet players on the website, Android, Steam, other runners.
#   ROOM     room code (the part after # in a match link)          required
#   ROLE     bot (the app plays itself, default) | idle (joins as a player and stands still) | host (the app makes the room, as a bot, and starts it when PLAYERS have joined)
#   NAME     player name (default iPhone)
#   MINUTES  how long to stay (default 10)
#   PLAYERS  ROLE=host only: start when this many are in (default 2)
#   RELAY    optional ws(s):// signaling relay(s), comma separated; empty = the game's public relays
#   SHOT_EVERY  seconds between screenshots in the log (default 60)
# Every 5 s the log gets "SNIPEFIGHT_APPLOG platform=ios mode=... peers=... rttMs=... desync=..."
set -uo pipefail
source tools/mobile-ci/ios-lib.sh
: "${ROOM:?}"
ROLE="${ROLE:-bot}"; NAME="${NAME:-iPhone}"; MINUTES="${MINUTES:-10}"; SHOT_EVERY="${SHOT_EVERY:-60}"
NAME_Q=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$NAME")
case "$ROLE" in
  idle) Q="autojoin=$NAME_Q" ;;
  host) Q="bot&watch&host=${PLAYERS:-2}&name=$NAME_Q" ;;
  *)    Q="bot&watch&name=$NAME_Q" ;;
esac
Q="$Q&applog&noupdate&attract=off${RELAY:+&relay=$RELAY}"
boot_sim
start_at "$Q" "$ROOM"
LOG="$OUT/ios-console-join.txt"
launch "$LOG"
echo "iPhone app in room $ROOM as $NAME ($ROLE) for $MINUTES min: ?$Q"
end=$(( $(date +%s) + MINUTES * 60 )); n=0; last=0
tail -F "$LOG" 2>/dev/null | grep --line-buffered -E 'SNIPEFIGHT_APPLOG|rror' &
TAIL=$!
while [ "$(date +%s)" -lt "$end" ]; do
  sleep 5
  if [ $(( $(date +%s) - last )) -ge "$SHOT_EVERY" ]; then n=$((n+1)); last=$(date +%s); shot "join-$(printf %03d $n)"; fi
  xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "UIKitApplication:$BUNDLE" || { echo "APP NOT RUNNING (crash?)"; break; }
done
kill $TAIL 2>/dev/null
{
  echo "## iPhone app in room $ROOM ($ROLE, $MINUTES min)"; echo
  echo '```'; grep -o 'SNIPEFIGHT_APPLOG.*' "$LOG" | grep -E 'env|check|update' | head; echo '```'
  echo '```'; grep -o 'SNIPEFIGHT_APPLOG platform=.*' "$LOG" | tail -12; echo '```'
  d=$(grep -o 'desync=[0-9]*' "$LOG" | head -1); echo; echo "Desync: ${d:-none}"
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
stop_all
OUT="$OUT" bash tools/mobile-ci/dump-shots.sh
