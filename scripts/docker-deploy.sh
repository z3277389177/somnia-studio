#!/usr/bin/env bash
# Somnia Studio 统一 Docker 部署辅助脚本。
# 用法：
#   scripts/docker-deploy.sh init            # 生成/检查本地 .env（空值/占位密钥自动替换为随机值，chmod 600）
#   scripts/docker-deploy.sh up [service...] # 构建并后台启动整个栈
#   scripts/docker-deploy.sh down [args...]  # 停止并移除容器（保留数据卷）
#   scripts/docker-deploy.sh ps              # 查看服务状态
#   scripts/docker-deploy.sh logs [service]  # 跟随日志
#   scripts/docker-deploy.sh config          # 校验并展开 compose 配置
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ENV_FILE="${TAPCANVAS_ENV_FILE:-$ROOT/.env}"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$ROOT/docker-compose.yml")

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    python3 -c "import secrets; print(secrets.token_hex($1))"
  fi
}

replace_or_append() {
  local key="$1" value="$2"
  if grep -q "^${key}=" "$ENV_FILE"; then
    python3 - "$ENV_FILE" "$key" "$value" <<'PY'
import pathlib, sys
path, key, value = sys.argv[1], sys.argv[2], sys.argv[3]
p = pathlib.Path(path)
lines = p.read_text(encoding="utf-8").splitlines()
out = []
for line in lines:
    if line.startswith(f"{key}="):
        out.append(f"{key}={value}")
    else:
        out.append(line)
p.write_text("\n".join(out) + "\n", encoding="utf-8")
PY
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

get_env_value() {
  local key="$1"
  grep -E "^${key}=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true
}

is_placeholder_secret() {
  local value="$1"
  if [ -z "$value" ]; then
    return 0
  fi
  case "$value" in
    change-me*|*change-me*|change_me*|*change_me*) return 0 ;;
  esac
  return 1
}

ensure_secret() {
  local key="$1" generated="$2" current
  current="$(get_env_value "$key")"
  if is_placeholder_secret "$current"; then
    replace_or_append "$key" "$generated"
    echo "[docker-deploy] 已生成随机值：$key"
  fi
}

init_env() {
  local created=0
  if [ ! -f "$ENV_FILE" ]; then
    cp "$ROOT/.env.example" "$ENV_FILE"
    created=1
  fi
  # 无论 .env 是否已存在，都把缺失、空值或示例占位密钥替换为随机值，
  # 避免按文档先 `cp .env.example .env` 时沿用公开弱密钥。
  ensure_secret POSTGRES_PASSWORD "$(rand_hex 24)"
  ensure_secret JWT_SECRET "$(rand_hex 32)"
  # 管理端敏感字段主密钥必须是 32 字节：rand_hex 32 → 64 位十六进制
  ensure_secret SETTINGS_ENCRYPTION_KEY "$(rand_hex 32)"
  ensure_secret INTERNAL_WORKER_TOKEN "$(rand_hex 24)"
  ensure_secret AGENTS_BRIDGE_TOKEN "$(rand_hex 24)"
  ensure_secret MUSE2API_API_KEY "m2a_$(rand_hex 24)"
  ensure_secret MUSE2API_ADMIN_KEY "adm_$(rand_hex 24)"
  ensure_secret TAPCANVAS_ADMIN_PASSWORD "$(rand_hex 12)"
  chmod 600 "$ENV_FILE"
  if [ "$created" = "1" ]; then
    echo "[docker-deploy] 已生成 $ENV_FILE（随机本地密钥，权限 600；请勿提交）"
  else
    echo "[docker-deploy] 已检查并加固已有 $ENV_FILE（占位/缺失密钥已替换为随机值，权限 600）"
  fi
  local data_dir
  data_dir="$(grep -E '^SOMNIA_DATA_DIR=' "$ENV_FILE" | tail -1 | cut -d= -f2- || true)"
  data_dir="${data_dir:-./data}"
  case "$data_dir" in
    /*) ;;
    *) data_dir="$ROOT/${data_dir#./}" ;;
  esac
  mkdir -p "$data_dir/muse2api" "$data_dir/project-data" "$data_dir/assets-public"
}

cmd="${1:-help}"
shift || true
case "$cmd" in
  init)
    init_env
    ;;
  up)
    init_env
    exec "${COMPOSE[@]}" up -d --build "$@"
    ;;
  down)
    exec "${COMPOSE[@]}" down "$@"
    ;;
  ps)
    exec "${COMPOSE[@]}" ps "$@"
    ;;
  logs)
    if [ "$#" -gt 0 ]; then
      exec "${COMPOSE[@]}" logs -f --tail 200 "$@"
    else
      exec "${COMPOSE[@]}" logs -f --tail 200
    fi
    ;;
  config)
    exec "${COMPOSE[@]}" config "$@"
    ;;
  *)
    sed -n '2,12p' "$0"
    exit 1
    ;;
esac
