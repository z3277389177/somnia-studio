# Somnia Studio · 无限画布与模型网关（`tapcanvas/`）

面向 AI 影视、漫剧、商业短片与多模态内容生产的 Agent 原生无限画布：一句话创意或小说原文进入，角色锁定、分镜、配音、剪辑与完整成片输出。

> 目录名 `tapcanvas/`、workspace 包名 `@tapcanvas/*`、环境变量前缀 `TAPCANVAS_*` 与协议字段（如 `X-TapCanvas-Source`、`tapcanvas://` 资源 URI）属于内部契约，为兼容性保留，修改会导致依赖断链或存量数据失效。

## 核心能力

- **底部 Dock + 流水线「一键成片」**：支持一句话创意、画布剧本、当前章节与小说按章四类来源，自动串联角色/场景资产锁定、结构化分镜、首尾帧承接、视频生成与合成。
- **无限节点画布 × 创作流水线双视图**：同一项目可在节点画布（自由依赖编排）与创作流水线（剧本 → 角色场景 → 分镜 → 视频片段 → 最终成片）之间切换。
- **Agent 原生执行（Agent Bridge）**：`POST /public/agents/chat` 接入 Agents 运行时，按真实项目与画布状态调度 Skills、MCP 与子代理，并做交付自检。
- **内置可编辑字幕与视频合成器**：支持字体/描边/阴影样式、可拖动字幕时间轴、重叠分行、浏览器本地导出与 3D 导演台预演。
- **Muse 号池直连**：`apps/hono-api` 直连 `muse2api` 号池，模型目录动态下发并按积分计费，前端不写死模型列表。
- **可追溯资产与持久任务**：素材库、版本、生成历史、任务账本、断点续跑与交付证据全链路沉淀。

## 当前架构

主链路：**无限画布 → Agents Bridge → 生产工作流内核 → 任务与媒体 Workers → 可验证交付**。

- `apps/web`：Vite + React 18 + TypeScript + Mantine + React Flow，负责画布交互与确定性执行。
- `apps/hono-api`：Hono + Prisma + PostgreSQL，负责协议契约、权限、持久任务账本与交付证据。
- `apps/agents-cli`：Agents Bridge，负责 Skills、MCP 与子代理编排。
- 号池上游：`muse2api`（仓库外独立部署），提供 OpenAI 兼容的对话、生图与生视频接口。
- `apps/media-worker`：Go 媒体处理 Worker（ffmpeg 合成、对象存储读写）。
- `apps/director-desk`：3D 导演台。
- `packages/schemas`：前后端共享协议与类型契约。

## 本地开发

环境要求：Node.js `^22.19.0` 或 `>=24`、pnpm `10.8.1`。

```bash
corepack enable
pnpm -w install --frozen-lockfile
npm --prefix apps/director-desk ci
pnpm dev:web     # http://localhost:5173
pnpm dev:api     # http://localhost:8788
pnpm build       # 构建 web / api / agents
pnpm test:web && pnpm test:api && pnpm test:agents
```

- 统一使用 `http://localhost:5175` 访问 Web（API `http://localhost:8788`）。
- 环境变量模板见 [apps/hono-api/.env.example](./apps/hono-api/.env.example) 与 [apps/web/.env.example](./apps/web/.env.example)；模板中的默认值仅作占位，部署前必须替换为自有配置并使用强随机密钥。
- 一键启动/停止/状态脚本见仓库根目录的 `start.sh`、`stop.sh`、`status.sh`。

## 文档导航

| 文档 | 内容 |
| ---- | ---- |
| [文档中心](./docs/README.md) | 所有文档索引与推荐阅读顺序 |
| [中文详细文档](./docs/README.zh-CN.md) | 功能说明、模型配置与接入指南 |
| [开发指南](./docs/development.md) | 本地开发、构建与测试流程 |
| [Docker 部署](./docs/docker.md) | Docker Compose 全栈部署与常见问题 |
| [项目索引](./docs/PROJECT_INDEX.zh-CN.md) | 目录结构与模块职责速查 |
| [Public API](./docs/PublicAPI.zh-CN.md) | 对外接口契约，含 `/public/agents/chat` |
| [API 与 AI 对话架构](./apps/hono-api/README.md) | Hono API、任务与 AI 对话链路 |
| [Agents Bridge](./apps/agents-cli/README.md) | Agents Bridge 说明 |

## 许可证

本目录由多个来源的代码组成，分发前请逐一核对对应许可证文件，不得删除原始版权与许可声明：

| 范围 | 许可证 |
| ---- | ------ |
| 根目录及未另行声明的代码 | MIT，见 [LICENSE](./LICENSE) |
| `apps/director-desk`（DirectorDesk） | MIT，见其目录内 `LICENSE` |
| `apps/agents-cli/skills/skill-creator` | Apache-2.0，见其目录内 `LICENSE.txt` |
| `apps/agents-cli/skills/seedance-*` | MIT，见各目录内 `LICENSE` |
| `apps/director-desk/src/animation/library` | CC0-1.0，见 `NOTICE.txt` |
