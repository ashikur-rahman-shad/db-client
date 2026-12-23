#!/bin/sh
# Starts throwaway Postgres (55432) and MySQL (53306) servers for the live tests.
# Set PGBIN / MYBIN to use binaries that are not on PATH.
# Usage: test/start-dbs.sh <empty dir>      Stop: test/start-dbs.sh <dir> stop
set -e
D="$1"
MYBIN="${MYBIN:-$(dirname "$(command -v mysqld || echo /usr/local/mysql/bin/mysqld)")}"
PGBIN="${PGBIN:-$(dirname "$(command -v initdb || echo /opt/homebrew/opt/postgresql@18/bin/initdb)")}"
if [ "$2" = stop ]; then
  "$PGBIN/pg_ctl" -D "$D/pg" stop -m fast || true
  "$MYBIN/mysqladmin" -uroot -h127.0.0.1 -P53306 shutdown || true
  exit 0
fi
mkdir -p "$D"
start_pg() {
  [ -d "$D/pg" ] || "$PGBIN/initdb" -D "$D/pg" -U postgres --auth=trust -E UTF8 >/dev/null
  "$PGBIN/pg_ctl" -D "$D/pg" status >/dev/null && return
  "$PGBIN/pg_ctl" -D "$D/pg" -o "-p 55432 -k $D -c listen_addresses=127.0.0.1" -l "$D/pg.log" -w start >/dev/null
}
start_my() {
  [ -d "$D/my" ] || "$MYBIN/mysqld" --no-defaults --initialize-insecure --datadir="$D/my" 2>"$D/my-init.log"
  nohup "$MYBIN/mysqld" --no-defaults --datadir="$D/my" --port=53306 --bind-address=127.0.0.1 --socket="$D/my.sock" \
    --mysqlx=OFF --innodb-buffer-pool-size=64M --performance-schema=OFF >"$D/my.log" 2>&1 &
  i=0; until "$MYBIN/mysqladmin" -uroot -h127.0.0.1 -P53306 ping >/dev/null 2>&1; do i=$((i+1)); [ $i -lt 60 ] || exit 1; sleep 0.5; done
}
start_pg & P=$!
start_my & M=$!
wait $P; wait $M
echo ready
