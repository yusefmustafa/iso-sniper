#!/usr/bin/env bash
# Starts the opponent for an app test run: serves the same web build the app carries (dist-app)
# on port 4173 (all IPv4 addresses; the Android emulator reaches it through adb reverse) and opens a headless Chromium bot that HOSTS room $ROOM and starts the match
# as soon as the app joins. The app and the bot find each other through Nostr signaling and
# connect over WebRTC, exactly like two players. Signaling goes through a local Nostr relay on
# localhost:7777 (tools/nostr-relay.cjs) so a busy public relay can't fail the run; the WebRTC
# link itself is the real thing. Logs go to $OUT/host-bot.log.
set -euo pipefail
: "${ROOM:?}" "${OUT:?}"
node tools/nostr-relay.cjs > "$OUT/relay.log" 2>&1 &
npx vite preview --outDir dist-app --host 0.0.0.0 --port 4173 --strictPort > "$OUT/web-server.log" 2>&1 &
for _ in $(seq 1 30); do curl -sf http://127.0.0.1:4173/ >/dev/null && break; sleep 1; done
# Real local IPs in the bot's offers (not mDNS .local names, which the iOS simulator's web view
# can't resolve for a peer on the same machine).
BOT_BROWSER_ARGS="--disable-features=WebRtcHideLocalIpsWithMdns" node tools/bot.cjs "http://127.0.0.1:4173/#$ROOM" --query "host=2&relay=ws://localhost:7777${BOT_EXTRA:+&$BOT_EXTRA}" --level normal --minutes "${BOT_MINUTES:-25}" > "$OUT/host-bot.log" 2>&1 &
sleep 2
echo "Relay check (426 = up): $(curl -s -o /dev/null -w '%{http_code}' http://localhost:7777/ || true); relay log: $(cat "$OUT/relay.log")"
echo "Host bot waiting in room $ROOM"
