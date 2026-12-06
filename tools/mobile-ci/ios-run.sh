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

# 1) Cold start to the menu (logo intro first).
launch "$OUT/ios-console-menu.txt"
sleep 8; shot 1-intro
sleep 14; shot 2-menu

# 2) Join the bot's room. (A snipefight:// link opened from outside makes iOS ask "Open in
# Snipefight?", which nobody can tap here, so this run starts the app on a small page instead
# that goes to ./?autojoin=Tester&applog#ROOM. Deep links themselves are tested on Android.)
bash tools/mobile-ci/host-bot.sh
APP_COPY="$OUT/ci-app/App.app"
rm -rf "$OUT/ci-app"; mkdir -p "$OUT/ci-app"; cp -R "$APP_PATH" "$APP_COPY"
printf '<!doctype html><script>location.replace("./?autojoin=Tester&applog&attract=off&relay=ws://localhost:7777#%s")</script>' "$ROOM" > "$APP_COPY/public/ci.html"
python3 - "$APP_COPY/capacitor.config.json" <<'PY'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
c.setdefault('server', {})['appStartPath'] = 'ci.html'
json.dump(c, open(p, 'w'))
PY
xcrun simctl install "$UDID" "$APP_COPY"
launch "$OUT/ios-console.txt"
sleep 20; shot 3-joined
sleep 25; shot 4-match
sleep 25; shot 5-match-later
sleep 10
xcrun simctl install "$UDID" "$APP_PATH" # put the plain build back
rm -rf "$OUT/ci-app"

bash tools/mobile-ci/summary.sh iOS "$OUT/ios-console.txt"
