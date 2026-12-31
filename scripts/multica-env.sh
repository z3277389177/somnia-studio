#!/usr/bin/env bash
# Somnia Studio 本地托管环境启动脚本（供 .multica/environments.toml 调用）
# 用法：scripts/multica-env.sh stack|app|admin|muse
# 所有子服务留在当前进程组内，环境停止或收到 SIGTERM 时统一关闭；不打印任何 .env 内容。
set -euo pipefail

MODE="${1:-app}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MODE_TAG="$MODE"

log() { printf '[multica-env:%s] %s\n' "$MODE" "$*"; }
warn() { printf '[multica-env:%s] 警告: %s\n' "$MODE" "$*" >&2; }
die() { printf '[multica-env:%s] ERROR: %s\n' "$MODE" "$*" >&2; exit 1; }

run_pnpm() {
  if command -v pnpm >/dev/null 2>&1; then
    pnpm "$@"
  else
    corepack pnpm@10.8.1 "$@"
  fi
}

# 独立 worktree 缺少 gitignored 的 node_modules / .env / dist 时，
# 回退到主检出（git common dir 所在目录），避免在 worktree 重复安装与构建。
resolve_runtime_root() {
  local common_dir=""
  local main_dir=""
  common_dir="$(git -C "$ROOT" rev-parse --git-common-dir 2>/dev/null || true)"
  if [ -n "$common_dir" ]; then
    case "$common_dir" in
      /*) main_dir="$(dirname "$common_dir")" ;;
      *) main_dir="$(cd "$ROOT/$common_dir/.." && pwd)" ;;
    esac
  fi
  if [ -d "$ROOT/tapcanvas/apps/hono-api/node_modules" ] \
    && [ -d "$ROOT/tapcanvas/apps/web/node_modules" ] \
    && [ -f "$ROOT/tapcanvas/apps/hono-api/.env" ] \
    && [ -f "$ROOT/tapcanvas/apps/hono-api/dist/main.js" ]; then
    printf '%s\n' "$ROOT"
    return
  fi
  if [ -n "$main_dir" ] && [ "$main_dir" != "$ROOT" ] \
    && [ -d "$main_dir/tapcanvas/apps/hono-api/node_modules" ] \
    && [ -d "$main_dir/tapcanvas/apps/web/node_modules" ] \
    && [ -d "$main_dir/tapcanvas/apps/agents-cli/node_modules" ] \
    && [ -f "$main_dir/tapcanvas/apps/hono-api/.env" ] \
    && [ -f "$main_dir/tapcanvas/apps/hono-api/dist/main.js" ] \
    && [ -f "$main_dir/tapcanvas/apps/agents-cli/dist/cli/index.js" ]; then
    printf '[multica-env:%s] worktree 缺少本机依赖，回退使用主检出的依赖与构建产物: %s\n' "$MODE" "$main_dir" >&2
    printf '%s\n' "$main_dir"
    return
  fi
  printf '%s\n' "$ROOT"
}

ensure_app_deps() {
  local runtime="$1"
  if [ ! -x "$runtime/tapcanvas/apps/web/node_modules/.bin/vite" ] \
    || [ ! -d "$runtime/tapcanvas/apps/hono-api/node_modules" ] \
    || [ ! -d "$runtime/tapcanvas/apps/agents-cli/node_modules" ]; then
    log "安装 tapcanvas 依赖（pnpm install --frozen-lockfile）"
    (cd "$runtime/tapcanvas" && run_pnpm install --frozen-lockfile)
  fi
  if [ ! -f "$runtime/tapcanvas/apps/hono-api/dist/main.js" ] \
    || [ ! -f "$runtime/tapcanvas/apps/hono-api/dist/workflow-runtime-worker.js" ] \
    || [ ! -f "$runtime/tapcanvas/apps/hono-api/dist/async-image-worker.js" ] \
    || [ ! -f "$runtime/tapcanvas/apps/hono-api/dist/inprocess-worker.js" ]; then
    log "构建 hono-api 与 workers"
    (cd "$runtime/tapcanvas/apps/hono-api" && run_pnpm run build)
  fi
  if [ ! -f "$runtime/tapcanvas/apps/agents-cli/dist/cli/index.js" ]; then
    log "构建 agents-cli"
    (cd "$runtime/tapcanvas/apps/agents-cli" && run_pnpm run build)
  fi
  if [ ! -f "$runtime/tapcanvas/apps/hono-api/.env" ]; then
    cp "$runtime/tapcanvas/apps/hono-api/.env.example" "$runtime/tapcanvas/apps/hono-api/.env"
    chmod 600 "$runtime/tapcanvas/apps/hono-api/.env"
    die "已从 .env.example 生成 hono-api/.env，请先填写 DATABASE_URL 等本机配置后重试"
  fi
  if [ ! -f "$runtime/tapcanvas/apps/web/.env" ]; then
    cp "$runtime/tapcanvas/apps/web/.env.example" "$runtime/tapcanvas/apps/web/.env"
    chmod 600 "$runtime/tapcanvas/apps/web/.env"
  fi
  ensure_hono_secret_defaults "$runtime/tapcanvas/apps/hono-api/.env"
}

# 与 start.sh 一致：缺少 JWT_SECRET / SETTINGS_ENCRYPTION_KEY 或仍是占位值时本地生成，
# 否则管理端保存发信 Key 会因缺主密钥报 503。只打印键名，绝不打印密钥值。
ensure_hono_secret_defaults() {
  local env_file="$1"
  python3 - "$env_file" <<'PY'
import os, re, secrets, sys

env_path = sys.argv[1]
placeholders = {
    "JWT_SECRET": {"", "replace-with-a-random-secret", "dev-secret"},
    "SETTINGS_ENCRYPTION_KEY": {"", "replace-with-a-strong-random-value", "replace-with-a-random-secret"},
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
        generated = secrets.token_hex(32)
        if match_index is None:
            lines.append(f"{key}={generated}")
        else:
            lines[match_index] = f"{key}={generated}"
        changed = True
        print(f"[multica-env:{os.environ.get('MODE_TAG', '')}] 已生成本机 {key} 并写入 hono-api/.env（值已隐藏）")
if changed:
    temp_path = env_path + ".tmp"
    with open(temp_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.chmod(temp_path, 0o600)
    os.replace(temp_path, env_path)
else:
    os.chmod(env_path, 0o600)
PY
}

ensure_admin_deps() {
  local runtime="$1"
  local admin_dir="$runtime/admin-web"
  if [ ! -x "$admin_dir/node_modules/.bin/vite" ]; then
    log "安装 admin-web 依赖（pnpm install --frozen-lockfile）"
    (cd "$admin_dir" && run_pnpm install --frozen-lockfile)
  fi
  if [ ! -f "$admin_dir/.env" ] && [ -f "$admin_dir/.env.example" ]; then
    cp "$admin_dir/.env.example" "$admin_dir/.env"
    chmod 600 "$admin_dir/.env"
  fi
}

# 复用本机已运行的 PostgreSQL / Redis；仅在未运行且本机存在数据目录时拉起，绝不停止它们。
ensure_shared_infra() {
  local runtime="$1"
  local pg_data="$runtime/data/pgdata"
  mkdir -p "$runtime/logs" "$runtime/pids"

  if ! pg_isready -h 127.0.0.1 -p 5432 -U tapcanvas >/dev/null 2>&1; then
    if [ -d "$pg_data" ]; then
      local pg_ctl_bin=""
      if command -v pg_ctl >/dev/null 2>&1; then
        pg_ctl_bin="$(command -v pg_ctl)"
      elif [ -x /usr/local/opt/postgresql@15/bin/pg_ctl ]; then
        pg_ctl_bin=/usr/local/opt/postgresql@15/bin/pg_ctl
      fi
      [ -n "$pg_ctl_bin" ] || die "PostgreSQL :5432 未运行且未找到 pg_ctl"
      log "PostgreSQL :5432 未运行，按主检出数据目录拉起"
      LC_ALL=C "$pg_ctl_bin" -D "$pg_data" -l "$runtime/logs/postgres.log" -o "-h 127.0.0.1 -p 5432" start >/dev/null
    fi
    local i=0
    while [ "$i" -lt 20 ]; do
      pg_isready -h 127.0.0.1 -p 5432 -U tapcanvas >/dev/null 2>&1 && break
      i=$((i + 1))
      sleep 0.5
    done
    pg_isready -h 127.0.0.1 -p 5432 -U tapcanvas >/dev/null 2>&1 \
      || die "PostgreSQL 127.0.0.1:5432 不可用（请先启动本机 PostgreSQL）"
  fi

  if ! redis-cli -h 127.0.0.1 -p 6379 ping >/dev/null 2>&1; then
    local redis_dir="$runtime/data/redis"
    if [ -d "$redis_dir" ] && command -v redis-server >/dev/null 2>&1; then
      log "Redis :6379 未运行，按主检出数据目录拉起"
      redis-server \
        --bind 127.0.0.1 --port 6379 \
        --dir "$redis_dir" \
        --daemonize yes \
        --pidfile "$runtime/pids/redis.pid" \
        --logfile "$runtime/logs/redis.log"
    fi
    local i=0
    while [ "$i" -lt 20 ]; do
      redis-cli -h 127.0.0.1 -p 6379 ping >/dev/null 2>&1 && break
      i=$((i + 1))
      sleep 0.5
    done
    redis-cli -h 127.0.0.1 -p 6379 ping >/dev/null 2>&1 \
      || die "Redis 127.0.0.1:6379 不可用（请先启动本机 Redis）"
  fi
  log "共享依赖就绪: PostgreSQL :5432 / Redis :6379"
}

ensure_muse_ready() {
  local muse_dir="$1"
  [ -x "$muse_dir/.venv/bin/python" ] \
    || die "缺少 muse2api 虚拟环境 ${muse_dir}/.venv（按 docs/QUICKSTART.md 创建）"
  [ -f "$muse_dir/.env" ] || die "缺少 ${muse_dir}/.env"
  if ! grep -Eq '^[[:space:]]*MUSE2API_KEY[[:space:]]*=[[:space:]]*[^[:space:]]' "$muse_dir/.env"; then
    die "${muse_dir}/.env 缺少 MUSE2API_KEY"
  fi
  if [ ! -x "$muse_dir/rust-worker/target/release/muse-noise-worker" ]; then
    warn "未找到 Rust Noise worker 可执行文件，号池将回退 Python Noise 层（readyz 的 rust_worker 为 false）"
  fi
}

# 托管号池使用独立数据目录（首次启动从主检出只读备份 sqlite + 小型 JSON 配置），
# 避免与环境外的本机 :18610 实例并发写同一份数据库。
prepare_muse_data() {
  local runtime="$1"
  local data_dir="$2"
  local src_dir="$runtime/muse2api/data"
  mkdir -p "$data_dir"
  chmod 700 "$data_dir"
  if [ ! -f "$data_dir/muse2api.db" ]; then
    if [ -f "$src_dir/muse2api.db" ] && command -v sqlite3 >/dev/null 2>&1; then
      if sqlite3 "$src_dir/muse2api.db" ".backup '$data_dir/muse2api.db'" >/dev/null 2>&1; then
        chmod 600 "$data_dir/muse2api.db"
        log "已从主检出只读快照号池数据库到 ${data_dir}（含当前账号池）"
      else
        rm -f "$data_dir/muse2api.db"
      fi
    fi
    if [ ! -f "$data_dir/muse2api.db" ] && [ -f "$src_dir/accounts.json" ]; then
      cp "$src_dir/accounts.json" "$data_dir/accounts.json"
      chmod 600 "$data_dir/accounts.json"
      log "已从主检出复制 accounts.json 到 ${data_dir}（不含媒体与历史任务）"
    fi
  fi
  local f
  for f in runtime-settings.json generation-queue.json proxies.json; do
    if [ -f "$src_dir/$f" ] && [ ! -f "$data_dir/$f" ]; then
      cp "$src_dir/$f" "$data_dir/$f"
      chmod 600 "$data_dir/$f"
    fi
  done
}

CHILD_PIDS=""
RUST_PORT=""
cleanup() {
  trap - EXIT TERM INT
  local pid
  if [ -n "$CHILD_PIDS" ]; then
    for pid in $CHILD_PIDS; do
      kill "$pid" 2>/dev/null || true
    done
    wait 2>/dev/null || true
  fi
  # muse2api 自己以新会话拉起 Rust Noise worker，父进程正常退出会回收；
  # 这里再按托管专用端口兜底清理，绝不触碰本机 :18619。
  if [ -n "$RUST_PORT" ] && [ "$RUST_PORT" != "18619" ] && command -v lsof >/dev/null 2>&1; then
    local rw_pids
    rw_pids="$(lsof -nP -tiTCP:"$RUST_PORT" -sTCP:LISTEN 2>/dev/null || true)"
    if [ -n "$rw_pids" ]; then
      kill $rw_pids 2>/dev/null || true
    fi
  fi
}
on_signal() {
  cleanup
  exit 0
}
trap cleanup EXIT
trap on_signal TERM INT

LAST_PID=""
start_bg() {
  local name="$1" dir="$2"
  shift 2
  ( cd "$dir" && exec "$@" ) &
  LAST_PID=$!
  CHILD_PIDS="$CHILD_PIDS $LAST_PID"
  log "已启动 $name (pid=$LAST_PID)"
}

wait_http() {
  local name="$1" url="$2" tries="${3:-120}" i=0
  while [ "$i" -lt "$tries" ]; do
    if curl --noproxy '*' --max-time 1 -fsS "$url" >/dev/null 2>&1; then
      log "$name 就绪: $url"
      return 0
    fi
    i=$((i + 1))
    sleep 0.5
  done
  die "$name 未在预期时间内就绪: $url"
}

wait_ready_file() {
  local name="$1" pid="$2" file="$3" tries="${4:-120}" i=0
  while [ "$i" -lt "$tries" ]; do
    if [ -f "$file" ]; then
      log "$name 就绪"
      return 0
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
      die "$name 提前退出（pid=${pid}）"
    fi
    i=$((i + 1))
    sleep 0.5
  done
  die "$name 未在预期时间内就绪（缺少 ${file}）"
}

validate_port() {
  local name="$1" value="$2"
  [ -n "$value" ] || die "缺少 ${name}"
  case "$value" in
    *[!0-9]*) die "${name} 非法: $value" ;;
  esac
  [ "$value" -ge 1024 ] && [ "$value" -le 65523 ] || die "${name} 超出可用范围: $value"
}

start_muse_service() {
  local runtime="$1" muse_port="$2" rust_port="$3"
  local muse_dir="$runtime/muse2api"
  local data_dir="/tmp/somnia-multica-muse-$muse_port"
  ensure_muse_ready "$muse_dir"
  prepare_muse_data "$runtime" "$data_dir"
  RUST_PORT="$rust_port"
  log "号池 muse2api: http://127.0.0.1:${muse_port}（Rust Noise worker :${rust_port}，独立数据目录 ${data_dir}）"
  start_bg muse2api "$muse_dir" env \
    MUSE2API_HOME="$muse_dir" \
    MUSE2API_HOST="127.0.0.1" \
    MUSE2API_PORT="$muse_port" \
    MUSE2API_RUST_WORKER_PORT="$rust_port" \
    MUSE2API_DATA_DIR="$data_dir" \
    PYTHONPATH="$muse_dir/src" \
    "$muse_dir/.venv/bin/python" -m uvicorn muse2api.app:app --host 127.0.0.1 --port "$muse_port"
  wait_http muse2api "http://127.0.0.1:${muse_port}/readyz" 240
}

if [ "$MODE" = "admin" ]; then
  : "${MULTICA_PORT:?MULTICA_PORT is required}"
  validate_port MULTICA_PORT "$MULTICA_PORT"
  RUNTIME_ROOT="$(resolve_runtime_root)"
  ensure_admin_deps "$RUNTIME_ROOT"
  ADMIN_DIR="$RUNTIME_ROOT/admin-web"
  export VITE_API_PROXY_TARGET="${SOMNIA_ADMIN_API_TARGET:-http://127.0.0.1:8788}"
  export VITE_API_BASE="/api"
  log "管理端预览: http://localhost:${MULTICA_PORT}（/api 代理 -> ${VITE_API_PROXY_TARGET}）"
  cd "$ADMIN_DIR"
  exec ./node_modules/.bin/vite --host 127.0.0.1 --port "$MULTICA_PORT" --strictPort
fi

if [ "$MODE" = "muse" ]; then
  : "${MULTICA_PORT:?MULTICA_PORT is required}"
  validate_port MULTICA_PORT "$MULTICA_PORT"
  MUSE_PORT="$MULTICA_PORT"
  RUST_PORT=$((MULTICA_PORT + 1))
  RUNTIME_ROOT="$(resolve_runtime_root)"
  start_muse_service "$RUNTIME_ROOT" "$MUSE_PORT" "$RUST_PORT"
  log "号池独立托管就绪: http://127.0.0.1:${MUSE_PORT}/readyz"
  while :; do
    for pid in $CHILD_PIDS; do
      kill -0 "$pid" 2>/dev/null || die "子进程已退出（pid=${pid}），关闭环境"
    done
    sleep 5 &
    WAIT_PID=$!
    wait "$WAIT_PID" 2>/dev/null || true
  done
fi

case "$MODE" in
  stack|app) ;;
  *) die "未知模式: ${MODE}（支持 stack / app / admin / muse）" ;;
esac

: "${MULTICA_PORT:?MULTICA_PORT is required}"
validate_port MULTICA_PORT "$MULTICA_PORT"
command -v node >/dev/null 2>&1 || die "未找到 node"
command -v curl >/dev/null 2>&1 || die "未找到 curl"

WEB_PORT="$MULTICA_PORT"
API_PORT=$((WEB_PORT + 1))
BRIDGE_PORT=$((WEB_PORT + 2))
WORKFLOW_RUNTIME_PORT=$((WEB_PORT + 3))
START_ADMIN=0
START_MUSE=0
ADMIN_PORT=""
MUSE_PORT=""
if [ "$MODE" = "stack" ]; then
  ADMIN_PORT=$((WEB_PORT + 4))
  MUSE_PORT=$((WEB_PORT + 5))
  RUST_PORT=$((WEB_PORT + 6))
  START_ADMIN=1
  START_MUSE=1
fi

RUNTIME_ROOT="$(resolve_runtime_root)"
HONO_DIR="$RUNTIME_ROOT/tapcanvas/apps/hono-api"
WEB_DIR="$RUNTIME_ROOT/tapcanvas/apps/web"
CLI_DIR="$RUNTIME_ROOT/tapcanvas/apps/agents-cli"

ensure_app_deps "$RUNTIME_ROOT"
ensure_shared_infra "$RUNTIME_ROOT"

if [ "$START_MUSE" = "1" ]; then
  # 先起托管号池，避免外层变量影响其端口选择
  start_muse_service "$RUNTIME_ROOT" "$MUSE_PORT" "$RUST_PORT"
else
  if curl --noproxy '*' --max-time 2 -fsS http://127.0.0.1:18610/healthz >/dev/null 2>&1; then
    log "复用本机 muse2api :18610"
  else
    warn "本机 muse2api :18610 未响应，号池相关功能可能不可用（可用 multica env start stack 使用托管号池）"
  fi
fi

ENV_FILE="$HONO_DIR/.env"
[ -f "$ENV_FILE" ] || die "缺少 ${ENV_FILE}（可从 .env.example 复制并填写 DATABASE_URL）"

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

# 派生端口与上游地址；dotenv 不会覆盖已存在的环境变量，因此这里优先于 .env 的固定端口。
export PORT="$API_PORT"
export API_LISTEN_HOST="127.0.0.1"
export AGENTS_BRIDGE_HOST="127.0.0.1"
export AGENTS_BRIDGE_PORT="$BRIDGE_PORT"
export AGENTS_BRIDGE_BASE_URL="http://127.0.0.1:$BRIDGE_PORT"
export AGENTS_BRIDGE_REPLICA_URLS="http://127.0.0.1:$BRIDGE_PORT"
export AGENTS_BRIDGE_AUTOSTART="0"
export WORKFLOW_RUNTIME_PORT=$((WEB_PORT + 3))
# 同一检出使用相同的数据库和工作流租约。仅复用同一用户、同一运行目录且
# 心跳与监听 PID 一致的本机 worker，不能把它加入本实例的回收列表。
SHARED_WORKFLOW_PID=""
LSOF="$(command -v lsof || true)"
if [ -z "$LSOF" ] && [ -x /usr/sbin/lsof ]; then LSOF=/usr/sbin/lsof; fi
if [ -n "$LSOF" ]; then
  for ready in /tmp/somnia-multica-workflow-ready-*.json; do
    [ -f "$ready" ] && [ -O "$ready" ] && [ ! -L "$ready" ] || continue
    base_port="${ready##*-}"
    base_port="${base_port%.json}"
    [[ "$base_port" =~ ^[1-9][0-9]{3,4}$ ]] || continue
    pid="$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
      const age=Date.now()-Date.parse(r.heartbeatAt);
      if (age>=0 && age<30000 && Number.isInteger(r.pid) && r.pid>1) console.log(r.pid)' "$ready" 2>/dev/null)" || continue
    [ -n "$pid" ] || continue
    "$LSOF" -nP -a -p "$pid" -iTCP:$((base_port + 3)) -sTCP:LISTEN -t >/dev/null 2>&1 || continue
    "$LSOF" -a -p "$pid" -d cwd -t "$HONO_DIR" >/dev/null 2>&1 || continue
    SHARED_WORKFLOW_PID="$pid"
    WORKFLOW_RUNTIME_PORT=$((base_port + 3))
    log "复用同一检出的工作流调度器 (pid=${pid}, port=${WORKFLOW_RUNTIME_PORT})"
    break
  done
fi
export WORKFLOW_RUNTIME_REMOTE_BASE_URL="http://127.0.0.1:$WORKFLOW_RUNTIME_PORT"
export WORKFLOW_RUNTIME_READY_FILE="/tmp/somnia-multica-workflow-ready-$WEB_PORT.json"
export INPROCESS_WORKER_READY_FILE="/tmp/somnia-multica-inprocess-ready-$WEB_PORT.json"
export TAPCANVAS_API_INTERNAL_BASE="http://127.0.0.1:$API_PORT"
export LOCAL_ASSET_PUBLIC_BASE_URL="http://localhost:$WEB_PORT/assets/local"
CORS_EXTRA="${CORS_ALLOWED_ORIGINS:-}"
if [ "$START_ADMIN" = "1" ]; then
  CORS_EXTRA="${CORS_EXTRA:+$CORS_EXTRA,}http://localhost:$ADMIN_PORT,http://127.0.0.1:$ADMIN_PORT"
  ensure_admin_deps "$RUNTIME_ROOT"
  export VITE_ADMIN_PREVIEW_ORIGIN="http://localhost:$ADMIN_PORT"
  if [ -z "${MUSE2API_ADMIN_KEY:-}" ]; then
    warn "hono-api .env 未设置 MUSE2API_ADMIN_KEY，号池管理面将回退生成 Key"
  fi
fi
export CORS_ALLOWED_ORIGINS="http://localhost:$WEB_PORT,http://127.0.0.1:$WEB_PORT,http://localhost:$API_PORT,http://127.0.0.1:$API_PORT${CORS_EXTRA:+,$CORS_EXTRA}"
if [ "$START_MUSE" = "1" ]; then
  export MUSE2API_BASE_URL="http://127.0.0.1:$MUSE_PORT"
  export AGENTS_API_BASE_URL="http://127.0.0.1:$MUSE_PORT/v1"
fi

# 1. Agents Bridge（与主栈共用 .env 中的 AGENTS_BRIDGE_TOKEN）
start_bg agents-bridge "$CLI_DIR" node dist/cli/index.js serve --host 127.0.0.1 --port "$BRIDGE_PORT" --body-limit 8000000
wait_http agents-bridge "http://127.0.0.1:$BRIDGE_PORT/health" 120

# 2. Hono API
start_bg tapcanvas-api "$HONO_DIR" node dist/main.js
wait_http tapcanvas-api "http://127.0.0.1:$API_PORT/health/version" 240
wait_http tapcanvas-api "http://127.0.0.1:$API_PORT/health/ready" 120

# 3. 后台 Workers：workflow-runtime-worker 使用自身 localExecutionDo，避免自代理递归
if [ -z "$SHARED_WORKFLOW_PID" ]; then
  start_bg workflow-runtime-worker "$HONO_DIR" node dist/workflow-runtime-worker.js
  WORKFLOW_PID="$LAST_PID"
fi
start_bg async-image-worker "$HONO_DIR" node dist/async-image-worker.js
ASYNC_IMAGE_PID="$LAST_PID"
start_bg inprocess-worker "$HONO_DIR" node dist/inprocess-worker.js
INPROCESS_PID="$LAST_PID"

if [ -z "$SHARED_WORKFLOW_PID" ]; then
  wait_ready_file workflow-runtime-worker "$WORKFLOW_PID" "$WORKFLOW_RUNTIME_READY_FILE" 120
fi
wait_ready_file inprocess-worker "$INPROCESS_PID" "$INPROCESS_WORKER_READY_FILE" 120
sleep 2
kill -0 "$ASYNC_IMAGE_PID" 2>/dev/null || die "async-image-worker 提前退出（pid=${ASYNC_IMAGE_PID}）"

# 4. 管理端 Vite（/api 代理指向同环境 API_PORT）
if [ "$START_ADMIN" = "1" ]; then
  ADMIN_DIR="$RUNTIME_ROOT/admin-web"
  log "管理端: http://localhost:${ADMIN_PORT}（/api 代理 -> http://127.0.0.1:${API_PORT}）"
  start_bg admin-web "$ADMIN_DIR" env \
    VITE_API_PROXY_TARGET="http://127.0.0.1:$API_PORT" \
    VITE_API_BASE="/api" \
    VITE_PORTAL_BASE_URL="http://localhost:$WEB_PORT" \
    ./node_modules/.bin/vite --host 127.0.0.1 --port "$ADMIN_PORT" --strictPort
  wait_http admin-web "http://127.0.0.1:$ADMIN_PORT/" 120
  wait_http admin-web "http://127.0.0.1:$ADMIN_PORT/api/health/ready" 120
fi

# 5. 用户端 Vite（/api 代理指向本环境的 API_PORT）
( cd "$WEB_DIR" && export API_PROXY_TARGET="http://127.0.0.1:$API_PORT" && export VITE_API_BASE="/api" && exec ./node_modules/.bin/vite --host 127.0.0.1 --port "$WEB_PORT" --strictPort ) &
LAST_PID=$!
CHILD_PIDS="$CHILD_PIDS $LAST_PID"
log "已启动 tapcanvas-web (pid=$LAST_PID)"
wait_http tapcanvas-web "http://127.0.0.1:$WEB_PORT/api/health/version" 120

if [ "$START_MUSE" = "1" ]; then
  log "全套托管环境就绪"
  log "  用户端: http://localhost:$WEB_PORT"
  log "  定价页: http://localhost:$WEB_PORT/pricing"
  log "  管理端: http://localhost:$ADMIN_PORT"
  log "  号池就绪探针: http://127.0.0.1:$MUSE_PORT/readyz"
  log "  API 代理: /api -> http://127.0.0.1:$API_PORT  Bridge: http://127.0.0.1:$BRIDGE_PORT  Workflow 控制端口: 127.0.0.1:$WORKFLOW_RUNTIME_PORT"
else
  log "用户端全栈就绪: http://localhost:$WEB_PORT"
  log "  /pricing: http://localhost:$WEB_PORT/pricing"
  log "  API 代理: /api -> http://127.0.0.1:$API_PORT"
  log "  Bridge: http://127.0.0.1:$BRIDGE_PORT  Workflow 控制端口: 127.0.0.1:$WORKFLOW_RUNTIME_PORT"
fi

while :; do
  if [ -n "$SHARED_WORKFLOW_PID" ] && ! kill -0 "$SHARED_WORKFLOW_PID" 2>/dev/null; then
    die "共享工作流调度器已停止，请重启本环境"
  fi
  for pid in $CHILD_PIDS; do
    if ! kill -0 "$pid" 2>/dev/null; then
      die "子进程已退出（pid=${pid}），关闭环境"
    fi
  done
  sleep 5 &
  WAIT_PID=$!
  wait "$WAIT_PID" 2>/dev/null || true
done
