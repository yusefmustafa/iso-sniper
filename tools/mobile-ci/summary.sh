#!/usr/bin/env bash
# Writes the app test run's results (app log lines, bot log) to the GitHub run summary.
# Usage: summary.sh <platform> <app log file>
set -uo pipefail
platform="$1"; log="$2"
{
  echo "## $platform app test"
  echo
  lines=$(grep -o 'SNIPEFIGHT_APPLOG.*' "$log" || true)
  if [ -z "$lines" ]; then echo "No app log lines (the game page never reported in)."; else
    echo "Web view checks:"; echo; echo '```'; echo "$lines" | grep -E 'APPLOG (env|check)'; echo '```'; echo
    lines=$(echo "$lines" | grep -vE 'APPLOG (env|check)')
    echo "Every 5 s from inside the app (fps = frames per second in the web view; peers = WebRTC connections):"
    echo; echo '```'; echo "$lines" | tail -40; echo '```'
    if echo "$lines" | grep -q 'mode=online'; then echo; echo "**Online match reached: the app joined the bot's room over WebRTC and played.**"; fi
  fi
  echo; echo "### Other console lines from the app (last 60)"; echo '```'
  grep -v 'SNIPEFIGHT_APPLOG' "$log" | grep -v 'RENDER WARNING' | grep -iE 'console|error|warn|\[log\]|\[error\]|\[warn\]|webrtc|relay|turn' | tail -60
  echo '```'
  echo; echo "### Host bot (headless Chromium on the same runner)"; echo '```'; tail -20 "$OUT/host-bot.log" 2>/dev/null; echo '```'
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
bash tools/mobile-ci/dump-shots.sh
