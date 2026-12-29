# `tapcanvas/` 开发约定（Somnia Studio · 织梦工坊）

本目录是 Somnia Studio 的用户端与主后端子仓。产品级规格、阶段路线与验收标准以**仓库根目录**的 `spec.md` / `roadmap.md` / `README.md` 为唯一真源，本文件只写本目录范围内的开发约定；两者冲突时以根目录为准。

## 适用范围

- 适用于 `tapcanvas/` 下全部目录；下级目录若有自己的 `AGENTS.md`（如 `apps/agents-cli/AGENTS.md`），只能补充，不得弱化本文件的约束。
- 目录名 `tapcanvas/`、workspace 包名 `@tapcanvas/*`、环境变量前缀 `TAPCANVAS_*` 与协议字段（`X-TapCanvas-Source`、`tapcanvas://`）属内部契约，为兼容存量数据保留，不要重命名。

## 目录与职责

| 路径 | 职责 | 本地端口 |
| --- | --- | --- |
| `apps/web` | 用户端无限画布：Vite + React 18 + TS + Mantine + `@xyflow/react`；内嵌 vendored 导演台 `apps/director-desk`（npm，产物落 `apps/web/public/director-desk/`） | `5175` |
| `apps/hono-api` | 主后端：Hono + Prisma + PostgreSQL 15(pgvector) + Redis；直连 Muse 号池，承载鉴权、积分、持久任务账本与三个后台 worker（`workflow-runtime-worker` `:8790`、`async-image-worker`、`inprocess-worker`） | `8788` |
| `apps/agents-cli` | Agents Bridge：DeepSeek Harness HTTP 桥，编排 `skills/`（63 个）与 `knowledge/`；hono-api 每轮下发 owner-scoped 网关地址与短期凭据 | `8799` |
| `packages/schemas` | 前后端共享协议与类型契约（43 个子包），web 与 hono-api 通过 tsconfig `paths` / 相对路径直接引用源码 | — |
| `apps/media-worker` | Go 媒体处理 gRPC 服务，**已从 Docker 栈下线**（`MEDIA_WORKER_GRPC_ADDR` 置空走本地 ffmpeg）；源码目录去留见根 `spec.md` | — |

号池上游 `muse2api/`（仓库根目录，`:18610` + Rust Noise worker `:18619`）为纯协议引擎，热路径零 Chromium；本目录不包含它，只通过 `MUSE2API_BASE_URL` / `MUSE2API_API_KEY` 消费。

## 环境与启动

- Node.js `^22.19.0` 或 `>=24`，pnpm `10.8.1`（`corepack enable`）。
- 完整启动（含 PG / Redis / muse2api / Bridge / API / workers / 两个前端）统一用仓库根目录 `./start.sh`；Multica 任务内用 `multica env start stack`（见根 `.multica/environments.toml`）。Docker 统一栈见根 `docs/docker-deploy.md`。
- 环境变量模板：`apps/hono-api/.env.example`（后端）、`apps/web/.env.example`（前端）、`apps/agents-cli/README.md`（Bridge）。模板值仅作占位，`JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY` 留空时 `start.sh` 首次启动自动生成。
- 关键连接项：`DATABASE_URL`（PG15 + pgvector）、`REDIS_URL`、`MUSE2API_BASE_URL`（默认 `http://127.0.0.1:18610`）、`AGENTS_BRIDGE_BASE_URL`（默认 `http://127.0.0.1:8799`）。

```bash
# 在 tapcanvas/ 下
pnpm -w install --frozen-lockfile
npm --prefix apps/director-desk ci      # 导演台依赖，web 的 prebuild 会调用其 build
pnpm dev:web                            # http://localhost:5175（vite.config.ts 已固定端口）
pnpm dev:api                            # http://localhost:8788
pnpm --filter agents dev serve --host 127.0.0.1 --port 8799 --body-limit 8000000   # Bridge
pnpm build                              # web + api + agents
```

## 局部验证（优先）

按改动范围只跑相关检查，不要动辄全量：

| 改动范围 | 命令 |
| --- | --- |
| hono-api 单个模块 | `pnpm --filter @tapcanvas/api test -- <文件名或 -t 用例名>`；构建门禁 `pnpm --filter @tapcanvas/api build`（esbuild 前跑 TS2304/2552 族未声明标识符拦截） |
| hono-api schema | `pnpm --filter @tapcanvas/api prisma:generate`，迁移走 `db:pg:migrate`（全新库先 `db:pg:schema`） |
| web 单个组件 / 工具 | `pnpm --filter @tapcanvas/web test -- <文件名>`；`pnpm --filter @tapcanvas/web exec tsc --noEmit`；生产构建 `vite build --mode production`（dev mode 构建被显式拒绝） |
| agents-cli | `pnpm --filter agents test`（`scripts/run-tests.mjs`）；`pnpm --filter agents build`（`postbuild` 自动跑 `verify-harness-install`） |
| 共享协议 `packages/schemas` | 同时跑引用方：web 与 hono-api 的相关测试文件 |

阶段交付或核心链路变更时，按根 `AGENTS.md` 的分级测试约定做端到端真实逻辑验收并输出验收报告。

## 编码与架构约束

- **只在入口校验**：外部输入在路由 / schema 层校验一次，内部已定型的数据不再反复判空。
- **拒绝过度抽象**：单次使用的逻辑内联，不预抽函数；不擅自引入仓库原本没有的依赖。
- **注释克制**：只注释反直觉的业务约束；简单代码不写注释。
- **UI 克制**：靠布局、图标与交互表达语义，不在按钮 / 开关 / 表单旁堆砌解释性小字。
- **画布协议同步**：改动节点协议、handle 矩阵、`tapcanvas_flow_patch` / canvas plan schema 或节点种类语义（如 `storyboard` vs `storyboardScript`）时，必须同步更新 `apps/agents-cli/skills/` 中对应的 Skill 文档，否则任务不算完成。
- **Worker 拓扑**：工作流节点、异步图片 / 视频与计费结算分别在三个 worker 进程执行，不在 `api` 进程内做长任务；`MEDIA_WORKER_GRPC_ADDR` 未设即走本地 ffmpeg。
- **双 Key 隔离**：`MUSE2API_API_KEY`（`/v1/*` 生成）与 `MUSE2API_ADMIN_KEY`（`/admin/*` 管理面）严格分离，非消费容器显式置空管理 Key。

## 安全红线

- 严禁提交或打印 `.env`、密钥、Cookie、数据库文件；`.env.example` 只放占位值。
- 未经负责人确认严禁 `git push`；默认在 worktree 分支开发。
- 严禁删除第三方 LICENSE / NOTICE 与版权声明（许可证对照见本目录 `README.md`）。
