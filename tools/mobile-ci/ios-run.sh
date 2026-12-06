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

# --console-pty: the app's stdout (Capacitor prints the page's console lines there) into a file.
xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE" > "$OUT/ios-console.txt" 2>&1 &
sleep 8; shot 1-intro
sleep 14; shot 2-menu

bash tools/mobile-ci/host-bot.sh
sleep 5
xcrun simctl openurl "$UDID" "snipefight://join/$ROOM?autojoin=Tester&applog"
sleep 20; shot 3-joined
sleep 25; shot 4-match
sleep 25; shot 5-match-later
sleep 10

bash tools/mobile-ci/summary.sh iOS "$OUT/ios-console.txt"
