# Somnia Studio Admin Web (`admin-web`)

Somnia Studio 独立运营管理端前端工程，基于 **Vue 3 + TypeScript + Vite + Element Plus** 构建，对接 `tapcanvas/apps/hono-api` 全量管理接口与 Muse 号池模块。

## 快速开始

```bash
cd admin-web
cp .env.example .env.local   # 可选，按需覆盖代理目标
pnpm install
pnpm dev
```

默认开发地址：`http://localhost:5176`（自动将 `/api/*` 代理至 `http://127.0.0.1:8788`）。

## 环境变量

见 `.env.example`：

- `VITE_API_BASE`：接口前缀，默认 `/api`（同源反代部署推荐）
- `VITE_API_PROXY_TARGET`：开发期 Vite 反向代理目标，默认 `http://127.0.0.1:8788`

## 常用脚本

```bash
pnpm dev        # 启动本地开发服务（端口 5176）
pnpm typecheck  # TypeScript + Vue 模板类型检查
pnpm build      # 生产构建（输出至 dist/）
pnpm preview    # 预览构建产物
```

## 核心模块

- **运营总览**：平台在线/用户/积分 KPI、Muse 号池实时水位、DAU 趋势与厂商成功率监控
- **Muse 号池总控台**：多节点状态、账号列表筛选、批量导号、代理配置与测速、可用性检测、额度刷新、一键清冷却与保活监控
- **生成队列与任务监控**：`muse2api` 队列超时配置、生成任务排查清理、平台全站任务调用日志
- **模型与定价视图**：Muse 号池模型就绪状态与启停开关、模型目录与厂商管理、模型积分单价配置
- **用户与积分管理**：账号治理、积分调账、会员配置、积分流水与任务详情抽屉、发放记录与邮件群发
- **会员、套餐与团队**：商品与权益配置、团队及并发管理、企业套餐与商业字典
- **增长运营**：每日签到与账户会话参数、邀请裂变配置与数据明细
- **内容与系统管理**：项目模板、提示词采集、Agent 技能与内置能力、知识库、站内通知推送与活跃会话治理
