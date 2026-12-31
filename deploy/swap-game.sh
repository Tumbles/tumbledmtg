#!/bin/sh
# Puts game/tbld-server.new.jar live (or, with no new jar, just restarts the game server) without ending a game in progress.
# Run it on the VPS with nohup: nohup sh /opt/tumbledmtg/deploy/swap-game.sh > /opt/tumbledmtg/deploy/swap-game.log 2>&1 &
#
# The game server keeps matches in memory, so a restart ends every match on it. So:
#  1. Wait until the game server has no match in progress (its own count, so games against the AI count too).
#  2. Pause new games on the website (data/maintenance.json, the same pause a card update uses), wait until that is in force,
#     and count again: a match that started in the meantime means lifting the pause and going back to waiting.
#  3. Swap the jar, recreate the game container, and wait until the new server answers. If it doesn't within 5 minutes,
#     put the previous jar back. Then lift the pause.
# Earlier versions checked, slept 30 seconds and then swapped, so a game started in those 30 seconds was killed (2026-12-13).
cd /opt/tumbledmtg/deploy || exit 1
mkdir swap-game.lock 2>/dev/null || { echo "Another swap is already waiting (swap-game.lock). Not starting a second one."; exit 1; }
paused=0
# While waiting, the site ends an admin's endless TumbleBot match after its current game, so it never holds this up (lib/bot-loop.ts)
touch data/swap-waiting
trap '[ "$paused" = 1 ] && rm -f data/maintenance.json; rm -f data/swap-waiting; rmdir swap-game.lock' EXIT
trap 'exit 1' INT TERM HUP

# The number of matches in progress on the game server, or x when it doesn't answer.
matches() {
  docker compose exec -T web node -e 'fetch(process.env.GAME_SERVER_URL+"/internal/health",{headers:{authorization:"Bearer "+process.env.GAME_SERVER_SECRET}}).then(r=>r.json()).then(j=>console.log(j.matches)).catch(()=>console.log("x"))' 2>/dev/null || echo x
}

MESSAGE="The game server is restarting for an update. New games can start again in a couple of minutes. Games in progress are not affected."
echo "$(date -u) waiting for no game in progress"
while :; do
  # A card update's own pause (or another restart's) is left alone: wait for it to end.
  if [ "$(matches)" = 0 ] && [ ! -e data/maintenance.json ]; then
    printf '{"message":"%s","until":%s}\n' "$MESSAGE" "$(( ($(date +%s) + 900) * 1000 ))" > data/maintenance.json
    paused=1
    sleep 10 # the site reads the file at most 2 seconds late; a game it was creating when the pause began has reached the game server
    if [ "$(matches)" = 0 ]; then break; fi
    echo "$(date -u) a game started just before the pause; waiting again"
    rm -f data/maintenance.json
    paused=0
  fi
  sleep 15
done

# Waits up to 5 minutes for the game server to answer its health check.
up() {
  i=0
  while [ $i -lt 60 ]; do
    [ "$(matches)" = 0 ] && return 0
    sleep 5
    i=$((i + 1))
  done
  return 1
}

if [ -e game/tbld-server.new.jar ]; then
  echo "$(date -u) no games; swapping in the new jar"
  cp game/tbld-server.jar game/tbld-server.previous.jar
  mv game/tbld-server.new.jar game/tbld-server.jar
else
  echo "$(date -u) no games; restarting (no new jar)"
fi
docker compose up -d --force-recreate game
if up; then
  result="ok"
elif [ -e game/tbld-server.previous.jar ]; then
  echo "$(date -u) the new server did not answer in 5 minutes; putting the previous jar back"
  mv game/tbld-server.jar game/tbld-server.failed.jar
  cp game/tbld-server.previous.jar game/tbld-server.jar
  docker compose up -d --force-recreate game
  if up; then result="rolled back"; else result="FAILED, game server down"; fi
else
  result="FAILED, game server down"
fi
echo "$(date -u) $result"
echo "swapped $(date) $result" > swap-game.done
