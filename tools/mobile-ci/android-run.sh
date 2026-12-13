#!/usr/bin/env bash
# Runs inside the Android emulator (reactivecircus/android-emulator-runner), see mobile.yml.
#  1) The store build (release APK, plays snipefight.com): installs, starts, isn't debuggable, shows the live site.
#  2) The test build (debug APK whose web view loads this commit's game from the runner): the full test pass in
#     tools/mobile-ci/android-drive.cjs, ending with an online Blitz match against a bot hosting $ROOM.
# Or, with JOIN_ROOM set (workflow_dispatch "join_room"): the store build joins that room on the live site as a
# bot for JOIN_MINUTES (cross-platform stress tests). Screenshots + logs land in $OUT.
set -uo pipefail
: "${OUT:?}"
PKG=com.snipefight.app
REL="$OUT/snipefight-release.apk"
TEST=android/app/build/outputs/apk/debug/app-debug.apk
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put global anr_show_background 0 || true
adb shell settings put secure immersive_mode_confirmations confirmed || true
# The software-drawn emulator keeps the Pixel Launcher too slow to answer; its "isn't responding" dialog covers the
# game and takes focus. Without it, Home goes to the system's fallback home screen.
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher || true
shot() { adb exec-out screencap -p > "$OUT/android-$1.png"; echo "screenshot $1"; }
adb logcat -c
adb logcat -v time > "$OUT/android-logcat.txt" 2>&1 &

if [ -n "${JOIN_ROOM:-}" ]; then
  adb install -r "$REL"
  adb shell am start -W -n "$PKG/.MainActivity"; sleep 20; shot join-0-menu
  bash tools/mobile-ci/android-join.sh "$JOIN_ROOM" --bot "${JOIN_BOT:-normal}"
  end=$(( $(date +%s) + ${JOIN_MINUTES:-10} * 60 )); i=0
  while [ "$(date +%s)" -lt "$end" ]; do sleep 60; i=$((i+1)); shot "join-$i"; grep 'SNIPEFIGHT_APPLOG' "$OUT/android-logcat.txt" | tail -1; done
  bash tools/mobile-ci/summary.sh Android "$OUT/android-logcat.txt"
  exit 0
fi

if [ -n "${RECORD:-}" ]; then
  # Screen recordings (workflow_dispatch "record"): a walkthrough of every screen, then a whole Blitz series against a
  # bot hosting $ROOM that stays on the final results (no rematch) so the highlight reel shows. tools/mobile-ci/android-record.cjs
  BOT_EXTRA=stay BOT_MINUTES=240 bash tools/mobile-ci/host-bot.sh
  adb reverse tcp:4173 tcp:4173
  adb reverse tcp:7777 tcp:7777
  adb install -r "$TEST"
  ROOM="$ROOM" RELAY=ws://localhost:7777 PARTS="${RECORD_PARTS:-walk,game}" node tools/mobile-ci/android-record.cjs
  echo "--- app crashes"; adb logcat -d -b crash | grep -A8 "$PKG" | head -40
  echo "--- tour steps"; grep -o 'SNIPEFIGHT_APPLOG tour.*' "$OUT/android-logcat.txt" | head -80
  echo "--- app log (last lines)"; grep -E 'SNIPEFIGHT_APPLOG|ANR in' "$OUT/android-logcat.txt" | tail -40
  echo "--- host bot log"; tail -30 "$OUT/host-bot.log"
  exit 0
fi

# 1) Store build smoke test.
{
  echo "## Android store build (release APK, plays the live site)"
  adb install -r "$REL" && echo "- installs: yes"
  t=$(adb shell am start -W -n "$PKG/.MainActivity" | grep -o 'TotalTime: [0-9]*')
  echo "- cold start: $t ms"
  if adb shell run-as "$PKG" true 2>/dev/null; then echo "- ❌ debuggable (run-as works): must not ship"; else echo "- not debuggable: yes"; fi
  sleep 40
  if adb shell pidof "$PKG" >/dev/null; then echo "- still running after 40 s: yes"; else echo "- ❌ not running after 40 s"; fi
  adb shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|ResumedActivity' | sed 's/^ */- top: /'
  echo "- system bars: $(adb shell dumpsys window | grep -m2 -oE '(statusBars|navigationBars)[^,]*visible=(true|false)' | tr '\n' ' ')"
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
shot 00-release-live-site
adb shell input keyevent KEYCODE_BACK; sleep 2; shot 00-release-after-back
adb uninstall "$PKG" >/dev/null

# 2) Test build, full pass.
# A Blitz first to 1 game win: the software-drawn emulator plays at ~3 fps, a first-to-3 series would outlast the job.
BOT_EXTRA=wins=1 bash tools/mobile-ci/host-bot.sh
# The test app loads the game from the runner as http://localhost:4173 (a secure context, unlike 10.0.2.2) and signals
# through the runner's relay on localhost:7777.
adb reverse tcp:4173 tcp:4173
adb reverse tcp:7777 tcp:7777
adb install -r "$TEST"
ROOM="$ROOM" RELAY=ws://localhost:7777 node tools/mobile-ci/android-drive.cjs

grep -E 'Capacitor/Console|SNIPEFIGHT_APPLOG|chromium' "$OUT/android-logcat.txt" | tail -300 > "$OUT/android-console.txt" || true
bash tools/mobile-ci/summary.sh Android "$OUT/android-logcat.txt"
