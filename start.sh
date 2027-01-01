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

# 首次启动安全兜底：本机 .env 缺少 JWT_SECRET / SETTINGS_ENCRYPTION_KEY / 强管理员口令时自动生成
# 强随机值写回 .env（chmod 600，不打印密钥原文），避免管理端保存发信 Key 时因缺主密钥报 503
# 或沿用 123456 等默认弱口令。
ENV_FILE="$ROOT/tapcanvas/apps/hono-api/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "[start.sh] missing $ENV_FILE; copy tapcanvas/apps/hono-api/.env.example to .env and set DATABASE_URL first" >&2
  exit 1
fi
python3 - "$ENV_FILE" <<'PY'
import os, re, secrets, sys

env_path = sys.argv[1]
placeholders = {
    "JWT_SECRET": {"", "replace-with-a-random-secret", "dev-secret"},
    "SETTINGS_ENCRYPTION_KEY": {"", "replace-with-a-strong-random-value", "replace-with-a-random-secret"},
    "TAPCANVAS_ADMIN_PASSWORD": {
        "", "123456", "change-me-admin-password", "change_me_admin_password", "admin", "password",
    },
}
with open(env_path, "r", encoding="utf-8") as f:
    lines = f.read().splitlines()
changed = False
for key, invalid in placeholders.items():
    pattern = re.compile(r"^\s*" + re.escape(key) + r"\s*=\s*(.*)$")
    match_index = None
    current = None
    for index, line in enumerate(lines):
        match = pattern.match(line)
        if match:
            match_index = index
            current = match.group(1).strip().strip('"').strip("'")
            break
    if current is None or current in invalid:
        generated = (
            secrets.token_urlsafe(18)
            if key == "TAPCANVAS_ADMIN_PASSWORD"
            else secrets.token_hex(32)
        )
        if match_index is None:
            lines.append(f"{key}={generated}")
        else:
            lines[match_index] = f"{key}={generated}"
        changed = True
        if key == "TAPCANVAS_ADMIN_PASSWORD":
            print(
                "[start.sh] generated local TAPCANVAS_ADMIN_PASSWORD and wrote it to .env (value hidden); "
                "read it with: grep '^TAPCANVAS_ADMIN_PASSWORD=' tapcanvas/apps/hono-api/.env "
                "(existing DB admins: sync via scripts/reset-admin-password.mjs, see docs/QUICKSTART.md)"
            )
        else:
            print(f"[start.sh] generated local {key} and wrote it to .env (value hidden)")
if changed:
    temp_path = env_path + ".tmp"
    with open(temp_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.chmod(temp_path, 0o600)
    os.replace(temp_path, env_path)
else:
    os.chmod(env_path, 0o600)
PY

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
# 启动前轮转：日志超过 20 MB 时覆盖备份为 <name>.log.prev，再从空文件起写，避免长期涨爆磁盘
if os.path.exists(logfile) and os.path.getsize(logfile) > 20 * 1024 * 1024:
    os.replace(logfile, logfile + ".prev")
    print(f"[start.sh] rotated {os.path.basename(logfile)} (> 20 MB) -> {os.path.basename(logfile)}.prev")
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

# 3. muse2api（Hades 纯协议号池引擎：Rust Noise worker 自动拉起，热路径零 Chromium）
MUSE2API_HOME="$ROOT/muse2api" PYTHONPATH="$ROOT/muse2api/src" spawn_detached \
  muse2api \
  "$ROOT/muse2api" \
  "$ROOT/logs/muse2api.log" \
  "$ROOT/pids/muse2api.pid" \
  "$ROOT/muse2api/.venv/bin/python" -m uvicorn muse2api.app:app --host 127.0.0.1 --port 18610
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
