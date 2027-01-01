# Somnia Studio 统一 Docker 部署说明

本文档描述仓库根目录 `docker-compose.yml` 的统一部署方式：**一个根级 Compose 栈**覆盖 PostgreSQL(pgvector)、Redis、muse2api 号池、Agents Bridge(+HAProxy)、hono-api、三个后台 Workers、用户端 `web` 与独立管理端 `admin-web`。

仓库同时支持两条部署路线，按需选择：

| 路线 | 入口 | 适用场景 |
| --- | --- | --- |
| 宿主机直跑 | 根目录 `start.sh` / `status.sh` / `stop.sh`，或 Multica 托管 `.multica/environments.toml`（`multica env start stack`） | 本地开发、Mac 工作站 |
| Docker 统一栈 | 根目录 `docker-compose.yml` + `scripts/docker-deploy.sh` | 服务器部署、干净环境一键拉起 |

两条路线**不要同时运行**：宿主端口（5432/6379/8788/8799/18610/5175/5176）相同，同时启动会冲突。

## 1. 服务与构建输入

| Compose 服务 | 镜像来源 | 宿主端口（默认，仅 127.0.0.1） | 说明 |
| --- | --- | --- | --- |
| `postgres` | `pgvector/pgvector:pg15`（与 `start.sh` 的 `postgresql@15` 一致） | `5432` | 命名卷持久化 |
| `redis` | `redis:7-alpine` | `6379` | AOF 持久化 |
| `muse2api` | `./muse2api/Dockerfile` | `18610` | 纯协议号池（Rust Noise worker `:18619`，热路径零 Chromium），数据落 `data/muse2api` |
| `agents-bridge` | `./tapcanvas/apps/hono-api/Dockerfile.agents-bridge` | 仅内网 `8799` | DeepSeek Harness HTTP bridge，默认单副本，`AGENTS_BRIDGE_REPLICAS=2` 可扩容 |
| `agents-bridge-lb` | `haproxy:3.0-alpine` + `tapcanvas/apps/hono-api/docker/agents-bridge-lb.haproxy.cfg` | `8799` | HAProxy 按会话亲和头哈希到各副本，统一宿主入口 |
| `api` | `./tapcanvas/apps/hono-api/Dockerfile` | `8788` | hono-api；启动时先跑 `scripts/prepare-container-start.mjs`（装依赖 → Prisma generate → schema bootstrap → migrate → seed → Skills/Knowledge 同步 → esbuild 打包） |
| `workflow-runtime-worker` | 复用 api 镜像 | 仅内网 `8790` | 工作流节点执行器 |
| `async-image-worker` | 复用 api 镜像 | 无 | 异步图片/视频任务 worker |
| `credit-finalizer-worker` | 复用 api 镜像 | 无 | 计费结算与视频 run 驱动（沿用上游服务名，实际跑 `inprocess-worker`） |
| `web` | `./tapcanvas`（`apps/web/Dockerfile` + `apps/web/nginx.conf`） | `5175` | 用户端 React SPA，nginx 同源反代 `/api`、`/public`、`/assets/local`、`/assets/muse` 与 WebSocket `/canvas-presence/`、`/yjs/`；共享卷命中时直接静态直出 `/assets/local/*` |
| `admin-web` | `./admin-web/Dockerfile` + `admin-web/nginx.conf` | `5176` | 管理端 Vue SPA，nginx 同源反代 `/api`、`/public`、`/assets/local` |

> Go `media-worker` 已随架构瘦身下线：`MEDIA_WORKER_GRPC_ADDR` 在 api 与各 worker 中显式置空，媒体处理走 api 本地 ffmpeg 路径。

## 2. 前置条件

- Docker Engine 24+（BuildKit，Dockerfile 使用 `RUN --mount=type=cache`），Docker Compose v2（`docker compose`）。
- 建议可用内存 ≥ 16GB（各服务内存限额合计约 17.5GB；仅本地轻量联调可按需下调限额）；首次构建会依次构建 5 个镜像，耗时较长。
- 能访问 `.env` 中配置的镜像源（`DOCKERHUB_REGISTRY`、`NPM_REGISTRY`、`APT_MIRROR`、`PIP_INDEX_URL`）。

## 3. 配置环境变量

在仓库根目录执行：

```bash
# 不存在 .env 时从 .env.example 复制；对已存在的 .env 补齐缺失必填项，
# 并把空值或 change-me*/change_me* 示例占位密钥自动替换为随机值，统一 chmod 600
scripts/docker-deploy.sh init
```

> 若手动 `cp .env.example .env`，请紧接着执行 `scripts/docker-deploy.sh init`（或自行替换全部 `[必须替换]` 项），不要把示例占位值带入启动。

关键变量：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | 是 | PostgreSQL 密码；建议仅使用字母数字（会拼进 `DATABASE_URL`） |
| `JWT_SECRET` | 是 | 登录会话签名密钥 |
| `SETTINGS_ENCRYPTION_KEY` | 是 | 管理端「系统设置」敏感字段（发信 Key、ZPAY 参数等）的 AES-256-GCM 主密钥，**必须 32 字节（64 位十六进制）**；`init` 自动生成，丢失后已托管凭据无法解密 |
| `INTERNAL_WORKER_TOKEN` | 是 | 内部服务调用令牌 |
| `AGENTS_BRIDGE_TOKEN` | 是 | API ↔ Agents Bridge 鉴权令牌 |
| `TAPCANVAS_ADMIN_PASSWORD` | 是 | 首次启动创建的管理员密码（用户名 `TAPCANVAS_ADMIN_USERNAME`，默认 `admin`）；`init` 自动生成随机强口令，**生产环境（`NODE_ENV=production`）会拒绝 `123456` / `change-me-*` 等默认弱口令**。查看已生成口令：`grep '^TAPCANVAS_ADMIN_PASSWORD=' .env` |
| `MUSE2API_API_KEY` | 是 | 号池网关访问密钥，同时注入 muse2api 的 `MUSE2API_KEY`、hono-api 与 agents-bridge；**不是** muse.ai 号池账号凭据 |
| `MUSE2API_ADMIN_KEY` | 否（生产建议必填） | 号池管理面 Key（`/admin/*` header 通道，建议 `adm_` 前缀，必须与 `MUSE2API_API_KEY` 不同值）；`init` 自动生成随机值 |
| `REDIS_PASSWORD` | 否（生产建议必填） | Redis 密码；设置后 redis 与 api/worker 自动启用 AUTH（默认仅内网 + 127.0.0.1 映射） |
| `LOCAL_ASSET_PUBLIC_BASE_URL` | 生产必填 | 浏览器可达的本地资产前缀，如 `https://studio.example.com/assets/local`；留空时 API 按请求 Origin 推导，但后台 Worker 无法推导，建议显式填写 |
| `VITE_PORTAL_BASE_URL` | 生产必填 | 管理端「首页装修」预览 iframe 指向的用户端门户地址，如 `https://studio.example.com`（构建期注入 `admin-web`） |
| `VITE_ADMIN_PREVIEW_ORIGIN` | 跨源部署必填 | 用户端允许接收预览快照的管理端 Origin，如 `https://admin.example.com`（构建期注入 `web`；同源或本地可留空） |
| `VITE_OBJECT_STORAGE_PROVIDER` | 否 | 前端对象存储模式，默认 `local`（免对象存储）；使用 TOS/R2 时改为 `tos`/`r2` 并传入对应 `VITE_*_PUBLIC_BASE_URL` |
| `SOMNIA_DATA_DIR` | 否 | 宿主机数据目录，默认 `./data`（已 gitignore，`init` 会创建 `muse2api/`、`project-data/`、`assets-public/` 子目录） |
| `DOCKERHUB_REGISTRY` | 否 | 基础镜像源，模板默认 `docker.m.daocloud.io`（可直连 Docker Hub 时改 `docker.io`） |
| `POSTGRES_IMAGE` | 否 | 单独覆盖 pgvector 镜像（模板默认 `docker.1ms.run/pgvector/pgvector:pg15`；可用 `docker.io/pgvector/pgvector:pg15`） |
| `APT_MIRROR` / `NPM_REGISTRY` / `PIP_INDEX_URL` | 否 | 容器内 apt / npm / pip 镜像源，按网络环境调整 |
| `*_PORT`（`POSTGRES_PORT`/`REDIS_HOST_PORT`/`API_HOST_PORT` 等） | 否 | 宿主机端口映射；若本机已有服务占用（例如本地 Redis 占用 6379），改为空闲端口，如 `REDIS_HOST_PORT=16379` |

> 生产安全默认值：`NODE_ENV=production`、`DEBUG_HTTP_LOG=0`、`AGENTS_BRIDGE_DEBUG_LOG=0`、`WORKFLOW_LOCAL_JAVASCRIPT_ENABLED=false`、无鉴权文档入口（`/`、`/docs`、`/docs.md`、`/openapi.json`）关闭；需要临时排障或开启文档时在 `.env` 显式覆盖（`DEBUG_HTTP_LOG=1`、`PUBLIC_API_DOCS_ENABLED=1`、`WORKFLOW_LOCAL_JAVASCRIPT_ENABLED=true`）。日志统一使用 json-file 轮转（`max-size: 50m`、`max-file: 5`）。

> 号池账号凭据（muse.ai 登录态/Cookie）无法从仓库确定，也不应写入 `.env`：启动后通过管理端「号池与告警」导入并持久化到 `data/muse2api`。

## 4. 启动 / 停止 / 查看

```bash
# 一键构建并启动（首次构建耗时较长）
scripts/docker-deploy.sh up

# 或直接使用 docker compose
docker compose --env-file .env up -d --build

# 查看状态
scripts/docker-deploy.sh ps

# 查看日志
scripts/docker-deploy.sh logs api
scripts/docker-deploy.sh logs muse2api

# 停止（保留数据卷与 ./data）
scripts/docker-deploy.sh down

# 连数据卷一起清空（危险，会删除数据库/号池数据）
docker compose --env-file .env down -v
```

## 5. 健康检查

```bash
# 数据库 / 缓存
docker compose --env-file .env exec postgres pg_isready -U tapcanvas -d tapcanvas
# Redis 未设置 REDIS_PASSWORD 时直接 ping；设置密码后需带 -a（从 .env 读取，勿写入命令历史）
docker compose --env-file .env exec redis sh -c 'if [ -n "$REDIS_PASSWORD" ]; then redis-cli --no-auth-warning -a "$REDIS_PASSWORD" ping; else redis-cli ping; fi'

# muse2api
curl -fsS http://127.0.0.1:18610/healthz
curl -fsS http://127.0.0.1:18610/readyz
curl -fsS -H "Authorization: Bearer $MUSE2API_API_KEY" http://127.0.0.1:18610/v1/models

# Agents Bridge（经 HAProxy）
curl -fsS http://127.0.0.1:8799/health

# hono-api
curl -fsS http://127.0.0.1:8788/health/version
curl -fsS http://127.0.0.1:8788/health/ready

# 用户端 / 管理端（nginx 静态页 + 同源 /api 反代）
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5175/
curl -fsS http://127.0.0.1:5175/api/health/version
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5176/
curl -fsS http://127.0.0.1:5176/api/health/ready
```

## 6. 访问地址

| 入口 | 地址 |
| --- | --- |
| 用户端（Somnia Studio） | http://localhost:5175 |
| 独立管理端（Somnia Admin） | http://localhost:5176 |
| hono-api | http://localhost:8788 |
| Agents Bridge（HAProxy） | http://localhost:8799 |
| muse2api 管理台 | http://localhost:18610/admin |
| 管理端「服务接入 / Key 管理」 | http://localhost:5176/service-access |

首次启动会由 hono-api 自动完成 PostgreSQL schema bootstrap、Prisma migrate、seed patch、系统 Skills/Knowledge 同步，首次约需数分钟；健康检查 `start_period` 已放宽。

## 7. 数据卷、持久化与构建缓存

| 名称 | 类型 | 用途 |
| --- | --- | --- |
| `hono_api_postgres` | 命名卷 | PostgreSQL 数据 |
| `hono_api_redis` | 命名卷 | Redis AOF |
| `hono_api_db_backups` | 命名卷 | 数据库备份：`api` 启动时若检测到 schema/migration 变更，会在迁移前真实执行 `pnpm db:pg:backup`（`pg_dump --format=custom`），按 `PG_BACKUP_KEEP_LATEST=3` 保留最近 3 份；仍建议另配宿主机 cron 异机 `pg_dump` |
| `pnpm_store` / `api_node_modules` / `agents_node_modules` | 命名卷 | 容器内依赖缓存（加速重启） |
| `api_startup_state` | 命名卷 | hono-api 启动指纹状态（避免每次重启重跑迁移/构建） |
| `agents_runtime` | 命名卷 | Agents 会话 / DSH 运行态 |
| `./data/muse2api` | 宿主目录绑定 | Muse 号池账号/任务/媒体 |
| `./data/project-data` | 宿主目录绑定 | 项目数据 |
| `./data/assets-public` | 宿主目录绑定 | 本地生成的公开资产（`/assets/local/*`） |

## 8. 与宿主机路线的差异

- 所有宿主端口统一绑定 `127.0.0.1`，默认不对外暴露；如需局域网访问请结合安全策略修改端口绑定。
- 统一使用根目录 `.env`（通过 `TAPCANVAS_ENV_FILE` 可覆盖），不读取 `tapcanvas/apps/hono-api/.env`。
- `muse2api` 在同一 Compose 网络：`api` / workers 通过 `http://muse2api:18610` 访问号池；agents-bridge 默认 `AGENTS_API_BASE_URL=http://muse2api:18610/v1`。
- `agents-bridge` 运行时 bootstrap 复制 `tapcanvas/packages` 到 `/runtime/bootstrap/packages`，修复其引用共享 JSON Schema 包时的模块缺失。
- hono-api 镜像内 `postgresql-client-15` 与 postgres 服务版本一致；`libgl1` 供 PySceneDetect 的 opencv 运行时加载。
- `web` 镜像在构建阶段同时构建 vendored 导演台（`apps/director-desk`，npm），产物随 `public/director-desk/` 一起进 SPA；`web` 容器只读挂载 `./data/assets-public` 到 `/var/www/assets/local`，nginx 命中文件时直接静态直出 `/assets/local/*`（缺失时自动回退 API），并已反代 `/canvas-presence/` 与 `/yjs/` WebSocket。
- 生产默认 `NODE_ENV=production`、`DEBUG_HTTP_LOG=0`、`AGENTS_BRIDGE_DEBUG_LOG=0`；HSTS 仅在 `X-Forwarded-Proto=https` 时下发（不含 `includeSubDomains`），无鉴权文档入口默认关闭。
- CORS / Cookie 安全：经容器 nginx 同源反代时无需额外配置 CORS；若绕过 nginx 直连 API，必须设置 `CORS_ALLOWED_ORIGINS`。外层反代必须保留 `Host $http_host` 与 `X-Forwarded-Proto $scheme`（见下节模板），否则 HTTPS 会话 Cookie 与来源校验会异常。

## 9. 公网部署：TLS 反向代理与登录限流模板

容器内所有服务的宿主端口仍只绑定 `127.0.0.1`；公网入口由宿主机反向代理（Nginx / Caddy 等）终止 TLS 后转发到 `127.0.0.1:5175`（用户端）与 `127.0.0.1:5176`（管理端）。示意 Nginx 配置（按实际域名替换 `studio.example.com` / `admin.example.com`）：

```nginx
# /etc/nginx/nginx.conf 的 http {} 中定义一次
map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}

# 登录 / 注册 / 找回密码限流：每 IP 每分钟 10 次，突发 5 次
limit_req_zone $binary_remote_addr zone=somnia_login:10m rate=10r/m;

# 未知 Host 直接断开，避免 DNS rebinding 借受害者 Cookie 跨域访问
server {
  listen 80 default_server;
  listen 443 ssl default_server;
  server_name _;
  ssl_reject_handshake on;
  return 444;
}

server {
  listen 443 ssl http2;
  server_name studio.example.com;

  ssl_certificate     /etc/letsencrypt/live/studio.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/studio.example.com/privkey.pem;

  client_max_body_size 64m;

  # 认证相关写接口单独限流（命中容器 web 的 /api/auth/*）
  location ~ ^/api/auth/(login|register|email/code|password/reset|password/forgot)(/|$) {
    limit_req zone=somnia_login burst=5 nodelay;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:5175;
    proxy_http_version 1.1;
    proxy_set_header Host              $http_host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  location / {
    proxy_pass http://127.0.0.1:5175;
    proxy_http_version 1.1;
    proxy_set_header Host              $http_host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    # WebSocket（/canvas-presence/、/yjs/）与 SSE 流式响应
    proxy_set_header Upgrade           $http_upgrade;
    proxy_set_header Connection        $connection_upgrade;
    proxy_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
  }
}

# 管理端同理：server_name admin.example.com，proxy_pass http://127.0.0.1:5176;
# （管理端不挂 WebSocket，可省略 Upgrade 头；同样建议加登录限流）
```

要点：

- `Host` 必须传 `$http_host`、`X-Forwarded-Proto` 必须传 `$scheme`：API 依赖它们判定请求来源与 Cookie `Secure` 属性；HSTS 仅在 `X-Forwarded-Proto=https` 时下发。
- 明确 `server_name` 并配置 `default_server return 444`，避免任意 Host 被接受造成 DNS rebinding。
- `.env` 按公网域名填写 `LOCAL_ASSET_PUBLIC_BASE_URL=https://studio.example.com/assets/local`、`VITE_PORTAL_BASE_URL=https://studio.example.com`、`VITE_ADMIN_PREVIEW_ORIGIN=https://admin.example.com`（跨源预览时）；正是这些构建期变量写入前端产物，修改后需重新 `docker compose up -d --build web admin-web`。
- 生产环境 `NODE_ENV=production` 已默认关闭 `/`、`/docs`、`/docs.md`、`/openapi.json`；如确需临时查看，在 `.env` 设 `PUBLIC_API_DOCS_ENABLED=1` 后重启 `api`。
- 防火墙只放行 80/443，PostgreSQL(5432)、Redis(6379)、API(8788)、Bridge(8799)、muse2api(18610)、web/admin(5175/5176) 保持仅 `127.0.0.1` 监听。

## 10. 已知限制与待确认项

- **待确认**：生产环境域名、TLS 证书签发方式（上节仅给 Nginx 模板）、`.env` 中各真实密钥的保管与轮换方式。
- **待确认**：`muse.ai` 号池账号凭据与导入策略（数量、代理、保活、并发 `MUSE2API_CONCURRENCY`）无法从仓库确定，需运维/业务方提供。
- **待确认**：生产数据卷是否使用命名卷还是外部持久化存储、异机备份策略（容器内迁移前备份已自动执行，但不替代离线备份）。
- **待确认**：对象存储（TOS/R2，暂不启用）、`CORS_ALLOWED_ORIGINS`、`MUSE2API_PUBLIC_BASE` 等生产配置。
- 首次启动的 `api` 会按 `pnpm-lock.yaml` 在容器卷中安装依赖并构建 dist，首次启动较慢；三个 worker 复用同一 `api_node_modules` 卷，需等 `api` healthy 后才启动。
- `muse2api` 为 Hades 纯协议引擎（Rust Noise worker 自动拉起，热路径零 Chromium）；Chromium 仅用于登录引导/显式回退，保留 2GB `shm_size` 与 2GB 内存上限。
- 容器当前仍以 root 运行（已加 `no-new-privileges`）；源码 bind 挂载便于本地热迭代，正式生产可按需改为镜像内预装依赖并去 bind 挂载。
- 未在仓库中找到可用的 `muse2api` 号池账号，因此健康检查仅验证到网关层（`/healthz`、`/readyz`、`/v1/models`）；真实生图/对话生成需导入号池账号后再验证。
