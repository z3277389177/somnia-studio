#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
source "$ROOT/scripts/local-service.sh"

if [ ! -x "$ROOT/admin-web/node_modules/.bin/vite" ]; then
  echo "[admin-web] missing dependencies: run pnpm install --frozen-lockfile in admin-web" >&2
  exit 1
fi

mkdir -p "$ROOT/logs" "$ROOT/pids" "$ROOT/data/pgdata" "$ROOT/data/redis" "$ROOT/data/dsh-home"

# macOS Python 3.14 + httpx compatibility for bracketed NO_PROXY entries
export NO_PROXY="${NO_PROXY:-}"
export NO_PROXY="${NO_PROXY//[\[\]]/}"
export no_proxy="${no_proxy:-}"
export no_proxy="${no_proxy//[\[\]]/}"

spawn_detached() {
  local name="$1"
  local cwd="$2"
  local logfile="$3"
  local pidfile="$4"
  shift 4

  if local_service_pid "$name" >/dev/null; then
    echo "[$name] already running (pid $(cat "$pidfile"))"
    return 0
  fi

  python3 - "$cwd" "$logfile" "$pidfile" "$@" <<'PY'
import os, subprocess, sys
cwd, logfile, pidfile, *cmd = sys.argv[1:]
with open(logfile, "ab", buffering=0) as log_f, open(os.devnull, "rb") as devnull:
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdin=devnull,
        stdout=log_f,
        stderr=log_f,
        start_new_session=True,
        close_fds=True,
    )
with open(pidfile, "w", encoding="utf-8") as f:
    f.write(f"{proc.pid}\n")
PY
  echo "[$name] started (pid $(cat "$pidfile"))"
}

wait_http() {
  local name="$1"
  local url="$2"
  local max_tries="${3:-40}"
  for _ in $(seq 1 "$max_tries"); do
    if curl --noproxy '*' --max-time 1 -fsS "$url" >/dev/null 2>&1; then
      echo "[$name] ready: $url"
      return 0
    fi
    sleep 0.5
  done
  echo "[$name] failed to become ready at $url (check $ROOT/logs/$name.log)" >&2
  return 1
}

# 1. PostgreSQL 15 (+ pgvector)
if ! pg_isready -h 127.0.0.1 -p 5432 -U tapcanvas >/dev/null 2>&1; then
  LC_ALL=C /usr/local/opt/postgresql@15/bin/pg_ctl \
    -D "$ROOT/data/pgdata" \
    -l "$ROOT/logs/postgres.log" \
    -o "-h 127.0.0.1 -p 5432" \
    start >/dev/null
  for _ in $(seq 1 20); do
    pg_isready -h 127.0.0.1 -p 5432 -U tapcanvas >/dev/null 2>&1 && break
    sleep 0.5
  done
  echo "[postgres] started on 127.0.0.1:5432"
else
  echo "[postgres] already running on 127.0.0.1:5432"
fi

# 2. Redis
if ! redis-cli -h 127.0.0.1 -p 6379 ping >/dev/null 2>&1; then
  redis-server \
    --bind 127.0.0.1 --port 6379 \
    --dir "$ROOT/data/redis" \
    --daemonize yes \
    --pidfile "$ROOT/pids/redis.pid" \
    --logfile "$ROOT/logs/redis.log"
  echo "[redis] started on 127.0.0.1:6379 (pid $(cat "$ROOT/pids/redis.pid"))"
else
  echo "[redis] already running on 127.0.0.1:6379"
fi

# 3. muse2api (CDP headless browser gateway)
spawn_detached \
  muse2api \
  "$ROOT/muse2api" \
  "$ROOT/logs/muse2api.log" \
  "$ROOT/pids/muse2api.pid" \
  "$ROOT/muse2api/.venv/bin/python" -m uvicorn app:app --host 127.0.0.1 --port 18610
wait_http muse2api http://127.0.0.1:18610/healthz 40

# Load TapCanvas env for hono-api / workers
set -a
source "$ROOT/tapcanvas/apps/hono-api/.env"
set +a

# 4. agents-bridge (DeepSeek Harness HTTP bridge)
spawn_detached \
  agents-bridge \
  "$ROOT/tapcanvas/apps/agents-cli" \
  "$ROOT/logs/agents-bridge.log" \
  "$ROOT/pids/agents-bridge.pid" \
  node dist/cli/index.js serve --host 127.0.0.1 --port 8799 --body-limit 8000000
wait_http agents-bridge http://127.0.0.1:8799/health 40

# 5. TapCanvas API + background workers
API_LISTEN_HOST=127.0.0.1 spawn_detached \
  tapcanvas-api \
  "$ROOT/tapcanvas/apps/hono-api" \
  "$ROOT/logs/tapcanvas-api.log" \
  "$ROOT/pids/tapcanvas-api.pid" \
  node dist/main.js
wait_http tapcanvas-api http://127.0.0.1:8788/health/version 40

spawn_detached \
  workflow-runtime-worker \
  "$ROOT/tapcanvas/apps/hono-api" \
  "$ROOT/logs/workflow-runtime-worker.log" \
  "$ROOT/pids/workflow-runtime-worker.pid" \
  node dist/workflow-runtime-worker.js

spawn_detached \
  async-image-worker \
  "$ROOT/tapcanvas/apps/hono-api" \
  "$ROOT/logs/async-image-worker.log" \
  "$ROOT/pids/async-image-worker.pid" \
  node dist/async-image-worker.js

spawn_detached \
  inprocess-worker \
  "$ROOT/tapcanvas/apps/hono-api" \
  "$ROOT/logs/inprocess-worker.log" \
  "$ROOT/pids/inprocess-worker.pid" \
  node dist/inprocess-worker.js

# 6. TapCanvas Web (Vite)
spawn_detached \
  tapcanvas-web \
  "$ROOT/tapcanvas/apps/web" \
  "$ROOT/logs/tapcanvas-web.log" \
  "$ROOT/pids/tapcanvas-web.pid" \
  "$ROOT/tapcanvas/apps/web/node_modules/.bin/vite" --host 127.0.0.1 --port 5175 --strictPort
wait_http tapcanvas-web http://127.0.0.1:5175/api/health/version 60

# 7. Somnia Studio Admin (Vite)
spawn_detached \
  admin-web \
  "$ROOT/admin-web" \
  "$ROOT/logs/admin-web.log" \
  "$ROOT/pids/admin-web.pid" \
  "$ROOT/admin-web/node_modules/.bin/vite" --host 127.0.0.1 --port 5176 --strictPort
wait_http admin-web http://127.0.0.1:5176/
wait_http admin-web http://127.0.0.1:5176/api/health/ready

echo ""
echo "All somnia-studio services are up:"
echo "  muse2api Admin : http://127.0.0.1:18610/admin"
echo "  TapCanvas Web  : http://localhost:5175"
echo "  Somnia Admin   : http://localhost:5176"
