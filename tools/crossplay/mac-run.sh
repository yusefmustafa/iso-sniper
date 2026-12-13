#!/usr/bin/env bash
# The Mac machine of a cross-platform stress run (crossplay.yml): desktop Safari, iPhone
# Safari (WebKit as an iPhone), Chrome and Firefox as browser players, plus the iOS app on an iPhone simulator.
# Needs: dist-app served on :4173, the Nostr relay on :7777, the test TURN relay on :3478, the simulator .app at $APP_PATH, Playwright webkit, chromium and firefox installed.
set -uo pipefail
: "${XP_MAC_IDS:?}" "${XP_START:?}" "${XP_SLOT:?}" "${OUT:?}"
export CROSSPLAY_RUNNER=mac
XP_IDS="$XP_MAC_IDS"
TAG="${XP_TAG:-x}m"
common=(--ids "$XP_IDS" --tag "$TAG" --start "$XP_START" --slot "$XP_SLOT" --cycles "${XP_CYCLES:-1}" --ffa "${XP_FFA:-2}" --rejoin "${XP_REJOIN:-}" --query "relay=ws://localhost:7777")
# WebKit (Safari, iPhone) offers no local addresses, so players on this one machine meet through the
# throwaway test relay (tools/crossplay/local-turn.cjs, started by the workflow; yusef OK'd it for the
# Mac test machine only). Its credentials go in as a data: URL, since the iOS app (capacitor://) can't
# fetch plain http. XP_MAC_TURN=0 plays without it.
if [ "${XP_MAC_TURN:-1}" != 0 ]; then
  common+=(--turn "data:application/json,$(node -e 'process.stdout.write(encodeURIComponent(JSON.stringify({iceServers:[{urls:["turn:127.0.0.1:3478?transport=udp"],username:"crossplay",credential:"crossplay"}]})))')")
fi
# timeout(1) may be missing on macOS: perl's alarm does the same.
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }
has() { case ",$XP_IDS," in *",$1,"*) return 0 ;; esac; return 1; }

pids=()
has safari && { node tools/crossplay/web-player.cjs --id safari --label "Safari" --browser webkit "${common[@]}" --draw 0 --out "$OUT/safari" 2>&1 | tee "$OUT/safari.log" | sed -u "s/^/[safari] /" & pids+=($!); }
has mchrome && { node tools/crossplay/web-player.cjs --id mchrome --label "Chrome Mac" --browser chromium "${common[@]}" --draw 0 --out "$OUT/mchrome" 2>&1 | tee "$OUT/mchrome.log" | sed -u "s/^/[mchrome] /" & pids+=($!); }
has mfirefox && { node tools/crossplay/web-player.cjs --id mfirefox --label "Firefox Mac" --browser firefox "${common[@]}" --draw 0 --out "$OUT/mfirefox" 2>&1 | tee "$OUT/mfirefox.log" | sed -u "s/^/[mfirefox] /" & pids+=($!); }
has iphone && { node tools/crossplay/web-player.cjs --id iphone --label "iPhone web" --browser webkit --device "iPhone 15 landscape" "${common[@]}" --draw 0 --out "$OUT/iphone" 2>&1 | tee "$OUT/iphone.log" | sed -u "s/^/[iphone] /" & pids+=($!); }
if has ios; then
  # Newest plain iPhone simulator, booted, with the app installed and starting on ci.html
  # (app-player.cjs rewrites that page for every round).
  UDID=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]; best=None
for rt,devs in d.items():
    if "iOS" not in rt: continue
    ver=tuple(int(x) for x in re.findall(r"\d+", rt.split("iOS")[-1]))
    for x in devs:
        n=x["name"]
        if n.startswith("iPhone") and not re.search(r"Max|Plus|SE|\be\b", n):
            k=(bool(re.fullmatch(r"iPhone \d+", n)), ver, n)
            if best is None or k>best[0]: best=(k, x["udid"])
print(best[1])')
  echo "Simulator $UDID"
  for attempt in 1 2 3; do
    out=$(xcrun simctl boot "$UDID" 2>&1; limit 300 xcrun simctl bootstatus "$UDID" -b 2>&1 | tail -2); echo "$out"
    echo "$out" | grep -qi failed || break
    xcrun simctl shutdown "$UDID" 2>/dev/null; xcrun simctl erase "$UDID"
  done
  APP_COPY="$RUNNER_TEMP/xp-app/App.app"; rm -rf "$RUNNER_TEMP/xp-app"; mkdir -p "$RUNNER_TEMP/xp-app"; cp -R "$APP_PATH" "$APP_COPY"
  echo '<!doctype html><p>waiting for the test</p>' > "$APP_COPY/public/ci.html"
  python3 - "$APP_COPY/capacitor.config.json" <<'PY'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
c.setdefault('server', {})['appStartPath'] = 'ci.html'
json.dump(c, open(p, 'w'))
PY
  for attempt in 1 2 3; do limit 180 xcrun simctl install "$UDID" "$APP_COPY" && break; sleep 15; done
echo "app installed"
  node tools/crossplay/app-player.cjs --os ios --udid "$UDID" --id ios --label "iPhone app" "${common[@]}" --out "$OUT/ios" 2>&1 | tee "$OUT/ios.log"
fi
# Wait for the players, but never past the schedule's end (+3 min): a window helper (xvfb-run, Electron)
# can keep a log pipe open after its player exits, and a plain wait would then hang the job.
rounds=$(node -e "console.log(require('./tools/crossplay/schedule.cjs').schedule(process.argv[1].split(','), +process.argv[2], { ffaRounds: +process.argv[3] }).length)" "$XP_IDS" "${XP_CYCLES:-1}" "${XP_FFA:-2}")
end=$(( XP_START / 1000 + rounds * XP_SLOT + 180 ))
while [ "$(date +%s)" -lt "$end" ] && [ -n "$(jobs -rp)" ]; do sleep 10; done
kill $(jobs -p) 2>/dev/null; pkill -f electron 2>/dev/null; pkill -x Xvfb 2>/dev/null
echo "all players done"
