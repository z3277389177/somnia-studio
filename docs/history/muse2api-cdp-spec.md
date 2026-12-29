# muse2api 旧 CDP 路线规格归档（CESH-37 / CESH-45）

> 由 `spec.md` 归档：muse2api 已在 CESH-64 切换为 Hades 纯协议版，旧 CDP 代码已移除；以下保留原规格记录。

#### muse2api 独立登录页与 v1.6.20 同步（CESH-37）

来源是协作者的 PR [#1](https://github.com/z3277389177/somnia-studio/pull/1)（EXP-61）：Squash 合并进公开仓库 `main`，再以 cherry-pick 同步到本地 `dev`。`muse2api/` 是上游 v1.6.20 的原样代码加独立登录页，管理页继续不带上游仓库链接。

功能清单：
- 管理台独立登录：未登录访问 `/`、`/admin` 跳转 `/login`，登录后回到原页面（`next` 只接受站内路径）。管理员密码是 `MUSE2API_ADMIN_PASSWORD`，未配置时首次启动自动生成并写回 `muse2api/.env`；与 `MUSE2API_KEY` 相同时拒绝登录。
- 会话：`muse2api/data/sessions.db` 保存会话（令牌只存哈希），Cookie 为 HttpOnly、SameSite=Lax，默认 7 天且重启不失效；登出只撤销当前会话。
- `/admin/*` 支持「Header Key 或会话 Cookie」两种鉴权：`Authorization: Bearer` 或 `X-API-Key` 带 `MUSE2API_KEY` 时照旧放行且不校验 CSRF；会话 Cookie 的写请求必须带 `X-CSRF-Token`。
- 登录接口只接受 JSON；同一来源连续失败 5 次冷却 60 秒（`MUSE2API_LOGIN_MAX_FAILURES` / `MUSE2API_LOGIN_COOLDOWN`）。
- 原先无需鉴权的版本检测（`/admin/update/check`、`/admin/repo/status`）、Cookie 助手与浏览器扩展下载改为登录后访问；`?key=` 不再用于登录。
- `/v1/*`、`/v1/media/*`、`/healthz`、`/readyz` 行为不变。
- hono-api 与 admin-web 无需改动：hono-api 调号池用 `/v1/*`、`/readyz`（Bearer）与 `/admin/*`（`X-API-Key`），admin-web 只经 hono-api 的 `/admin/muse-pool/*` 访问号池。
- `.gitignore` 由忽略整个 `muse2api/data/` 改为只跟踪 `accounts.example.json` 与 `media/.gitkeep`；账号、任务、会话库、媒体与日志仍被忽略。

本期不做：
- 网页内修改管理员密码：在服务器本地改 `muse2api/.env` 后重启。
- `muse2api` 更新策略（见 `roadmap.md`）：管理台的在线更新仍指向上游仓库，执行后会用上游代码覆盖独立登录页。
- 清理上游 `muse2api/README.md` 新增的第三方产品推广段落。

验收标准：
- [x] PR #1 的变更限定在 `muse2api/` 与 `.gitignore`；`muse2api/` 与上游 v1.6.20（`0da513d`）逐字节一致，差异只有登录页与管理页链接清理，新增内容无密钥或 Cookie。
- [x] PR 自带的鉴权单测 66 条与两个前端契约脚本在本机虚拟环境通过；`admin.html`、`login.html` 与 `web/` 源码一致。
- [x] 本机重启后：未登录访问 `/admin` 返回 302 到 `/login`，登录页 200；按 hono-api 调用方式访问 `/v1/models`、`/readyz`、`/admin/*`（含写方法）全部 200，无凭据、错误 Key 与 `?key=` 返回 401。
- [x] 经 hono-api 的 `GET /muse-models/readiness` 返回 `ready: true`，`/api/admin/muse-pool/*` 读写正常，无 401 / 403 / CSRF 报错。
- [x] 号池账号、任务与媒体数据完整保留，`muse2api/.env` 只多出一行 `MUSE2API_ADMIN_PASSWORD`。

验收说明：
- 公开仓库 `main` 的 squash 提交为 `983fc27`，本地 `dev` 的同步提交为 `e3bdf8c`，回退标签为 `backup/pre-pr1-muse2api-4827d5e`。同步前工作区里 22 个未提交的 v1.6.19 文件（与上游 v1.6.19 原样一致）已备份到 `data/backups/cesh-37/`。
- 真实对话、生图与生视频未在本次验收中触发，避免消耗号池额度。

## 阶段 2 实施：号池自愈、热页面复用、双气泡根治与取片优化（CESH-45）

依据 CESH-43 规格（原规格文档未入库） 第 2.4、3.3、7、8.3 节，在任务分支 `agent/deepseek/cesh-45` 落地 `muse2api` 侧 `S2-1 ~ S2-5`。仅改动 `muse2api/`（`app.py`、`config.py`、`engine.py`、`store.py` 与测试）；未改动 `tapcanvas/` 与文档，未 push，未重启本机服务。

- **S2-1 解绑秒判与连续失败熔断器**：`engine.py` 识别解绑 / 登录引导等致命页面文案，命中即抛 `MuseAuthError`，不再等 12s 首轮重导航；`store.py` 新增 `consecutive_failures` / `cooldown_until` / `cooldown_reason` 与阶梯冷却（连续 2 次冷却 5 分钟、3 次 30 分钟、4 次及以上 6 小时），失败刷新 `last_used`；对话与生成按实际使用账号记账，成功清零；新增只读页面健康探针与告警字段；`MUSE2API_ACCOUNT_BREAKER` 默认开启，清除冷却接口一并清除熔断状态。
- **S2-2 免强制续签、热页面复用与对话独立额度**：切号仅对状态未确认的账号强制续签，10 分钟内已续签账号直接复用；按账号缓存热页面（跨线程、带锁、代理 / 账号校验、空闲 TTL 600s、上限 4、异常即销毁）；对话改用独立 `CHAT_LOCK`，不再被媒体任务占满 `GEN_LOCK`；新增 `MUSE2API_PAGE_REUSE` / `MUSE2API_PAGE_IDLE_TTL` / `MUSE2API_MAX_HOT_PAGES` / `MUSE2API_CHAT_CONCURRENCY`。
- **S2-3 对话双气泡根治**：`_POLL_CHAT_JS` 只取最内层助手气泡并写入 `data-m2a-id`；`_chat_stream_turn` 按气泡 id 追踪增量，同气泡回退只对齐不重发，切换时按归一化相似度判重；新增气泡切换 / 回退诊断日志，单测覆盖同内容切换、新内容切换、文本回退与分组容器。
- **S2-4 真实接单文案与取片阶段进度透传**：助手状态文本经白名单、黑名单、内部指令标记过滤与首句截断后随 `on_progress` 上报 `stage` / `status_text`；成片出现 / 领取前补报 `fetching(80)` 与 `downloading(85)`；`/v1/videos/{task_id}` 与 `/v1/images/tasks/{task_id}` 透出 `stage` 与 `status_text`，纳入进度节流且保持原 `status` / `progress` 语义兼容。
- **S2-5 视频取片改 CDP 下载与对话收尾消抖**：视频成片优先经 CDP 下载目录落盘（页内 `fetch` blob + `<a download>`，判定 `.crdownload` 完成），超时 / 失败回落 `extract_bytes`；对话在已见过 Stop 且同一气泡连续 3 次不变时收尾，未见过 Stop 仍保留 10 次消抖；`_pace_text` 单次大块文本额外拖字封顶 120ms。

验证记录（任务分支 worktree）：
- 新增 5 个独立测试脚本全部通过：`test_account_breaker.py`、`test_chat_bubble_dedup.py`、`test_page_reuse.py`、`test_progress_status.py`、`test_video_cdp_download.py`；`test_release_integration.py` 同步更新。
- 未重启本机服务、未在真实浏览器 / 号池上跑端到端，未合入本地 `dev`。
