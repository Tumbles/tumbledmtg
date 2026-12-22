#!/bin/sh
# Runs a batch of TumbleBot-against-itself games (apps/web/scripts/self-play.ts, bundled into one file) on the VPS:
#   nohup sh self-play.sh <bundle.cjs> <batch> <games> <at once> > self-play.log 2>&1 &
# It starts no new game while a game server swap is waiting or the machine is busy, and stops when the batch is complete.
# Touch self-play.stop beside it to stop starting games.
bundle=$(readlink -f "$1"); batch=$2; games=$3; at_once=$4
here=$(dirname "$bundle")
cd /opt/tumbledmtg/deploy || exit 1
while :; do
  n=$at_once
  pgrep -f "^sh /opt/tumbledmtg/deploy/swap-game" > /dev/null && n=0
  pgrep -f "^sh swap-game" > /dev/null && n=0
  [ -e "$here/self-play.stop" ] && n=0
  load=$(cut -d. -f1 /proc/loadavg)
  free=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
  [ "$load" -ge "$(nproc)" ] && n=0
  [ "$free" -lt 1500 ] && n=0
  docker compose exec -T web test -f /tmp/self-play.cjs || docker compose cp "$bundle" web:/tmp/self-play.cjs
  out=$(docker compose exec -T web node /tmp/self-play.cjs "$batch" "$games" "$n" 2>&1)
  echo "$(date -u +%FT%T) load=$load free=$free at_once=$n"
  echo "$out"
  echo "$out" | grep -q "BATCH COMPLETE\|TOO MANY LOST" && break
  sleep 15
done
