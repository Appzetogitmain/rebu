#!/usr/bin/env bash
# Starts the local MongoDB for REBU on macOS/Linux, matching MONGO_URI in .env
# (127.0.0.1:27027, replica set rs0). The replica set is required: the app uses
# transactions (withTxn), which MongoDB only allows on one.
#
#   npm run db:mac          # runs until you stop it with Ctrl-C
#   DBPATH=/other/dir DBPORT=27028 npm run db:mac
set -uo pipefail

DBPATH="${DBPATH:-$HOME/mongodb-rebu}"
PORT="${DBPORT:-27027}"
RS="${REPLSET:-rs0}"

command -v mongod >/dev/null || { echo "mongod not found. Install it: brew install mongodb-community"; exit 1; }

if nc -z 127.0.0.1 "$PORT" 2>/dev/null; then
  echo "Something is already listening on 127.0.0.1:$PORT — nothing to do."
  exit 0
fi

mkdir -p "$DBPATH"
echo "Starting mongod — dbpath $DBPATH, port $PORT, replSet $RS"
mongod --dbpath "$DBPATH" --bind_ip 127.0.0.1 --port "$PORT" --replSet "$RS" &
MONGOD=$!
# Stop mongod cleanly when this script is interrupted.
trap 'kill "$MONGOD" 2>/dev/null; wait "$MONGOD" 2>/dev/null; exit 0' INT TERM

for _ in $(seq 1 60); do
  if nc -z 127.0.0.1 "$PORT" 2>/dev/null; then break; fi
  if ! kill -0 "$MONGOD" 2>/dev/null; then echo "mongod exited early — see the output above."; exit 1; fi
  sleep 0.5
done

if command -v mongosh >/dev/null; then
  name=$(mongosh --quiet --port "$PORT" --eval 'print(db.hello().setName || "")' 2>/dev/null | tail -1 | tr -d '[:space:]')
  if [ "$name" != "$RS" ]; then
    echo "No replica set on ${DBPATH} yet - initiating ${RS}..."
    mongosh --quiet --port "$PORT" --eval "rs.initiate({_id:'$RS',members:[{_id:0,host:'127.0.0.1:$PORT'}]})" >/dev/null 2>&1
  fi
  for _ in $(seq 1 40); do
    if [ "$(mongosh --quiet --port "$PORT" --eval 'print(db.hello().isWritablePrimary)' 2>/dev/null | tail -1 | tr -d '[:space:]')" = "true" ]; then
      echo "MongoDB ready on 127.0.0.1:${PORT} (replica set ${RS}), data in ${DBPATH} - Ctrl-C to stop"
      break
    fi
    sleep 0.5
  done
else
  echo "mongosh not found — can't verify the replica set. Install it: brew install mongosh"
fi

wait "$MONGOD"
