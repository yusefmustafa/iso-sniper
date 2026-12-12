#!/usr/bin/env bash
# Shared helpers for the iOS simulator runs (sourced by ios-test.sh, ios-join.sh, ios-screens.sh).
# Needs: OUT (output folder), APP_PATH (the simulator build's App.app). DEVICE picks the simulator:
#   "iPhone"        newest plain iPhone (e.g. "iPhone 17"), the default
#   a name regex    e.g. "iPhone 17 Pro Max", "iPad Pro 13", "iPhone 16e"
: "${OUT:?}" "${APP_PATH:?}"
BUNDLE=com.snipefight.app
mkdir -p "$OUT"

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

install_app() { for attempt in 1 2 3; do xcrun simctl install "$UDID" "$1" && return 0; echo "install failed, retrying"; sleep 15; done; return 1; }

# shot NAME: a screenshot in $OUT/ios-NAME.png
shot() { xcrun simctl io "$UDID" screenshot "$OUT/ios-$1.png" >/dev/null 2>&1 && echo "screenshot $1"; }

# launch LOGFILE: (re)starts the app with its console (the page's console lines) going to LOGFILE.
launch() {
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null
  xcrun simctl launch --console-pty "$UDID" "$BUNDLE" > "$1" 2>&1 &
  for _ in $(seq 1 90); do
    xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "UIKitApplication:$BUNDLE" && { echo "app running"; return 0; }
    sleep 2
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

# Maestro (real taps and drags on the simulator screen): maestro_run FLOW [extra -e args]
maestro_run() {
  local flow="$1"; shift
  [ -x "$HOME/.maestro/bin/maestro" ] || { echo "maestro not installed"; return 1; }
  # The first run builds and starts Maestro's XCTest driver on the simulator: slow on CI Macs.
  export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-240000}"
  # (A hung flow must not eat the job: at most MAESTRO_LIMIT seconds, default 6 min.)
  echo "maestro: $flow"
  perl -e 'alarm shift; exec @ARGV' "${MAESTRO_LIMIT:-360}" "$HOME/.maestro/bin/maestro" --device "$UDID" test --no-ansi -e OUT="$OUT" "$@" "tools/mobile-ci/maestro/$flow.yaml" > "$OUT/maestro-$flow.log" 2>&1
  echo "maestro $flow exit $?"; tail -40 "$OUT/maestro-$flow.log"
}

# Local signaling relay + a web server with the same game build (for opponent bots).
servers_up() {
  curl -sf http://localhost:4173/ >/dev/null 2>&1 && return 0
  node tools/nostr-relay.cjs > "$OUT/relay.log" 2>&1 &
  npx vite preview --outDir dist-app --port 4173 --strictPort > "$OUT/web-server.log" 2>&1 &
  for _ in $(seq 1 30); do curl -sf http://localhost:4173/ >/dev/null && break; sleep 1; done
}
# host_bot ROOM MINUTES [extra query]: a headless Chromium bot hosts ROOM and starts once someone joins.
host_bot() {
  servers_up
  BOT_BROWSER_ARGS="--disable-features=WebRtcHideLocalIpsWithMdns" node tools/bot.cjs "http://localhost:4173/#$1" \
    --query "host=2&relay=ws://localhost:7777${3:+&$3}" --level normal --minutes "$2" > "$OUT/host-bot-$1.log" 2>&1 &
  echo "Host bot waiting in room $1"
}
