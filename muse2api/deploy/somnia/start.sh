#!/usr/bin/env bash
# Somnia Studio 隔离启动脚本（HadesDev99/muse2api）
# 用法：bash deploy/somnia/start.sh [env 文件，默认 <仓库根>/.env.somnia]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${1:-$ROOT/.env.somnia}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "缺少环境文件：$ENV_FILE" >&2
  echo "请先执行：cp $ROOT/deploy/somnia/.env.somnia.example $ROOT/.env.somnia && chmod 600 $ROOT/.env.somnia" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

if [[ -z "${MUSE2API_KEY:-}" || "${MUSE2API_KEY}" == replace_with_* ]]; then
  echo "MUSE2API_KEY 未替换为独立随机密钥，拒绝启动" >&2
  exit 1
fi
if [[ -z "${MUSE2API_ADMIN_KEY:-}" || "${MUSE2API_ADMIN_KEY}" == replace_with_* ]]; then
  echo "MUSE2API_ADMIN_KEY 未替换为独立管理 Key，拒绝启动" >&2
  exit 1
fi
if [[ "${MUSE2API_ADMIN_KEY}" == "${MUSE2API_KEY}" ]]; then
  echo "MUSE2API_ADMIN_KEY 必须与 MUSE2API_KEY 不同值（管理/生成凭证隔离）" >&2
  exit 1
fi
if [[ "${MUSE2API_TRANSPORT:-}" != "noise" ]]; then
  echo "MUSE2API_TRANSPORT 必须固定为 noise（当前：${MUSE2API_TRANSPORT:-<空>}）" >&2
  exit 1
fi
if [[ -z "${MUSE2API_PROFILE_ROOT:-}" ]]; then
  echo "MUSE2API_PROFILE_ROOT 不能为空，必须与生产号池隔离" >&2
  exit 1
fi
if [[ "${MUSE2API_CDP_PORT:-19210}" == "19210" ]]; then
  echo "MUSE2API_CDP_PORT 不能使用生产默认 19210（请使用模板中的 19211）" >&2
  exit 1
fi
if [[ "${MUSE2API_PORT:-18610}" == "18610" ]]; then
  echo "MUSE2API_PORT 不能使用生产号池端口 18610（请使用模板中的 18611）" >&2
  exit 1
fi
if [[ "${MUSE2API_MCP_ENABLED:-1}" != "0" ]]; then
  echo "提示：Somnia 部署建议设置 MUSE2API_MCP_ENABLED=0" >&2
fi

PYTHON_BIN="${MUSE2API_PYTHON:-$ROOT/.venv/bin/python}"
if [[ ! -x "$PYTHON_BIN" ]]; then
  PYTHON_BIN="$(command -v python3)"
fi
export PYTHONPATH="$ROOT/src${PYTHONPATH:+:$PYTHONPATH}"
export MUSE2API_HOME="${MUSE2API_HOME:-$ROOT}"
mkdir -p "${MUSE2API_DATA_DIR:-$ROOT/data}" "$MUSE2API_PROFILE_ROOT"

echo "启动 muse2api (transport=$MUSE2API_TRANSPORT, port=${MUSE2API_PORT:-18611}, cdp=${MUSE2API_CDP_PORT}, worker_port=${MUSE2API_RUST_WORKER_PORT:-18619})"
exec "$PYTHON_BIN" -m uvicorn muse2api.app:app \
  --host "${MUSE2API_HOST:-127.0.0.1}" \
  --port "${MUSE2API_PORT:-18611}" \
  --backlog 2048
