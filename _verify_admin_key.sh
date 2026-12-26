#!/bin/bash
# EXP-66 阶段 1 · muse2api 行为矩阵自测（独立临时数据目录 + 临时端口）
# 覆盖 design.md §四.2 矩阵（含 401 反向项）。不触碰 :18610 容器 / :18621 影子实例。
set -u
REPO_ROOT="$(cd "$(dirname "$0")" && pwd -P)"
M2A="$REPO_ROOT/muse2api"
PY="$M2A/venv-deps/bin/python"
TMP_HOME="$(mktemp -d "${TMPDIR:-/tmp}/muse2api-matrix-XXXXXX")"
PORT=18711
GEN_KEY="m2a_selftest_generation_0123456789abcdef"
ADM_KEY="adm_selftest_management_0123456789abcdef"
LOG="$TMP_HOME/server.log"
PASS=0; FAIL=0

cleanup() {
  [ -n "${SRV_PID:-}" ] && kill "$SRV_PID" 2>/dev/null
  wait 2>/dev/null
  rm -rf "$TMP_HOME"
}
trap cleanup EXIT

cd "$M2A" || exit 1
MUSE2API_HOME="$TMP_HOME" \
MUSE2API_PROFILE_ROOT="$TMP_HOME/profiles" \
MUSE2API_PORT="$PORT" \
MUSE2API_CDP_PORT=19311 \
MUSE2API_KEY="$GEN_KEY" \
MUSE2API_ADMIN_KEY="$ADM_KEY" \
MUSE2API_ADMIN_PASSWORD="matrix-admin-pass" \
MUSE2API_PUBLIC_BASE="" \
"$PY" -m uvicorn app:app --host 127.0.0.1 --port "$PORT" --log-level warning > "$LOG" 2>&1 &
SRV_PID=$!

for i in $(seq 1 60); do
  curl -sf "http://127.0.0.1:$PORT/healthz" > /dev/null 2>&1 && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "server died:"; tail -5 "$LOG"; exit 1; }
  sleep 0.5
done

check() {
  local label="$1" expect="$2" actual="$3"
  if [ "$expect" = "$actual" ]; then
    echo "PASS  $label  ->  $actual"; PASS=$((PASS+1))
  else
    echo "FAIL  $label  (expect $expect, got $actual)"; FAIL=$((FAIL+1))
  fi
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
BASE="http://127.0.0.1:$PORT"

echo "== 严格双 Key 模式（MUSE2API_ADMIN_KEY 已配置）=="
check "GET /healthz              无鉴权"                 200 "$(code "$BASE/healthz")"
check "GET /readyz               无鉴权"                 200 "$(code "$BASE/readyz")"
check "GET /v1/models   X-API-Key 生成Key"              200 "$(code -H "X-API-Key: $GEN_KEY" "$BASE/v1/models")"
check "GET /v1/models   Bearer    生成Key"              200 "$(code -H "Authorization: Bearer $GEN_KEY" "$BASE/v1/models")"
check "GET /v1/models   X-API-Key 管理Key  (反向401)"    401 "$(code -H "X-API-Key: $ADM_KEY" "$BASE/v1/models")"
check "GET /v1/models   Bearer    管理Key  (反向401)"    401 "$(code -H "Authorization: Bearer $ADM_KEY" "$BASE/v1/models")"
check "GET /admin/status X-API-Key 管理Key"             200 "$(code -H "X-API-Key: $ADM_KEY" "$BASE/admin/status")"
check "GET /admin/status Bearer    管理Key"             200 "$(code -H "Authorization: Bearer $ADM_KEY" "$BASE/admin/status")"
check "GET /admin/status X-API-Key 生成Key  (AC-3)"     401 "$(code -H "X-API-Key: $GEN_KEY" "$BASE/admin/status")"
check "GET /admin/status Bearer    生成Key  (AC-3)"     401 "$(code -H "Authorization: Bearer $GEN_KEY" "$BASE/admin/status")"
check "GET /admin/status 无凭证"                        401 "$(code "$BASE/admin/status")"
check "GET /admin/accounts X-API-Key 管理Key"           200 "$(code -H "X-API-Key: $ADM_KEY" "$BASE/admin/accounts")"
check "GET /admin/apikey  X-API-Key 管理Key (接入信息端点)" 200 "$(code -H "X-API-Key: $ADM_KEY" "$BASE/admin/apikey")"

echo "== 回退模式（重启进程，仅配生成 Key）=="
kill "$SRV_PID" 2>/dev/null; wait "$SRV_PID" 2>/dev/null
MUSE2API_HOME="$TMP_HOME" \
MUSE2API_PROFILE_ROOT="$TMP_HOME/profiles" \
MUSE2API_PORT="$PORT" \
MUSE2API_CDP_PORT=19311 \
MUSE2API_KEY="$GEN_KEY" \
MUSE2API_ADMIN_PASSWORD="matrix-admin-pass" \
MUSE2API_PUBLIC_BASE="" \
"$PY" -m uvicorn app:app --host 127.0.0.1 --port "$PORT" --log-level warning >> "$LOG" 2>&1 &
SRV_PID=$!
for i in $(seq 1 60); do
  curl -sf "http://127.0.0.1:$PORT/healthz" > /dev/null 2>&1 && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "server died:"; tail -5 "$LOG"; exit 1; }
  sleep 0.5
done

check "回退: GET /admin/status X-API-Key 生成Key (兼容旧行为)" 200 "$(code -H "X-API-Key: $GEN_KEY" "$BASE/admin/status")"
check "回退: GET /admin/status 错误Key                        " 401 "$(code -H "X-API-Key: not-the-key" "$BASE/admin/status")"
if grep -q "MUSE2API_ADMIN_KEY 未配置" "$LOG"; then
  echo "PASS  回退: WARN 日志已打印"; PASS=$((PASS+1))
else
  echo "FAIL  回退: 未找到回退 WARN 日志"; FAIL=$((FAIL+1))
fi

echo
echo "结果: PASS=$PASS FAIL=$FAIL  (临时数据目录已隔离: $TMP_HOME，验证后自动清理)"
[ "$FAIL" = "0" ]
