#!/usr/bin/env bash
# The Linux machine of a cross-platform stress run (crossplay.yml), run inside the Android
# emulator action: desktop Chrome, desktop Firefox and Android Chrome (phone) as browser players,
# the Android app on the emulator and the desktop (Steam) app. Every player walks the same schedule (schedule.cjs).
# Needs: dist-app served on :4173, the Nostr relay on :7777 (tools/nostr-relay.cjs), the debug APK built, Playwright chromium + firefox installed.
set -uo pipefail
: "${XP_LINUX_IDS:?}" "${XP_START:?}" "${XP_SLOT:?}" "${OUT:?}"
export CROSSPLAY_RUNNER=linux
XP_IDS="$XP_LINUX_IDS"
TAG="${XP_TAG:-x}l"
common=(--ids "$XP_IDS" --tag "$TAG" --start "$XP_START" --slot "$XP_SLOT" --cycles "${XP_CYCLES:-1}" --ffa "${XP_FFA:-2}" --rejoin "${XP_REJOIN:-}" --draw 0)
# Signaling through a relay on this machine (the players all live here); the emulator reaches it as 10.0.2.2.
web=(--query "relay=ws://localhost:7777")
# The test app loads the game from this machine as http://localhost:4173 and signals through localhost:7777 (adb reverse).
adb reverse tcp:4173 tcp:4173
adb reverse tcp:7777 tcp:7777
has() { case ",$XP_IDS," in *",$1,"*) return 0 ;; esac; return 1; }

adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure immersive_mode_confirmations confirmed || true
has android && adb install -r android/app/build/outputs/apk/debug/app-debug.apk

pids=()
has chrome && { node tools/crossplay/web-player.cjs --id chrome --label "Chrome" --browser chromium "${common[@]}" "${web[@]}" --out "$OUT/chrome" 2>&1 | tee "$OUT/chrome.log" | sed -u "s/^/[chrome] /" & pids+=($!); }
has firefox && { xvfb-run -a node tools/crossplay/web-player.cjs --id firefox --label "Firefox" --browser firefox --headed 1 "${common[@]}" "${web[@]}" --out "$OUT/firefox" 2>&1 | tee "$OUT/firefox.log" | sed -u "s/^/[firefox] /" & pids+=($!); }
has pixel && { node tools/crossplay/web-player.cjs --id pixel --label "Android web" --browser chromium --device "Pixel 7 landscape" "${common[@]}" "${web[@]}" --out "$OUT/pixel" 2>&1 | tee "$OUT/pixel.log" | sed -u "s/^/[pixel] /" & pids+=($!); }
has steam && { xvfb-run -a node tools/crossplay/app-player.cjs --os desktop --app electron --id steam --label "Steam" "${common[@]}" "${web[@]}" --out "$OUT/steam" 2>&1 | tee "$OUT/steam.log" | sed -u "s/^/[steam] /" & pids+=($!); }
if has android; then
  node tools/crossplay/app-player.cjs --os android --id android --label "Android app" "${common[@]}" --query "relay=ws://localhost:7777" --out "$OUT/android" 2>&1 | tee "$OUT/android.log"
fi
# Wait for the players, but never past the schedule's end (+3 min): a window helper (xvfb-run, Electron)
# can keep a log pipe open after its player exits, and a plain wait would then hang the job.
rounds=$(node -e "console.log(require('./tools/crossplay/schedule.cjs').schedule(process.argv[1].split(','), +process.argv[2], { ffaRounds: +process.argv[3] }).length)" "$XP_IDS" "${XP_CYCLES:-1}" "${XP_FFA:-2}")
end=$(( XP_START / 1000 + rounds * XP_SLOT + 180 ))
while [ "$(date +%s)" -lt "$end" ] && [ -n "$(jobs -rp)" ]; do sleep 10; done
kill $(jobs -p) 2>/dev/null; pkill -f electron 2>/dev/null; pkill -x Xvfb 2>/dev/null
echo "all players done"
