#!/usr/bin/env bash
# The Linux machine of a cross-platform stress run (crossplay.yml), run inside the Android
# emulator action: desktop Chrome, desktop Firefox and Android Chrome (phone) as browser players,
# plus the Android app on the emulator. Every player walks the same schedule (schedule.cjs).
# Needs: dist-app served on :4173, the debug APK built, Playwright chromium + firefox installed.
set -uo pipefail
: "${XP_IDS:?}" "${XP_START:?}" "${XP_SLOT:?}" "${OUT:?}"
export CROSSPLAY_RUNNER=linux
common=(--ids "$XP_IDS" --start "$XP_START" --slot "$XP_SLOT" --cycles "${XP_CYCLES:-1}" --ffa "${XP_FFA:-2}" --rejoin "${XP_REJOIN:-}" --draw 0)
has() { case ",$XP_IDS," in *",$1,"*) return 0 ;; esac; return 1; }

adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure immersive_mode_confirmations confirmed || true
adb install -r android/app/build/outputs/apk/debug/app-debug.apk

pids=()
has chrome && { node tools/crossplay/web-player.cjs --id chrome --label "Chrome" --browser chromium "${common[@]}" --out "$OUT/chrome" > "$OUT/chrome.log" 2>&1 & pids+=($!); }
has firefox && { node tools/crossplay/web-player.cjs --id firefox --label "Firefox" --browser firefox "${common[@]}" --out "$OUT/firefox" > "$OUT/firefox.log" 2>&1 & pids+=($!); }
has pixel && { node tools/crossplay/web-player.cjs --id pixel --label "Android web" --browser chromium --device "Pixel 7 landscape" "${common[@]}" --out "$OUT/pixel" > "$OUT/pixel.log" 2>&1 & pids+=($!); }
if has android; then
  node tools/crossplay/app-player.cjs --os android --id android --label "Android app" "${common[@]}" --out "$OUT/android" 2>&1 | tee "$OUT/android.log"
fi
for p in "${pids[@]}"; do wait "$p"; done
for f in "$OUT"/*.log; do echo "=== $f"; cat "$f"; done
