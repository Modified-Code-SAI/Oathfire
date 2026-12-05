#!/usr/bin/env bash
# Waits until nobody is playing on the match server, so that putting it up again cuts no match short.
#
#   wait-for-quiet.sh STATUS_URL [SINCE] [MINUTES]
#
# STATUS_URL is the server's status page, whose `people` counts everyone connected. Nobody must be on it twice
# running, a little apart, so that someone whose link dropped and is on their way back is not caught between the
# two. (A seat kept for someone who dropped is not counted: in a room nobody is connected to, the server's clock
# crawls, and such a seat can stay kept long after its player has gone.) It gives up waiting MINUTES (default 90)
# after SINCE (a Unix time; default now), so an update is never held back for long. A status page that cannot be
# read counts as nobody playing.
set -u
url=$1
since=${2:-}
minutes=${3:-90}
[ -n "$since" ] || since=$(date +%s)
deadline=$((since + minutes * 60))
every=${QUIET_EVERY:-60}
confirm=${QUIET_CONFIRM:-20}
playing() {
  curl -fsS --max-time 15 "$url" 2>/dev/null | jq '.people // 0' 2>/dev/null || echo 0
}
while :; do
  now=$(playing)
  if [ "${now:-0}" -eq 0 ]; then
    sleep "$confirm"
    now=$(playing)
    if [ "${now:-0}" -eq 0 ]; then
      echo "Nobody is playing online: going ahead."
      exit 0
    fi
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "Still $now playing online after $minutes minutes: going ahead anyway."
    exit 0
  fi
  echo "$(date -u +%H:%M) UTC: $now playing online. Waiting for them to finish."
  sleep "$every"
done
