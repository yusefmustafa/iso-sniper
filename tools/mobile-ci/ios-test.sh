#!/usr/bin/env bash
# The iPhone app's full simulator test (GitHub macOS runner, see .github/workflows/ios.yml).
# Real taps and drags go through Maestro (tools/mobile-ci/maestro/*.yaml); opponents are headless
# Chromium bots on the same runner, talking to the app over real WebRTC.
#   1  cold start: logo intro, menu
#   2  menu + tutorial with real thumbs (move, sprint, roll, card, shoot, aim)
#   3  pause menu, Settings, profile photo picker (Take Photo must not crash), Controls
#   4  rotation (landscape only), home button and back
#   5  online match vs a bot with real thumbs, home button mid-match and back
#   6  a whole Blitz series vs a bot (the app plays as a bot so it can win or lose for real)
#   7  live update: a newer build on "the site" -> the app switches to it, native bridge still there
# Results: job summary table (PASS/FAIL), screenshots in the log (tools/mobile-ci/shots-from-log.cjs).
set -uo pipefail
source tools/mobile-ci/ios-lib.sh
: "${ROOM:=ci$RANDOM$RANDOM}"
RELAY="relay=ws://localhost:7777"
RESULTS=()
FAILED=0
check() { # check "name" <command...>: records PASS/FAIL
  local name="$1"; shift
  if "$@"; then RESULTS+=("| $name | PASS |"); echo "PASS $name"; else RESULTS+=("| $name | **FAIL** |"); echo "FAIL $name"; FAILED=1; fi
}
alive() { xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "UIKitApplication:$BUNDLE"; }
has() { grep -qE "$2" "$1" 2>/dev/null; }
crashes() { ls ~/Library/Logs/DiagnosticReports/ 2>/dev/null | grep -i -E '^App[-_.]' || true; }

# ONLY="5 7" runs just those parts (1 and the setup always run).
# Machine load every 30 s (a run that wedges the Mac shows what was eating it).
( while sleep 30; do echo "$(date +%H:%M:%S) $(sysctl -n vm.loadavg) free=$(vm_stat | awk '/Pages free/{print $3*16/1024"MB"}') top: $(ps -Ao rss=,comm= | sort -rn | head -4 | awk '{printf "%dMB %s; ", $1/1024, $2}')"; done > "$OUT/load.log" 2>&1 & )
stamp() { echo "== $(date +%H:%M:%S) $*"; }
part() { [ -z "${ONLY:-}" ] || [[ " $ONLY " == *" $1 "* ]]; }
boot_sim
if [ -x "$HOME/.maestro/bin/maestro" ]; then MAESTRO=1; else MAESTRO=0; echo "No Maestro: touch steps skipped"; fi

# 1) Cold start.
launch "$OUT/ios-console-menu.txt"
sleep 8; shot 01-intro
sleep 14; shot 02-menu
check "Cold start reaches the menu, app alive" alive

# 2-4) Real touch on the menu and in the tutorial.
if [ "$MAESTRO" = 1 ] && part 2; then
  maestro_run menu-tutorial
  check "Tutorial with real touches, app alive" alive
  maestro_run settings-photo
  check "Settings + photo picker (Take Photo), app alive" alive
  maestro_run rotate
  check "Rotation, app alive" alive
  maestro_run background -e STEP=b1
  check "Home button and back (menu), app alive" alive
fi

# 5) Online match with real thumbs.
servers_up
if part 5; then
host_bot "${ROOM}h" 8
start_at "autojoin=Tester&applog&noupdate&attract=off&$RELAY" "${ROOM}h"
LOG5="$OUT/ios-console-online.txt"
launch "$LOG5"
wait_log "$LOG5" 'APPLOG platform=.*peers=1' 120; shot 10-joined
check "Online: joined the bot's room over WebRTC" has "$LOG5" 'APPLOG platform=ios .*peers=1'
wait_log "$LOG5" 'mode=online.*phase=playing' 90; shot 11-playing
check "Online: match running" has "$LOG5" 'mode=online.*phase=playing'
if [ "$MAESTRO" = 1 ]; then
  maestro_run fight -e STEP=f1 -e ROUNDS=6
  shot 12-after-fight
  maestro_run background -e STEP=b2
  sleep 15; shot 13-after-background
  check "Online: app pause/resume events" has "$LOG5" 'APPLOG app resume'
  tail_after_resume=$(awk '/APPLOG app resume/{f=1} f' "$LOG5" | grep 'APPLOG platform' | tail -1)
  echo "after resume: $tail_after_resume"
  check "Online: still connected after the home button" bash -c "echo '$tail_after_resume' | grep -q 'peers=1'"
  check "Online: sound running again after the home button" bash -c "echo '$tail_after_resume' | grep -q 'audio=running'"
fi
check "Online: no desync" bash -c "! grep -q 'desync=[0-9]' '$LOG5'"
check "Online part, app alive" alive
fi

# 6) A whole Blitz series (first to 3), the app playing as a bot.
if part 6; then
host_bot "${ROOM}s" 20
start_at "bot&watch&name=Tester&applog&noupdate&attract=off&$RELAY" "${ROOM}s"
LOG6="$OUT/ios-console-series.txt"
launch "$LOG6"
for i in $(seq 1 16); do
  sleep 60; shot "2$(printf %02d $i)-series"
  applog_last "$LOG6"
  has "$LOG6" 'seriesDone=true' && break
done
sleep 6; shot 299-series-end
check "Blitz series played to the end" has "$LOG6" 'seriesDone=true'
check "Blitz series: no desync" bash -c "! grep -q 'desync=[0-9]' '$LOG6'"
fps=$(grep -o 'APPLOG platform=ios mode=online.*' "$LOG6" | grep -o 'fps=[0-9.]*' | cut -d= -f2 | sort -n | awk '{a[NR]=$1} END{if(NR) print "min " a[1] ", median " a[int((NR+1)/2)] ", max " a[NR]}')
echo "Series fps: $fps"
fi

# 7) Live update: a "site" with a newer build of the game -> the app switches to it.
if part 7; then
LIVE="$OUT/live-site"; rm -rf "$LIVE"; cp -R dist-app "$LIVE"
python3 - "$LIVE/version.json" <<'PY'
import json, sys
p = sys.argv[1]; v = json.load(open(p)); v['build'] = 'ci-newer'; v['built'] += 60000; json.dump(v, open(p, 'w'))
PY
(cd "$LIVE" && python3 -m http.server 4174 > "$OUT/live-site.log" 2>&1 &)
sleep 2
start_at "applog&attract=off&updatesite=http://localhost:4174/" "${ROOM}u"
# CI only: let the test copy navigate to http://localhost:4174 (the real app only goes to https://snipefight.com).
python3 - "$OUT/ci-app/App.app" <<'PY'
import json, plistlib, sys
app = sys.argv[1]
c = json.load(open(app + '/capacitor.config.json')); c.setdefault('server', {}).setdefault('allowNavigation', []).append('localhost'); json.dump(c, open(app + '/capacitor.config.json', 'w'))
with open(app + '/Info.plist', 'rb') as f: p = plistlib.load(f)
p['NSAppTransportSecurity'] = {'NSAllowsLocalNetworking': True}
with open(app + '/Info.plist', 'wb') as f: plistlib.dump(p, f)
PY
install_app "$OUT/ci-app/App.app"
LOG7="$OUT/ios-console-update.txt"
launch "$LOG7"
sleep 25; shot 30-live-update
grep 'APPLOG update\|APPLOG env' "$LOG7" | head -5
check "Live update: the app saw the newer build and switched" has "$LOG7" 'APPLOG update .*switching to the live site'
check "Live update: the live page runs inside the app with the native bridge" has "$LOG7" 'APPLOG env .*origin=http://localhost:4174'
plain_app
fi

c=$(crashes); [ -n "$c" ] && { echo "Crash reports:"; echo "$c"; for f in $c; do head -60 ~/Library/Logs/DiagnosticReports/$f; done; }
check "No crash reports" test -z "$c"

{
  echo "## iPhone simulator test"; echo
  echo "| Check | Result |"; echo "| --- | --- |"
  printf '%s\n' "${RESULTS[@]}"
  echo; echo "Blitz series frame rate in the simulator: ${fps:-n/a} (simulator, not a phone)"
  echo; echo '```'; grep -h 'SNIPEFIGHT_APPLOG' "$LOG5" "$LOG6" "$LOG7" 2>/dev/null | grep -v 'platform=' | head -20; echo '```'
  echo; echo "Last app status lines (series):"; echo '```'; grep -o 'SNIPEFIGHT_APPLOG platform=.*' "$LOG6" | tail -8; echo '```'
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "== machine load"; tail -40 "$OUT/load.log"
for f in "$OUT"/host-bot-*.log; do [ -e "$f" ] && { echo "== $(basename "$f")"; tail -25 "$f"; }; done
for f in "$OUT"/ios-console-*.txt; do [ -e "$f" ] && { echo "== $(basename "$f") (app log lines)"; grep -o 'SNIPEFIGHT_APPLOG.*' "$f" | grep -vE 'platform=' | head -10; grep -iE 'error|exception' "$f" | grep -v RENDER | head -15; }; done
OUT="$OUT" bash tools/mobile-ci/dump-shots.sh
exit $FAILED
