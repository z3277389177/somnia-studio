# Somnia Studio 统一 Docker 部署说明

本文档描述仓库根目录 `docker-compose.yml` 的统一部署方式。它把仓库原有分散的 Docker 资产合并为**一个根级 Compose 栈**，覆盖本地 `start.sh` 拉起的全部 10 类服务，并补齐 `muse2api` 与独立管理端 `admin-web`。

## 1. 仓库既有 Docker 资产盘点

| 资产 | 作用 | 在本仓库中的定位 |
| --- | --- | --- |
| `tapcanvas/docker-compose.yml` | TapCanvas 子项目开发栈：PostgreSQL(pgvector pg16)、Redis、agents-bridge+HAProxy、api、workers、media-worker、web | 根级 compose 的主要来源（路径与端口适配后合并） |
| `tapcanvas/docker-compose.prod.yml` | TapCanvas 生产栈：使用预构建镜像 + 一次性 `api-init` 迁移，不含 build 段 | 保留作生产镜像化部署参考；需要先构建/推送镜像 |
| `muse2api/Dockerfile` | Muse 号池反代多阶段镜像（Rust Noise worker 构建阶段 + Python 运行阶段，热路径零 Chromium） | 根级 compose 以 `./muse2api` 构建 |
| `muse2api/docker-compose.yml` | 仅启动 muse2api 单服务（容器名固定 `muse2api`、宿主 18610） | 保留作单独部署号池使用；统一部署使用根级 compose |
| `admin-web/` | Vue 3 独立管理端，原先只有 Vite dev 代理 | **新增** `admin-web/Dockerfile` + `admin-web/nginx.conf`（构建 SPA + nginx 同源反代 `/api`） |
| `start.sh` / `status.sh` / `stop.sh` | 宿主机本地直跑 10 个服务 | 保留作非 Docker 本地开发方式 |

`start.sh` 的 10 个本地服务与根级 compose 服务的对应关系：

| start.sh 服务 | Compose 服务 | 宿主端口（默认，仅 127.0.0.1） | 说明 |
| --- | --- | --- | --- |
| postgres | `postgres` | `5432` | `pgvector/pgvector:pg16`，命名卷持久化 |
| redis | `redis` | `6379` | `redis:7-alpine`，AOF 持久化 |
| muse2api | `muse2api` | `18610` | 号池反代（headless），数据持久化到 `data/muse2api` |
| agents-bridge | `agents-bridge` + `agents-bridge-lb` | `8799` | HAProxy 统一宿主入口，内部仍走服务名 |
| tapcanvas-api | `api` | `8788` | hono-api，容器启动时自动完成依赖安装、DB schema/migrate/seed、构建 |
| workflow-runtime-worker | `workflow-runtime-worker` | 仅内网 `8790` | 工作流执行器 |
| async-image-worker | `async-image-worker` | 无 | 异步图片任务 worker |
| inprocess-worker | `credit-finalizer-worker` | 无 | 计费结算/视频驱动（沿用上游 compose 服务名，实际跑 `inprocess-worker`） |
| tapcanvas-web | `web` | `5175` | 用户端（React SPA，nginx 反代 `/api`） |
| admin-web | `admin-web` | `5176` | 管理端（Vue SPA，nginx 反代 `/api`） |
| （start.sh 不含） | `media-worker` | 仅内网 `9090` | Go 媒体处理 gRPC 服务，随统一栈一并启动 |
| （可选 profile） | `codex-remote-builder` | 无 | `--profile codex-remote-build` 时才启用 |

## 2. 前置条件

- Docker Desktop / Docker Engine 24+，Docker Compose v2（`docker compose`）。
- 建议 Docker 可用内存 ≥ 8GB（同一时间只构建一个重型镜像）。
- 能访问配置的镜像源（`.env` 中 `DOCKERHUB_REGISTRY`、`NPM_REGISTRY`、`APT_MIRROR`、`PIP_INDEX_URL`）。

## 3. 配置环境变量

在仓库根目录执行：

```bash
# 推荐：首次会从 .env.example 复制生成 .env；对已存在的 .env 会补齐缺失必填项，
# 并把空值或 change-me*/change_me* 示例占位密钥自动替换为随机值，统一 chmod 600
scripts/docker-deploy.sh init
```

> 若手动 `cp .env.example .env`，请紧接着执行 `scripts/docker-deploy.sh init`（或自行替换全部 `[必须替换]` 项），不要把示例占位值带入启动。

关键变量：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | 是 | PostgreSQL 密码；建议仅使用字母数字（会拼进 `DATABASE_URL`） |
| `JWT_SECRET` | 是 | 登录会话签名密钥 |
| `INTERNAL_WORKER_TOKEN` | 是 | 内部服务调用令牌 |
| `AGENTS_BRIDGE_TOKEN` | 是 | API ↔ Agents Bridge 鉴权令牌 |
| `TAPCANVAS_ADMIN_PASSWORD` | 是 | 首次启动创建的管理员密码（用户名 `TAPCANVAS_ADMIN_USERNAME`，默认 `admin`） |
| `MUSE2API_API_KEY` | 是 | 号池网关访问密钥，同时注入 muse2api 的 `MUSE2API_KEY`、hono-api 与 agents-bridge；**不是** muse.ai 号池账号凭据 |
| `MUSE2API_ADMIN_KEY` | 否（生产建议必填） | 号池管理面 Key（`/admin/*` header 通道，建议 `adm_` 前缀，必须与 `MUSE2API_API_KEY` 不同值）；`init` 自动生成随机值 |
| `SOMNIA_DATA_DIR` | 否 | 宿主机数据目录，默认 `./data`（已 gitignore） |
| `DOCKERHUB_REGISTRY` | 否 | 基础镜像源，模板默认 `docker.m.daocloud.io`（可直连 Docker Hub 时改 `docker.io`） |
| `POSTGRES_IMAGE` | 否 | 单独覆盖 pgvector 镜像（模板默认 `docker.1ms.run/pgvector/pgvector:pg16`；可用 `docker.io/pgvector/pgvector:pg16`） |
| `APT_MIRROR` / `PGDG_APT_BASE` / `NPM_REGISTRY` / `PIP_INDEX_URL` | 否 | 容器内 apt / PostgreSQL apt / npm / pip 镜像源，按网络环境调整 |
| `*_PORT`（`POSTGRES_PORT`/`REDIS_HOST_PORT`/`API_HOST_PORT` 等） | 否 | 宿主机端口映射；若本机已有服务占用（例如本地 Redis 占用 6379），改为空闲端口，如 `REDIS_HOST_PORT=16379` |

> 号池账号凭据（muse.ai 登录态/Cookie）无法从仓库确定，也不应写入 `.env`：启动后通过管理端「号池与告警」导入并持久化到 `data/muse2api`。

## 4. 启动 / 停止 / 查看

```bash
# 一键构建并启动（首次构建耗时较长）
scripts/docker-deploy.sh up

# 或直接使用 docker compose
docker compose --env-file .env up -d --build

# 查看状态
scripts/docker-deploy.sh ps
docker compose --env-file .env ps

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
docker compose --env-file .env exec redis redis-cli ping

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
| 用户端（TapCanvas Web） | http://localhost:5175 |
| 独立管理端（Somnia Admin） | http://localhost:5176 |
| hono-api | http://localhost:8788 |
| Agents Bridge（HAProxy） | http://localhost:8799 |
| 管理端「服务接入 / Key 管理」 | http://localhost:5176/service-access |

首次启动会由 hono-api 自动完成 PostgreSQL schema bootstrap、Prisma migrate、seed patch、系统 Skills/Knowledge 同步，首次约需数分钟；健康检查 `start_period` 已放宽。

## 7. 数据卷、持久化与构建缓存

| 名称 | 类型 | 用途 |
| --- | --- | --- |
| `hono_api_postgres` | 命名卷 | PostgreSQL 数据 |
| `hono_api_redis` | 命名卷 | Redis AOF |
| `hono_api_db_backups` | 命名卷 | 数据库备份 |
| `pnpm_store` / `api_node_modules` / `agents_node_modules` | 命名卷 | 容器内依赖缓存（加速重启） |
| `api_startup_state` | 命名卷 | hono-api 启动指纹状态（避免每次重启重跑迁移） |
| `agents_runtime` | 命名卷 | Agents 会话/运行态 |
| `./data/muse2api` | 宿主目录绑定 | Muse 号池账号/任务/媒体 |
| `./data/project-data` | 宿主目录绑定 | 项目数据 |
| `./data/assets-public` | 宿主目录绑定 | 本地生成的公开资产（`/assets/local/*`） |

## 8. 与原有 compose 的差异

- 根级 compose 的所有相对路径已按仓库根目录重写（`./tapcanvas/...`、`./admin-web`、`./muse2api`）。
- 所有宿主端口统一绑定 `127.0.0.1`，默认不对外暴露；如需局域网访问请结合安全策略修改端口绑定。
- 统一使用根目录 `.env`（通过 `TAPCANVAS_ENV_FILE` 可覆盖），不再依赖 `tapcanvas/apps/hono-api/.env`。
- `muse2api` 纳入同一 Compose 网络：`api` / workers 通过 `${MUSE2API_BASE_URL_DOCKER:-http://muse2api:18610}` 访问号池；agents-bridge 默认 `AGENTS_API_BASE_URL=http://muse2api:18610/v1`。
- 移除了上游 compose 中不存在的 `./sql` 挂载（schema/sql 已在 `tapcanvas/apps/hono-api/sql` 内，由 `./tapcanvas/apps/hono-api:/app` 挂载提供）。
- `muse2api` 的 `MUSE2API_KEY` 统一取 `MUSE2API_API_KEY`，避免两处不一致。
- 为适配镜像源与构建环境做了最小改动：`tapcanvas/apps/hono-api/Dockerfile` 在 `FROM` 后重新声明 `APT_MIRROR` 并支持 `PGDG_APT_BASE`；`tapcanvas/apps/hono-api/Dockerfile.agents-bridge` 支持 `APT_MIRROR`；`tapcanvas/apps/web/Dockerfile` 的 syntax 镜像与仓库其他 Dockerfile 统一为 daocloud；`muse2api/Dockerfile` 支持 `DOCKERHUB_REGISTRY`/`APT_MIRROR`/`PIP_INDEX_URL`，并新增 `muse2api/.dockerignore`。
- `agents-bridge` 运行时 bootstrap 复制 `tapcanvas/packages` 到 `/runtime/bootstrap/packages`，修复其引用共享 JSON Schema 包（`../../../../packages/schemas/...`）时的模块缺失。
- 修复全新数据库首次启动阻塞：`20260715090000_repair_baselined_schema_drift` 原先直接 `ALTER COLUMN` 两列，但全新库由 `schema.sql` 建出的 `referral_config` 尚无这两列；现改为在 `tapcanvas/apps/hono-api/schema.sql` 的 `referral_config` 定义后幂等 `ADD COLUMN IF NOT EXISTS` 补齐两列（bootstrap 先于迁移执行），不改动任何已发布迁移文件，存量库 checksum 不受影响，全新库与存量库均幂等。
- `.env` 占位密钥加固：`scripts/docker-deploy.sh init` 对已存在 `.env` 中的空值或 `change-me*`/`*change_me*` 示例占位密钥自动生成随机值，补齐缺失必填 key，并统一 `chmod 600`。

## 9. 已知限制与待确认项

- **待确认**：生产环境域名、TLS 终止方式、反向代理/网关限流，以及 `.env` 中各真实密钥的保管与轮换方式。
- **待确认**：`muse.ai` 号池账号凭据与导入策略（数量、代理、保活、并发 `MUSE2API_CONCURRENCY`）无法从仓库确定，需运维/业务方提供。
- **待确认**：端口映射是否需要对外开放（当前只绑定 127.0.0.1）、生产数据卷是否使用命名卷还是外部持久化存储、备份保留策略。
- **待确认**：对象存储（TOS/R2/PixelVault）、Embedding 服务、`CORS_ALLOWED_ORIGINS`、`MUSE2API_PUBLIC_BASE` 等生产配置。
- **待确认**：仓库原有 `tapcanvas/docker-compose.yml`、`tapcanvas/docker-compose.prod.yml`、`muse2api/docker-compose.yml` 仍保留未删除；统一部署以根级 `docker-compose.yml` 为准，是否需要下线旧文件待负责人确认。
- 首次启动的 `api` 会按 `pnpm-lock.yaml` 在容器卷中安装依赖并构建 dist，首次启动较慢；这是沿用 TapCanvas 开发栈（`Dockerfile` + `prepare-container-start.mjs`）的行为。生产建议改用 `tapcanvas/docker-compose.prod.yml` + 预构建镜像。
- `muse2api` 已切换为 Hades 纯协议引擎（Rust Noise worker 自动拉起，热路径零 Chromium）；Chromium 仅用于登录引导/显式回退，保留 2GB `shm_size` 与 2GB 内存上限。
- 管理端与用户端均通过 nginx 同源 `/api` 反代访问 hono-api，无需 CORS；若绕过 nginx 直连 API，需配置 `CORS_ALLOWED_ORIGINS`。
- 未在仓库中找到可用的 `muse2api` 号池账号，因此健康检查仅验证到网关层（`/healthz`、`/readyz`、`/v1/models`）；真实生图/对话生成需导入号池账号后再验证。
- `codex-remote-builder` 需要额外的 Vercel Sandbox 等凭据，默认不启动。
