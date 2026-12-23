#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
source "$ROOT/scripts/local-service.sh"

stop_pidfile() {
  local name="$1"
  local pidfile="$ROOT/pids/$name.pid"
  local pid
  if ! pid="$(local_service_pid "$name")"; then
    return 0
  fi
  kill -TERM "$pid"
  for _ in $(seq 1 50); do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$pidfile"
      echo "[$name] stopped ($pid)"
      return 0
    fi
    sleep 0.25
  done
  echo "[$name] still stopping (pid $pid)" >&2
  return 1
}

result=0
for svc in admin-web tapcanvas-web inprocess-worker async-image-worker workflow-runtime-worker tapcanvas-api agents-bridge muse2api redis; do
  stop_pidfile "$svc" || result=1
done

if local_service_pid postgres >/dev/null; then
  if LC_ALL=C /usr/local/opt/postgresql@15/bin/pg_ctl -D "$ROOT/data/pgdata" stop -m fast >/dev/null; then
    echo "[postgres] stopped"
  else
    result=1
  fi
fi
exit "$result"
