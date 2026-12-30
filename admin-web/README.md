# Somnia Studio Admin Web (`admin-web`)

Somnia Studio 独立运营管理端前端工程，基于 **Vue 3 + TypeScript + Vite + Element Plus** 构建，对接 `tapcanvas/apps/hono-api` 的 `/admin/*` 管理接口与 Muse 号池管理面。

## 快速开始

```bash
cd admin-web
cp .env.example .env.local   # 可选，按需覆盖代理目标
pnpm install --frozen-lockfile
pnpm dev
```

默认开发地址：`http://127.0.0.1:5176`，`/api/*` 自动代理至 `http://127.0.0.1:8788`，需先启动 hono-api。包管理器版本以 `package.json` 的 `packageManager` 字段为准（pnpm 10.8.1）。

## 环境变量

见 `.env.example`：

- `VITE_API_BASE`：接口前缀，默认 `/api`（同源反代部署推荐）
- `VITE_API_PROXY_TARGET`：开发期 Vite 反向代理目标，默认 `http://127.0.0.1:8788`；仅 `vite.config.ts` 读取，也可用同名进程环境变量覆盖（`.multica/environments.toml` 的 `admin` 环境即由此注入动态端口）
- `VITE_PORTAL_BASE_URL`：用户端门户地址，供「首页装修」实时预览 iframe 使用，默认 `http://localhost:5175`

## 常用脚本

```bash
pnpm dev        # 本地开发服务（127.0.0.1:5176，端口被占直接失败）
pnpm typecheck  # vue-tsc --noEmit
pnpm build      # 类型检查 + 生产构建（输出至 dist/）
pnpm preview    # 预览构建产物（127.0.0.1:4176）
```

## 导航结构

单管理员后台，左侧导航固定 5 组 20 个入口，均挂在 `AdminLayout` 下（`src/router/index.ts`）：

| 分组 | 入口 |
| --- | --- |
| 经营与交易 | 经营总览 `/overview` · 商品与权益 `/products` · 订单与退款 `/billing` · 对账与差异 `/reconciliation` · 积分总账 `/ledger` |
| 用户与增长 | 用户与团队 `/users` · 会员与奖励 `/growth` |
| 内容与运营 | 门面与模板 `/showcase` · 技能管理 `/skills` · 提示词库 `/prompts` · 作品审核 `/moderation` · 公告与站内通知 `/announcements` |
| 算力与模型 | 模型与定价 `/models` · 号池与告警 `/pool-health` · 号池账号维护 `/muse-pool` · 服务接入 / Key 管理 `/service-access` · 任务排查 `/queue` |
| 系统 | 系统设置与渠道配置 `/settings` · 会话与操作日志 `/audit` · 请求追踪 `/request-logs` |

`/login` 为公开路由；`/`、`/dashboard` 与未匹配路径统一重定向到 `/overview`。

## 接口与代理口径

所有请求经 `src/api/http.ts` 的 `apiRequest` 发出，统一加 `VITE_API_BASE` 前缀（默认 `/api`）并携带 cookie，401 时自动尝试一次 `/auth/refresh`。

| 路径族 | 说明 |
| --- | --- |
| `/api/auth/*` | 管理员登录、会话与续期 |
| `/api/admin/*` | 经营、用户、内容、号池、系统设置与审计等全部管理接口（`src/api/commercial.ts`、`phaseB.ts`、`growth.ts`、`musePool.ts`、`system.ts`、`users.ts`） |
| `/api/muse-models/*` | 号池模型就绪状态与启停（`src/api/models.ts`） |
| `/public/*`、`/assets/local/*`、`/assets/muse/*` | 媒体预览：公开任务、本地资产与号池媒体同源代理，保留前缀直连 hono-api |

开发期由 Vite 代理、生产由 `nginx.conf` 反代，两者口径一致：`/api/*` 去前缀转发到 hono-api，媒体路径保留前缀转发。

## 目录结构

```
admin-web/
├── src/
│   ├── api/          # 接口封装，按领域拆分（commercial / phaseB / growth / musePool / models / system / users / auth）
│   ├── layouts/      # AdminLayout.vue：侧边导航 + 顶栏
│   ├── router/       # 路由与登录守卫
│   ├── stores/       # Pinia：auth 会话态
│   ├── styles/       # theme.css：Element Plus 主题与公共样式变量
│   ├── utils/        # format.ts 格式化；serviceAccess.ts Key 管理视图模型
│   ├── views/        # 20 个页面视图 + LoginView
│   ├── App.vue
│   ├── env.d.ts
│   └── main.ts
├── public/           # 站点图标
├── .env.example
├── Dockerfile        # Node 构建 → nginx 运行
├── nginx.conf        # SPA 托管 + 同源反代
├── pnpm-lock.yaml / pnpm-workspace.yaml
├── tsconfig.json
└── vite.config.ts
```

## 部署与托管启动

### Docker

根目录 `docker-compose.yml` 的 `admin-web` 服务使用 `Dockerfile` 构建：Node 阶段执行 `pnpm build`，nginx 阶段托管 `dist/` 并按 `nginx.conf` 反代 `api:8788`。宿主机端口由 `ADMIN_WEB_HOST_PORT` 控制（默认 `127.0.0.1:5176`）。Docker 栈与宿主机 `pnpm dev` 端口相同，不要同时运行。

```bash
# 仓库根目录
docker compose up -d --build admin-web
```

### Multica 托管环境

`.multica/environments.toml` 的 `admin` 环境通过 `scripts/multica-env.sh admin` 在 `$MULTICA_PORT` 启动开发服务：自动安装依赖、以 `--strictPort` 监听，并把 `/api` 代理到 `SOMNIA_ADMIN_API_TARGET`（默认 `http://127.0.0.1:8788`）。

```bash
multica env start admin
```
