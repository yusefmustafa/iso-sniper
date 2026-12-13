#!/usr/bin/env bash
# Shared helpers for the iOS simulator runs (sourced by ios-test.sh, ios-join.sh, ios-screens.sh).
# Needs: OUT (output folder), APP_PATH (the simulator build's App.app). DEVICE picks the simulator:
#   "iPhone"        newest plain iPhone (e.g. "iPhone 17"), the default
#   a name regex    e.g. "iPhone 17 Pro Max", "iPad Pro 13", "iPhone 16e"
: "${OUT:?}" "${APP_PATH:?}"
BUNDLE=com.snipefight.app
mkdir -p "$OUT"

# tmo SECS cmd...: run cmd, killed after SECS (a simctl call that never returns must not hang the job).
tmo() { perl -e 'my $t = shift; my $pid = fork; if (!$pid) { setpgrp; exec @ARGV; exit 127 } local $SIG{ALRM} = sub { kill "KILL", -$pid; exit 124 }; alarm $t; waitpid $pid, 0; exit($? >> 8)' "$@"; }
# app_running: is Snipefight's process up on the simulator?
app_running() { local l; for _ in 1 2; do l=$(tmo 30 xcrun simctl spawn "$UDID" launchctl list 2>/dev/null) && break; sleep 2; done; grep -q "UIKitApplication:$BUNDLE" <<< "$l"; }

pick_sim() {
  xcrun simctl list devices available -j | DEVICE="${DEVICE:-iPhone}" python3 -c '
import json,sys,re,os
want=os.environ["DEVICE"]
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    if "iOS" not in rt: continue
    ver=tuple(int(x) for x in re.findall(r"\d+", rt.split("iOS")[-1]))
    for x in devs:
        n=x["name"]
        if want=="iPhone":
            if not n.startswith("iPhone") or re.search(r"Max|Plus|SE|Pro|Air|\de\b", n): continue
            k=(bool(re.fullmatch(r"iPhone \d+", n)), ver, n)
        else:
            if not re.search(want, n): continue
            k=(True, ver, n)
        if best is None or k>best[0]: best=(k, x["udid"], n, rt)
if not best: sys.exit("no simulator matches "+want)
print(best[1]); print("Simulator:", best[2], best[3], file=sys.stderr)'
}

boot_sim() {
  UDID=$(pick_sim) || exit 1
  export UDID
  for attempt in 1 2 3; do
    xcrun simctl boot "$UDID" 2>/dev/null
    out=$(xcrun simctl bootstatus "$UDID" -b 2>&1 | tail -3); echo "$out"
    echo "$out" | grep -qi "failed" || break
    echo "Boot attempt $attempt failed; erasing the simulator"
    xcrun simctl shutdown "$UDID" 2>/dev/null; xcrun simctl erase "$UDID"
  done
  xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 2>/dev/null || true
  # Sound on in the simulator's "phone" (CI has no speakers; the web view still runs Web Audio).
  install_app "$APP_PATH"
}

install_app() { for attempt in 1 2 3; do tmo 120 xcrun simctl install "$UDID" "$1" && return 0; echo "install failed, retrying"; sleep 15; done; return 1; }

# shot NAME: a screenshot in $OUT/ios-NAME.png
shot() { for _ in 1 2; do tmo 60 xcrun simctl io "$UDID" screenshot "$OUT/ios-$1.png" >/dev/null 2>&1 && { echo "screenshot $1"; return 0; }; sleep 3; done; echo "screenshot $1 failed"; }

# launch LOGFILE: (re)starts the app with its console (the page's console lines) going to LOGFILE.
launch() {
  tmo 30 xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null
  # (stdin from /dev/null and its own session: the console stream must not tie up the CI step)
  nohup xcrun simctl launch --console-pty "$UDID" "$BUNDLE" < /dev/null > "$1" 2>&1 &
  echo $! >> "$OUT/bg.pids"
  local until=$(( $(date +%s) + 150 ))
  while [ "$(date +%s)" -lt "$until" ]; do
    app_running && { echo "app running"; return 0; }
    sleep 3
  done
  echo "app did not start within 3 minutes"; return 1
}

# start_at QUERY ROOM: installs a copy of the app that opens ./?QUERY#ROOM instead of the menu.
# (Opening a snipefight:// link from outside makes iOS ask "Open in Snipefight?", which nobody can
# tap on a CI machine; this does the same as the deep link without the prompt.)
start_at() {
  local copy="$OUT/ci-app/App.app"
  rm -rf "$OUT/ci-app"; mkdir -p "$OUT/ci-app"; cp -R "$APP_PATH" "$copy"
  printf '<!doctype html><script>location.replace("./?%s#%s")</script>' "$1" "$2" > "$copy/public/ci.html"
  python3 - "$copy/capacitor.config.json" <<'PY'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
c.setdefault('server', {})['appStartPath'] = 'ci.html'
json.dump(c, open(p, 'w'))
PY
  install_app "$copy"
}
plain_app() { install_app "$APP_PATH"; rm -rf "$OUT/ci-app"; }

# applog_last FILE: the newest in-app status line
applog_last() { grep -o 'SNIPEFIGHT_APPLOG platform=.*' "$1" | tail -1; }

# wait_log FILE REGEX SECONDS: waits until an app log line matches
wait_log() { for _ in $(seq 1 $(( $3 / 5 ))); do grep -qE "$2" "$1" 2>/dev/null && return 0; sleep 5; done; return 1; }

# Local signaling relay + a web server with the same game build (for opponent bots).
servers_up() {
  curl -sf http://localhost:4173/ >/dev/null 2>&1 && return 0
  nohup node tools/nostr-relay.cjs < /dev/null > "$OUT/relay.log" 2>&1 &
  nohup npx vite preview --outDir dist-app --port 4173 --strictPort < /dev/null > "$OUT/web-server.log" 2>&1 &
  for _ in $(seq 1 30); do curl -sf http://localhost:4173/ >/dev/null && break; sleep 1; done
}
# host_bot ROOM MINUTES [extra query]: a headless Chromium bot hosts ROOM and starts once someone joins.
host_bot() {
  servers_up
  BOT_BROWSER_ARGS="--disable-features=WebRtcHideLocalIpsWithMdns" nohup node tools/bot.cjs "http://localhost:4173/#$1" \
    --query "host=2&relay=ws://localhost:7777${3:+&$3}" --level normal --minutes "$2" < /dev/null > "$OUT/host-bot-$1.log" 2>&1 &
  echo "Host bot waiting in room $1"
}

# Touch driver (tools/ios-touch, an XCUITest that taps/drags on the simulator screen):
#   touch_start; touch tap 0.5 0.5; touch text "Tutorial"; touch drag 0.2 0.6 0.3 0.6 2; touch_stop
# Each `touch` waits for the command to finish (60 s at most) and prints its result.
TOUCH_DIR="$OUT/touch"
touch_start() {
  command -v xcodegen >/dev/null || brew install xcodegen >/dev/null 2>&1
  mkdir -p "$TOUCH_DIR"; : > "$TOUCH_DIR/commands.txt"; : > "$TOUCH_DIR/done.txt"; TOUCH_N=0
  (cd tools/ios-touch && xcodegen generate --quiet) || return 1
  xcodebuild build-for-testing -project tools/ios-touch/TouchDriver.xcodeproj -scheme Driver \
    -destination "id=$UDID" -derivedDataPath build/touch CODE_SIGNING_ALLOWED=YES > "$OUT/touch-build.log" 2>&1 \
    || { echo "touch driver build failed"; grep -E 'error:' "$OUT/touch-build.log" | head; return 1; }
  TEST_RUNNER_TOUCH_DIR="$TOUCH_DIR" nohup xcodebuild test-without-building -project tools/ios-touch/TouchDriver.xcodeproj -scheme Driver \
    -destination "id=$UDID" -derivedDataPath build/touch < /dev/null > "$OUT/touch-run.log" 2>&1 &
  TOUCH_PID=$!
  # (On a slow CI Mac the test runner can take minutes to come up: give it four tries.)
  for _ in 1 2 3 4; do touch_cmd shot touch-ready >/dev/null && { echo "touch driver ready"; return 0; }; [ -n "${TOUCH_PID:-}" ] || break; done
  echo "touch driver did not start"; tail -30 "$OUT/touch-run.log"; return 1
}
touch_cmd() {
  [ -n "${TOUCH_PID:-}" ] || { echo "no touch driver"; return 1; }
  echo "$*" >> "$TOUCH_DIR/commands.txt"; TOUCH_N=$((TOUCH_N+1))
  for _ in $(seq 1 225); do
    r=$(grep "^done $TOUCH_N " "$TOUCH_DIR/done.txt" 2>/dev/null | cut -d' ' -f3-)
    [ -n "$r" ] && { echo "touch $* -> $r"; [ "$r" != missing ]; return; }
    kill -0 "$TOUCH_PID" 2>/dev/null || { echo "touch driver exited"; tail -20 "$OUT/touch-run.log"; TOUCH_PID=; return 1; }
    sleep 0.2
  done
  echo "touch $* -> timeout"; return 1
}
touch_stop() { [ -n "${TOUCH_PID:-}" ] && { echo quit >> "$TOUCH_DIR/commands.txt"; sleep 3; kill "$TOUCH_PID" 2>/dev/null; TOUCH_PID=; }; }
# Copies the driver's screenshots into $OUT as ios-NAME.png (dump-shots prints them).
# (XCUIScreen shots come in portrait framing: turn them so the landscape game is upright.)
touch_shots() { for f in "$TOUCH_DIR"/*.png; do [ -e "$f" ] || continue; g="$OUT/ios-$(basename "$f")"; mv "$f" "$g"
  w=$(sips -g pixelWidth "$g" | awk '/pixelWidth/{print $2}'); h=$(sips -g pixelHeight "$g" | awk '/pixelHeight/{print $2}')
  [ "$h" -gt "$w" ] && sips -r 90 "$g" >/dev/null; done; }

# Everything this run started, stopped, and the simulator shut down (left running, the CI Mac's
# end-of-job cleanup has hung on them).
stop_all() {
  touch_stop
  for p in $(cat "$OUT/bg.pids" 2>/dev/null); do kill "$p" 2>/dev/null; done
  pkill -f 'simctl launch' 2>/dev/null; pkill -f 'tools/bot.cjs' 2>/dev/null; pkill -f 'nostr-relay.cjs' 2>/dev/null
  pkill -f 'vite preview' 2>/dev/null; pkill -f 'https-server.py' 2>/dev/null; pkill -f 'xcodebuild test-without-building' 2>/dev/null
  pkill -f 'while sleep 30' 2>/dev/null
  tmo 60 xcrun simctl shutdown all 2>/dev/null; echo "stopped everything"
}
