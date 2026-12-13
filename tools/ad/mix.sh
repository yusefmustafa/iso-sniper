#!/bin/bash
# mix.sh video.mp4 total_seconds out.mp4
V=$1; T=$2; O=$3
ffmpeg -loglevel error -y -i $V -ss 19.34 -t $T -i "$(dirname "$0")/../../src/assets/music/match-breath.mp3" -i sfx.wav -filter_complex \
"[1:a]volume=0.5,afade=t=in:d=0.05,afade=t=out:st=$(python3 -c "print($T-1.3)"):d=1.3[m];[2:a]volume=1.3[s];[m][s]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]" \
-map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart $O
