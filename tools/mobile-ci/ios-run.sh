#!/usr/bin/env bash
# Runs the simulator build on an iPhone simulator (GitHub macOS runner): screenshots the menu,
# then deep-links the app into a room hosted by a bot and records an online match.
# Screenshots + logs land in $OUT (uploaded as the run's artifact).
set -uo pipefail
: "${ROOM:?}" "${OUT:?}" "${APP_PATH:?}"
BUNDLE=com.snipefight.app

# Newest standard iPhone (e.g. "iPhone 17"; not Pro Max / Plus / Air / e: a typical phone size).
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    if "iOS" not in rt: continue
    ver=tuple(int(x) for x in re.findall(r"\d+", rt.split("iOS")[-1]))
    for x in devs:
        n=x["name"]
        if n.startswith("iPhone") and not re.search(r"Max|Plus|SE|\be\b", n):
            plain=bool(re.fullmatch(r"iPhone \d+", n))  # a standard model, e.g. "iPhone 17"
            k=(plain, ver, n)
            if best is None or k>best[0]: best=(k, x["udid"], n, rt)
print(best[1]); print(best[2], best[3], file=sys.stderr)')
echo "Simulator $UDID"
boot() { xcrun simctl boot "$UDID" 2>/dev/null; xcrun simctl bootstatus "$UDID" -b 2>&1 | tail -3; }
# A fresh runner's simulator sometimes fails its first-boot data migration: erase and boot again.
for attempt in 1 2 3; do
  out=$(boot); echo "$out"
  echo "$out" | grep -qi "failed" || break
  echo "Boot attempt $attempt failed; erasing the simulator"
  xcrun simctl shutdown "$UDID" 2>/dev/null; xcrun simctl erase "$UDID"
done
plutil -p "$APP_PATH/Info.plist" | grep -E 'CFBundleIdentifier|CFBundleURLSchemes' -A1 || true
xcrun simctl status_bar "$UDID" override --time 9:41 || true
for attempt in 1 2 3; do xcrun simctl install "$UDID" "$APP_PATH" && break; echo "install failed, retrying"; sleep 15; done
shot() { xcrun simctl io "$UDID" screenshot "$OUT/ios-$1.png" >/dev/null 2>&1; echo "screenshot $1"; }

# Starts the app in the background with its stdout (Capacitor prints the page's console lines
# there) going to $2, and waits until it is running.
launch() {
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null
  xcrun simctl launch --console-pty "$UDID" "$BUNDLE" > "$1" 2>&1 &
  for _ in $(seq 1 90); do
    xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "$BUNDLE" && { echo "app running"; return; }
    sleep 2
  done
  echo "app did not start within 3 minutes"
}

# RECORD=1 (workflow input): screen videos of the menu and of the match, and in the match the
# app plays as a bot (?bot&watch) so both players fight on camera.
rec_start() { [ "${RECORD:-0}" = 1 ] || return 0; xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/ios-$1.mov" > "$OUT/rec-$1.log" 2>&1 & REC_PID=$!; sleep 2; }
rec_stop() { [ -n "${REC_PID:-}" ] || return 0; kill -INT "$REC_PID"; wait "$REC_PID" 2>/dev/null; REC_PID=; }

# 1) Cold start to the menu (logo intro first).
rec_start video-1-menu
launch "$OUT/ios-console-menu.txt"
sleep 8; shot 1-intro
sleep 14; shot 2-menu
[ "${RECORD:-0}" = 1 ] && sleep 10
rec_stop

# 2) Join the bot's room. (A snipefight:// link opened from outside makes iOS ask "Open in
# Snipefight?", which nobody can tap here, so this run starts the app on a small page instead
# that goes to ./?autojoin=Tester&applog#ROOM. Deep links themselves are tested on Android.)
bash tools/mobile-ci/host-bot.sh
APP_COPY="$OUT/ci-app/App.app"
rm -rf "$OUT/ci-app"; mkdir -p "$OUT/ci-app"; cp -R "$APP_PATH" "$APP_COPY"
JOIN="autojoin=Tester"; [ "${RECORD:-0}" = 1 ] && JOIN="bot&watch&name=Tester"
printf '<!doctype html><script>location.replace("./?%s&applog&attract=off&relay=ws://localhost:7777#%s")</script>' "$JOIN" "$ROOM" > "$APP_COPY/public/ci.html"
python3 - "$APP_COPY/capacitor.config.json" <<'PY'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
c.setdefault('server', {})['appStartPath'] = 'ci.html'
json.dump(c, open(p, 'w'))
PY
xcrun simctl install "$UDID" "$APP_COPY"
rec_start video-2-match
launch "$OUT/ios-console.txt"
sleep 20; shot 3-joined
sleep 25; shot 4-match
sleep 25; shot 5-match-later
sleep 10
[ "${RECORD:-0}" = 1 ] && sleep 30
rec_stop
xcrun simctl install "$UDID" "$APP_PATH" # put the plain build back
rm -rf "$OUT/ci-app"

bash tools/mobile-ci/summary.sh iOS "$OUT/ios-console.txt"

# Videos into the job log too (artifacts can't always be downloaded): 960x540 H.264, base64 lines
# "VID <name> <part>", rebuilt by tools/mobile-ci/shots-from-log.cjs.
for v in "$OUT"/ios-video-*.mov; do
  [ -e "$v" ] || continue
  name=$(basename "$v" .mov)
  avconvert --source "$v" --preset Preset960x540 --output "$OUT/$name.mp4" --replace >/dev/null 2>&1 || cp "$v" "$OUT/$name.mp4"
  ls -la "$OUT/$name.mp4"
  base64 < "$OUT/$name.mp4" | tr -d '\n' | fold -w 8000 | sed "s/^/VID $name /"
  echo
done
