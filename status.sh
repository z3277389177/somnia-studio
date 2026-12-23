#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
source "$ROOT/scripts/local-service.sh"

for svc in postgres redis muse2api agents-bridge tapcanvas-api workflow-runtime-worker async-image-worker inprocess-worker tapcanvas-web admin-web; do
  if ! pid="$(local_service_pid "$svc")"; then
    printf "%-25s STOPPED\n" "$svc"
  elif [ "$svc" = admin-web ]; then
    if curl --noproxy '*' --max-time 2 -fsS http://127.0.0.1:5176/ >/dev/null &&
       curl --noproxy '*' --max-time 2 -fsS http://127.0.0.1:5176/api/health/ready >/dev/null; then
      printf "%-25s READY    pid=%s  port=5176\n" "$svc" "$pid"
    else
      printf "%-25s UNHEALTHY pid=%s  port=5176\n" "$svc" "$pid"
    fi
  else
    printf "%-25s RUNNING  pid=%s\n" "$svc" "$pid"
  fi
done
