#!/usr/bin/env bash
# The iPhone app's simulator test, one part per workflow step (.github/workflows/ios.yml), so a
# part that hangs shows which one it is.  bash tools/mobile-ci/ios-test.sh <part>
#   boot     pick + boot the simulator, install the app, start the touch driver (tools/ios-touch)
#   cold     cold start: logo intro, menu
#   touch    real taps/drags: name, tutorial (move, sprint, roll, card, shoot, aim), pause menu,
#            settings, photo picker (Take Photo must not crash), rotation, home button and back
#   online   online match vs a bot with real thumbs, home button mid-match and back
#   series   a whole Blitz series vs a bot (the app plays as a bot so it can win or lose for real)
#   update   a newer build on "the site" -> the app switches to it, native bridge still there
#   report   PASS/FAIL table on the run page, logs, screenshots into the job log
set -uo pipefail
source tools/mobile-ci/ios-lib.sh
PART="${1:?part}"
RES="$OUT/results.txt"; touch "$RES"
RELAY="relay=ws://localhost:7777"
ROOM=$(cat "$OUT/room" 2>/dev/null || { r="ci$RANDOM$RANDOM"; echo "$r" > "$OUT/room"; echo "$r"; })
[ "$PART" != boot ] && { UDID=$(cat "$OUT/udid"); export UDID; TOUCH_PID=$(cat "$OUT/touch.pid" 2>/dev/null); TOUCH_N=$(wc -l < "$TOUCH_DIR/commands.txt" 2>/dev/null | tr -d ' '); }
check() { local name="$1"; shift; if "$@"; then echo "| $name | PASS |" >> "$RES"; echo "PASS $name"; else echo "| $name | **FAIL** |" >> "$RES"; echo "FAIL $name"; fi; }
alive() { app_running; }
has() { grep -qE "$2" "$1" 2>/dev/null; }
t() { touch_cmd "$@" || true; }
stamp() { echo "== $(date +%H:%M:%S) $*"; }

case "$PART" in
boot)
  ( exec < /dev/null; while sleep 30; do echo "$(date +%H:%M:%S) load $(sysctl -n vm.loadavg) free=$(vm_stat | awk '/Pages free/{printf "%dMB", $3*16/1024}') $(ps -Ao rss=,comm= | sort -rn | head -4 | awk '{printf "%dMB %s; ", $1/1024, $2}')"; done > "$OUT/load.log" 2>&1 & )
  boot_sim; echo "$UDID" > "$OUT/udid"
  [ -n "${NO_TOUCH:-}" ] && exit 0 # (recordings: the app taps itself)
  stamp "touch driver"
  if touch_start; then echo "$TOUCH_PID" > "$OUT/touch.pid"; check "Touch driver running" true; else check "Touch driver running" false; fi
  ;;
cold)
  stamp launch
  launch "$OUT/ios-console-menu.txt"
  sleep 8; shot 01-intro
  sleep 14; shot 02-menu
  check "Cold start reaches the menu" test -s "$OUT/ios-02-menu.png"
  check "Cold start, app alive" alive
  ;;
touch)
  t shot t01-menu
  t text "Type a name"; t type Tester; t tap 0.5 0.04
  t shot t02-name
  t text Tutorial; sleep 5; t shot t03-move-step
  t drag 0.22 0.65 0.29 0.62 3; t drag 0.22 0.65 0.29 0.68 3; t shot t04-after-move
  t drag 0.20 0.65 0.40 0.65 4; t drag 0.20 0.65 0.40 0.60 4; t shot t05-after-sprint
  for _ in 1 2 3; do t tap 0.857 0.79; sleep 1.5; done; t shot t06-after-roll
  t text Continue; sleep 1; t shot t07-after-card
  for _ in 1 2 3 4; do t tap 0.746 0.807; sleep 1.5; done; t shot t08-after-shoot
  t hold 0.855 0.543 2; t shot t09-after-aim
  check "Tutorial with real touches, app alive" alive
  t tap 0.11 0.08; sleep 1; t shot s01-pause
  t text Settings; sleep 2; t shot s02-settings
  t text Done; t text Back; t tap 0.11 0.08; sleep 1
  t text "Skip tutorial"; t text "Leave match"; sleep 3; t shot s03-menu-again
  t text "Add a photo"; sleep 2; t shot s04-photo-picker
  t text "Take Photo"; sleep 3; t shot s05-take-photo
  t text Cancel; t text Cancel; sleep 1
  check "Photo picker + Take Photo, app alive" alive
  t text Controls; sleep 2; t shot s06-controls; t tap 0.5 0.04
  t orient portrait; sleep 2; t shot r01-portrait
  t orient right; sleep 2; t shot r02-landscape-right
  t orient left; sleep 2; t shot r03-landscape-left
  check "Rotation (stays landscape), app alive" alive
  t home; sleep 5; t shot b01-home-screen; t activate; sleep 4; t shot b02-back
  check "Home button and back on the menu, app alive" alive
  touch_shots
  ;;
online)
  servers_up
  host_bot "${ROOM}h" 8
  start_at "autojoin=Tester&applog&noupdate&attract=off&$RELAY" "${ROOM}h"
  L="$OUT/ios-console-online.txt"
  launch "$L"
  wait_log "$L" 'APPLOG platform=.*peers=1' 120; shot 10-joined
  check "Online: joined the bot's room over WebRTC" has "$L" 'APPLOG platform=ios .*peers=1'
  wait_log "$L" 'mode=online.*phase=playing' 90; shot 11-playing
  check "Online: match running" has "$L" 'mode=online.*phase=playing'
  for _ in 1 2 3 4 5 6; do
    t drag 0.22 0.65 0.32 0.55 1.5; t tap 0.746 0.807; t tap 0.746 0.807; t drag 0.22 0.65 0.14 0.72 1.5; t hold 0.855 0.543 1.5; t tap 0.857 0.79
  done
  t shot f01-fight
  t home; sleep 15; t shot f02-home; t activate; sleep 15; t shot f03-back
  check "Online: app pause/resume events" has "$L" 'APPLOG app resume'
  after=$(awk '/APPLOG app resume/{f=1} f' "$L" | grep 'APPLOG platform' | tail -1); echo "after resume: $after"
  check "Online: still connected after the home button" grep -q 'peers=1' <<< "$after"
  check "Online: sound running again after the home button" grep -q 'audio=running' <<< "$after"
  check "Online: no desync" bash -c "! grep -q 'desync=[0-9]' '$L'"
  check "Online part, app alive" alive
  touch_shots
  ;;
series)
  servers_up
  host_bot "${ROOM}s" 20
  start_at "bot&watch&name=Tester&applog&noupdate&attract=off&$RELAY" "${ROOM}s"
  L="$OUT/ios-console-series.txt"
  launch "$L"
  for i in $(seq 1 16); do
    sleep 60; shot "2$(printf %02d "$i")-series"; applog_last "$L"
    has "$L" 'seriesDone=true' && break
  done
  sleep 6; shot 299-series-end
  check "Blitz series played to the end" has "$L" 'seriesDone=true'
  check "Blitz series: no desync" bash -c "! grep -q 'desync=[0-9]' '$L'"
  fps=$(grep -o 'APPLOG platform=ios mode=online.*' "$L" | grep -o 'fps=[0-9.]*' | cut -d= -f2 | sort -n | awk '{a[NR]=$1} END{if(NR) print "min " a[1] ", median " a[int((NR+1)/2)] ", max " a[NR]}')
  echo "Series frame rate (simulator): ${fps:-n/a}" | tee "$OUT/fps.txt"
  ;;
update)
  # A "live site" with a newer build, over HTTPS with a certificate the simulator trusts (the app's
  # page is a secure origin: WebKit won't fetch plain http from it).
  LIVE="$OUT/live-site"; rm -rf "$LIVE"; cp -R dist-app "$LIVE"
  python3 - "$LIVE/version.json" <<'PY'
import json, sys
p = sys.argv[1]; v = json.load(open(p)); v['build'] = 'ci-newer'; v['built'] += 60000; json.dump(v, open(p, 'w'))
PY
  C="$OUT/certs"; mkdir -p "$C"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Snipefight CI root" -keyout "$C/ca.key" -out "$C/ca.pem" \
    -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" -keyout "$C/site.key" -out "$C/site.csr" 2>/dev/null
  printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > "$C/ext.cnf"
  openssl x509 -req -in "$C/site.csr" -CA "$C/ca.pem" -CAkey "$C/ca.key" -CAcreateserial -days 2 -extfile "$C/ext.cnf" -out "$C/site.pem" 2>/dev/null
  tmo 60 xcrun simctl keychain "$UDID" add-root-cert "$C/ca.pem" && echo "CI root certificate trusted by the simulator"
  cat > "$OUT/https-server.py" <<'PY'
import http.server, ssl, sys, os
os.chdir(sys.argv[1])
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):  # like GitHub Pages: any page may read version.json
        self.send_header('Access-Control-Allow-Origin', '*'); super().end_headers()
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 4174), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(sys.argv[2], sys.argv[3])
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
srv.serve_forever()
PY
  nohup python3 "$OUT/https-server.py" "$LIVE" "$C/site.pem" "$C/site.key" < /dev/null > "$OUT/live-site.log" 2>&1 &
  echo $! >> "$OUT/bg.pids"; sleep 2
  curl -s --cacert "$C/ca.pem" https://127.0.0.1:4174/version.json; echo
  start_at "applog&attract=off&updatesite=https://127.0.0.1:4174/" "${ROOM}u"
  # CI only: the test copy may go to localhost (the real app only goes to https://snipefight.com).
  python3 - "$OUT/ci-app/App.app" <<'PY'
import json, sys
app = sys.argv[1]
c = json.load(open(app + '/capacitor.config.json')); c.setdefault('server', {}).setdefault('allowNavigation', []).extend(['localhost', '127.0.0.1']); json.dump(c, open(app + '/capacitor.config.json', 'w'))
PY
  install_app "$OUT/ci-app/App.app"
  L="$OUT/ios-console-update.txt"
  launch "$L"
  sleep 25; shot 30-live-update
  grep -o 'SNIPEFIGHT_APPLOG \(update\|env\).*' "$L" | head -5
  check "Live update: the app saw the newer build and switched" has "$L" 'APPLOG update .*switching to the live site'
  check "Live update: the live page runs in the app with the native bridge" has "$L" 'APPLOG env .*origin=https://127.0.0.1:4174'
  plain_app
  ;;
report)
  c=$(ls ~/Library/Logs/DiagnosticReports/ 2>/dev/null | grep -iE '^App[-_.]' || true)
  [ -n "$c" ] && { echo "Crash reports:"; for f in $c; do head -60 ~/Library/Logs/DiagnosticReports/$f; done; }
  check "No crash reports" test -z "$c"
  {
    echo "## iPhone simulator test"; echo
    echo "| Check | Result |"; echo "| --- | --- |"; cat "$RES"
    echo; cat "$OUT/fps.txt" 2>/dev/null
    echo; echo '```'; cat "$OUT"/ios-console-*.txt 2>/dev/null | grep -o 'SNIPEFIGHT_APPLOG.*' | grep -v 'platform=' | head -20; echo '```'
    echo; echo "Last status lines:"; echo '```'; cat "$OUT"/ios-console-series.txt "$OUT"/ios-console-online.txt 2>/dev/null | grep -o 'SNIPEFIGHT_APPLOG platform=.*' | tail -8; echo '```'
  } | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  echo "== machine load"; tail -30 "$OUT/load.log" 2>/dev/null
  for f in "$OUT"/host-bot-*.log; do [ -e "$f" ] && { echo "== $(basename "$f")"; tail -20 "$f"; }; done
  for f in "$OUT"/ios-console-*.txt; do [ -e "$f" ] && { echo "== $(basename "$f")"; grep -iE 'error|exception' "$f" | grep -v RENDER | head -12; }; done
  echo "== touch driver"; tail -15 "$OUT/touch-run.log" 2>/dev/null
  stop_all
  OUT="$OUT" bash tools/mobile-ci/dump-shots.sh
  ! grep -q FAIL "$RES"
  ;;
esac
exit 0
