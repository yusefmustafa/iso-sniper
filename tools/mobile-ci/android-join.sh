#!/usr/bin/env bash
# Sends the Android app on a connected device / emulator (adb) into a room. For the cross-platform stress
# tests and quick checks by hand.
#
#   tools/mobile-ci/android-join.sh ROOM [--bot normal|easy|hard] [--name Tester] [--relay ws://...] [--extra 'a=1&b']
#
# Without --bot the app opens the room's invite screen (a person taps Join). With --bot the app plays the
# match by itself as a bot (?bot), through the real touch-free netcode path, and keeps rejoining.
# `?applog` is always on: every 5 s a line "SNIPEFIGHT_APPLOG fps=.. peers=.. rttMs=.." goes to logcat
# (adb logcat | grep SNIPEFIGHT_APPLOG). The app loads whatever site it was built for (capacitor.config.ts
# server.url): a Play build plays snipefight.com, so ROOM must be a room on that site.
set -euo pipefail
ROOM="${1:?usage: android-join.sh ROOM [--bot level] [--name N] [--relay url] [--extra query]}"; shift
PKG="${PKG:-com.snipefight.app}"
q="applog"
while [ $# -gt 0 ]; do
  case "$1" in
    --bot) q="$q&bot=$2"; shift 2 ;;
    --name) q="$q&autojoin=$2"; shift 2 ;; # dev builds only: join as this name without a tap
    --relay) q="$q&relay=$2"; shift 2 ;;
    --extra) q="$q&$2"; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
adb shell am start -W -a android.intent.action.VIEW -d "'snipefight://join/$ROOM?$q'" "$PKG"
echo "Sent the app to room $ROOM ($q). Watch: adb logcat | grep SNIPEFIGHT_APPLOG"
