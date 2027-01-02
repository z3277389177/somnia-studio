# 更新日志（CHANGELOG）

记录 Somnia Studio 公开仓库 [`z3277389177/somnia-studio`](https://github.com/z3277389177/somnia-studio) `main` 分支各发布批次的内容，按时间倒序排列。每条改动标注对应的 Multica 工单（`CESH-*`）；功能边界与规格见 [`spec.md`](spec.md)，逐项进度见 [`roadmap.md`](roadmap.md)。用户端自 CESH-72 起不再内置更新日志入口，本文件是唯一的版本变更记录。


## 2027-01-02 · 增量发布：本地/云端资产双模、生产安全加固、毛刺根治与音色库下线（CESH-162）

`origin/main` 从 `5f0a203` 前进到本次发布提交：合入本地 `dev` 自 `5f0a203` 以来的 18 个提交（179 个文件，+7,694 / −4,131 行，以 `dev@61a833e` 计），另含本次 `/studio` 深链水合修复与文档收口提交。发布前已确认 GitHub 无开放 PR、`origin/main` 仍为 `5f0a203` 且为 `dev` 祖先，`origin/main..dev` 全部 209 个新 blob（含只在中间提交出现、净 diff 不可见的文件）通过敏感信息扫描：无私钥 / API Key / Cookie / JWT / 数据库文件 / 实机截图 / 构建产物 / 二进制，树内仅 5 个 `.env.example` 模板；模式命中均为 compose 变量插值、文档示例连接串、模板占位（`change-me-*`）与测试夹具；`origin/backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）未变动。本地保护标签 `backup/pre-main-release-5f0a203`（不推送）；在线托管全栈未重启。

### 资产存储与成片链路

- **本地 / 云端资产双模与成片链路打通（CESH-154）**：新增 `asset/asset.io.ts` 双模抽象（`resolveAssetIo`、可读地址与本地文件路径解析）；参考图在无对象存储时直接读 `/assets/local/*`、经代理读取 `/assets/muse/*`，外链图下载落盘后统一内联 `data:` URI；`video-concat` 解除 `allowLocalMediaProcessing` 死闸门，支持本地磁盘读取与本地 / S3 双模输出，`muxAudioOntoVideo` 同步打通；成片 `ffprobe` 探测失败降级为非阻塞告警，不再永久 `running`；本地模式把 `/assets/muse/*` 转存到本地资产目录，`POST /assets/upload` 流式写盘、默认上限 200 MB（`ASSET_UPLOAD_MAX_BYTES` 可配）。
- **媒体工具本地降级、资产 GC 与号池临期告警（CESH-159）**：小T 的运镜标注、俯视站位图、视频拆解、按时间戳 / 尾帧抽帧、从链接抓取视频、长视频切段、邀请海报与视频封面在免对象存储部署下全部直接落本地盘并返回 `/assets/local` 可读地址；视频理解在本地模式下读盘抽关键帧交视觉模型，一键成片在号池没有可用 TTS 时自动跳过配音轨继续出片。服务端新增资产删盘（删除资产同步清理后端文件，无共享引用才删）、每小时孤儿 GC（默认 24h 宽限）与启动清扫超 1h 的残留任务目录；按 `probeIntervalSeconds` 的号池定时探活与 Cookie 临期（<12h）/ `OPEN` / `ISOLATED` 事件告警（`quietWindowSeconds` 防抖，`email` 渠道配置 `ADMIN_ALERT_EMAIL` 后发信）。请求追踪白名单补齐资产上传、服务端拼接 / 混音与全部管理端写操作；计费预占释放失败不再静默，悬挂冻结 sweep 扩展到全部 reserve 类型（>6h）。
- **通用 S3 / MinIO / OSS 适配与管理端 G06 真探活（CESH-155）**：存储配置收敛为 `local` / `tos` / `r2` / `s3`，新增通用 `s3`（允许内网 http，`OBJECT_STORAGE_FORCE_PATH_STYLE` 可配并真实透传路径风格），移除 TOS / R2 域名白名单与 `oss` 死分支；管理端发布的存储配置完整同步到运行时环境，切 `local` 时硬屏蔽残留云存储变量；存储「测试连接」改为真实探测（本地目录读写、对象存储 `HeadBucket` 与分区结果）。

### 画布创作链路与用户端

- **`openCanvas` 卡处理中、自称 Muse 与能力门禁根治（CESH-157）**：`openCanvas` 首轮对话不再卡「任务处理中」——非终态 `result` 不提前结束流、持续对账，`finally` 解锁发送态，本机会话作用域统一真源；首页直连与 Agent Harness 不再自称「我是 Muse」（自称拦截与身份问句改写、每轮平台身份强化、Harness 出口清洗，`muse2api` 增量续聊保留首条 system 约束）；无 TTS / 无可用模型时音频、视频分析、智能字幕等死入口按能力位收敛，豆包语音计费修正为 2 积分 / 秒。
- **前端 P0 踩空修复（CESH-156）**：图片节点 9 处编辑动作（运镜打光、人像质感、角色裂变、擦除重绘、扩图等）不再写死 `gpt-image-2`，改用节点当前图片模型 / 目录首个可用模型，新账号默认偏好改为 `muse-image` / `muse-video` / `720p`；免对象存储部署下视频 / 音频 / 大文件上传在 presign 失败时自动回退服务端流式上传，浏览器合成成片持久化失败时节点内常驻「未持久化 + 重试」；同源 `/assets/(storage|local|muse)/` 不再被当作外站图反复转存；前端 `VITE_OBJECT_STORAGE_PROVIDER` 新增 `local`，零云存储域名即可完成生产构建。
- **彻底下线用户端音色库（CESH-161）**：删除门户侧栏「音色库」导航与 `/voices` 页面、声音克隆选择器、画布音频节点的豆包音色 / 语速 / 音调 / 响度芯片与「浏览音色库」「克隆我的声音」入口；历史书签访问 `/voices` 回退门户首页并把地址栏落到 `/home`；历史画布 JSON 中的 `doubaoVoiceId` 等字段原样保留，打开不受影响。
- **`/studio` 深链水合修复（CESH-162）**：新增 `WorkspaceSessionGate`——HttpOnly 会话 Cookie 仍在但本地缓存身份 `localStorage.tap_user` 缺失（清过站点数据、换浏览器）时，直访 `/studio?projectId=…` 先完成一次会话水合，水合通过直接进入目标画布，确认未登录才回首页。此前 `App` 首帧凭 `!auth.user` 直接跳回 `/home`，而唯一触发水合的 `GithubGate` 挂在画布内部永不执行。已缓存身份的正常加载不增加请求。

### 安全与部署

- **公网 Docker 配置与生产安全基线加固（CESH-158）**：全服务 json-file 日志轮转（50 MB × 5）；生产默认 `NODE_ENV=production`、关闭 HTTP 调试日志 / Bridge 调试日志与本地 JS 工作流，Redis 支持 `REDIS_PASSWORD` 鉴权；`nginx.conf` 补 `/canvas-presence/`、`/yjs/` WebSocket 反代、`server_tokens off` 与安全头、`/assets/local/` 共享卷静态直出；弱口令收口——`start.sh` 自动生成随机强管理员口令，生产环境拒绝空值 / `123456` / `change-me-*` / 短口令；HSTS 仅在 https 反代头下开启且无 `includeSubDomains`，生产默认关闭无鉴权 API 文档入口；可信反代头与本地判定边界收紧，阻止伪造 `Host: localhost` 绕过；容器启动前迁移前真实执行 `pg_dump` 备份；工作流调度器续约瞬断连续 3 次重试后再失主。
- **追踪错误码脱敏收窄（CESH-160）**：`AppError` / 上游响应的错误码 `code` 不再被 `logRedaction` 误打成 `***`，管理端「日志与排障 → 请求追踪」可直接看到 `asset_storage_unconfigured` 等错误码；邮箱验证码 / OAuth 授权码所在的入站请求体 `code` 仍由 HTTP 调试日志单独遮盖。重建重启后的唯一托管全栈上完成参考图生图、服务端视频拼接、上传回退、首页身份与 `openCanvas` 收敛、G06 探活与追踪还原的端到端真实联合验收。

### 文档

- 本文件新增本次发布条目；`roadmap.md` 为 CESH-154 ～ 161 补勾「发布到公开仓库」并新增 CESH-162 收口记录；`spec.md` 新增 CESH-162 规格；`README.md` 补记本批次已随 CESH-162 发布。

## 2027-01-01 · 增量发布：流水线参数联动、批量生图交付校验、管理端精简与全链路追踪（CESH-149）

`origin/main` 从 `023c03a` 前进到本次发布提交：合入本地 `dev` 自 `023c03a` 以来的 7 个提交（99 个文件，+5,152 / −2,229 行，以 `dev@25d4585` 计），另含本次文档收口提交。发布前已确认 GitHub 无开放 PR、`origin/main` 仍为 `023c03a`，`origin/main..dev` 全部 103 个新 blob（含只在中间提交出现、净 diff 不可见的文件）通过敏感信息扫描：无私钥 / API Key / Cookie / JWT / 数据库文件 / 实机截图 / 临时脚本残留，全部为 ts / tsx / vue / css / md 文本、无二进制，低危命中均为设置项标签文案、存储键名、模型名与测试占位值；`origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless` 未变动。本地保护标签 `backup/pre-main-release-023c03a`（不推送）；在线托管全栈未重启。

### 画布创作链路

- **批量生图交付校验根治（CESH-140）**：`report_delivery` 识别 `generate_advanced` 的 `batch: true + results[]` 多节点异步回执并按节点拆分 `async_submission` 证据（兼容 `source:N` 与兜底路径）；媒体终态证据接受 `reconcile` 成功明细、素材同步真实 `assetId` 回执与持久 `/assets/...` / HTTP(S) 定位符，不再因缺少公网绝对 URL 而假失败；未真实生成、假成功与媒体类型错配仍被拦截。补充 `agents-cli` 与 `hono-api` 传输合同回归单测。
- **流水线生成参数目录联动与 3 处 UI 修复（CESH-138）**：五步流水线「生成参数」弹窗按 `/muse-models` 所选模型能力动态派生分辨率 / 比例（号池图片模型仅 `1K`，不再硬编码 `2K` / `4K`），提交与 UI 选择一致的可执行模型键与规格；右侧 AI 对话标题解析 muse reply JSON 包装并净化历史存储，不再泄露原始 JSON；弹窗统一中性科技灰亮白主 CTA 与下拉 / 边框 / 取消按钮视觉；三栏同屏时顶部五步进度条改用容器查询横向平滑滚动，避免单字省略。

### 管理端 admin-web

- **20 页收敛为 3 组 8 页（CESH-142）**：侧边栏与路由收敛为经营与用户 / 内容与算力 / 系统与排障 3 组 8 页；合并页通过 `TabbedPage` 支持 `?tab=` 同步与首次切换懒加载，复用现有视图；下线作品审核 / 对账与差异 / 服务接入入口，16 条旧路由兼容重定向，后端接口 100% 保留；系统设置沿用 G02 / G04 统一设置字段。

### 全链路唯一 ID 追踪

- **后端核心（CESH-143）**：`api_request_logs` 落库条件扩展为中止 / 慢 / 4xx / 5xx / 关键业务写（登录注册、下单支付退款、生图生视频成片、小T对话），普通 200 读不落库；`error.ts` 把脱敏后的 errorCode / errorMessage / 精简栈写入 trace 快照；新增 `AsyncLocalStorage` 请求上下文（`trace-context.ts`），`db.ts` 记录 `db:slow` / `db:error` 脱敏 SQL 模板，`outbound-trace.ts` 接入 agents-bridge / muse2api / ZPAY / Resend 并透传 `X-Request-Id`；新增 `GET /admin/request-logs/lookup` 多维聚合查询（requestId / turnId / taskId），保留旧路由兼容。
- **前端一键复制与管理端全景还原（CESH-141）**：用户端通用 API 报错 Toast 自动识别追踪码并附复制按钮（复制完整 ID 后提示「追踪码已复制」），登录 / 注册 / 找回密码与支付弹窗行内错误改用统一 `TraceErrorText` 组件，画布小T失败卡片底部常显追踪码与回合 ID；登录失败统一「账号或密码错误」文案并保留追踪码；`hono-api` 500 响应体补顶层 `requestId`；管理端「日志与排障 → 请求追踪」改接 `GET /admin/request-logs/lookup`，分块还原请求概况与异常、阶段 / SQL / 外调时间线、小T工具调用与判决、关联生成任务状态，移除旧 grep 提示。

### 文档

- 本文件新增本次发布条目；`roadmap.md` 为 CESH-138 / 140 / 142 / 143 / 141 补勾「发布到公开仓库」并新增 CESH-149 发布记录；`spec.md` 新增 CESH-149 发布规格；`README.md` 补记本批次已随 CESH-149 发布。

## 2026-12-31 · 大版本收口发布（CESH-137）

`origin/main` 从 `354fd80` 前进到本次发布提交：合入本地 `dev` 自 `354fd80` 以来的 92 个提交（399 个文件，+35,941 / −1,948 行，以 `dev@9206a87` 计），另含本次文档收口提交。发布前已确认 GitHub 无开放 PR、无远端冲突提交，`origin/main..dev` 全部 595 个新 blob（含只在中间提交出现、净 diff 不可见的文件）通过敏感信息扫描：无私钥 / API Key / Cookie / JWT / 数据库文件 / 实机截图 / 临时脚本残留，13 个二进制均为 `public/theme-assets/` 主题素材；`origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless` 未变动。本地保护标签 `backup/pre-main-release-354fd80`（不推送）；在线托管全栈未重启。

### 视觉与门户

- **视觉换代**：全站切换「中性科技灰」2.0 token（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA + 琥珀金积分强调），配套图标、氛围背景、起步卡与技能封面素材（CESH-116 / 117）。
- **视觉与布局终审修复**：按 Stage 5 的 39 张桌面与 5 张移动端截图逐张复核，修正门户导航被挤压、提示词标题孤字、作品搜索与浮动助手重叠、资产库跨端口重复与占位图、音色卡操作错位、窄屏画布签到图标及触控区；移除画布重复重框，修正小地图紫调、节点工具栏越界、成片面板和弹窗按钮裁切、定妆预览无图与四视图裁切；管理端经营指标整行排列、技能首字支持 Unicode 码点、技能弹窗与号池操作列完整展示；门面「首页装修」预览与作品广场实际展示一致，用户端只接收同源或指定管理端 origin 的预览快照（CESH-133）。
- **顶栏与门户微缺陷清扫**：顶栏 / 门户交互反馈统一，未知路由 404 容错（CESH-120）。
- **游客转化与定价**：`GET /site/plans` 匿名可读（积分包 / 会员 / 消耗示例）；`?ref=` 邀请码前端捕获并预填注册，随 `x-tapcanvas-ref-code` 提交绑定（CESH-118）；新增游客轻量官网首屏 `LandingPage`——电影级落地页、交互式能力演示、精选成片页内试看与透明计费，未登录访问 `/` 展示官网、登录后直达 `/home`（CESH-128）。
- **登录态首页工作台**：`/home` 空态升级为状态总览 / 最近画布 / 精选横滑 / 启航进度 / 一键成片与文学入口（CESH-121）。

### 内容运营与创作工具

- **内容与门面运营**：管理端技能管理页、提示词库 CRUD 与 28 条种子、门面 `home-showcase` 展示位与首页装修（CESH-119）。
- **五步流水线看板化与空画布起步体验**：顶部横向阶段进度条、锁定 / 引用 / 来源徽标、分镜关键帧条与每步空态主动作、画布｜流水线文字分段切换、章节顶栏标签分组、起步卡封面、Dock 文字标签与更多、非遮挡 spotlight 引导、首进视口复核（CESH-122）。
- **技能页与资产库**：技能页封面兜底、内置 SOP 技能包置顶与案例播放器；资产库一键存为角色 / 风格与已锁定资产摘要（CESH-123）。
- **视觉定妆板与视觉方向工作室**：角色多状态定妆板、四视图合同读数、多方案并排对比与受控对比生成、一键锁定到项目风格 / 本章风格 / 项目视觉圣经（CESH-130）。
- **角色与世界工作台**：`/world` 门户页与 worldinfo 同源注入预览（CESH-129）。
- **音色库、创作记忆与导演台**：音色库浏览试听 / 克隆选择、创作记忆页面化与 3D 导演台 web-native 深化（CESH-131）。

### 画布创作链路

- **一键成片治理层**：快速 / 精品模式、镜头时长策略、超限分段预览与 409 确认门禁、成片追踪面板与技能装配（CESH-124）。
- **视频节点首尾帧**：`in-first-frame` / `in-last-frame` 输入端口与参考帧链路打通（CESH-125）。
- **字幕样式与合成器**：字幕样式扩至 17 字段，合成器时间轴 / 双语第二轨 / 平台安全区升级（CESH-126）。
- **积分明细与移动端**：项目级积分明细弹窗与五类消费汇总、门户与画布 640px 移动端适配（CESH-127）。

### 全链路实测与稳定性修复

- **Stage 5 全链路实测修复**：修复创作记忆检索参数错位导致任意关键词查询为空并补中文子串匹配与回归测试；修复首页移动端状态总览标签折行；Multica 托管栈给管理端传入 `VITE_PORTAL_BASE_URL` 修复门面实时预览。全链路真实 API 实测（首页直连对话 12.74s、Harness 对话 24.25s、生图 22.89s、图生视频 70.55s、字幕合成导出落盘 `/assets/local/*`）与 39 张桌面 + 5 张移动端截图完成（CESH-132）。
- **画布只建节点 / 暂不运行交付**：非媒体 `state_change` 成功写入（如豆包语音音频节点）现在由画布变更输出直接提供终态证据；`report_delivery` 的失败重试不再抹掉已接受报告；关闭 Harness 本地 shell / 文件搜索等源码探测工具，节点字段与自检说明写入 `tapcanvas-api` 技能文档（CESH-135）。
- **对话身份与上游记忆隔离**：首页轻量直连和画布 / Agent Harness 均注入当前平台用户昵称并禁止称呼上游账号资料或其他记忆中的名字；首页与 LLM 代理透传会话隔离键，`muse2api` 线程缓存禁止跨会话复用；上游重复 assistant 消息在 Rust / Python / 首页正文三层去重（CESH-135）。
- **并发稳定性**：Bridge SSE 心跳保活；Harness 默认初始化握手超时 10s → 60s 且首次失败可重试；同一会话新回合接管时中止旧回合；补齐多会话并发隔离回归测试（CESH-135）。
- **多入口、多轮与并发压力实测修复**：资产库 / 参考图转入画布丢失参考图与澄清回复交付校验误失败；上游静默卡顿重试加快；画布异步媒体提交回执（含 Hono 工具桥 `data` 内层包裹）作为 `async_artifact` 终态交付证据；首页身份问句确定性兜底；首页直连先缓冲再做身份泄漏兜底与去重后统一下发（CESH-136）。
- **工具 schema 前缀归一**：Harness 暴露的 `mcp__tapcanvas__` 前缀工具名在 Hono schema 查找与 agents-cli 缓存键两端统一按裸名归一，消除并发画布任务 `get_tool_schema` 首调 404 与「schema 已加载仍提示未加载」（CESH-136）。
- **report_delivery 证据 ID 互认**：`evidence` 与 `sourceEvidence` 两套 ID 按工具执行序号互认并在 criteria 回写解析后的 ID，消除 `Unknown terminal tool evidence: source:N` 误失败及由此引发的终态合同无效（CESH-136）。
- **「先不运行」不再被自动运行**：用户本轮明确要求不要 / 先不 / 暂不运行时，`AiChatDialog` 跳过新建节点自动运行，音色库入口的占位文案节点保持空闲（CESH-136）。

### 文档

- 本文件合并为本次发布条目并补录 CESH-120 / 133，CESH-135 / 136 条目从文末归位；`README.md` / `spec.md` / `roadmap.md` 去除「本地 dev 待发布」描述并勾选各单「发布到公开仓库」（CESH-137）。

## 2026-12-30 · 大版本收口发布（CESH-111）

`origin/main` 从 `ebfa01a` 前进到本次发布提交：合入本地 `dev` 自 `ebfa01a` 以来的 111 个提交（622 个文件，+24,525 / −96,659 行，以代码合入点 `4a40092` 计，删行主要来自瘦身治理），另含本次文档收口提交。发布前已确认 GitHub 无开放 PR、`origin/main..dev` 全量 diff 通过脱敏核查，并在本地打了保护标签 `backup/pre-main-release-ebfa01a`。画布默认画风保持现状。

### 号池 muse2api 与 Muse 接入

- **管理端浏览器扩展一键导出 / 导入 Muse Cookie（CESH-110）**：`hono-api/assets/muse-cookie-extension/` 内置 Chrome MV3 扩展，经 `GET /admin/muse-pool/extension.zip` 实时打包下发。「一键复制 Cookie」读取当前窗口 `muse.ai` 含 HttpOnly 的核心会话 Cookie；「一键导入到 Somnia 管理端」使用管理端签发的 15 分钟 HMAC 短时令牌（`somnia-ext:` 一键连接码）调用 `POST /extension/import`，由 hono-api 验签并确认管理员有效后转发号池，`MUSE2API_ADMIN_KEY` 不出后端。管理端「Muse 号池」工具栏新增「扩展导入」弹窗。
- **号池日志脱敏（CESH-109 安全部分）**：反代误留 `/api` 前缀的号池管理请求不再落完整 HTTP 调试日志；HTTP 调试日志与请求追踪快照共用凭据字段脱敏规则，遮盖 Cookie、令牌与连接码，只保留状态码、请求 ID 与 `cookie_count` 等非敏感计数。
- **号池稳定性（CESH-73 的 muse2api 部分）**：代理按「账号代理 → `MUSE2API_PROXY` → 环境变量 → 系统代理」统一兜底并透传 Rust worker；区分「无启用账号」与「账号均在冷却 / 繁忙」；`/v1/chat/completions` 首 token 前失败改返真实 HTTP 错误而非空 200 流；已解析的客户端代理保持原来源语义。
- **双 Key 隔离下放开原生网页登录会话**：`/admin/auth/login` 支持管理 Key 或管理密码登录并签发 HttpOnly Cookie，登录校验严禁匹配生成 Key，两 Key 同值时 fail-closed 禁止网页登录。
- **在线升级止血与上游遗留清理（CESH-95）**：删除 `/admin/update/*`、`/admin/repo/*` 路由与 GitHub 拉取覆盖逻辑，后台保活不再外连 GitHub；删除 Tauri 桌面壳 `desktop/`、`tunnel.py`、`cli_setup.py` 与隧道 / CLI 配置路由；`/admin/status` 改为只读 `version` 字段。
- **文档与模板中文化（CESH-101）**：`muse2api/README.md`、`.env.example` 与品牌链接改为 Somnia Studio 口径（保留 MIT 声明与上游署名）；删除上游元数据、旧双轨灰度脚本、根垫片 `app.py` 与 4 个上游死测试。
- **`seedance-*` 16 个技能包实测适配（CESH-96）**：用 dsh `FileSystemSkillProvider` 真实发现与加载逐包体检，`seedance-2-video-gen` 改为可调用并对齐 `muse-video-2.0` 参数，`seedance-20` 补「Somnia Studio 执行面与资源寻址」说明，清理 doubao 硬编码模型键与悬空引用。

### 章节画布五步流水线（CESH-78 / CESH-88 / CESH-103）

- **五步闭环打通（CESH-103）**：正文 → 参考图 → 分镜 → 片段 → 最终成片全链路实测通过。同卡素材支持独立重生成，原图与重试版本均按任务终态对账，工作流结束后仍在处理的图片继续同步；回执缺失时服务端核对节点、所有者、执行族与父任务终态后确定新版本身份，工作流活跃或提交结果未知时不重复派发。
- **预排视频与轮询**：首次提交缺少模型能力记录时按已保存模型查询目录，校验时长、输入模式与参考图上限；沿同一素材的唯一重试链取最新成功图；预排任务对账期间暂停通用轮询，远端回读不触发本地二次保存。
- **同源合成与成片持久化**：最终成片直接读取 Muse 与本地媒体代理，开发机跨端口时经画布同源代理取流；30 MiB 内的合成视频由 `/assets/upload` 落本地磁盘并可持久播放，更大的文件仍需对象存储直传；流水线取得持久地址后才发布成片。
- **并行初始化**：章节、分镜初始化与同项目章节创建改用 PostgreSQL 事务锁，避免并行实例永久等待。
- **一键成片受限工具策略（CESH-78）**：按章节是否绑定书籍选择 `book_chapter_get` / `project_chapter_get`，修复 `agents_execution_tool_policy_unknown_tool`；实时目录兼容 Muse 对象图片规格并投影 `imageSize`。
- **流水线加载、双 500 与工作流卡死（CESH-88）**：工作流运行时 worker 固定本地 `ExecutionDO`，消除 `WORKFLOW_RUNTIME_REMOTE_BASE_URL` 自代理递归导致的端口耗尽；补齐工作流代理本机检索工具白名单；交付校验支持带未解决阻塞契约的 `response` 交付，修复 `delivery_verification_missing` 误报；前端状态同步退避轮询并去重提示。

### 对话、计费与用户端体验

- **专属定价页 `/pricing` 与会员入口（CESH-81）**：首页右上角签到与头像之间新增三态主入口；独立全宽定价页含透明 3D 图标卡片（CESH-80）、分类切换、单价锚点、折叠问答与移动端单列；收银台支持支付宝 / 微信、二维码或跳转链接、服务端校准倒计时与 PAID / FULFILLED 区分回执；账户中心「充值与订单」收敛为「我的订单」。
- **支付硬限制放开与更新日志入口下线（CESH-72）**：移除 `ZPAY_CONTROLLED_ACCEPTANCE` 硬阻塞，改由渠道与停收开关控制，保留未配置商户号 / 密钥时的下单防误扣提示；定价页在支付未开启时仍完整展示在售套餐；删除用户端更新日志入口。
- **用户主动停止对话的退积分规则（CESH-75）**：未产出首 token / 有效结果的回合全额退回预扣积分，已产出的按原模型单价正常结算；上游失败、超时与系统恢复中断仍全额解冻，重复中止保持账务幂等。
- **首页对话 Markdown 渲染（CESH-79）**：小 T 回复接入 `react-markdown` + `remark-gfm`（流式与完成态），围栏代码块带语言标签与一键复制，曜石紫黑 × 暖金的表格、引用、列表与任务列表排版。
- **画布 AI 对话面板视觉与错误提示（CESH-89）**：深紫微光用户胶囊、开放式小 T 回复、紧凑折叠的工具调用时间线；同步失败合并为面板内单一柔和告警条（脱敏请求 ID、重试、关闭）；失败回合卡片提供中文原因与「重新生成」。
- **画布 AI 对话 provider 错误（CESH-73）**：Hono Harness 工具请求启用 `X-Muse2api-Tool-Protocol`，恢复 `report_delivery` 交付链路；agents-bridge / hono-api / web 失败文案统一中文并保留脱敏请求 ID，清理失败终态的「正在执行当前回合」占位残留；个人团队不再误请求团队素材接口。
- **其他**：账户中心关闭后优先还焦头像触发器；移除画布遗留的「发布作品到 TcTv」入口与 `PublishModal` 死代码（CESH-87）；移除 AI 执行台与管理端邮件群发入口及废弃路由。

### 管理端 admin-web

- 恢复号池账号维护侧栏入口，修复熔断列遮挡、收付款状态换行与号池表格操作列重叠。

### 全项目 P0 + P1 + P2 瘦身治理（CESH-91 ～ CESH-102，共 12 单）

依据 CESH-83 / 85 / 86 三份只读审计，按 P0（零风险垃圾）→ P1（死链路）→ P2（死样式与文档）分批清理，均为零行为变化的删除或收敛，类型检查与构建不低于基线：

| 工单 | 范围 | 主要内容 |
| --- | --- | --- |
| CESH-91 | 用户端 P0（A4 / A5 / A2） | Agent 诊断面板死代码 30 文件 / 9,713 行、`server.ts` 六组死符号 776 行、`styles.css` 死样式 4,531 行、废弃脚本 `upload-to-r2.mjs` 与悬空入口 |
| CESH-92 | 后端 + 管理端 P0（A3 / A6 / A2） | `hono-api/results/` 7 个生成产物（138 KB）、孤儿脚本与运行时不可达的 `video-orchestrator.source-units.ts`（夹具构造器迁入 `test-fixtures/`）；admin-web `SystemOpsView.vue` 与 10 处零引用死导出 |
| CESH-93 | 文档 / 根目录配置 / muse2api P0 | 删除 tapcanvas 架构渲染产物与 guards 守卫脚本、muse2api 上游 CI 与 CDP 部署样例；`v1` 验收报告与旧 CDP 规格归档到 `docs/history/`；清理 compose 死服务 / 死卷、`.gitignore` 与 `.env.example` 零引用项 |
| CESH-94 | Docker 统一栈 / 子仓文档（B1 / B2） | 按现行架构恢复 6 个构建输入（compose 13 → 11 服务，`pg16 → pg15` 对齐 `start.sh`）；重写 `tapcanvas/AGENTS.md`（433 → 67 行）并删除 6 份上游文档；`docs/docker-deploy.md` 整篇重写 |
| CESH-95 | muse2api（B9 / B10） | 在线升级止血与 desktop / release / tunnel / cli_setup 上游遗留清理，见「号池 muse2api」 |
| CESH-96 | agents-cli 技能包 | `seedance-*` 16 个技能包实测适配，见「号池 muse2api」 |
| CESH-97 | 用户端 P1（B6 / B7） | 移除 38 条上游演示视频外链与 8 个文件 38 处 `hostedAssetUrl` 上游对象存储硬编码；删除 `src/promo/` 整目录（消除每次进画布的无效请求）、`/work/*` 死路由与 Tapshow 面板、`IONode`；性能面板改 DEV 门控懒加载（首包 JS −66.9 KB、CSS −23.2 KB） |
| CESH-98 | 后端 + 管理端 P1（B3 / B4 / B8） | 删除 `media-worker` 整条链路（Go 19 文件 5,134 行 + gRPC client 640 行，15 个调用点收敛为本地 ffmpeg 路径或显式失败）、`hono-api/scripts/` 20 个一次性脚本（3,462 行）、孤儿子包 `script-structure-protocol`、admin-web 3 个 Phase A 孤儿页（1,490 行） |
| CESH-99 | 管理端 P2（C3） | 重写 `admin-web/README.md`；Vite / nginx 代理补齐 `/assets/local`、`/assets/muse` 与基础安全头；清理 `tsconfig.json` 3 处无效项；默认跳转改 `/overview`；修复经营总览对账入口整页刷新与 `ElMessageBox.confirm` 取消时报未处理拒绝 2 个缺陷 |
| CESH-100 | 用户端 P2（C2） | 清理 15 个样式表 966 条零引用死规则（约 5,000 行）；移除唯一未用依赖 `mp4-muxer` 与冗余 `mammoth` 类型声明；11 张技能封面图 4.23 MB → 1.0 MB；smoke 脚本默认端口 5173 → 5175 |
| CESH-101 | muse2api 文档（C4） | 文档与模板中文化、清理上游死测试，见「号池 muse2api」 |
| CESH-102 | 核心文档 / 运维（C1 / C5） | `spec.md` 瘦身（138.9 KB → 114.8 KB），14 段过程性验收日志归档到 `docs/history/acceptance-logs.md`；`roadmap.md` 对照 `dev` / `origin/main` 纠偏；`docs/admin-api-contract.md` 补录 111 条路由（含商业化 Phase A/B 108 条）；`start.sh` 启动前轮转 20 MB 日志；`.env` 统一 `chmod 600` |

### 部署、托管环境与运维

- **Multica 本地托管环境（CESH-90）**：新增仓库根目录 `.multica/environments.toml`（`app` / `admin` / `muse` / `stack`，TTL 24h）与 `scripts/multica-env.sh`：端口由 `MULTICA_PORT` 派生，worktree 缺少依赖时回退主检出，启动前自检 PostgreSQL / Redis 连通性并补齐本地密钥默认值；`stack` 全套托管含用户端、API、Bridge、3 个 workers、管理端与托管号池（独立数据目录，首次启动从主检出只读快照账号）。
- **工作流调度器租约复用**：同一检出的托管实例复用持有数据库租约的工作流调度器，不再触发 `workflow_runtime_owner_already_active`；按目录实体校验工作流进程，兼容非 UTF-8 启动环境。
- **脚本修正**：加载 `.env` 后重新派生 workflow runtime 端口；变量紧邻中文标点时改用花括号以兼容 bash 3.2；主检出提示输出改到 stderr，避免污染运行目录解析。

### 文档

- 新增本文件；`roadmap.md` 补记 CESH-91 / 92 / 97 / 99 / 100 收口项并勾选各单「发布到公开仓库」，新增 CESH-111 发布记录；`README.md` 与 `spec.md` 同步浏览器扩展导入、章节画布五步闭环与瘦身治理结论。

## 2026-12-29 · 日志系统合入与纯协议主线发布（CESH-64 / CESH-67 / CESH-68，`ebfa01a`）

- **muse2api 切换纯协议引擎（CESH-64）**：主线号池替换为 HadesDev99/muse2api v2.1.3（Rust + Noise，热路径零 Chromium），双 Key（`m2a_` 生成 / `adm_` 管理）严格隔离、并行取片；`start.sh` 以 `MUSE2API_TRANSPORT=noise` 启动并自动拉起 Rust Noise worker `:18619`。改版前的本地历史保留为 `dev-legacy-backup`，CDP 无头备用线存档于 `origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless`。
- **请求级 ID 全链路贯穿（PR #3，CESH-67 / CESH-68）**：`X-Request-Id` 贯穿 hono-api、agents-bridge、用户端与号池，并适配纯协议版 muse2api；全套服务完成双 Key 隔离与全链路冒烟，敏感信息扫描通过后推送 `origin/main`。

## 2026-12-28 · 商业化 Phase A / Phase B 与管理端收口（CESH-48 / 49 / 54 / 58 / 59，`5f56ba2`）

- **商业化 Phase A · 支付闭环（CESH-48）**：单管理员底座（会话、踢下线、幂等 / CSRF、高危操作确认、操作日志）；版本化系统设置与 AES-256-GCM 密钥托管、邮箱三通道试发、ZPAY 全字段与连通性测试；个人积分包商品版本、模型 / 规格锁价与缺价拒绝派发；用户端收银台、唯一支付尝试、mapi 扫码 / submit 表单与本人订单恢复；GET 异步通知验签、主动查单、到期与晚到款、唯一主收款与幂等履约发分；积分总账、任务排查、手工调账与失败补偿；整单原路退款、来源批次闭包冻结与人工终态；批量查单、CSV 导入对账、差异重跑、经营总览与最小紧急下架。
- **商业化 Phase B · 运营与风控治理（CESH-49）**：十组系统设置（G01–G10）、敏感字段托管、交叉校验、运行时快照与通道测试；全站公告（横幅 / 首页弹窗 / 紧急维护、发布排期、游客与登录受众、关闭策略）；分群站内通知（受众规则与快照、模板、分批投递、停发 / 撤回未读、守恒校验、活动偏好）；门面版本发布与回滚、下架即时隐藏、审核队列与申诉；周期会员（月 / 季 / 年、锚点发分、跨月末与闰年、停机补发去重）与邀请预算并发防超支；号池真实探活分层告警与隔离恢复、定价历史与任务成本分析。
- **管理端动态设置、Muse 媒体直链与上手手册（CESH-54 / CESH-58）**：管理端适配纯协议节点（`transport` 标签、熔断列、扩展额度字段）；请求级设置中间件覆盖全部业务路由，`auth` / `billing` 分能力开关运行时生效，3 个 worker 接入 DB 设置快照；免对象存储时 Muse 生图 / 生视频结果改走同源流式代理 `/assets/muse/*`（Range 播放与 `?download=1`）；`.env.example` 开箱即用说明、`start.sh` 自动生成 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY`、`docs/QUICKSTART.md`。
- **充值与会员入口、收银台升级（CESH-59）**：画布顶栏与账户菜单新增「充值 / 会员」入口，账号中心收银台按积分包 / 周期会员展示套餐、支付宝 / 微信扫码、倒计时与到账轮询、订单继续支付与整单退款；管理端一键生成示例套餐草稿；`docs/QUICKSTART.md` 补 ZPAY 正式开通 5 步检查表。

---

更早的首发内容（无限画布、邮箱验证码注册、双轨分轨工作区、阶段 1 对话流式与并行队列、代码清理阶段一 / 二等）见 [`roadmap.md`](roadmap.md) Phase 0–2 与「代码清理」，以及 [`docs/history/acceptance-logs.md`](docs/history/acceptance-logs.md)。
