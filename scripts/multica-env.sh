#!/usr/bin/env bash
# Somnia Studio 本地托管环境启动脚本（供 .multica/environments.toml 调用）
# 用法：scripts/multica-env.sh app|admin
# 所有子服务留在当前进程组内，环境停止或收到 SIGTERM 时统一关闭；不打印任何 .env 内容。
set -euo pipefail

MODE="${1:-app}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

log() { printf '[multica-env:%s] %s\n' "$MODE" "$*"; }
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
  fi
}

if [ "$MODE" = "admin" ]; then
  : "${MULTICA_PORT:?MULTICA_PORT is required}"
  RUNTIME_ROOT="$(resolve_runtime_root)"
  ADMIN_DIR="$RUNTIME_ROOT/admin-web"
  if [ ! -x "$ADMIN_DIR/node_modules/.bin/vite" ]; then
    log "安装 admin-web 依赖（pnpm install --frozen-lockfile）"
    (cd "$ADMIN_DIR" && run_pnpm install --frozen-lockfile)
  fi
  export VITE_API_PROXY_TARGET="${SOMNIA_ADMIN_API_TARGET:-http://127.0.0.1:8788}"
  log "管理端预览: http://localhost:${MULTICA_PORT}（/api 代理 -> ${VITE_API_PROXY_TARGET}）"
  cd "$ADMIN_DIR"
  exec ./node_modules/.bin/vite --host 127.0.0.1 --port "$MULTICA_PORT" --strictPort
fi

[ "$MODE" = "app" ] || die "未知模式: ${MODE}（支持 app / admin）"
: "${MULTICA_PORT:?MULTICA_PORT is required}"
case "$MULTICA_PORT" in
  *[!0-9]*) die "MULTICA_PORT 非法: $MULTICA_PORT" ;;
esac
command -v node >/dev/null 2>&1 || die "未找到 node"
command -v curl >/dev/null 2>&1 || die "未找到 curl"

WEB_PORT="$MULTICA_PORT"
API_PORT=$((WEB_PORT + 1))
BRIDGE_PORT=$((WEB_PORT + 2))
WORKFLOW_RUNTIME_PORT=$((WEB_PORT + 3))

RUNTIME_ROOT="$(resolve_runtime_root)"
HONO_DIR="$RUNTIME_ROOT/tapcanvas/apps/hono-api"
WEB_DIR="$RUNTIME_ROOT/tapcanvas/apps/web"
CLI_DIR="$RUNTIME_ROOT/tapcanvas/apps/agents-cli"

ensure_app_deps "$RUNTIME_ROOT"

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
export WORKFLOW_RUNTIME_REMOTE_BASE_URL="http://127.0.0.1:$WORKFLOW_RUNTIME_PORT"
export WORKFLOW_RUNTIME_READY_FILE="/tmp/somnia-multica-workflow-ready-$WEB_PORT.json"
export INPROCESS_WORKER_READY_FILE="/tmp/somnia-multica-inprocess-ready-$WEB_PORT.json"
export TAPCANVAS_API_INTERNAL_BASE="http://127.0.0.1:$API_PORT"
export LOCAL_ASSET_PUBLIC_BASE_URL="http://localhost:$WEB_PORT/assets/local"
export CORS_ALLOWED_ORIGINS="http://localhost:$WEB_PORT,http://127.0.0.1:$WEB_PORT,http://localhost:$API_PORT,http://127.0.0.1:$API_PORT${CORS_ALLOWED_ORIGINS:+,$CORS_ALLOWED_ORIGINS}"

CHILD_PIDS=""
cleanup() {
  trap - EXIT TERM INT
  local pid
  if [ -n "$CHILD_PIDS" ]; then
    for pid in $CHILD_PIDS; do
      kill "$pid" 2>/dev/null || true
    done
    wait 2>/dev/null || true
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

if curl --noproxy '*' --max-time 2 -fsS http://127.0.0.1:18610/healthz >/dev/null 2>&1; then
  log "复用本机 muse2api :18610"
else
  log "警告: 本机 muse2api :18610 未响应，号池相关功能可能不可用"
fi

# 1. Agents Bridge（与主栈共用 .env 中的 AGENTS_BRIDGE_TOKEN）
start_bg agents-bridge "$CLI_DIR" node dist/cli/index.js serve --host 127.0.0.1 --port "$BRIDGE_PORT" --body-limit 8000000
wait_http agents-bridge "http://127.0.0.1:$BRIDGE_PORT/health" 120

# 2. Hono API
start_bg tapcanvas-api "$HONO_DIR" node dist/main.js
wait_http tapcanvas-api "http://127.0.0.1:$API_PORT/health/version" 240

# 3. 后台 Workers：workflow-runtime-worker 使用自身 localExecutionDo，避免自代理递归
start_bg workflow-runtime-worker "$HONO_DIR" node dist/workflow-runtime-worker.js
WORKFLOW_PID="$LAST_PID"
start_bg async-image-worker "$HONO_DIR" node dist/async-image-worker.js
ASYNC_IMAGE_PID="$LAST_PID"
start_bg inprocess-worker "$HONO_DIR" node dist/inprocess-worker.js
INPROCESS_PID="$LAST_PID"

wait_ready_file workflow-runtime-worker "$WORKFLOW_PID" "$WORKFLOW_RUNTIME_READY_FILE" 120
wait_ready_file inprocess-worker "$INPROCESS_PID" "$INPROCESS_WORKER_READY_FILE" 120
sleep 2
kill -0 "$ASYNC_IMAGE_PID" 2>/dev/null || die "async-image-worker 提前退出（pid=${ASYNC_IMAGE_PID}）"

# 4. 用户端 Vite（/api 代理指向本环境的 API_PORT）
( cd "$WEB_DIR" && export API_PROXY_TARGET="http://127.0.0.1:$API_PORT" && export VITE_API_BASE="/api" && exec ./node_modules/.bin/vite --host 127.0.0.1 --port "$WEB_PORT" --strictPort ) &
LAST_PID=$!
CHILD_PIDS="$CHILD_PIDS $LAST_PID"
log "已启动 tapcanvas-web (pid=$LAST_PID)"
wait_http tapcanvas-web "http://127.0.0.1:$WEB_PORT/api/health/version" 120

log "用户端全栈就绪: http://localhost:$WEB_PORT"
log "  /pricing: http://localhost:$WEB_PORT/pricing"
log "  API 代理: /api -> http://127.0.0.1:$API_PORT"
log "  Bridge: http://127.0.0.1:$BRIDGE_PORT  Workflow 控制端口: 127.0.0.1:$WORKFLOW_RUNTIME_PORT"

while :; do
  for pid in $CHILD_PIDS; do
    if ! kill -0 "$pid" 2>/dev/null; then
      die "子进程已退出（pid=${pid}），关闭环境"
    fi
  done
  sleep 5 &
  WAIT_PID=$!
  wait "$WAIT_PID" 2>/dev/null || true
done
