#!/bin/sh
# Keeps one TumbleBot-against-itself custom game going for spectating (apps/web/scripts/watch-demo.ts, bundled):
#   nohup sh watch-demo.sh <bundle.cjs> <batch> > watch-demo.log 2>&1 &
# Touch watch-demo.stop beside the bundle to end the batch's games and stop. Starts no game while a game server swap waits.
bundle=$(readlink -f "$1"); batch=$2
here=$(dirname "$bundle")
cd /opt/tumbledmtg/deploy || exit 1
docker compose cp "$bundle" web:/tmp/watch-demo.cjs
while :; do
  if [ -e "$here/watch-demo.stop" ] || pgrep -f "^sh /opt/tumbledmtg/deploy/swap-game" > /dev/null; then
    docker compose exec -T web node /tmp/watch-demo.cjs "$batch" stop
    [ -e "$here/watch-demo.stop" ] && break
  else
    echo "$(date -u +%FT%T) $(docker compose exec -T web node /tmp/watch-demo.cjs "$batch" 2>&1 | tr '\n' ' ')"
  fi
  sleep 10
done
