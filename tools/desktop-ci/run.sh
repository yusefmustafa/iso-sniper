#!/usr/bin/env bash
# Test-drives a desktop (Steam) build: a headless bot HOSTS room $ROOM on this machine, then the
# desktop app joins it exactly the way Steam's "Join game" does (--join=ROOM), as a player named
# Tester, and plays an online match over WebRTC. The app prints SNIPEFIGHT_APPLOG lines (fps,
# peers, ping, rollbacks, desync) and saves a screenshot every 15 s into $OUT.
#   APP   = the desktop executable (e.g. desktop/dist/win-unpacked/Snipefight.exe), or "electron" to run desktop/ from source
#   OUT   = folder for logs and screenshots
#   ROOM  = room code (letters/digits)
# Needs the dev flavor (desktop/web from `npm run build:desktop:dev`): ?autojoin is a dev-build test hook.
set -uo pipefail
: "${ROOM:?}" "${OUT:?}" "${APP:?}"
SECS="${SECS:-120}"
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would turn "/dev/" into "C:/Program Files/Git/dev/"
mkdir -p "$OUT"
node tools/nostr-relay.cjs > "$OUT/relay.log" 2>&1 &
# The bot plays the same web build the app carries.
npx vite preview --outDir desktop/web --port 4173 --strictPort --base /dev/ > "$OUT/web-server.log" 2>&1 &
for _ in $(seq 1 30); do curl -sf http://localhost:4173/dev/ >/dev/null && break; sleep 1; done
BOT_BROWSER_ARGS="--disable-features=WebRtcHideLocalIpsWithMdns" node tools/bot.cjs "http://localhost:4173/dev/#$ROOM" --query "host=2&relay=ws://localhost:7777" --level normal --minutes 6 > "$OUT/host-bot.log" 2>&1 &
sleep 6
echo "Host bot waiting in room $ROOM"

ARGS=(--join="$ROOM" --query="autojoin=Tester&applog&relay=ws://localhost:7777" --windowed --width=1280 --height=720
      --allow-multiple --no-mdns --shot-dir="$OUT" --shot-every=15 --quit-after="$SECS")
if [ "$APP" = electron ]; then
  CMD=(desktop/node_modules/.bin/electron desktop)
else
  CMD=("$APP")
fi
# Linux CI runs as a normal user but has no setuid sandbox helper; the sandbox stays on for players.
if [ "$(uname)" = Linux ]; then ARGS+=(--no-sandbox); fi
echo "Launching: ${CMD[*]} ${ARGS[*]}"
"${CMD[@]}" "${ARGS[@]}" > "$OUT/app.log" 2>&1 || true

grep -E 'SNIPEFIGHT_APPLOG|\[steam\]|\[desktop\]|page:(2|3|error|warning)' "$OUT/app.log" | tail -60
echo "---"
LAST=$(grep 'SNIPEFIGHT_APPLOG platform' "$OUT/app.log" | tail -1)
echo "Last: $LAST"
if grep -q 'SNIPEFIGHT_APPLOG.*mode=online.*peers=1.*desync=none' "$OUT/app.log"; then
  echo "RESULT: PASS (played an online match with the bot, no desync)"
  exit 0
fi
echo "RESULT: FAIL (never reached an online match without desync)"
for f in host-bot.log relay.log web-server.log; do echo "--- $f (tail)"; tail -25 "$OUT/$f" 2>/dev/null; done
exit 1
