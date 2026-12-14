#!/bin/bash
# Starts, stops or checks ONE local game server for the /dev page. Development only.
#
#   ENGINE_DIR=<a game-server checkout with its packages installed: the folder that holds src/server.ts> \
#   GAMES_DIR=<a folder of game spec files (.yaml) to serve> \
#   scripts/dev-engine.sh start | stop | status
#
# Optional: PORT (default 3790), CLIENT_ORIGINS (default the dev client on 127.0.0.1:3700 and localhost:3700),
# BIND_PRELOAD (a node preload that binds the server to 127.0.0.1; default $ENGINE_DIR/bind-loopback.mjs when it exists).
#
# It reads ENGINE_DIR and GAMES_DIR and writes nothing in them. It refuses a port that anything else holds, and `stop` only signals the
# process it started: it checks that the port's listener is that pid and that the command line is still the one it recorded.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="$ROOT/.dev"; mkdir -p "$RUN"
PORT="${PORT:-3790}"
ORIGINS="${CLIENT_ORIGINS:-http://127.0.0.1:3700,http://localhost:3700}"
listener() { lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | head -1; }
cmdline() { ps -p "$1" -o command= 2>/dev/null; }

case "${1:-status}" in
start)
  : "${ENGINE_DIR:?set ENGINE_DIR to the game-server folder}"
  : "${GAMES_DIR:?set GAMES_DIR to the folder of game files to serve}"
  [[ -f "$ENGINE_DIR/src/server.ts" ]] || { echo "ENGINE_DIR has no src/server.ts" >&2; exit 2; }
  [[ -d "$GAMES_DIR" ]] || { echo "GAMES_DIR is not a folder" >&2; exit 2; }
  if [[ -n "$(listener)" ]]; then echo "port $PORT is held by pid $(listener); not started" >&2; exit 3; fi
  PRELOAD="${BIND_PRELOAD:-}"; [[ -z "$PRELOAD" && -f "$ENGINE_DIR/bind-loopback.mjs" ]] && PRELOAD="$ENGINE_DIR/bind-loopback.mjs"
  ARGS=(); [[ -n "$PRELOAD" ]] && ARGS+=(--import "$PRELOAD"); ARGS+=(--import tsx src/server.ts)
  cd "$ENGINE_DIR" || exit 4
  PORT="$PORT" GAMES_DIR="$GAMES_DIR" CORS_ORIGINS="$ORIGINS" nohup node "${ARGS[@]}" >> "$RUN/engine.log" 2>&1 < /dev/null &
  pid=$!
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && break; sleep 0.5; done
  if [[ "$(listener)" != "$pid" ]]; then echo "engine did not come up as pid $pid; see $RUN/engine.log" >&2; exit 5; fi
  printf '%s\n%s\n' "$pid" "$(cmdline "$pid")" > "$RUN/engine.pid"
  echo "engine: started pid $pid on 127.0.0.1:$PORT (games: $GAMES_DIR)"
  ;;
stop)
  [[ -f "$RUN/engine.pid" ]] || { echo "no engine recorded by this script"; exit 0; }
  pid="$(sed -n 1p "$RUN/engine.pid")"; rec="$(sed -n 2p "$RUN/engine.pid")"
  if [[ "$(listener)" != "$pid" ]]; then echo "port $PORT is not held by recorded pid $pid; nothing signalled" >&2; exit 3; fi
  if [[ "$(cmdline "$pid")" != "$rec" ]]; then echo "pid $pid no longer has the recorded command line; nothing signalled" >&2; exit 3; fi
  kill "$pid" && rm -f "$RUN/engine.pid" && echo "engine: stopped pid $pid"
  ;;
status)
  if [[ -n "$(listener)" ]]; then echo "port $PORT: listener pid $(listener)"; curl -s "http://127.0.0.1:$PORT/health"; echo; else echo "port $PORT: nothing listening"; fi
  ;;
*) echo "usage: $0 start|stop|status" >&2; exit 2 ;;
esac
