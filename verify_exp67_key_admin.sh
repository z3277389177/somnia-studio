#!/bin/bash
# EXP-67 阶段 2 · Key 管理面 rotate 全流程实测（本地起服：真实 muse2api uvicorn + hono 内存应用）
# 覆盖：
#   场景 A（生产形态复刻）：MUSE2API_DOCKER=1 + env 注入 → rotate 409（.env + 六容器一次重建口径）
#   场景 B（非容器 env 模式）：rotate 成功（掩码响应）→ 上游已生效 → 旧 Key 中转 401（.env 同步必要性）
#   401 透传：管理 Key 配错 → 上游 401 经 hono 原样透传（不再折算 502，AC-1/RISK-3）
# 不触碰 :18610 容器与生产 .env；全部用临时 HOME + 临时端口。
#
# 用法：./verify_exp67_key_admin.sh
# 依赖：muse2api/venv-deps（python3 -m venv venv-deps && venv-deps/bin/pip install -r muse2api/requirements.txt
#       —— Python 3.9 需追加 eval_type_backport）、tapcanvas pnpm install、
#       pnpm --filter @tapcanvas/api prisma:generate（一次性）
set -u
REPO_ROOT="$(cd "$(dirname "$0")" && pwd -P)"
M2A="$REPO_ROOT/muse2api"
HONO="$REPO_ROOT/tapcanvas"
PY="$M2A/venv-deps/bin/python"
PORT=18721
GEN_KEY="m2a_exp67_selftest_generation_0123456789abcdef"
ADM_KEY="adm_exp67_selftest_management_fedcba9876543210"
TMP_HOME="$(mktemp -d "${TMPDIR:-/tmp}/muse2api-exp67-XXXXXX")"
LOG="$TMP_HOME/server.log"
PASS=0; FAIL=0; SRV_PID=""

cleanup() {
  [ -n "$SRV_PID" ] && kill "$SRV_PID" 2>/dev/null
  wait 2>/dev/null
  rm -rf "$TMP_HOME"
}
trap cleanup EXIT

check() {
  if [ "$2" = "$3" ]; then
    echo "PASS  $1  ->  $3"; PASS=$((PASS+1))
  else
    echo "FAIL  $1  (expect $2, got $3)"; FAIL=$((FAIL+1))
  fi
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

start_server() { # $1 = MUSE2API_DOCKER 值（"1" = 生产形态复刻；"" = 非容器形态）
  (
    export MUSE2API_DOCKER="$1" \
      MUSE2API_HOME="$TMP_HOME" MUSE2API_PROFILE_ROOT="$TMP_HOME/profiles" \
      MUSE2API_PORT="$PORT" MUSE2API_CDP_PORT=19321 \
      MUSE2API_KEY="$GEN_KEY" MUSE2API_ADMIN_KEY="$ADM_KEY" \
      MUSE2API_ADMIN_PASSWORD="exp67-admin-pass" MUSE2API_PUBLIC_BASE=""
    cd "$M2A" || exit 1
    exec "$PY" -m uvicorn app:app --host 127.0.0.1 --port "$PORT" --log-level warning
  ) > "$LOG" 2>&1 &
  SRV_PID=$!
  for _ in $(seq 1 60); do
    curl -sf "http://127.0.0.1:$PORT/healthz" > /dev/null 2>&1 && return 0
    kill -0 "$SRV_PID" 2>/dev/null || { echo "server died:"; tail -5 "$LOG"; exit 1; }
    sleep 0.5
  done
  echo "server not ready:"; tail -5 "$LOG"; exit 1
}

stop_server() {
  [ -n "$SRV_PID" ] && kill "$SRV_PID" 2>/dev/null
  wait "$SRV_PID" 2>/dev/null
  # 双保险：按精确端口兜底（只杀本脚本测试服务的监听进程，不按可执行名匹配）。
  local stray
  stray=$(lsof -tnP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -1)
  [ -n "$stray" ] && kill "$stray" 2>/dev/null
  sleep 0.5
  SRV_PID=""
}

run_e2e() { # $1 = EXP67_MODE
  local out rc
  out=$(cd "$HONO" && EXP67_ROTATE_E2E=1 EXP67_MODE="$1" \
    EXP67_M2A_BASE_URL="http://127.0.0.1:$PORT" \
    EXP67_GEN_KEY="$GEN_KEY" EXP67_ADM_KEY="$ADM_KEY" \
    pnpm --filter @tapcanvas/api exec vitest run src/modules/muse-pool/muse-pool.rotate-e2e.live.test.ts 2>&1)
  rc=$?
  printf '%s\n' "$out" | grep -E '✓|✗|×|Tests  |Test Files  ' || printf '%s\n' "$out" | tail -20
  check "e2e vitest 全部用例（$1 形态）" 0 "$rc"
}

echo "== EXP-67 Key 管理面 rotate 全流程实测（端口 $PORT，临时 HOME $TMP_HOME）=="

# ---------------- 场景 A：生产形态复刻（Docker + env 注入 → rotate 409） ----------------
echo "--- 场景 A：MUSE2API_DOCKER=1 + env 注入（生产形态） ---"
start_server 1
BASE="http://127.0.0.1:$PORT"

check "A0 /healthz"                          200 "$(code "$BASE/healthz")"
check "A1 管理Key 读 /admin/status"          200 "$(code -H "X-API-Key: $ADM_KEY" "$BASE/admin/status")"
check "A2 生成Key 打 /admin/* 仍 401"        401 "$(code -H "X-API-Key: $GEN_KEY" "$BASE/admin/status")"
check "A3 上游直连 rotate = 409（env 管理）" 409 "$(code -X POST -H "X-API-Key: $ADM_KEY" "$BASE/admin/apikey/rotate")"
echo "A3 上游 409 原文：$(curl -s -X POST -H "X-API-Key: $ADM_KEY" "$BASE/admin/apikey/rotate")"
run_e2e docker

stop_server

# ---------------- 场景 B：非容器 env 模式（rotate 成功路径） ----------------
echo "--- 场景 B：无 MUSE2API_DOCKER（非容器 env 模式） ---"
rm -rf "$TMP_HOME"; mkdir -p "$TMP_HOME"
start_server ''
BASE="http://127.0.0.1:$PORT"

check "B0 /healthz"                            200 "$(code "$BASE/healthz")"
check "B1 上游直连 GET /admin/apikey"          200 "$(code -H "X-API-Key: $ADM_KEY" "$BASE/admin/apikey")"
# e2e 先行（其用例假设首轮 rotate 未发生），curl 轮换演示放后。
run_e2e success
check "B2 上游直连 rotate = 200（可轮换）"     200 "$(code -X POST -H "X-API-Key: $ADM_KEY" "$BASE/admin/apikey/rotate")"
NEW_KEY_HINT=$(curl -s -X POST -H "X-API-Key: $ADM_KEY" "$BASE/admin/apikey/rotate" | "$PY" -c "import sys,json;print(json.load(sys.stdin).get('api_key',''))" 2>/dev/null)
echo "B2 rotate 后新 Key 掩码：$(echo "$NEW_KEY_HINT" | awk '{print substr($0,1,4)"****"substr($0,length($0)-3,4)}')"
check "B3 旧生成 Key 打 /v1/models = 401（上游已只认新 Key）" 401 "$(code -H "Authorization: Bearer $GEN_KEY" "$BASE/v1/models")"

echo "== 汇总：PASS=$PASS FAIL=$FAIL（另有 vitest e2e 两侧结果见上） =="
[ "$FAIL" -eq 0 ]
