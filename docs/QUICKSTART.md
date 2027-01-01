# Somnia Studio 上手手册（QUICKSTART）

面向第一次拿到仓库代码的朋友：按本文操作，几十分钟内就能在本机跑通 **用户端 + 管理端 + 主后端 + Muse 号池**，并在后台用零代码方式填好发信 Key、号池凭证与 ZPAY 参数。

> 当前版本明确边界：**免对象存储**（不需要 R2 / TOS / OSS）、**暂不开放第三方登录**（GitHub / 公众号 OAuth 无需配置）。只需要 PostgreSQL 连接和基础密钥即可启动。

---

## 1. 技术栈总览

| 组件 | 位置 | 技术 |
| --- | --- | --- |
| 用户端 Web | `tapcanvas/apps/web` | React + TypeScript + Vite（无限画布 `@xyflow/react`） |
| 独立管理端 | `admin-web/` | Vue 3 + TypeScript + Element Plus + Vite |
| 主后端 API | `tapcanvas/apps/hono-api` | Node.js + Hono（Express 承载）+ Prisma |
| 后台 Worker | 同目录 `scripts/` 与 `dist/*-worker.js` | BullMQ + Redis（workflow / async-image / inprocess 三个独立进程） |
| Agents Bridge | `tapcanvas/apps/agents-cli` | 本地 HTTP 桥接（DeepSeek Harness，默认 `:8799`） |
| Muse 号池反代 | `muse2api/` | Python 3 + FastAPI + Rust Noise worker（纯协议，热路径零 Chromium） |
| 数据库 | 本机/远程 PostgreSQL 15+（需 `pgvector` 扩展） | Prisma 迁移 + `schema.sql` |
| 缓存/队列 | Redis | BullMQ |
| 依赖安装 | `pnpm`（仓库锁定 10.8.1） | 通过 `corepack pnpm@10.8.1` 调用 |

本机需要准备：Node.js 22、corepack / pnpm、PostgreSQL 15（含 pgvector）、Redis、Python 3.11+、Rust（编译 `muse2api/rust-worker` 用）以及 ffmpeg（视频缩略图/转码用）；Chromium/Chrome 仅在登录引导或显式浏览器回退时需要。

---

## 2. 初始端口一览

| 服务 | 地址 / 端口 | 说明 |
| --- | --- | --- |
| 用户端 Web | `http://localhost:5175` | React 门户（`/api` 同源代理到 8788） |
| 管理端 Web | `http://localhost:5176` | 独立 Vue 管理端（`/api` 同源代理到 8788） |
| 主后端 API | `http://127.0.0.1:8788` | hono-api（健康检查 `/health/version`） |
| Agents Bridge | `http://127.0.0.1:8799` | 画布 Agent Harness 桥接 |
| muse2api | `http://127.0.0.1:18610` | Muse 号池反代（纯协议 Noise 引擎，管理面走管理端） |
| Rust Noise worker | `127.0.0.1:18619` | 由 muse2api 自动拉起的内部并发引擎（无需手动访问） |
| PostgreSQL | `127.0.0.1:5432` | 默认库名 `tapcanvas` |
| Redis | `127.0.0.1:6379` | BullMQ 队列与缓存 |
| Workflow Runtime 内部控制端口 | `127.0.0.1:8790` | workflow-runtime-worker 内部 RPC（一般无需直连） |

> `LOCAL_ASSET_PUBLIC_BASE_URL` 宿主机路线默认设为 `http://localhost:5175/assets/local`（与用户端页面同源，由 Vite 代理 `/assets/local` 到 8788）；公网部署改为 `https://<域名>/assets/local`。

---

## 3. 管理员账号与首次登录口令

- 空库首次启动 API 时会自动创建管理员账号（自带 **100000 初始积分**，个人账户 `personal_tapcanvas_admin`），可同时登录用户端（`http://localhost:5175`）与管理端（`http://localhost:5176`）。
- 管理员登录名来自 `.env` 的 `TAPCANVAS_ADMIN_USERNAME`（默认 `admin`），密码来自 `TAPCANVAS_ADMIN_PASSWORD`。
- **不再提供 `123456` 等默认弱口令**：
  - 首次启动 `start.sh` 若发现 `.env` 中 `TAPCANVAS_ADMIN_PASSWORD` 为空或仍是 `123456` / `change-me-admin-password` 等弱口令，会自动生成随机强口令写回 `tapcanvas/apps/hono-api/.env`（权限 `600`，不打印明文，仅打印一次读取指引）。
  - 查看已生成口令（请勿粘贴进公开渠道）：
    ```bash
    grep '^TAPCANVAS_ADMIN_PASSWORD=' tapcanvas/apps/hono-api/.env
    ```
  - 也可在首次启动前自行填入强口令（至少 8 位，避免 `123456`、`change-me-*`）。
  - 非本地生产环境（`NODE_ENV=production`）下，API 启动会拒绝默认/弱口令并明确报错；Docker 路线由 `scripts/docker-deploy.sh init` 自动生成随机强口令，查看方式为 `grep '^TAPCANVAS_ADMIN_PASSWORD=' .env`。
- 已经启动过的实例不会用 `.env` 覆盖库中已有密码；忘记密码时执行下面的命令按新口令重设并下线旧会话（先停 `tapcanvas-api`，或在其后重启 API 使新口令生效）：
  ```bash
  cd tapcanvas/apps/hono-api
  TAPCANVAS_ADMIN_USERNAME=admin corepack pnpm@10.8.1 exec node scripts/reset-admin-password.mjs '<你的新密码，至少 8 位>'
  ```

---

## 4. 零代码后台填 Key（管理端操作）

启动完成后打开 `http://localhost:5176`，用管理员账号登录，左侧进入 **「系统设置与渠道配置」**。所有配置都是 **保存草稿 → 点对应测试按钮 → 填发布原因 → 点「发布」**，**发布即生效，无需重启服务**。未发布的配置组保持 `.env` 里的值，发布后以管理端为准。

### 4.1 发信 Key（邮箱验证码 / 登录 / 找回密码）

1. 进入 **G03 发件邮箱与通知通道**。
2. 三选一（或在 `.env` 预置）：
   - **Resend HTTP**：填「发件地址」「发件名称」，在密钥框填 Resend API Key；
   - **标准 SMTP**（QQ/163/Resend SMTP 等）：填「SMTP 主机」「端口」「账号」「发件地址」，密钥框填 SMTP 授权码；SMTP 主机需在部署侧 `.env` 的 `SMTP_APPROVED_HOSTS` 白名单里登记；
   - **阿里云 DirectMail**：填发件地址与 Alias，密钥框填 AccessKey ID / Secret。
3. 点该通道卡片右上角 **「发送测试邮件」**（只会发到当前管理员已验证邮箱；每分钟最多 3 次）。
4. 点 **「保存草稿」** → **「发布」** 并填写发布原因。
5. 进入 **G02 注册登录与会话**，按需打开「开放注册」「密码注册」「密码登录」「验证码登录」「找回密码」等开关，同样 **保存草稿 → 发布**。
6. 若想跳过管理端、只靠 `.env` 发信：在 `.env` 配置 `RESEND_API_KEY` / `SMTP_*` / `ALIYUN_*` 任一组并重启 API 即可；管理端发布 mail 后会覆盖 `.env`。

### 4.2 Muse 号池凭证

1. 进入 **G07 Muse 号池连接与告警**。
2. 「网关地址」填 `http://127.0.0.1:18610`（本机 muse2api），「模型鉴权密钥」填 `muse2api/.env` 中的 `MUSE2API_KEY`（`m2a_` 开头）。
   - 也可在 `tapcanvas/apps/hono-api/.env` 设置 `MUSE2API_BASE_URL` 与 `MUSE2API_API_KEY` 作为基线。
3. 点 **「通道测试」**，看到 `CONNECTED` 表示连通；随后 **「保存草稿」→「发布」**。
4. 号池账号的导入、Cookie、代理与账号状态维护在 **「号池账号维护」**（`/muse-pool`）页面操作；模型启停与积分定价在 **「模型与定价」**。

### 4.3 ZPAY 在线支付参数

1. 进入 **G08 在线支付 · ZPAY**。
2. 填写「商户号 pid」「支付宝/微信 cid」「异步通知地址」「同步回跳地址」「金额限额」等；「商户签名密钥 KEY」填 ZPAY 后台给出的密钥。
   - 回调地址必须与部署 `.env` 的 `PAYMENT_NOTIFY_URL` / `PAYMENT_RETURN_URL` **完全一致**，且为 HTTPS、不带查询参数。
   - 网关地址固定为 `https://zpayz.cn`。
3. 点 **「测试连通性」**（`VERIFIED` 才能发布启用）；再 **「保存草稿」→「发布」**。
4. 公众收款由管理端 G08 的渠道总开关与顶部「收付款状态」的全局/渠道停收开关直接控制，并需唯一管理员身份校验通过；管理端顶部「收付款状态」会列出当前阻塞原因，可按提示补齐。未配置商户号 pid 或密钥时不会放行真实下单（下单与支付尝试会返回清晰提示，不会向外部发无效请求）。商品与积分包在 **「商品与权益」** 配置并发布；首次可点 **「生成默认示例套餐（草稿）」** 一键生成基础/进阶积分包与月度会员草稿（幂等防重复，不会自动上架），改价后逐个发布即可。

#### ZPAY 正式开通 5 步检查表

- [ ] **1. 填写商户参数**：在 G08 填 `pid`、商户密钥 `key`，以及无查询参数的公网 HTTPS `notifyUrl` / `returnUrl`（与 `.env` 的 `PAYMENT_NOTIFY_URL` / `PAYMENT_RETURN_URL` 完全一致），按需填写支付宝/微信 `cid` 与金额限额。
- [ ] **2. 连通性测试并发布**：点「测试连通性」通过后「保存草稿」→「发布」。
- [ ] **3. 上架至少 1 个商品**：在「商品与权益」生成或新建商品，确认价格与退款条款后点「发布」，至少 1 个商品处于在售。
- [ ] **4. 解除停收开关**：确认管理端顶部「收付款状态」不再显示 `CHANNEL_SUSPENDED` / `GLOBAL_SUSPENDED` 等阻塞原因，管理员账号唯一且身份校验通过。
- [ ] **5. 小额受控实测**：用测试账号完成一笔小额真实支付并核对到账；停收开关解除且渠道已启用后公众即可下单支付。

> 切勿把任何真实密钥写进仓库文件或本文档；所有密钥在管理端仅显示掩码，并使用 `.env` 的 `SETTINGS_ENCRYPTION_KEY` 加密落库。

---

## 5. 一键建库、迁移、启动

### 5.1 安装依赖

```bash
# 仓库根目录
cd tapcanvas && corepack pnpm@10.8.1 install --frozen-lockfile && cd ..
cd admin-web && corepack pnpm@10.8.1 install --frozen-lockfile && cd ..

# muse2api 虚拟环境与 Rust Noise worker（首次需要）
python3 -m venv muse2api/.venv
muse2api/.venv/bin/pip install -r muse2api/requirements.txt
(cd muse2api/rust-worker && cargo build --release)
cp muse2api/.env.example muse2api/.env      # 填入 MUSE2API_KEY 与独立 MUSE2API_ADMIN_KEY（必须不同值）
# 本机纯协议运行：MUSE2API_TRANSPORT=noise、MUSE2API_RUST_WORKER=1、MUSE2API_CONCURRENCY=64
```

### 5.2 建库与迁移

```bash
# 1) 在 PostgreSQL 里创建数据库（需要 pgvector 扩展）
createdb -h 127.0.0.1 -U postgres tapcanvas
# 如使用 psql：CREATE DATABASE tapcanvas;

# 2) 准备后端环境变量
cp tapcanvas/apps/hono-api/.env.example tapcanvas/apps/hono-api/.env
# 编辑 .env，至少填写 DATABASE_URL（例如 postgres://postgres:postgres@127.0.0.1:5432/tapcanvas）
# JWT_SECRET / SETTINGS_ENCRYPTION_KEY 留空或保持占位值即可，start.sh 首次启动会自动生成强随机值写入 .env

# 3) 前端环境变量（占位值即可通过前端校验，无需真实对象存储/GitHub 配置）
cp tapcanvas/apps/web/.env.example tapcanvas/apps/web/.env

# 4) 生成 Prisma Client、建表、执行迁移
cd tapcanvas/apps/hono-api
corepack pnpm@10.8.1 exec prisma generate
corepack pnpm@10.8.1 run db:pg:schema
corepack pnpm@10.8.1 run db:pg:migrate
corepack pnpm@10.8.1 run build
cd ../../..
```

### 5.3 启动

```bash
./start.sh     # 启动 PostgreSQL/Redis/muse2api/Bridge/API/3 个 Worker/用户端/管理端
./status.sh    # 查看每个服务是否 READY
./stop.sh      # 停止全部服务
```

首次启动 `start.sh` 会：
- 检查 `.env`，缺少 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY` 或管理员密码为空/弱口令时，自动生成随机强值写回本机未追踪的 `.env`（权限 `600`，不打印密钥原文）；管理员口令用 `grep '^TAPCANVAS_ADMIN_PASSWORD=' tapcanvas/apps/hono-api/.env` 查看；
- 启动后访问用户端 `http://localhost:5175`、管理端 `http://localhost:5176`（号池与接入 Key 在管理端「号池与告警」「服务接入 / Key 管理」维护，`muse2api` 的号池管理面由管理端转发）；`/readyz` 返回 `transport: "noise"`、`rust_worker: true`、`browser_running: false` 即为纯协议就绪。

> 生产环境反向代理需要把 `/api`、`/public`、`/assets/local`、`/assets/muse` 以及协作 WebSocket `/canvas-presence/`、`/yjs/` 同源转发到 8788（容器内由 `web/nginx.conf` 完成），并保留 `Host $http_host` / `X-Forwarded-Proto $scheme` 来源校验所需的头；完整 TLS 反代与登录限流模板见 `docs/docker-deploy.md` 第 9 节。

### 5.4 Multica 托管预览（跨回合保活）

仓库根目录提供 `.multica/environments.toml`，在 Multica 任务里可直接启动由 daemon 托管的预览环境（任务结束后继续在线，TTL 24h）：

```bash
multica env start stack   # 全套：web / API / Bridge / 3 个 workers / 管理端 / 托管号池 muse2api
multica env start app     # 仅用户端全栈（复用本机 muse2api :18610）
multica env start admin   # 独立管理端（默认代理本机 127.0.0.1:8788，可用 SOMNIA_ADMIN_API_TARGET 覆盖）
multica env start muse    # 独立托管号池 muse2api（复用主检出账号快照）
multica env list          # 查看在线环境与日志路径
multica env stop stack    # 停止整套托管环境
```

端口从 `MULTICA_PORT` 派生（同一环境独占 10 个连续端口）：

| 环境 | 服务端口 |
| --- | --- |
| `stack` | 用户端 `+0`、API `+1`、Bridge `+2`、workflow 控制端口 `+3`、管理端 `+4`、托管 muse2api `+5`、Rust Noise worker `+6` |
| `app` | 用户端 `+0`、API `+1`、Bridge `+2`、workflow 控制端口 `+3` |
| `admin` | 管理端 `+0`（`/api` 代理默认指向 `127.0.0.1:8788`，可用 `SOMNIA_ADMIN_API_TARGET` 覆盖） |
| `muse` | muse2api `+0`（`/readyz` 为就绪探针）、Rust Noise worker `+1` |

`stack` 中管理端 `/api` 代理自动指向同组 `API_PORT`，`tapcanvas-api` 的 `MUSE2API_BASE_URL` 与兜底网关 `AGENTS_API_BASE_URL` 自动指向同组托管号池，全程不依赖固定端口。托管号池使用独立数据目录 `/tmp/somnia-multica-muse-<MUSE_PORT>`，首次启动从主检出只读快照当前账号池（sqlite/accounts.json 与小 JSON 配置），不写入主检出的号池数据库，也不会停止本机已运行的 `:18610` 实例。

启动前置自检：PostgreSQL `:5432` / Redis `:6379` 复用已在线实例（未运行且数据目录存在时自动拉起）；`hono-api/.env` 缺少 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY` 时本地生成并隐藏值；`admin-web/.env` 缺失时从 `.env.example` 生成；独立 worktree 缺少 gitignored 的 `node_modules` / `.env` / `dist` 时，`scripts/multica-env.sh` 自动回退到同一仓库主检出的依赖与构建产物，缺失时按需 `pnpm install` / `pnpm build`；脚本不会打印任何 `.env`、密钥或 Cookie 内容。

---

## 6. 常见报错排查

| 现象 | 原因与处理 |
| --- | --- |
| `start.sh` 报 `missing .../hono-api/.env` | 先 `cp tapcanvas/apps/hono-api/.env.example tapcanvas/apps/hono-api/.env` 并填 `DATABASE_URL` |
| 启动顶到 `Missing \`VITE_OBJECT_STORAGE_PROVIDER\`` | 未复制 `tapcanvas/apps/web/.env.example` 为 `.env`；照抄占位值即可 |
| API 启动报 `DATABASE_URL is required` 或 Prisma 连接失败 | `.env` 的 `DATABASE_URL` 未填 / PostgreSQL 未启动 / 库不存在 |
| `db:pg:migrate` 报 P3005 或扩展缺失 | 确认连到正确数据库；执行 `CREATE EXTENSION IF NOT EXISTS vector;`；不要手工删迁移记录，可重跑 `db:pg:migrate`（内置基线恢复） |
| 管理端保存/发布配置报 `ENCRYPTION_KEY_MISSING`（503） | `.env` 缺少 `SETTINGS_ENCRYPTION_KEY`；重跑 `./start.sh` 自动补全并重启 API。已有加密密文时不要随意更换该密钥 |
| 发码返回 `503 邮件服务未配置` / `email_send_failed` | 管理端 G03 尚未发布可用邮件通道且 `.env` 也没有邮件配置；按第 4.1 节配置并测试 |
| `/auth/*` 或登录返回 503 `MAIL_NOT_PUBLISHED` | 旧版本问题，现已修复：未发布邮件通道只影响实际发码请求，不再拦截密码登录；更新后重启 API |
| 生成请求报 `muse_pool_not_configured` / 号池鉴权失败 | 管理端 G07 或 `.env` 配置 `MUSE2API_BASE_URL` 与 `MUSE2API_API_KEY`，并确认 `:18610` 健康（`/healthz`） |
| `muse2api` 没起来 / 纯协议引擎异常 | 看 `logs/muse2api.log` 是否有 `muse-noise-worker ready`；确认 `muse2api/.venv` 依赖与 `muse2api/rust-worker/target/release/muse-noise-worker` 已编译，`muse2api/.env` 为 `MUSE2API_TRANSPORT=noise` 且双 Key 不同值；`/readyz` 可看 `rust_worker` 与 `transport` |
| 首页生图返回 `async_image_worker_unavailable` | `async-image-worker` 未运行：`./status.sh` 查看，必要时 `./start.sh` 补起并查 `logs/async-image-worker.log` |
| 媒体图片/视频打不开、`/assets/muse/*` 404/502 | 确认 `muse2api` 在线；`LOCAL_ASSET_PUBLIC_BASE_URL` 指向浏览器可达的 API 源站（宿主机默认 `http://localhost:5175/assets/local`，公网改为 `https://<域名>/assets/local`）；nginx 需转发 `/assets/muse`；媒体链接有时效，请尽快下载保存 |
| 端口撞车（5432/6379/8788/8799/18610/5175/5176 被占） | `lsof -nP -iTCP:<端口> -sTCP:LISTEN` 找到占用进程；停掉冲突进程或修改 `.env` 对应端口/启动参数 |
| 管理员登录失败 / 忘记密码 | 使用 `admin` 与 `.env` 的 `TAPCANVAS_ADMIN_PASSWORD`（`grep '^TAPCANVAS_ADMIN_PASSWORD=' tapcanvas/apps/hono-api/.env`）；已改过密码按第 3 节脚本重置 |
| 启动报 `TAPCANVAS_ADMIN_PASSWORD must be a non-default password ...` | 生产环境拒绝默认弱口令：在 `.env` 填入至少 8 位强口令（或由 `start.sh` / `docker-deploy.sh init` 自动生成），重启 API |
| 页面请求返回 403 `origin_required` / `origin_not_allowed` | 写请求必须来自已登记来源：本机用 `http://localhost:5175` / `http://127.0.0.1:5176`，其他域名需加到 `CORS_ALLOWED_ORIGINS` |
| `logs/*.log` 出现 `SIGTERM received`、`server closed` | 先看进程是否被手动/系统停止；`./start.sh` 幂等，只补起缺失的服务 |
| 需要按请求 ID 追查一次请求 | 请求头带 `X-Request-Id`（响应头 `X-Trace-ID` 回传同 ID），在 hono-api 与 muse2api 日志中按 `[ID]` grep；慢（默认 ≥30s，`REQUEST_TRACE_SLOW_MS` 可配）或客户端中止的请求会落库，可在管理端「系统 → 请求追踪」（`/request-logs`）按 ID 检索 |
