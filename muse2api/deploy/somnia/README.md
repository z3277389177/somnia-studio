# Somnia Studio 隔离部署（双轨灰度）

用于在不影响现有生产号池（`:18610` / CDP `19210`）的前提下运行 HadesDev99/muse2api 纯协议节点。

## 步骤

1. 复制模板并生成独立密钥：
   ```bash
   cp deploy/somnia/.env.somnia.example .env.somnia
   chmod 600 .env.somnia
   # 编辑 MUSE2API_KEY（独立随机 m2a_ 密钥）与 MUSE2API_ADMIN_KEY（独立随机 adm_ 管理密钥，须与前者不同值），并按实际目录调整 MUSE2API_PROFILE_ROOT
   ```
2. 编译 Rust Noise Worker：
   ```bash
   (cd rust-worker && cargo build --release)
   ```
3. 启动（模板默认 `127.0.0.1:18611`，Rust worker `18619`，CDP 端口 `19211`）：
   ```bash
   bash deploy/somnia/start.sh
   ```
4. 健康检查：
   ```bash
   curl -s http://127.0.0.1:18611/healthz
   curl -s http://127.0.0.1:18611/readyz
   ```

## 鉴权（双 Key 隔离）

- `/v1/*` 只接受 `MUSE2API_KEY`（x-api-key 或 Authorization: Bearer）。
- `/admin/*` 只接受独立管理 Key `MUSE2API_ADMIN_KEY`；用生成 Key 调用返回 401。
- 未配置 `MUSE2API_ADMIN_KEY` 时回退旧行为（生成 Key 可访问管理面并打印一次告警），Somnia 模板与 `start.sh` 强制要求配置且与生成 Key 不同值。
- `GET /admin/apikey` 返回生成 Key 接入信息（hono 转发层负责掩码输出）；托管部署（`MUSE2API_MANAGED_DEPLOYMENT=1`）下 `POST /admin/apikey/rotate` 返回 409 运维指引，需更新部署环境文件后重启生效。

## 关键隔离项

- `MUSE2API_TRANSPORT=noise`：不进入 Chromium/浏览器回退路径。
- `MUSE2API_CDP_PORT=19211` 与独立 `MUSE2API_PROFILE_ROOT`：即使显式走浏览器回退也不会接管生产 Chrome。
- `MUSE2API_MCP_ENABLED=0`、`MUSE2API_MANAGED_DEPLOYMENT=1`。
- `noise` 传输下 `POST /admin/accounts/{id}/test` 默认走纯 HTTP（`/api/session` + 额度）探测，不拉起 Chrome；需要浏览器验证时显式传 `?browser=true`。
- 节点健康后可低峰期把指向 `:18610` 的 `MUSE2API_BASE_URL` 临时切到本节点做双轨灰度；退出灰度前先确认 `:18611` 与 Rust worker 已停止，并清理测试账号。
