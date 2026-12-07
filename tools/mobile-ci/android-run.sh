#!/usr/bin/env bash
# Runs inside the Android emulator (reactivecircus/android-emulator-runner): installs the debug
# APK, screenshots the menu, then deep-links the app into a room hosted by a bot and records an
# online match. Screenshots + logs land in $OUT (uploaded as the run's artifact).
set -uo pipefail
: "${ROOM:?}" "${OUT:?}"
APK=android/app/build/outputs/apk/debug/app-debug.apk
PKG=com.snipefight.app
# The emulator draws WebGL in software, so it is slow; keep "isn't responding" dialogs (usually the
# launcher behind the game) off the screenshots.
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put global anr_show_background 0 || true
adb shell settings put secure immersive_mode_confirmations confirmed || true # the one-time "Viewing full screen" tip
shot() { adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1; sleep 1; adb exec-out screencap -p > "$OUT/android-$1.png"; echo "screenshot $1"; }

adb install -r "$APK"
adb logcat -c
adb logcat -v time > "$OUT/android-logcat.txt" 2>&1 &
adb shell getprop ro.build.version.release
adb shell dumpsys package com.google.android.webview | grep -m1 versionName || true

# 1) Cold start to the menu (logo intro first).
adb shell am start -W -n "$PKG/.MainActivity"
sleep 8; shot 1-intro
sleep 14; shot 2-menu

# 2) Join the bot's room through a deep link, as a player named Tester, with the in-app log on.
bash tools/mobile-ci/host-bot.sh
sleep 5
# (relay: 10.0.2.2 is the emulator's name for the runner, where the local relay listens; the CI
# APK allows that plain ws:// link, see mobile.yml. attract=off: no menu reel behind the lobby; the emulator draws WebGL in software and is slow.)
join() { adb shell am start -W -a android.intent.action.VIEW -d "'snipefight://join/$ROOM?autojoin=Tester&applog&attract=off&relay=ws://10.0.2.2:7777&try=$1'" "$PKG"; }
join 1
# The software-drawn emulator is slow enough that finding the host can time out: try once more.
for _ in $(seq 1 12); do grep -q 'SNIPEFIGHT_APPLOG.*peers=1' "$OUT/android-logcat.txt" && break; sleep 5; done
grep -q 'SNIPEFIGHT_APPLOG.*peers=1' "$OUT/android-logcat.txt" || { echo "no connection yet, joining again"; join 2; sleep 30; }
shot 3-joined
sleep 25; shot 4-match
sleep 25; shot 5-match-later
sleep 10

grep -E 'Capacitor/Console|SNIPEFIGHT_APPLOG|chromium' "$OUT/android-logcat.txt" | tail -200 > "$OUT/android-console.txt" || true
bash tools/mobile-ci/summary.sh Android "$OUT/android-logcat.txt"
