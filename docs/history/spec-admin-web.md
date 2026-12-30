# Somnia Studio 独立管理端规格说明（`admin-web`）

## 1. 目标与边界

将原内嵌在 `tapcanvas/apps/web` 中的管理后台彻底剥离，在 `03-somnia-studio/admin-web/` 建设独立的企业级运营管理前端（**Vue 3 + TypeScript + Vite + Element Plus**），统一承接：

1. 原有 TapCanvas 后台全量管理能力（用户与积分、任务调用日志、商品套餐与团队、签到与邀请裂变、项目管理、提示词/技能/知识库、通知与会话治理）；
2. Somnia Studio 商业中转核心运营能力（Muse 号池总控台、账号与代理运维、额度与冷却治理、生成队列与任务监控、模型目录与定价视图）。

> 2026-12-27 更新（CESH-54）：`MusePoolView` 按节点 `transport` 展示 `Noise 纯协议` 或 `CDP 浏览器` 状态标签；账号表新增「熔断」列（连续失败、冷却剩余、原因，兼容旧节点 `probe_result` / `last_probe_at`），视频冷却与额度列兼容 Hades 的 24h/7d 秒数、周期与重置字段；冷却筛选与清冷却按钮同时覆盖视频冷却与熔断冷却。

> 2026-12-25 更新（CESH-31）：后端下线了三个上游遗留模块，管理端同步收口——`/content` 页去掉「知识库」「提示词库采集」页签（对应接口恒返回 501 或属于爬虫采集），`/models` 页去掉多供应商「模型目录」页签，只留号池模型与积分定价。接口清单以 `docs/admin-api-contract.md` 为准。

### 明确边界（本期不做）
- 不修改 `tapcanvas/apps/web/src/portal/NeoHomePage*`（首页改版区域）；
- 不修改 `tapcanvas/apps/hono-api/` 后端代码（由并行子任务 `CESH-9` 交付 `/api/admin/muse-pool/*` 与 CORS 配置）；
- 不包含低频可视化首页装修 iframe 编辑器（保留纯数据化运营能力）。

## 2. 技术栈与目录结构

- **框架**：Vue 3 (`<script setup lang="ts">`) + TypeScript 5 + Vite 6
- **UI 组件库**：Element Plus + `@element-plus/icons-vue`
- **路由与状态**：Vue Router 4 + Pinia
- **接口代理**：开发期通过 Vite Proxy 将 `/api/*` 转发至 `hono-api`（默认 `http://127.0.0.1:8788`，支持环境变量 `VITE_API_PROXY_TARGET` 覆盖，并透传 `xfwd: true` 与 `credentials: 'include'`）。

```text
admin-web/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── .env.example
├── README.md
└── src/
    ├── main.ts
    ├── App.vue
    ├── styles/
    │   └── theme.css          # 统一色彩、排版、卡片与表格令牌
    ├── api/
    │   ├── http.ts            # 统一请求封装、Cookie 会话、401 自动 refresh
    │   ├── auth.ts            # 登录、会话校验、登出
    │   ├── dashboard.ts       # 概览统计、DAU、Vendor 健康度
    │   ├── musePool.ts        # Muse 号池全套管理 API（/api/admin/muse-pool/*）
    │   ├── users.ts           # 用户、积分、账本、发放记录、任务日志
    │   ├── commerce.ts        # 商品、权益、团队、团队套餐、商业字典
    │   ├── growth.ts          # 账户签到设置、邀请裂变配置与明细
    │   ├── models.ts          # Muse 号池模型目录、就绪状态与启停、计费定价
    │   ├── content.ts         # 项目、Agent 技能/能力/预设
    │   └── system.ts          # 站内通知、活跃会话、全局规则上下文
    ├── stores/
    │   └── auth.ts            # 管理员会话状态（仅允许 role === 'admin'）
    ├── router/
    │   └── index.ts           # 路由表与管理员前置守卫
    ├── layouts/
    │   └── AdminLayout.vue    # 侧边栏导航 + 顶栏面包屑 + 管理员菜单
    └── views/
        ├── LoginView.vue
        ├── DashboardView.vue
        ├── MusePoolView.vue
        ├── QueueMonitorView.vue
        ├── ModelsPricingView.vue
        ├── UsersCreditsView.vue
        ├── CommerceTeamsView.vue
        ├── GrowthOpsView.vue
        ├── ContentOpsView.vue
        └── SystemOpsView.vue
```

## 3. 路由与权限模型

| 路由 | 页面名称 | 权限要求 | 核心接口 |
|---|---|---|---|
| `/login` | 管理员登录 | 公开 | `POST /auth/login` |
| `/dashboard` | 运营总览 | `admin` | `GET /stats`, `/stats/dau`, `/stats/vendors`, `/admin/muse-pool/status` |
| `/muse-pool` | Muse 号池总控台 | `admin` | `/admin/muse-pool/*`（状态、账号 CRUD、导入、代理测速、测活、重新登录、额度、清冷却、保活） |
| `/queue` | 生成队列与任务监控 | `admin` | `/admin/muse-pool/generation-queue`, `/admin/muse-pool/tasks*`, `GET /tasks/logs` |
| `/models` | 号池模型与积分定价 | `admin` | `/muse-models*`, `/billing/models`, `/billing/model-costs`（上游多供应商「模型目录」已随 CESH-31 下线） |
| `/users` | 用户与积分管理 | `admin` | `/admin/users*`, `/admin/users/:id/credits*`, `/admin/users/:id/tasks/:taskId/log`, `/admin/users/credit-grants` |
| `/commerce` | 会员、套餐与团队 | `admin` | `/products*`, `/commerce/products/:id/entitlement`, `/commerce/dictionaries*`, `/teams*` |
| `/growth` | 增长运营（签到与拉新） | `admin` | `/admin/account/settings`, `/admin/referral/*` |
| `/content` | 内容与能力管理 | `admin` | `/admin/projects*`, `/admin/agents/*`, `/admin/ai/node-presets`（知识库管理、提示词爬虫采集两个页签已随 CESH-31 下线） |
| `/system` | 系统治理（通知与会话） | `admin` | `/admin/account/notifications`, `/admin/account/sessions*` |

### 鉴权流转规则
1. 路由守卫首次进入调用 `GET /auth/session` 恢复登录态；
2. 若返回 `401` 自动尝试一次 `POST /auth/refresh`，仍失败则跳转 `/login`；
3. 若已登录但 `user.role !== 'admin'`，拒绝进入管理端并提示「仅管理员账号可访问」；
4. 所有请求均携带 `credentials: 'include'`，不将明文 JWT 或账号 Cookie 存入 `localStorage`。

## 4. `apps/web` 旧管理端剥离清单

- 移除 `src/portal/PortalHeader.tsx` 中的顶部「后台管理」按钮与无用导入（不改动 `NeoHomePage*`）；
- 移除 `src/App.tsx` 中的 `/stats` 路由分发（`isStatsRoute` / `StatsFullPage`）及画布顶栏「看板」入口按钮；
- 删除无用户端引用的旧管理模块目录与文件：`src/ui/stats/`、`src/ui/StatsUserManagement.tsx`、`src/ui/userAdmin/`、`src/api/accountAdmin.ts`、`src/promo/ReferralCampaignAdmin.tsx`、`src/promo/ReferralRecordsAdmin.tsx`。

## 5. 验收清单

- [x] `tapcanvas/apps/web` 旧管理入口与孤立管理代码已清除，构建通过且用户端无回归
- [x] `admin-web`（Vue 3 + TS + Element Plus）工程搭建完成，`vue-tsc --noEmit` 与 `vite build` 零错误通过
- [x] 全量后台接口及 Muse 号池 API（与 `CESH-9` 交付的 `docs/admin-api-contract.md` 对齐）完成对接与端到端实测验证（26 项既有 `hono-api` 接口 + 5 项 Muse 号池只读接口全量 200 通过）
- [x] 所有变更提交在本地 `feat/admin-web-ui` 分支，无敏感文件入库、未执行 `git push`
