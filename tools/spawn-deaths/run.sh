#!/bin/sh
# Bots play Blitz games on every map (2 and 4 players by default) and count deaths soon after a respawn
# and right after GO. Usage: tools/spawn-deaths/run.sh NAME ['{"startShieldTime":0}']  (SEEDS=15 default)
# Results: stress-out/spawn-deaths/NAME.txt
cd "$(dirname "$0")/../.." || exit 1
out=stress-out/spawn-deaths/$1; mkdir -p "$out"
CFGJSON=${2:-'{ }'}
for m in range highrise airport train temple west lab pool mansion garden venice; do echo $m; done |
  xargs -P4 -I@ sh -c "MAPS=@ SEEDS=${SEEDS:-15} CFG='$CFGJSON' OUT=$out/@.json npx vite-node tools/spawn-deaths/spawnDeaths.ts > /dev/null"
node tools/spawn-deaths/agg.cjs "$out" > "$out.txt"; cat "$out.txt"
