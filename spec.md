# Somnia Studio 规格说明

## 目标

构建 AI 无限画布、对话、生图与生视频创作中转平台：用户端提供无限画布与对话式创作，后端统一对接多家模型与自建 Muse 号池，做到模型可配置、资产可追溯、计费可核对。

## 功能清单

### 用户端（`tapcanvas/apps/web`）
- 无限节点画布与创作流水线双视图，支持图片、视频、文本节点编排。
- AI 对话与 Agent 工作流（Skills、MCP、子代理），支持剪贴板粘贴参考图（截图/复制文件）与发送草稿状态协同。
- 首页分空态创作台与沉浸式对话态：对话 / 生图 / 生视频结果进入同一条消息流，输入框停靠底部，`/home?conversation=<sessionKey>` 恢复会话（CESH-19）。
- 双轨分轨工作区（CESH-20）：左侧栏常驻「最近对话」（新建、切换、重命名、删除），对话内的参考图与生图 / 生视频结果完整持久化；画布、对话、素材分别归入「我的画布」「创作对话」「我的资产库」，三者可互相带入。
- 资产库、字幕与视频合成器、作品广场与提示词灵感库。
- 沿用原深色商业版视觉的统一门面、侧栏导航与账号登录/注册流程（CESH-17 回退暖白/深靛蓝皮肤，保留全部功能）。
- 邮箱验证码注册与找回密码、右上角登录注册入口（CESH-23）：门户右上角未登录并排「登录」「注册」，已登录为账户菜单；`/login`、`/register`、`/forgot-password` 直达对应视图。
- 登录后账户入口统一收归右上角（CESH-26）：左侧栏左下角不再显示账户行，只留「领积分」与「更新日志」；「领积分」未登录呼起登录，已登录打开个人中心「赚取积分」页。
- 账号密码登录失败统一提示「账号或密码错误」；门户页脚在内容不足一屏时沉底（CESH-33）。

### 后端（`tapcanvas/apps/hono-api`）
- 用户、团队、积分计费、API Key 与 Public API。
- 持久任务账本、工作流执行内核、对象存储读写；未配置对象存储的 Node 运行时降级为本地资产目录（`GET /assets/local/*`）；Muse 生成媒体经同源代理 `/assets/muse/*` 流式转发号池媒体（CESH-58）。
- 管理端接口（用户、项目、模型目录、首页配置等）。
- 对话计费：回合产出有效回复才按模型单价结算，上游失败、超时、异常与判定失败全额解冻预扣积分（CESH-33）。

### 模型网关与号池
- `tapcanvas/apps/hono-api` 直连 Muse 号池（CESH-13）：对话、生图、生视频、模型目录与就绪探测统一以号池为唯一上游；模型启停与积分定价由 hono-api 自有数据维护。
- `muse2api/`：Hades 纯协议号池服务（Python FastAPI + Rust Noise worker `:18619`，热路径零 Chromium），提供 OpenAI 兼容接口与管理台；管理台自 v1.6.20 起使用独立登录页（CESH-37），引擎于 CESH-64 切换为纯协议版。

#### 模型上游改造（CESH-13）

功能清单：
- hono-api 复用号池配置 `MUSE2API_BASE_URL` / `MUSE2API_API_KEY`，调用 `/v1/chat/completions`、`/v1/responses`、`/v1/images/generations`、`/v1/images/edits`、`/v1/videos` 与 `GET /v1/videos/{id}`，并从 `/v1/models` 取模型目录。
- 模型接口更名：`GET /muse-models`、`GET /muse-models/readiness`、`PUT /muse-models/status`（按 `modelKey` 启停，管理员权限）。
- 积分价只来自 hono 自有定价行；未定价的号池模型按默认 1 积分/次，对话按模型单价结算。
- 管理端「模型与定价」提供号池就绪状态、可用账号数与模型启停开关。

本期不做：
- 号池未提供的能力（语音/音乐生成、视频理解、画质增强、字幕擦除、像素级抠图、embedding）不在本期补齐，入口显式返回不可用。
- hono-api 中面向其他厂商的请求体分支与历史模型键留待后续清理。
- 本地旧网关的数据目录、二进制与数据库不由本期删除，已随 CESH-15 经负责人确认后清理。

验收标准：
- [x] 全仓库代码、文案、脚本与有效文档无旧网关标识与端口残留（历史报告与两处误匹配已单列说明）。
- [x] hono-api、web、admin-web 类型检查不低于基线，构建通过。
- [x] hono-api → muse2api 直连链路（模型目录、就绪状态、对话/生图/生视频调用路径）核验通过。

#### 首页沉浸式对话态与本地上传降级（CESH-19）

功能清单：
- `POST /assets/upload` 在未配置对象存储时写入本地资产目录并落库，返回 `/assets/local/<key>` 可访问地址；用户端开发代理补上 `/assets/local` 同源反代（Muse 生成媒体于 CESH-58 起改走 `/assets/muse/*` 同源代理，不再上传对象存储）。
- 首页拆分空态创作台与沉浸式对话态：发出第一条消息即退场主标题、氛围图、快捷玩法、入口卡片与记录列表，地址同步 `?conversation=<sessionKey>`，刷新恢复，「新建对话」回到空态。
- 消息流：用户消息右对齐气泡并展示参考图缩略图；小 T 左对齐回复，生成结果以媒体卡呈现，消息下方提供「查看技术详情」「编辑后重发」「重试」「引用」「复制」；失败或积分不足以小 T 提示呈现并支持重试。
- 创作记录（最近会话 / 生成记录）收进侧边抽屉，`/home?activity=generations` 直达生成记录（CESH-20 起由左侧栏「最近对话」与「我的资产库」取代）。

本期不做：
- 画布上传音视频与大图使用的直传接口（`/assets/upload/presign`、`/commit`）仍要求对象存储。
- 会话历史只持久化文本：刷新后不恢复用户消息上的参考图缩略图，也不恢复生图 / 生视频消息（已由 CESH-20 补齐）。

验收标准：
- [x] 无对象存储配置时 `POST /assets/upload` 返回 200，并可通过 `GET /assets/local/*` 读回字节。
- [x] hono-api 与 web 类型检查不低于基线，构建通过。
- [x] 真机验收：空态首页、粘贴图片上传成功、发送消息进入对话态（地址带 `?conversation=`）、历史会话抽屉切换与刷新恢复。

#### 双轨分轨工作区与独立资产库（方案 A，CESH-20）

完整规格见 [`docs/spec-scheme-a-workspace-ia.md`](docs/spec-scheme-a-workspace-ia.md)。

功能清单：
- 左侧栏顶置「+ 新建对话」，主导航为「创作对话」「我的画布」「我的资产库」「作品广场」，灵感区为「提示词灵感」「技能与模板」；登录后导航下方常驻「最近对话」列表，支持切换、重命名与删除。
- 会话富媒体持久化：首页对话的用户参考图写入 `user` 消息，生图 / 生视频的终态结果经 `POST /memory/home-sessions/:sessionKey/turns` 写入成对消息，刷新后原位恢复。
- 会话管理接口：`PATCH` / `DELETE /memory/home-sessions/:sessionKey`，`GET` 列表带 `title` 并放宽到 30 条。
- 独立「我的资产库」（`/assets`）：聚合 `GET /assets` 与 `GET /tasks/inbox`，支持分类、搜索、预览、下载、「带进新对话」与「转入画布」。
- 对话态顶栏与生成媒体卡提供「转入画布」，把对话上下文或素材带进新画布。

本期不做：
- 方案 B 的项目大容器工作空间（列入 `roadmap.md` 桌面端后备规划）。
- 删除会话时清理会话作用域的记忆摘要与执行轨迹。
- 被直接拒绝或未结束的生成任务不写入对话历史。

验收标准：
- [x] 后端会话重命名、删除、生成回合落库及跨用户隔离有单测覆盖，构建通过。
- [x] 前端侧栏对话列表、`/assets` 资产库、会话富媒体恢复有单测覆盖，类型检查 0 错误，生产构建通过。
- [x] 真机验收四项：新导航与「最近对话」、对话态富媒体刷新恢复、重命名与删除、我的资产库。
- [ ] 负责人用有额度的账号走一遍真实对话与生图、生视频（零积分账号无法触发上游生成）。

#### 邮箱验证码注册与找回密码（CESH-23）

功能清单：
- 邮件通道：保留阿里云 DirectMail（`ALIYUN_EMAIL_*`），新增标准 SMTP（`SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`，Node 原生 `net` / `tls` 实现，不引入新依赖，兼容 QQ 邮箱 465 SSL、163 邮箱、Resend SMTP）与可选的 Resend HTTP API（`RESEND_API_KEY` / `RESEND_FROM`）；按阿里云 → SMTP → Resend 取第一个配置完整的通道。
- 本地调试兜底：`AUTH_EMAIL_DEV_ECHO=1`（默认关闭）且未配置任何真实通道时放行发码，验证码打印到 hono-api 日志，非生产环境下随响应返回 `devCode`；开关关闭且未配置通道时返回 `503 邮件服务未配置`。
- 验证码策略：6 位数字、10 分钟有效、同一邮箱同一用途 60 秒发送冷却、同一验证码连错 5 次作废、核销即失效；用途区分 `register` / `login` / `reset_password`，互不通用。
- 认证接口：`GET /auth/providers` 返回 `{ passwordLogin, emailRegistration, emailCodeLogin, passwordReset, wechatOfficial, github, welcomeCredits }`，未配置的第三方自动为 `false`（兼容保留 `GET /auth/registration`）；`POST /auth/email/code`（兼容 `/auth/email/request`）按用途发码，注册邮箱已存在返回 `409`、登录与重置邮箱不存在返回 `404`；`POST /auth/register` 改为邮箱验证码注册，入参 `{ email, code, password, username? }`；`POST /auth/email/verify` 恢复邮箱验证码登录；`POST /auth/password/reset` 用验证码重置密码并撤销该账号既有会话；`POST /auth/login` 支持用户名或邮箱，查询忽略大小写（大小写完全匹配的账号优先，避免历史同名账号互相顶替）。
- 注册与积分：密码统一 6–128 位；`login` 默认取归一化邮箱，自定义 `username` 需符合 3–64 位字母、数字、点、下划线或短横线；注册事务内并发加 `pg_advisory_xact_lock`，同时按 `lower(login)` 与 `lower(email)` 查重，建好个人计费团队并幂等赠送 `AUTH_REGISTER_WELCOME_CREDITS`（默认 50 积分，流水 `sourceType` 为 `register_welcome`），读取 `x-tapcanvas-ref-code` 绑定邀请关系，成功后直接下发 HttpOnly 登录 Cookie。
- 签到：未显式配置 `COMMERCE_PLATFORM_OWNER_ID` 时兜底使用内置管理员 `tapcanvas_admin`，签到与会员中心配置落到该账号名下；奖励额度由管理端「账户中心配置」的 `checkInRewardCredits` 决定（本机初始化为每日 20 积分）。
- 用户端：登录层为「登录 / 注册」双 Tab，切换时清空错误与成功提示；登录 Tab 可切换邮箱验证码登录与忘记密码，注册 Tab 为邮箱 + 验证码（60 秒倒计时）+ 密码 + 确认密码并提示赠送积分，注册成功自动登录；忘记密码为邮箱 → 验证码 → 新密码，成功后回填邮箱回到登录；`wechatOfficial` 为 `true` 时才出现微信扫码入口；技能页未登录点击收藏、使用或创建时直接弹登录层。

本期不做：
- HTML 富文本邮件与邮件模板品牌化（当期未做，已由 CESH-39 补齐，见下文）。
- 登录与发码的网关级限流、图形验证码（向公网开放前在网关配置）。
- 微信扫码登录的公众号回调联调：入口只按 `wechatOfficial` 能力位显隐，本机未配置。
- 移动端顶栏的「注册」按钮（移动端经「登录」进入登录层后切到注册 Tab）。

验收标准：
- [x] hono-api 单测覆盖验证码发送 / 冷却 / 核销 / 过期 / 错误次数、邮箱注册与自动登录与 50 积分幂等入账与邀请码绑定、忘记密码重置、大小写不敏感登录、签到兜底配置与 20 积分领取、`GET /auth/providers`，构建通过。
- [x] web 单测覆盖登录 / 注册 / 找回密码表单、双 Tab 切换、右上角按钮与签到交互，`tsc --noEmit` 0 错误，生产构建通过。
- [x] 本机 `dev` 合入并重启后：未登录首页右上角并排「登录」「注册」且左下角无「登录 / 注册」；注册 → 自动登录 → 余额 50 积分；签到 +20 积分；忘记密码重置后登录；`admin` / `123456` 可登录用户端与管理端。
- [ ] 用真实 SMTP / 阿里云 DirectMail / Resend 凭证复验发信（本机无凭证，验收走开发回显）。

验收说明：
- 全量单测与基线一致：hono-api 6377 条、web 2110 条，失败的仍是基线里原有的 12 条与 2 条，无新增失败。
- 本机验收用无头 Chromium 走真实服务：接口层 17 项、浏览器层 21 项全部通过（首轮另含一轮真实对话，共 39 项也全部通过）；新号带积分后可正常发出对话并进入对话态，右上角账户菜单与「转入画布」不重叠。
- 本机数据库只做了三处改动：`admin` 密码重置为 `123456`、补一行内置管理员的账户中心配置（每日签到 20 积分）、启动时自动为 `email_login_codes` 加 `purpose` 与 `attempts` 两列；改动前已用 `pg_dump` 备份到 `data/backups/`。
- 历史测试账号（`cesh14`–`cesh21`）与本次验收产生的临时账号均经管理端删除接口软删除，用户列表只剩 `admin`，数据行保留可恢复。

#### 验证码邮件品牌模板（CESH-39）

功能清单：
- 新增纯模板模块 `modules/auth/email-templates.ts`，`renderAuthCodeEmail` 按用途（`register` / `login` / `reset_password`）返回 `subject`、`text`、`html`：主题只写品牌与用途（如 `Somnia Studio · 注册验证码`），收件箱预览显示验证码与有效期；注册邮件按配置显示赠送积分，`AUTH_REGISTER_WELCOME_CREDITS` 为 0 时不显示。
- HTML 用曜石紫黑 × 暖金的 Table 布局加内联样式，不依赖图片与外链资源，动态文本全部转义；纯文本版本包含同样的验证码、有效期与安全提示。
- `sendAuthEmail` 增加可选的 `html`：Resend 同时传 `html` 与 `text`，SMTP 发 `multipart/alternative`，阿里云 DirectMail 传 `HtmlBody` 与 `TextBody`；未传 `html` 时仍把纯文本转义后按换行转成 `<br />`。
- 认证邮件的阿里云发件人别名只沿用显式配置的 `ALIYUN_EMAIL_FROM_ALIAS`（去首尾空白），未配置时为 Somnia Studio。

本期不做：
- 验证码以外的邮件（管理端的邮件正文沿用各自的发信实现）；单测不向外发信，渲染效果以无头浏览器截图为准。

验收标准：
- [x] `email-templates`、`email-channel`、`auth.email-code`、`smtp-email` 四个单测文件覆盖三类用途的主题 / 纯文本 / HTML、赠送积分显隐、HTML 转义与三条通道的 HTML 透传，`tsc --noEmit` 不新增错误。
- [x] 与阶段二的品牌收口一起合入本地 `dev` 后复跑通过（CESH-40）。

验收说明：
- 交付在任务分支 `agent/gpt/cesh-39`（`cfa4117`），只改了 `modules/auth/` 下的邮件相关文件；2026-12-25 由 CESH-40 cherry-pick 到本地 `dev`（`f507b6c`），冲突的解决见下文「废弃业务模块与死接口摘除、品牌收口（CESH-31）」的合入记录。

#### 登录后账户入口统一收归右上角（CESH-26）

功能清单：
- 左侧栏左下角移除已登录态的账户行（头像、昵称、积分与下拉菜单），登录前后的底部停靠区一致，只有「领积分（签到·邀请）」与「更新日志」；账户菜单的 `sidebar` 变体及其样式、单测一并清理。
- 「领积分」：未登录呼起登录层；已登录关闭移动端抽屉，并请求右上角账户菜单打开它持有的个人中心「赚取积分」页（每日签到与邀请好友），签到后的积分与右上角菜单保持同步。
- 账户中心、签到、切换账号、退出登录统一由门户右上角的账户菜单提供（移动端为顶栏账户菜单）：菜单内「账户中心」「赚取积分」「退出登录」，「签到有礼」按钮一键签到，账户中心的「切换账号」页经「添加账号」唤起登录层换成另一个账号。

本期不做：
- 左侧栏「领积分」的一键签到：一键签到保留在右上角账户菜单的「签到有礼」按钮与「赚取积分」页。

验收标准：
- [x] web 单测覆盖侧栏底部入口在登录前后的行为、账户菜单响应外部打开请求与右上角「签到有礼」一键签到，`tsc --noEmit` 0 错误，生产构建通过。
- [x] 桌面端 `/home`、`/canvas`、`/assets`、`/neo-tv`、`/prompts`、`/skills` 与移动端抽屉在已登录状态下均可经账户菜单进入个人中心、签到、切换账号与退出登录。
- [x] 本机 `dev` 合入并重启 `tapcanvas-web` 后，已登录首页截图确认左下角无账户行、右上角账户菜单正常。

验收说明：
- 无头 Chromium 走重启后的本机 5175 真实服务，61 项核对全部通过。桌面端六个门户页的右上角头像均无遮挡可点，账户菜单可进个人中心、经「切换账号 → 添加账号」唤起登录层换成另一个账号、退出后回到右上角「登录 / 注册」；「签到有礼」一键签到后菜单与「赚取积分」页同步为 70 积分；左下角只剩「领积分」「更新日志」，「领积分」打开「赚取积分」页且只开一个弹窗。
- 移动端（390×844）顶栏账户菜单同样可进个人中心、签到与退出登录；抽屉里点「领积分」先收起抽屉再打开个人中心，也只开一个弹窗。
- 本次只跑相关单测（9 个文件 36 条），未跑全量。测试号经管理端删除接口软删除，用户列表只剩 `admin`；未 `git push`，未改动 `muse2api/`。

#### 曜石暖金视觉与鼠标星尘（CESH-27）

- 创作工作台空态与对话态、我的画布、我的资产库、作品广场、提示词库、技能库、账户中心和无限画布共用曜石紫黑、深紫玻璃和暖金操作配色。次级交互及连线使用靛紫和淡薰衣草。
- 门户十字星芒与微点错位叠加，指针附近呈现暖金内晕、靛紫外晕及卡片描边。画布双层星纹随视口平移和缩放，交互期间光晕淡出，媒体连线沿源节点到目标节点展示流光。
- 登录、注册及找回密码共用 Muse 节点舞台和曜石表单。管理端配置的视频继续在舞台中播放。系统开启减少动态效果时保留静态星纹、舞台与描边，并关闭自动播放、星尘跟随和流光。
- 保留导航入口、页面布局、官方品牌、邮箱验证码、积分、会话持久化及转入画布流程。

#### 首页轻量对话、SDK 名称清理与资产兜底（CESH-28）

功能清单：
- 首页纯对话轻量直连（hono-api `modules/task/home-direct-chat.ts`）：公开对话接口收到「首页会话键 + 无画布 / 无编排合同 + 号池文本模型」的请求时跳过 Agent Harness，带精简的 Somnia 小 T 中文系统提示、最近 16 条且不超过 12,000 字的会话历史和本轮参考图，直接请求 Muse 号池 `/v1/chat/completions`。结果沿用 agents 对话的 `TaskResult` 契约，落库、计费、重命名、删除、流式事件与刷新恢复都走原有链路。
- 开关 `TAP_HOME_CHAT_DIRECT`（默认开启）：设为 `false` 时首页对话回到完整 Agent Harness。
- 画布 `/studio` 的「导演小 T」、带画布标识或任何编排合同（生成合同、技能、强制角色、执行工具策略、自定义系统提示等）的请求仍走完整 Agent Harness。
- 上游失败统一为「小 T …」文案（`home_chat_upstream_*`），号池节点与上游原文只进 `details` 和服务端日志。
- 对话链路不再外露底层 SDK 名称：Bridge 固定注入的身份是 `You are 小 T, the creative AI assistant of Somnia Studio.`，SDK 自带的身份开场白由 `harness/tapcanvas.patch.yml` 的 `includeHarnessIdentity: false` 关闭；持久状态摘要与结构化报错前缀统一为「小 T」/「Somnia 创作引擎」，`deepseek_harness_*` 只保留为内部 reason code。
- 本机 `AGENTS_API_BASE_URL` / `AGENTS_API_KEY` 改指 Muse 号池（旧 `new-api` 网关 `4455` 已随 CESH-13 删除）。
- 资产库与首页媒体卡：图片加载失败时按「缩略图 → 原图 → 占位图」回退；资产库视频封面失效时不设 `poster`，改由视频渲染首帧。
- `/canvas`：公开模板加载完成、条数为 0 且无错误时不渲染模板区。

本期不做：
- `muse2api/` 的任何改动。号池把「Muse 已解除关联」误报成「找不到聊天输入框」属于上游服务的状态识别缺口，只在本节验收说明里记录。
- 首页轻量通道的 Skills、记忆与工具能力：这些对话放到画布内的小 T。
- `tapcanvas/apps/agents-cli/IDENTITY.md` 的产品名（仍为 TapCanvas，随品牌统一切换处理）。

验收标准：
- [x] agents-cli 构建通过，`sdk` profile 握手通过；新增单测覆盖发往模型的身份提示与用户可见摘要前缀。
- [x] hono-api 与 web 类型检查不低于基线，全量单测失败项与基线一致；hono-api 新增 12 条单测覆盖轻量通道的判定、请求体、结果契约与失败映射，web 新增 7 条单测覆盖占位回退与空模板区收起。
- [x] 本机 `GET /assets/local/gen/thumbnails/tapcanvas_admin/20261222/798926b6-6189-4de7-8595-1868b366c53d.jpg` 返回 HTTP 200。
- [x] 任务分支临时实例 + 号池替身：接口层 27 项、Bridge 级 7 项、浏览器层 10 项、开关回落 4 项全部通过。
- [x] 真实号池（账号未恢复）下首页对话返回 `502 home_chat_upstream_failed`，文案为「小 T 当前回合失败：创作引擎暂时无法回复，请稍后重试」。
- [ ] 负责人恢复号池账号后，`POST /v1/chat/completions`（`muse-spark`）真实出字。

验收说明：
- `muse2api` 对话失败的根因是账号被上游解除关联，不是本机服务、选择器、超时或代理问题。号池里唯一的账号 `e4cc5224e572`（未登记邮箱，标签即 ID）在 muse.ai 页面上显示「Muse已解除关联：为保护你的信息，我们已解除关联Muse。请提交反馈工单来重新关联。」；`/api/session` 仍返回 `assigned`（Cookie 有效），但 `vm_state=DISABLED`、`cvm_eligibility=NOT_ELIGIBLE`。最后一次成功的生成任务是 2026-12-23 09:39 的视频，之后号池日志里再没有对话或生成的成功记录；2026-12-24 09:04 起状态文件里出现这条文案。
- 号池之所以报「找不到聊天输入框」，是因为页面服务端渲染阶段带输入框，客户端接管后输入框被上述提示替换；号池的就绪判断恰好落在两者之间，随后按「找不到输入框」报错，并把账号继续标记为可用。
- 恢复步骤：用该账号登录 `https://muse.ai`，点「提交工单」申请重新关联（或导入新的可用账号），再到号池管理台对该账号点「测试」，最后直连 `POST http://127.0.0.1:18610/v1/chat/completions` 确认返回正文。
- 请求体对比：首页首轮 639 字节（系统提示 198 字 + 当前消息），第二轮带历史 827 字节；关闭 `TAP_HOME_CHAT_DIRECT` 后同一句「你好」经 Agent Harness 发出 163,041 字节、29 个工具定义。
- 计费观察（未改动）：成功回合按模型单价扣 1 积分；失败回合也被扣 1 积分，因为公开对话路由在成功与失败路径都调用 `settleChatBilling`，`releaseChatBilling` 只用于续跑链路。已列入 `roadmap.md` 待负责人决定，后由 CESH-33 改为失败回合全额解冻。
- 验收产生的测试号已全部经管理端接口软删除，临时实例与 worktree 内的 `.env` 副本已清理；未合并 `dev`、未重启 5175、未 `git push`、未改动 `muse2api/`。

> 旧 CDP 路线时期的 muse2api 独立登录页与 v1.6.20 同步记录（CESH-37）已归档至 `docs/history/muse2api-cdp-spec.md`。

#### 登录报错、短页页脚与失败回合计费（CESH-33）

三处用户可感知的问题，由 CESH-33 在独立分支修复，随 CESH-38 与阶段一清理（CESH-30）一起合入本地 `dev`。

功能清单：
- 登录报错：`POST /auth/login` 的账号或密码未填返回 `400 请输入账号和密码`（`code: login_credentials_required`）；其余校验不过（长度、格式）与账号不存在、密码不匹配同为 `401 账号或密码错误`，不带校验明细。用户端把没有业务错误码的 400 / 401 一律显示为「账号或密码错误」，登录按钮只在提交中禁用。
- 页脚：`.tc-portal-scroll-area` 与 `.prompt-library-page` 改为纵向 flex，内容不足一屏时 `.neo-portal-footer` 沉底，背景透明加细顶边框；内容超过一屏时照常随内容滚动。`.canvas-hub-main` 与 `.prompt-library-page__content` 不再保留整屏 `min-height`。
- 计费：`handlePublicAgentsChatRoute` 只在回合产出有效回复（`isBillableChatTurn`：判定不是 failed，逻辑任务不是 failed / cancelled）时 `settleChatBilling`；上游失败、超时、异常、未启动即被拒绝，以及以失败判定结束的续跑窗口都改为 `releaseChatBilling`。

本期不做（CESH-33 当时保留，已由 CESH-75 定案调整）：
- 用户主动中断（`chat_turn_user_interrupt`）的回合按原模型单价结算；负责人后续拍板方案 1：未产出首 token / 有效结果全额退回，已产出首 token / 有效文本或结果正常结算（见下文 CESH-75）。

验收标准：
- [x] hono-api 路由级计费单测覆盖成功结算、上游 502 / 超时解冻、失败判定解冻、执行器不可用解冻与在飞拒绝解冻；web 单测覆盖登录报错文案、空账号提示与带错误码时保留服务端说明。
- [x] 类型检查与构建通过；CESH-38 在合入后的本地 `dev` 复跑上述单测（hono-api 13 条、web 11 条）与 web `tsc --noEmit`、生产构建，全部通过。
- [x] 本机 `dev` 合入并重启后实测（CESH-38）：`POST /auth/login` 传 5 位短密码返回 `401 账号或密码错误`，登录层显示同样文案；未登录的 `/canvas`、`/assets`（1280×800）页脚底边与视口底边重合。
- [x] 负责人确认（CESH-75）：用户主动中断的回合按方案 1 结算——未产出首 token / 有效结果全额退回预扣积分，已产出首 token / 有效文本或结果正常结算。

### 独立管理端
- `admin-web`（Vue 3 + TS + Element Plus）：从用户端剥离后台功能，对接号池与全量后台接口。

### 上游遗留模块去留定案（CESH-24 审计 8.2 节，2026-12-24 定案）

清理任务（CESH-30、CESH-31 及之后）以这张表为准（审计全文由 CESH-24 交付，未入库）。

| # | 模块 / 方向 | 决定 | 执行边界 |
| --- | --- | --- | --- |
| 1 | Codex 宿主机控制面 | A · 下线删除 | 阶段二整体删除 `modules/codex/`（19 文件 22 路由）、用户端约 2,900 行及 `/preview/:id`、`scripts/codex-remote-builder.ts`、`.codex-redis-proxy.cfg`、`@vercel/sandbox` |
| 2 | 上游模型架构 | A · 仅保留号池 | 阶段二下线旧多供应商 `/models/*` 17 条路由与特定厂商请求分支（Kling / 云雾 / 语音等），收口到 `muse2api` 号池模型与积分定价 |
| 3 | 商业化路线 | B · 完整商业支付方向（当前先不做） | 本期不做支付开发；保留商品 / 订单 / 积分账本的演进位置，不误删基础积分 / 签到 / 会员骨架 |
| 4 | 小说改编工作台 | A · 保留核心，仅删死接口 | 保留书籍上传 / 解析 / 分镜 / 角色卡核心（衔接桌面端方案 B）；阶段二仅删 22 条死接口 |
| 5 | 社区评论与付费技能市场 | 待定（暂不动） | 严禁删除或大改，保持现状等待后续定夺 |
| 6 | `muse2api` 更新策略 | 先保持现状 | 严禁改动或提交 `muse2api/` 目录及其未提交升级文件 |
| 7 | 部署形态（Docker） | B · 双路线并存 | 同时支持宿主机 `start.sh` / `.multica/environments.toml` 与根级 Docker 统一栈：CESH-30 清理了上游冗余 Compose / Dockerfile / `docker/` / `deploy.*`，CESH-94 按现行架构恢复根级 compose 所需的 6 个构建输入（`hono-api/Dockerfile`、`Dockerfile.agents-bridge`、`docker/agents-bridge-lb.haproxy.cfg`、`scripts/prepare-container-start.mjs`、`web/Dockerfile` + `nginx.conf`）并下线 `media-worker` 与上游单服务 `muse2api/docker-compose.yml`；`muse2api/Dockerfile` 自带的不动 |
| 8 | 多语言（i18n） | 保持现状先 | 严禁改动现有 i18n 基础设施 |
| 补充 | 6 个老项目残余模块 | 阶段二全部下线 | 飞书接入（9 路由）、即梦绑定（含 S-09 安全风险）、电商详情页样例（7 路由）、实时语音识别 ASR、恒 501 知识库管理、提示词爬虫采集 |

### 无风险瘦身、死路由与 Docker / 上游老文档清理（CESH-30）

清理路线的阶段一：只做删除，不改运行行为。基线是本地 `dev` = `4827d5e`，动手前打了只读备份标签 `backup/pre-phase1-cleanup-4827d5e`。依据是 CESH-24 报告的第 3、4 章与 7.1 节；每一项都先在最新 `dev` 上重跑了静态引用核对再动手。全部改动在独立分支 `agent/glm/cesh-30` 上，代码部分共 371 个文件、删除约 4.77 万行（不含本节文档），交付时未合入 `dev`、未重启本机服务，全程未 `git push`、未触碰 `muse2api/`；合入情况见本节验收说明。

功能清单（每个子项独立提交，可单独 `git revert`）：
- 后端孤立文件：删除 89 个从任何入口都到不了的源码文件（17,798 行）和 79 个只测它们的测试文件；5 个只被测试使用的辅助文件归位到 `src/test-utils/`。另有 8 个在用测试只摘掉依赖已删文件的部分。
- 后端死路由与安全面：删除号池网关兼容别名 `/api/admin/muse-pool/*`（17 条）、无鉴权示例路由 `/api/tasks*`（4 条，并用独立迁移删除 `tasks` 表）、无鉴权驱动 Agent 桥的 `POST /public/consult`（S-04）、`POST /auth/guest` 与 `POST /tasks/gemini/result`。
- 后端冗余配套与依赖：删除上游生产入口 `web-prod.Caddyfile`、`Dockerfile.deploy-overlay`、调试脚本 `_extract_lastframe.cjs` 和两份无人引用的旧版发布 SQL；卸载 6 个无引用依赖。
- 用户端孤立文件与样式：删除 19 个孤立文件、5 个配套测试与 4 个无引用样式；2 个测试辅助文件归位 `_test/`。以 URL 装载的两个 Worker 不受影响。
- 用户端无引用导出与依赖：`src/api/server.ts` 删除 122 个无人调用的导出及其专属类型 / schema（207 条声明）；其它文件删除 141 个无引用导出，45 个文件只留仍在用的部分、3 个文件因此整体删除；卸载 12 个无引用依赖与 3 个失效脚本。
- 管理端：删除两个没有页面使用的 API 封装 `bindProductEntitlement`、`listMuseAccounts`。
- 上游老文档、部署脚本、CI 与 Docker：删除 33 个文档 / 脚本文件与 25 个 Docker 资产（`muse2api/` 的除外），`package.json` 去掉对应失效脚本。其中根级 `docker-compose.yml` 仍在引用的 6 个构建输入属误删，已由 CESH-94 按现行架构恢复（见定案 7）。
- 配置模板：`.env.example` 的上游域名、`dev-secret`、`123456` 换成占位值。

本期不做（按定案保留或核实后在用）：
- `packages/schemas/generation-contract`：审计判定「没有任何引用」有误，hono-api 的 `shared-schema-loader.ts` 在运行时按路径加载它，API 启动即依赖，已原样保留。
- `video-orchestrator.source-units.ts`：运行时不可达，但在用测试用它构造夹具，删除需要重写测试，留给阶段二。
- `sql/releases` 现行的两份发布 SQL（一键成片 v1、video_production v135）：被在用测试逐字比对，保留。
- 用户端按定案保留的 41 个无调用导出：商业化相关 27 个（#3）、社区与技能市场 9 个、提示词库评论 3 个（#5）、i18n 的 `getCurrentLanguage` / `useI18n`（#8）。
- 只被测试引用的 155 个导出（测试夹具与复位钩子），以及没有 import 方但同名出现在其它文件里的 185 个导出。
- `workbox-window`：源码不直接 import，但 vite-plugin-pwa 的 `virtual:pwa-register/react` 依赖它，实测卸载后生产构建失败，保留。
- 代码里未配置时的回退值 `JWT_SECRET=dev-secret`、`TAPCANVAS_ADMIN_PASSWORD=123456`（S-02、S-03）：本次只改了 `.env.example`。
- 上游内部 README、文档索引与 AGENTS 规范的改写、品牌切换、特定厂商技能包：阶段二。
- 20 份第三方 LICENSE / NOTICE 文件。

验收标准：
- [x] hono-api：`prisma generate` + `tsc --noEmit`（存量类型错误 152 → 147，无新增）+ `pnpm build` 通过。
- [x] web：`tsc --noEmit` 0 错误，`vite build --mode production` 通过。
- [x] admin-web：`vue-tsc --noEmit` 0 错误，`vite build` 通过。
- [x] 全量单测失败数不超过基线：hono-api 失败 12 → 8，web 失败 2 → 2，没有新增失败。
- [x] 密钥特征扫描 0 命中；路由 572 → 548；后端运行时不可达的源码文件 96 → 1，用户端孤立文件 23 → 0。
- [x] 合入本地 `dev`、执行 `tasks` 表迁移并重启本机服务（CESH-38）。

验收说明：
- 全量单测与基线逐用例比对：hono-api 6389 → 5754 条，web 2118 → 2103 条；消失的用例全部位于被删除或裁剪的测试文件，保留下来的文件没有新增失败。hono-api 失败数 12 → 8，少掉的 4 条在两个只在 Docker 部署下成立、并读取已删 compose 文件的测试里，已随 Docker 资产一起删除或裁剪。
- 路由按同一脚本在基线与清理后各算一次：572 → 548，减少的 24 条正好是别名 17、示例 4、`gemini/result` 1、游客登录 1、业务问答 1。
- 过程中的一次误删由全量单测拦下：`generation-contract` 包删除后 105 个测试文件在加载阶段失败，已单独提交恢复（`bf4444f`）。运行时按拼接路径 `require` 的模块不进静态引用图，后续删文件前要先查非字面量 `require` / `import()`。
- 与并行的 CESH-33 有两个同文件改动：`hono-api/src/modules/auth/auth.routes.ts`（本任务删 `/guest`，对方改登录报错）与 `web/src/api/server.ts`（本任务删无调用导出，对方改 `loginWithCredentials`），改动区域不重叠。把 CESH-33 截至 `fa40c59` 的改动叠加到本分支做了验证：补丁无冲突，其涉及的后端 22 个、前端 10 个测试文件共 275 条用例通过（只做了这一步联合验证，未跑合并后的全量）。
- 冒烟：进程内 `createTapCanvasApp()` 确认已删路由不再响应、`/docs.md` 与 `/openapi.json` 不再包含示例路由。未启动临时实例做浏览器层验收。
- 合入（CESH-38）：21 笔提交与 CESH-33 的 3 笔按序 cherry-pick 到本地 `dev`（`6da4923` → `25e4ba7`），逐笔核对作者、提交信息与补丁都和原提交等价。与 CESH-37 的文档提交在 `README.md`、`spec.md` 的同一位置各新增一段，两段都保留。备份标签 `backup/pre-phase1-and-c33-merge-6da4923`。
- 合入后在主检出执行 `pnpm install --frozen-lockfile`、`prisma generate` 与 `pnpm --filter @tapcanvas/api db:pg:migrate`：`tasks` 表（迁移前 0 行，无外键、视图与触发器依赖）已删除；同一批还登记了 CESH-23 留下未记录的 `20261224100000_email_login_codes_purpose`（列早已由 `schema.sql` 补上，这次是空操作）。hono-api 构建门禁仍是存量 147 条类型错误、0 条未声明标识符，web `tsc --noEmit` 与生产构建、admin-web `vue-tsc --noEmit` 均通过。
- 重启（CESH-38）：`tapcanvas-api`、`inprocess-worker`、`tapcanvas-web` 按合入后的构建重启，其余服务未动。已下线路由里 `GET /api/tasks`、`POST /auth/guest` 与号池别名匿名访问返回 404；`POST /public/consult`、`POST /tasks/gemini/result` 匿名访问返回 401——路由已删，请求先落到 `/public`、`/tasks` 路由器的鉴权中间件，凭据有效时才会到 404（依据源码与在线 `/openapi.json`，未用真实凭据实测）。

### 废弃业务模块与死接口摘除、品牌收口（CESH-31）

清理路线的阶段二：按上方「上游遗留模块去留定案」摘除废弃模块。基线是本地 `dev` = `400abb2`（阶段一与 CESH-33 已合入），动手前打了备份标签 `backup/pre-phase2-cleanup-400abb2`。每一项都先在最新 `dev` 上重跑了引用核对再动手。全部改动在独立分支 `agent/glm/cesh-31` 上，交付时未合入 `dev`、未重启本机服务，全程未 `git push`、未触碰 `muse2api/`；数据表本期一张不删，先下线代码、观察一版后再发删表迁移。

功能清单（每个模块独立提交，可单独 `git revert`；提交 SHA 见 `roadmap.md`）：
- Codex 宿主机控制面（定案 1.A）：删除 `modules/codex/`（22 条路由）、`scripts/codex-remote-builder.ts`、`.codex-redis-proxy.cfg` 与 `@vercel/sandbox`；用户端删除 Codex 任务节点、对话派发与 `/preview/:id`，协议包 `codex-task-protocol` 一并删除。画布「派发前先保存」的屏障仍在用，改名为中性命名并移到 `canvas/persistence/canvasDispatchSaveBarrier.ts`。
- 旧多供应商模型管理与厂商直连分支（定案 2.A）：删除 `/models/*` 17 条路由与 `/model-catalog/*` 13 条管理路由（目录的读取能力保留）；删除 `task.vendor-config-utils.ts`、Kling / 云雾 / GPT Image 去噪分支、MiniMax 语音与音乐分支、`POST /public/video/understand`，以及 Public API 里失效的多供应商候选路由链（约 900 行）。
- 6 个老项目残余模块：飞书接入（9 条路由与画布里的飞书面板）、即梦绑定（8 条路由与项目面板入口，安全项 S-09 消除）、实时语音识别（`/ws/asr/realtime` 与两处麦克风按钮）、恒返回 501 的知识库管理（4 条路由与管理端页签）、提示词爬虫采集（5 条管理路由、Agent 工具 `tapcanvas_prompt_library_sync` 与管理端页签；提示词库本身保留）、电商详情页样例（7 条路由与技能包 `ecom-details-image`）。
- 小说书籍链路 22 条死接口（定案 4.A）：`/assets/books/*` 12 条、`/chapters/:id/shots/*` 3 条、`/materials/*` 7 条及其专属函数；上传、解析、分镜计划、角色卡核心保留。
- 第三方上游出口：删除第三方图床 `pixelvault.client.ts`（语音与图片参考只走对象存储）、外部角色库两条代理路由，以及同样直连该站点的 `POST /assets/character-library/import` 与导入脚本。
- 小 T 头像与技能案例封面本地化（安全项 S-15）：5 张头像、49 张封面下载进 `apps/web/public/`，不再向 `file.beqlee.icu` 发请求。
- 品牌收口：接口文档与 OpenAPI 标题、邮件发件人别名缺省值、初始管理员显示名、Agent 系统提示词、MCP 工具说明、授权确认页、系统问候语，以及用户端可见的「TapCanvas」文案统一为 Somnia Studio（织梦工坊）。

本期不做（按定案保留，或需要负责人再定）：
- 豆包语音合成（`audio-speech.ts`、`seed-audio-voices.ts`）及其依赖方（配音卡、视频工作流的选声、素材自愈）：定案要求下线「语音等厂商分支」，但整条配音链路依赖它，下线前要先定替代方案。本次只删了 MiniMax 语音与音乐。
- `seedance-*` 16 个技能包与 `gpt-image-2-gen`：被 `tapcanvas-video-prompt-writer`、`tapcanvas-style-pack` 等自有技能引用，号池视频 / 生图模型的底层来源无法从代码确认，是否删除待负责人定。只删了与本项目无关的个人写作技能包 `khazix-writer`。
- 技能案例的 38 段演示视频（约 600 MB）不适合入库，仍指向远程文件服务器，只在点开案例播放时请求。
- 已下线模块独占的数据表与 Prisma model（见验收说明），以及运行时自建的 `dreamina_*` 表。
- 用户端仍写死的历史模型键（`gpt-image-2`、`minimax-h3` 等：默认生成偏好、图片编辑动作、邀请海报），替换成号池模型需要逐项实测。
- 目录名、包名、环境变量前缀、请求头 `X-TapCanvas-Source`、MCP `serverInfo.name` 与工具名等内部契约，面向模型的英文工具描述和代码注释里的 TapCanvas。
- 社区评论、作品广场、付费技能市场、商业化骨架、i18n 基础设施与 20 份第三方 LICENSE / NOTICE 文件，均未改动。

验收标准：
- [x] hono-api：`prisma generate` + `tsc --noEmit` 无新增错误 + `pnpm build` 门禁放行。
- [x] web：`tsc --noEmit` 0 错误，`vite build --mode production` 通过。
- [x] admin-web：`vue-tsc --noEmit` 0 错误，`vite build` 通过。
- [x] 全量单测失败数不超过基线，消失的用例全部落在被删或被裁剪的测试文件里。
- [x] 路由 554 → 442；没有产生新的孤立文件；安全项 S-06、S-09 消除，S-15 的静态图本地化。
- [x] 端到端回归：注册、登录、积分、对话、生图、画布、资产库与管理端各页通过，无 404 断链。

验收说明：
- 类型检查：hono-api `tsc` 存量错误 149 → 130（CESH-30 一节里的 147 是合入门禁的口径），web 与 admin-web 均为 0；hono-api 构建门禁放行（存量 130 条、未声明标识符 0 条），web 生产构建与 admin-web 构建通过。
- 全量单测与基线逐用例比对：hono-api 5753 → 5626 条，失败 8 → 8；web 2109 → 2092 条，失败 2 → 2。消失的用例全部在被删或被裁剪的测试文件里（后端 20 个文件整体删除、5 个文件各裁掉 1–5 条；用户端 5 个 Codex 相关测试文件删除或改名，其中 1 个随画布保存屏障改名）。agents-cli 65 条，失败仍是固有的 1 条。
- 规模：16 笔提交、303 个文本文件（另有 54 张本地化的静态图），新增 647 行、删除 34,057 行。代码行数（不含测试与 `muse2api/`）611,718 → 584,953，其中 hono-api −21,986、用户端 −3,991、协议包 −454、管理端 −318。已注册路由（进程内口径）554 → 442，减少的 112 条是 Codex 22、`/models/*` 17、`/model-catalog/*` 13、小说死接口 22、飞书 9、即梦 8、电商详情页样例 7、提示词爬虫 5、知识库管理 4、外部角色库 3、视频理解与音乐生成各 1。
- 孤立文件：按 import 可达性复查，后端运行时不可达的源码文件仍只有阶段一遗留的 `video-orchestrator.source-units.ts`，用户端 0 个。删掉模块后新产生的两个孤立文件已随手清理。
- 数据表：已下线模块独占、本期保留的 Prisma model 共 14 个——`model_providers`、`model_tokens`、`model_endpoints`、`model_profiles`、`model_catalog_vendors`、`model_catalog_vendor_api_keys`、`model_catalog_mappings`、`detail_page_samples`、`detail_page_feedback_logs`、`detail_page_retrieval_logs`、`detail_page_evolution_runs`、`user_lark_apps`、`prompt_library_crawl_runs`、`prompt_library_crawl_targets`；卸载的依赖只有 `@vercel/sandbox`。
- 端到端在任务分支的临时全栈上跑（hono-api 8797、用户端 5185、管理端 5186，独立的临时 Redis，号池用替身），共用本机业务库，测试号与测试画布已删除、管理员会话已登出：36 项全部通过。覆盖邮箱验证码注册并自动登录、账号密码登录、初始 50 积分；首页对话（50 → 49）与生图（49 → 48，生成图从 `/assets/local/` 读回并出现在资产库）；门户 7 个页面、未登录的注册页、已删的 `/preview/<id>` 回落首页；「我的画布」新建画布并进入画布工作区；管理端 9 个页面及两个页面的页签；带登录态探测 33 条已下线路由全部 404、`/ws/asr/realtime` 无法建立，书籍 / 素材 / 号池模型 / 提示词库 / 商品 / 本地角色库接口仍为 200；头像与案例封面从站内读取，页面上没有指向上游文件服务器的图片。临时实例连的是本机业务库：测试画布与测试号已删除，管理员登录后即登出（活跃会话仍是 9 个），临时 Redis、号池替身、异步生图 worker 与两个前端都已停掉，`.env` 副本已删除。号池用替身意味着对话与生图验证的是 hono-api → 号池这一段链路与计费，不代表号池真实出字出图；生视频、画布内对话（依赖 Agents Bridge）未在这次端到端里跑，由对应单测覆盖。
- 逐提交可构建：飞书、即梦、知识库管理、电商详情页及飞书的测试收尾这 5 笔提交逐一导出代码树补做了三端类型检查，结果都与当时的基线一致；其余提交在提交前都在工作树里跑过类型检查。
- 过程中发现并修复的四个问题：
  - 品牌提交直接改了系统内置「简短问候固定回复」的问候语，而这个工作流的版本行在库里不可改写：任务分支的临时实例一启动就抛 `version is immutable` 退出。已按机制发布新版本（`4c30a4c`）。本机业务库里因此多了一行新版本（`…0107`），问候语已是 Somnia Studio；主实例的旧代码若在合入前重启会把流程同步回旧文案；本机在合入后直接以新代码启动，流程未变（见下方合入记录）。
  - 删掉 22 条死接口与厂商分支后各留下一个不再被引用的文件（`material-migration-analyzer.ts`、`task.http-utils.ts`），可达性复查时发现，已清理（`0c58ecb`）。
  - 删掉提示词同步工具后，工具执行处理器 81 个返回点的联合类型推断触发 TS2589，补了显式返回类型 `Promise<Response>`。
  - `VeoImageModal` 名字带 Veo，审计把它列成厂商专属界面；核实后它是所有支持首尾帧 / 首帧的模型共用的选择弹窗，保留。
- 合入（CESH-40，2026-12-25）：17 笔提交按序 cherry-pick 到本地 `dev`（`beba829` → `0e5a1f8`），`git range-diff` 逐笔与原提交等价；本节与路线图括号里的仍是任务分支的 SHA，`git revert` 直接用它们即可。随后合入 CESH-39 的 `cfa4117`（落为 `f507b6c`），与品牌收口 `446dec0` 在两处冲突，都取 CESH-39 一侧：
  - `email-channel.ts` 的阿里云 `fromAlias`：CESH-39 重写了这一行并已带 Somnia Studio 文案。其注释里「全局配置已填充旧品牌默认值」在本节把 `config.ts` 的缺省值改成 Somnia Studio 后不再成立，改为「品牌默认值」。
  - `email-channel.test.ts` 的阿里云断言：另一侧引用了 CESH-39 已不再 mock 的 `sendAliyunEmail`。
  - 其余 6 个文件自动合并，与原提交逐字节一致。
- 合入后在主检出执行：`pnpm install --frozen-lockfile`（`@vercel/sandbox` 已从 `node_modules` 移除）、`pnpm --filter @tapcanvas/api build`（门禁仍是存量 130 条类型错误、未声明标识符 0 条）、`pnpm --filter agents build`、web 的 `tsc --noEmit` 与 `vite build --mode production`、admin-web 的 `vue-tsc --noEmit` 与 `vite build`，全部通过。邮件模板四个单测文件 47 条与注册单测 16 条通过；没有重跑全量单测，上文的 5626 / 2092 是任务分支上的数字。
- 重启（CESH-40）：任务开始时本机刚重启过（05:47），旧进程都已不在，整套服务由 `start.sh` 在干净环境里拉起（进程环境里没有 `MULTICA_*` / `NEW_API_*` 变量，`TMPDIR` 是用户级临时目录）：`agents-bridge` 先于 `tapcanvas-api` 启动，没有双起；`async-image-worker` 带旧环境变量的老进程已随重启消失。启动日志为 `built-in greeting workflow unchanged`，问候语没有被旧代码同步回去。匿名探测 57 条已下线路由：40 条 404，17 条因先经过 `/public`、`/assets`、`/chapters`、`/materials`、`/commerce` 的鉴权中间件返回 401。

回退命令：
```bash
# 合入 dev 之前：不合并该分支即可，dev 仍指向备份标签所在的提交
git rev-parse backup/pre-phase2-cleanup-400abb2

# 合入 dev 之后整体回退（其后没有别的提交时）
git -C <仓库目录> reset --keep backup/pre-phase2-cleanup-400abb2

# 只回退某个模块（按需选提交；回退后重启 tapcanvas-api、inprocess-worker、tapcanvas-web）
git revert <模块提交 SHA>
```
单独回退时注意三组成对提交：`b513759`（飞书）与 `41d5996`（其测试收尾）；`446dec0`（品牌）必须与 `4c30a4c`（内置问候工作流的新版本）同进同退，只保留前者 API 起不来；回退 `00fcd06` 或 `4445a6f` 之前先回退 `0c58ecb`（它删掉了这两个模块不再使用的两个文件）。

## 阶段 1 实施：对话 SSE、并行队列、视频进度与计费修复（CESH-44）

依据 CESH-43 规格（原规格文档未入库）第 2–6、8.2、8.3 节，在任务分支 `agent/deepseek/cesh-44-89f6540add41` 落地阶段 1（`S1-1 ~ S1-5`）与 `hono-api` 侧 `S2-6`。仅改动 `tapcanvas/` 与根目录文档；未改动 `muse2api/`，未 push，未重启本机服务。

- **S1-1 视频计费修复**：`runTaskViaMusePool` 视频引用写入恒写 `pid`，不再因对外任务号与号池任务号相同而跳过；finalizer 结算时从预留账本备注 `model:` 补回模型键（轮询结果本身不带模型名）；新增 `task.credit-finalizer.test.ts`，`task.muse-pool-relay.test.ts` 补视频 `pid` 用例。
- **S1-2 进度契约与秒级接单**：`TaskResultSchema` 增量增加 `progress`（`stage / progress / elapsedSeconds / queueElapsedSeconds / statusText`），`task.progress.ts` 增加 `buildTaskProgressSnapshot()`，`task.polling.ts` 三处返回点接入；`/public/tasks/result` 剔除 `raw.response.account` 与 `raw.response.api_prompt`；前端接单文案、满 3 秒计时、阶段文案与 1.5s / 3.5s 分档轮询，轮询预算按 6/10s、15s、20/30s 分档按墙钟计算。
- **S1-3 全局任务管理器**：新增 `homeGenerationStore.ts`（zustand 单例）与 `homeGenerationQueue.ts`（纯逻辑）；解除左侧栏 `busy` 锁定，跨对话并行，同对话 FIFO 排队（支持取消、编辑排队项）；拿到任务号先落 `pending` 占位再轮询，`public_chat_messages` 增量增加 `turn_status` / `turn_task_id` 两列；刷新后按 `pending` 占位续轮询；删除进行中会话后不再写终态重建；侧栏运行呼吸点与非当前会话完成轻提示。
- **S1-4 首页对话 SSE**：`useHomeComposer` 改走 `agentsChatStream`（`VITE_HOME_CHAT_STREAM=0` 回退阻塞式），`home-direct-chat.ts` 增量合并（累计 48 字或 50ms 冲刷），流途断线不重发、按 3.5s 拉会话对齐。
- **S1-5 首页视频时长目录化**：删除 `HOME_VIDEO_DURATIONS`，新增 `resolveHomeVideoDurations()` 从所选模型目录 + 定价过滤读取时长（目录不可用回落 `[6,10,15]`），首页下拉展示目录全部档位；服务端对号池视频按目录分辨率 + 时长推导规格键（`video:720p:{N}s`，未配置规格价时回落基础价）；生图分辨率标签改为「原图直出 · 约 250 万像素」（value 保持 `1K`，定价键不变）。
- **S2-6 生图异步接口（hono 侧）**：`TAP_IMAGE_ASYNC_RELAY` 开关（默认开，仅对带 `forceTaskId` 的异步生图 worker 生效）下提交 `/v1/images/tasks` 并记录 `vendor_task_refs.pid`，`fetchMuseImageTaskResult()` 轮询 `/v1/images/tasks/{id}` 透出图片进度；worker 并发默认 2 → 4（`ASYNC_IMAGE_WORKER_CONCURRENCY` 可调）；`task.polling` 支持图片任务轮询，`credit-finalizer` 不再跳过有 `pid` 的图片任务，号池重启 404 时按失败释放预留。

验证记录（任务分支 worktree）：
- 局部单测：hono-api `task.credit-finalizer` / `task.muse-pool-relay` / `task.progress` / `task.polling` / `home-direct-chat` / `memory.home-sessions`（含 routes）/ `async-image.processor` / `async-image.queue` / `muse-models.service` / `task.muse-3d` / `task.muse-enhance` 共 12 个文件 121 条全部通过；web `useHomeComposer` / `SidebarConversations` / `homeConversation` / `homeComposerModel` / `HomeThread` / `homeGenerationQueue` / `homeGenerationStore` / `PortalSidebar` 共 8 个文件 70 条全部通过。
- 类型检查与构建：web `tsc --noEmit` 0 错误；hono-api `tsc --noEmit` 存量 130 条、改动文件 0 新增错误；`pnpm --filter @tapcanvas/api build` 门禁放行（存量 130 条、未声明标识符 0 条）；web `vite build --mode production` 通过。

本期不做与遗留：
- 阶段 2 的 `muse2api` 补丁（S2-1 ~ S2-5）与双气泡根治（S2-3）不在本任务范围；S1-4 流式上线需与 S2-3 一同验收。
- 未重启本机服务、未在真实浏览器/号池上跑端到端；`S2-6` 与 `S1-1` 需重启 `tapcanvas-api`、`inprocess-worker`、`async-image-worker` 后生效。
- 未合入本地 `dev`，等待统合与验收。

### 工程约束
- worktree 并发开发；目录名、workspace 包名、环境变量前缀、协议字段与持久化键保持不变（CESH-13 例外：随网关移除，网关专属路由与环境变量一并更名）。
- 严禁提交 `.env`、密钥、Cookie、数据库；公开仓库只接收经安全复检的干净提交，不推送本地 `dev` 的开发历史。

> 旧 CDP 路线时期的阶段 2 实施记录（CESH-45）已归档至 `docs/history/muse2api-cdp-spec.md`。

## 合入验收：CESH-44 + CESH-45 合入、真实端到端与公开发布（CESH-47）

- **合入**：`agent/deepseek/cesh-44-89f6540add41` 9 笔（`aac9b8d` → `622f88e`）与 `agent/deepseek/cesh-45` 6 笔（`59c1a7d` → `29cabc4`）逐笔 cherry-pick 到本地 `dev`，跳过两端 `chore(agent): baseline` 脚手架提交与 `CESH-45` 临时 `attachments/CESH-43-spec.md` 增删提交；`git diff --name-only de73e70..HEAD` 共 53 个文件，仅含 `tapcanvas/`、`muse2api/`、`spec.md`、`roadmap.md`，无 `attachments/`；备份标签 `backup/pre-cesh47-merge-de73e70`。
- **构建与迁移**：`hono-api` 构建门禁放行（存量类型错误 130 个、ReferenceError 族 0 个），web `vite build --mode production` 通过；`public_chat_messages` 增量列 `turn_status` / `turn_task_id` 已生效并观察到 `pending` 占位落库（`taskId` 随会话消息返回）；本机全套 10 个服务冷启动就绪（PostgreSQL、Redis、`muse2api`、`agents-bridge`、`tapcanvas-api`、`workflow-runtime-worker`、`async-image-worker`、`inprocess-worker`、`tapcanvas-web`、`admin-web`），进程 `TMPDIR` 均为用户级临时目录。
- **端到端实测（真实浏览器 + 本机号池，管理员单会话）**：
  - 对话 SSE：两轮接单 209ms / 115ms，首字（DOM）3.08s / 3.80s，总耗时 6.86s / 6.75s；SSE `content` 帧 12 / 16 条，增量拼接与 DOM 文本逐字一致（补测 6 帧 38 字）；0 双气泡重复，`【对话气泡切换】duplicate=False`；两轮均命中保温页面。
  - 跨对话并行与同对话 FIFO：生图进行中新建会话并发送对话，侧栏保持 1 个运行呼吸点且可正常新建 / 切换；同会话第二条显示「排队中 · 第 1 位」，其请求严格在生图任务结束后发出；以生图 `pending` 占位（`task_85105fe8…`）刷新页面，1.6s 内恢复并续轮询至终态。
  - 生图：接单「任务排队中…」→「准备生成」→「正在绘制」→ 30.96s 成图；原图 2048×1152 webp 840,892 字节可访问；目录分辨率标签「原图直出 · 约 250 万像素」；账本 reserve 1 / deduct 1，`vendor_task_refs.pid` 非空。
  - 视频（6s）：时长下拉 9 档 `4/5/6/8/10/12/15/20/30s`，默认 6s，`muse-video` / `muse-video-2.0` 各档同价 1 积分；接单 128ms「收到，正在生成 6 秒视频…」，满 3 秒显示「已等待 N 秒」；`status_text` 已脱敏（无内部指令标记），池侧 `fetching(80)` → `downloading(85)` → `completed(100)`（76.45s → 86.76s → 88.41s），CDP 下载取片 1.65s，总耗时 90.71s；成片 1280×720 / 6s / 5,218,095 字节 mp4 可访问；`vendor_task_refs.pid = task_ee0f8c6c4c29486ba6bd` 非空，账本 reserve 1 / deduct 1（13:26:00 实扣，credits 99988→99987，frozen 0），无 `finalizer:orphan_release`；`/public/tasks/result` 不含 `raw.response.account` / `raw.response.api_prompt`。
  - 号池自愈字段：`/admin/accounts` 输出 `consecutive_failures` / `cooldown_until` / `cooldown_reason` / `last_probe_at` / `probe_result`；失效账号 `e4cc5224e572` 连续失败 2 次进入 5 分钟冷却后被熔断避开，视频任务直接命中 `5f9c030c8b35` 并命中保温页面。
- **发布**：全树安全扫描通过（0 密钥 / `.env` / `accounts.json` / `attachments`），以 `origin/main` 为基生成增量提交并快进推送 `origin/main`；本地 `main` 与 `dev` 同树。

## 本期不做

- 更名 `tapcanvas/`、`@tapcanvas/*` 包名、`TAPCANVAS_*` 环境变量、`tapcanvas://` 资源协议与本地存储键。
- 删除第三方组件的许可证文件与版权/许可声明。
- 改动上游网络出口、在线升级、共享渠道等行为逻辑（先出报告，由负责人决策）。

## 验收标准

- [x] 完成 `tapcanvas/` 与 `muse2api/` 全量安全后门与外连域名审计，产出 `docs/history/security-and-cleanup-report.md`（原 `docs/security-and-cleanup-report.md`，CESH-94 归档）。
- [x] 清理所有不影响功能的来源文档、联系方式、仓库外链与可见品牌信息；影响功能或涉及许可合规的内容列入暂留清单。
- [x] 清理后相关类型检查与单测通过，未执行 `git push`。
- [ ] 高风险项（Host 头放行、无鉴权入口、默认口令与密钥、流量默认发往上游）按报告建议完成修复。
- [x] 完成用户端核心流程修复与可见品牌清理（登录/注册、粘贴参考图、发送后清空、最近会话与生成记录找回，CESH-12）；用户端视觉按确认回退为原深色商业版 UI（CESH-17）；API 文档与邮件模板的品牌切换已随 CESH-31、CESH-39 完成并合入本地 `dev`。
- [ ] 完成独立管理端 `admin-web` 并与用户端剥离。
- [x] 移除 AGPL-3.0 的第三方模型网关，仓库不再包含 AGPL 组件（CESH-13）。
- [x] 修复本地参考图上传 500，并把首页拆分为空态创作台与沉浸式对话态（CESH-19）。
- [x] 落地方案 A：左侧栏常驻对话列表、富媒体会话持久化、「我的画布」正名与独立「我的资产库」（CESH-20）。
- [x] 以干净首发单提交推送公开仓库 `main`，并清理本机旧网关残留：二进制、数据目录、日志、独立数据库与 `NEW_API_*` 环境变量（CESH-15）。
- [x] 排查号池对话失败（账号被上游解除关联）、清理对话链路的 SDK 名称与 4455 残留、首页纯对话轻量直连号池、补回视频缩略图并加占位回退、`/canvas` 空模板区收起（CESH-28）；号池真实出字待账号恢复后复测。
- [x] 完成阶段一的无风险瘦身、死路由与 Docker / 上游老文档清理，并把上游遗留模块去留定案写入本文件（CESH-30）；连同 CESH-33 的三个体验修复合入本地 `dev`、执行 `tasks` 表迁移并重启服务（CESH-38）。
- [x] 合并 PR #1，muse2api 升到 v1.6.20 并新增管理台独立登录页，hono-api 与号池的联动不受影响（CESH-37）。
- [x] 将阶段二清理（CESH-31）与验证码邮件品牌模板（CESH-39）逐笔 cherry-pick 合入本地 `dev`，同步依赖与构建并重启本机服务（CESH-40）。

## 商业化 Phase A：单管理员、系统设置与 ZPAY 在线支付闭环（CESH-48）

依据商业化管理端改版设计（原始设计稿未入库）第 2–4、6、8.1、9.1–9.3、10.1–10.4、11–12 章，在任务分支 `agent/deepseek/cesh-48` 落地商业化 Phase A（`A1 → A8`）。仍坚持单管理员架构、不引入卡密/兑换码、公众收款默认关闭；未改动 `muse2api/`，未 push，未重启本机服务。

### 架构与数据边界

- **单管理员**：唯一管理员鉴权统一收口，旧提权与手工调分入口封堵，支持会话列表与踢下线、`Idempotency-Key` + `X-CSRF-Token`、高危操作预览确认与 `admin_audit_logs` 落库。
- **配置与密钥**：`system_settings` / `setting_versions` / `setting_secrets` / `setting_tests`；Resend、SMTP、DirectMail 与 ZPAY `key` 使用部署侧 `SETTINGS_ENCRYPTION_KEY` 做 AES-256-GCM 加密落库，接口只回 `configured`/掩码/更新时间，留空保持原值、掩码回填拒绝。发布 `payment-zpay` 启用状态前须通过连通性测试（`act=order`，只读）；全局/渠道停收使用独立保留 scope，恢复需单独确认与受控联验开关。
- **交易事实**：`billing_products`、`billing_wallets`、`billing_orders`、`payment_attempts`、`payment_transactions`、`payment_events`、`order_fulfillments`、`credit_origins`、`credit_events`、`billing_refunds`、`refund_holds` 与 `payment_daily_limits`。主收款、查单与通知共用 `confirmPaid` 唯一入账入口；履约按本金/赠额两条来源批次幂等发分；退款仅整单、全额、原路，按来源批次与同源补偿批次闭包冻结，未知结果保持冻结并等待人工终态。
- **对账与总览**：`reconciliation_imports` / `reconciliation_runs` / `reconciliation_rows` / `reconciliation_cases` / `reconciliation_findings` / `settlement_records` / `moderation_cases`。CSV 仅接受白名单列，坏行/重复行/科学计数单号/跨商户在预览阶段拦截；查询与日账差异按稳定业务键追踪，重跑可重开已结案差异；CSV 与查单均不直接改支付事实或发分。
- **无资金泄漏**：ZPAY `GET api.php?act=order` 的含 `key` URL 仅存在于专用服务端客户端内存；`/admin/settings`、`/billing`、`/payments` 跳过通用 HTTP 调试日志，通知与网关错误只回纯文本 `fail`/`success`，不记录 query、`key`、签名串或上游响应正文。

### 迁移与主要落点

- 迁移：`202612260001`～`202612260007`（管理员与审计、设置版本与加密、商品与锁价、订单与尝试、收款与履约来源、退款与冻结、对账与下架）。
- 后端：`tapcanvas/apps/hono-api/src/modules/commercial/`（`settings.*`、`catalog.*`、`orders.*`、`zpay-*`、`payments.*`、`ledger.service.ts`、`refund.service.ts`、`reconciliation.service.ts`、`content-admin.routes.ts`、`admin.routes.ts`、`billing-admin.routes.ts`）；新增公网 `GET /payments/zpay/notify` 与 `/admin/settings/payment-channels/zpay/test`（只读探活）。
- 对话计费口径：`public-agents-chat.ts` 将停止对话结算收口为「系统失败/超时/空回复全额退，用户主动停止已出首 token 不退、未出首 token 全退」（CESH-75 补齐同步路径与 content-block 首 token 识别）；`task.credit-finalizer.ts` 与预占入口排除 `payment_refund` / `refund:` 保留前缀。
- 管理端 `admin-web`：五组十五入口导航，新增经营总览、商品与权益、订单与退款、对账与差异、积分总账、系统设置与渠道配置、会话与操作日志页面，以及相应 API 封装（带 CSRF 与幂等键）；用户端订单标签补齐退款申请中/退款未成功/结果未知。

### 验证记录（任务分支实测）

- `src/modules/commercial` 全部 5 个文件 36 条通过（含 4 组 ZPAY MD5 向量、100 次并发通知只产生一笔主收款/两批积分/一次通知、退款不误扣签到 20 分、补偿后只退本单 5250 分、CSV 坏行拒绝与跨日结算、查单差异、经营总览、紧急下架、含 key 日志零泄露检查）。
- 相关既有回归：`public-agents-chat.billing`、`task.credit-finalizer`、`chat-billing`、`team-credit-batch.service` 4 个文件 41 条全部通过。
- 类型检查：hono-api `tsc --noEmit` 存量 131 条（唯一涉及改动文件的是既有 `public-agents-chat.ts:3043` 类型不匹配，本次新增逻辑 0 条错误）；web `tsc --noEmit` 0 错误；admin-web `vue-tsc --noEmit` 0 错误。
- 构建：hono-api `pnpm build` 门禁放行（存量 131 条、ReferenceError 族 0 条）；web `vite build --mode production` 通过；admin-web `vite build` 通过。

### 上线前闸门与遗留

- 公众真实收款仍默认关闭；须按第 11 章在隔离环境完成商户受控小额实收、回调、查单、发分、整单原路退款与银行日账逐笔核对（T24）后再单独开放。
- 本任务未重启本机服务、未做真实商户联调、未在真实浏览器跑 admin-web 全链路（仅服务级集成测试与构建）；管理端联调需在部署侧注入 `SETTINGS_ENCRYPTION_KEY`、`PAYMENT_NOTIFY_URL`、`PAYMENT_RETURN_URL`、`ZPAY_PAYMENT_ORIGINS` 后重启 API 生效。

## 商业化 Phase B：运营与风控治理（CESH-49）

依据商业化管理端改版设计（原始设计稿未入库）第 2、4、5、6.10、7、8.2、9.4、10.5、12.2 章，在 Phase A 基线上落地 `B1 → B6`。未改动 `muse2api/`，未 push；已合入本地 `dev`，迁移已应用并重启本机服务。

### B1 · 十组系统设置（G01–G10）

- `settings-schema.ts` 扩展为十组：`site / auth / mail / rewards / billing / storage / muse / payment-zpay / content / runtime`；新增敏感字段（GitHub/公众号、TOS/R2/OSS、号池 adminKey）全部走原 `setting_secrets` 加密与只写掩码流程；`storage.provider=oss` 明确提示适配器未上线拒绝启用。
- 交叉校验：启用邀请必须同时具备海报、有效期与大于 0 的预算；启用注册/验证码登录/找回密码依赖可用验证邮件通道；启用对象存储必须有凭据与公开前缀；调度 Cron、时区、排序权重与金额关系均做服务端校验。
- `settings-runtime.ts` 刷新请求级快照到认证、计费、号池、发件、奖励、内容与运行策略环境变量；新增 `GET /admin/settings/:scope/runtime` 与 `POST /admin/settings/:scope/test`（存储隔离前缀配置检查、号池连接/目录检查）。
- 旧 `PRODUCT /commerce/dictionaries` 对 `platform_account` 保留命名空间：非管理员保持 403，管理员写入统一拒绝为 409 `UNIFIED_ENTRY_REQUIRED`；旧 `/admin/account/settings`、`/admin/referral/config` 写入继续封堵。
- G02 验证码：`auth.email-code.ts` 读取 `AUTH_EMAIL_CODE_TTL_SECONDS` / `COOLDOWN` / `MAX_ATTEMPTS` / 每小时/每日上限快照，生产关闭回显且不记录验证码日志；`GET /site/config` 只输出公开白名单品牌/维护字段。

### B2 · 全站公告

- 迁移 `202612270001_commercial_phase_b`：`announcements`、`announcement_dismissals`、`announcement_events`；同一 ID 仅一个当前发布版，支持草稿 → 排期/立即发布 → 下线/到期，按 `[start, end)` 左闭右开窗口实时判定，调度滞后按生效窗自动切换。
- 公告正文支持 Markdown/富文本，服务端白名单标签/属性清洗（移除脚本、事件属性、危险协议，仅保留站内或 HTTPS 链接）；受众区分全站含游客 / 仅已登录，游客关闭按公告版本与策略写本地存储，登录用户服务端记录并跨设备同步。
- 接口：`GET /site/announcements`、`POST /site/announcements/:id/events`（view/click 按版本去重统计）、`POST /account/announcements/:id/dismiss`、`GET/POST/PATCH /admin/announcements`、`/:id/preview`、`/:id/publish`、`/:id/offline`。
- 用户端新增 `portal/AnnouncementHost.tsx`，在门户壳层展示顶部横幅/紧急维护条与首页弹窗，支持键盘 Esc、焦点归还、到期自行撤展与重新发布按 `renotify` 提升提示版本。

### B3 · 分群站内通知与触达统计

- 迁移新增 `notification_templates`、`notification_preferences`、`notification_campaigns`、`notification_recipients`，扩展 `user_notifications(campaign_id, revoked_at, revocation_reason)` 与 `inbox_once` / `inbox_live` 索引。
- 受众规则：全体（排除游客/禁用/删除）、指定 ID/邮箱（去重、无法匹配与重名多匹配单列、空集合不转全员）、近 7 天活跃（`last_seen_at` 精确 168 小时边界）、付费用户（仅主收款未退净额）、余额不足（个人钱包可用积分严格小于阈值，扣除冻结，未建钱包单列）、组合人群（全部满足/满足任一 + 显式排除）。
- 预览锁定名单快照（`PREVIEW` campaign + 收件人快照，15 分钟过期），确认后进入 `SCHEDULED`/`SENDING`；后台 worker 每批 200 人领取，逐人复核停用/删除/退订/静默时段；领取版本与停发/撤回版本比对，停发后不新增入箱。
- 站内信发送记录指标：送达 D、未读撤回 W、有效送达 V=D−W、已读 R，主已读率 R/V 与历史口径 R/D，保留守恒校验；`recall-unread` 只撤回 `read_at IS NULL AND revoked_at IS NULL`，列表/未读计数/单读/全读均过滤已撤回；任务通知（`campaign_id IS NULL`）不受撤回影响。
- 用户端消息页新增 `接收活动通知` 开关（`GET/PUT /account/notification-preferences`）；旧 `POST /admin/account/notifications` 委托同一批次投递服务，`createdCount` 返回实际入箱数，超过 1 万人返回 413。

### B4 · 门面装修、公开模板与作品审核

- 迁移新增 `showcase_versions`（展示位唯一 LIVE）与 `moderation_appeals`。
- 门面 `login-video` / `home-ambient` / `hub-carousel` / `public-templates` 版本草稿、发布确认、历史回滚均重新过滤下架/驳回对象；`GET /site/showcase` 及 `GET /assets/homepage-decoration`、`/assets/homepage-carousel` 按 LIVE 版本输出并即时隐藏被下架项。
- 审核队列支持 `PENDING_REVIEW / APPROVED / REJECT / TAKEDOWN / RESTORED / APPEALED`，决定 `APPROVE / REJECT / TAKEDOWN / RESTORE / KEEP` 同步更新项目公开状态与素材隐藏标记，公开列表与公开作品流即时隐藏；决定通过单事件通知批次发送规范原因给作者（同一案件、版本、决定只发一次）；作者可对本人作品提交申诉，管理员恢复或维持。

### B5 · 周期会员与邀请奖励预算

- `billing_products` 支持 `MEMBER`（月/季/年，含月发、每日赠分、并发与自然月锚点）；已支付订单由 `order_fulfillments` 的 `MEMBER` 行幂等创建订阅、写入 `billing_order_id / anchor_local / grant_paused` 并发放首期权益。
- 新增纯日程模块 `membership-schedule.ts`：从原始本地锚点按自然月递推第 n 期，月末无该日取当月最后一天（1/31 → 2/29/28 → 3/31），季付 2028-01-31 授予 1/31、2/29、3/31，排他期末 4/30；日赠次日本地零点到期。`membership-credit.service.ts` 改用锚点计算并跳过 `grant_paused` 订阅，停机后补发不重复。
- 订阅查询与纠错：`GET /billing/subscriptions`、`GET /admin/billing/subscriptions`、`/:id/grants`、`POST /billing/subscriptions/:id/changes`（`REPAIR_SCHEDULE` / `STOP_FUTURE`，需差错号与确认）；退款成功时取消并暂停关联订阅后续期次。
- 邀请奖励改为 G04 生效策略驱动（不再使用 `referral_config` 的 1000 分回退，默认额外奖励与预算均为 0）；新增 `reward_budgets / reward_events`，预算行 `SELECT ... FOR UPDATE` 串行化判定，事件键与（活动、受益人、被邀人、类型）双重去重，超预算/超个人上限记录拒发原因且不回滚注册。

### B6 · 号池真实探活、定价历史与经营成本

- 迁移新增 `pool_probes`、`pool_incidents`；纯判定 `classifyObservation` 区分连接层（401/403、不可达）、账号层（HTTP 200 但未分配工作区、额度耗尽、失联）、真实输出层（空流、坏媒体、超时、成功），HTTP 200 不单独视为健康。
- 探活窗口判定：连续失败达到阈值或窗口样本达标后失败率超过阈值即告警；按节点/能力/模型/错误码合并指纹并复用活跃告警；支持 `ISOLATE / RETEST / MUTE / RESTORE` 操作与版本确认；真实输出探测受 G07 日预算约束、直接访问号池不扣用户积分。
- `GET /admin/pool/health` 分层返回连接、账号（排除隔离账号）、真实输出与最近成功；`POST /admin/pool/probes` 记录探测；`GET /admin/incidents` 查询告警；`GET /admin/pricing/versions` 提供定价历史；`GET /admin/metrics/task-costs` 按模型/能力返回任务数、成功率、重试成本、P95（有终态时间时）、未归因成本与覆盖率。

### 管理端与用户端页面

- admin-web 导航调整为 5 组 15 个入口；新增「门面与模板」「作品审核」「公告与站内通知」「号池与告警」页面，`GrowthOpsView` 增加周期会员订阅期次与纠错页签，`SettingsView` 补齐十组配置表单与通道测试。
- 用户端新增门户公告宿主（横幅/首页弹窗/紧急维护）与站内消息活动通知偏好开关。

### 验证记录（任务分支实测）

- 新增局部单测并通过：公告时间窗/游客隔离/清洗/关闭策略（6）、站内信 5.4 样例指标 45%/40%/去重受众/模板渲染（6）、跨月末与闰年会员发放（5）、号池真实输出分类/失败率窗口/指纹与恢复（4）、门面审核与回滚过滤/十组设置校验（4）、邀请预算判定（3）；`account.settings` 旧测试补齐设置服务 DB stub 后 4 条通过。
- 既有回归：`commercial`、`commerce`、`account`、`auth` 相关文件全部通过（含 ZPAY 向量、管理员安全契约、注册与验证码）。
- 类型检查：hono-api `tsc --noEmit` 新增逻辑 0 条错误，构建门禁放行（存量 130 条、ReferenceError 族 0 条）；`web` `tsc --noEmit` 0 错误；`admin-web` `vue-tsc --noEmit` 0 错误。
- 构建：`hono-api` `pnpm build` 通过；`web` `vite build --mode production` 通过；`admin-web` `vite build` 通过。
- 未执行：管理员口令下的真浏览器端到端、真实号池探活/真实邮件/真实对象存储联调。

### 合入与重启验收（CESH-57）

- 已合入本地 `dev`（Phase B：`01474eb`；admin-web 适配：`9de721e`），未 push，未替换 `muse2api/` 引擎（仍为 `:18610`）。
- 迁移 `202612270001_commercial_phase_b` 已在隔离测试库 `tapcanvas_cesh48_test` 与本机开发库 `tapcanvas` 幂等应用，存量用户/项目/积分总账行数不变。
- 补跑商业化测试：`commercial`、`commerce`、`account`、`referral` 共 18 个文件 97 条全绿（含 `commercial.integration.test.ts` 18 条真实 PostgreSQL 集成）；三端类型检查/构建通过。
- 冒烟时发现并修复两处 Phase B 后台查询的 PostgreSQL 时间类型比较（`announcements.service.ts` / `notifications.service.ts`，`8c7e21a`）；`account.settings.test.ts` 的新增类型断言错误已修复（`21dd7bf`）。
- 6 个服务平滑重启后 34 项 HTTP 冒烟全部通过（健康检查、匿名 401、管理员登录后核心接口 200、用户端公告宿主与管理端新视图 200），后台 worker 轮询无错误。

### 遗留与部署注意

- 新增迁移 `202612270001_commercial_phase_b` 需在部署/测试库执行；`schema.sql` 已同步幂等建表/加列，`schema.prisma` 已补充 `subscriptions` 与 `user_notifications` 新列。
- 阿里云 OSS 适配器尚未接入，G06 保存 `oss` 会被 422 拒绝；隔离存储试写需在部署凭据可用后验证。
- G07 远端生成队列参数的“期望值/已应用值/回读失败提示”仍由既有 `/admin/muse-pool/generation-queue` 独立入口承担，尚未并入设置版本事务；G10 中部分仅环境投影项仍未接实际调度消费者。

---

## HadesDev99/muse2api 纯协议升级与双轨灰度（CESH-54）

依据 CESH-53 独立目录实测与逐接口评估，在独立目录 `muse2api-hades-bench` 的新分支 `feat/somnia-hades-upgrade`（提交 `eebc5f6`）完成 Hades v2.1.3 的纯协议升级；本任务 worktree 只改 `admin-web` 与文档，不改 `tapcanvas/` Phase B、不改 `muse2api/`、不 push、不干扰 `:18610`；管理端适配已合入本地 `dev`，引擎仍运行原 `:18610`。

- **隔离部署模板与启动脚本**：`deploy/somnia/.env.somnia.example` 固定 `MUSE2API_TRANSPORT=noise`、独立 `CDP_PORT=19211` / `PROFILE_ROOT` / `RUST_WORKER_PORT=18619`、`REF_IMAGE_PRIVATE_FETCH=1`、`MANAGED_DEPLOYMENT=1`、关闭 MCP、`CONCURRENCY=64`、`VIDEO_HEDGE=0`；`deploy/somnia/start.sh` 启动前校验端口、transport、密钥占位与 profile 隔离。
- **回移 CESH-45 S2-1 连续失败熔断器**：`store.py` 增加 `consecutive_failures` / `cooldown_until` / `cooldown_reason` 与阶梯冷却（2 次 5 分钟、3 次 30 分钟、4 次及以上 6 小时，立即失败 5 分钟），失败刷新 `last_used`；`pick_account` 通过索引排除熔断账号，到期自动恢复；对话/生成按实际账号记账，成功清零；`clear-cooldown` 同步清零熔断状态；`/admin/accounts` 输出 `consecutive_failures` / `cooldown_until` / `cooldown_left` / `cooldown_reason`；`MUSE2API_ACCOUNT_BREAKER` 默认开启。
- **任务阶段进度**：Rust worker `/v1/generate` 改 NDJSON 进度流，经 `rust_bridge` 透传到 `app.py` 任务回调与 `/v1/images/tasks/{id}`、`/v1/videos/{id}` 的 `stage` / `status_text`；生成中输出 40/60（`generating`）与 `status_text`，取片前输出 80（`fetching`）与 85（`downloading`）；Python Noise 回退同步补齐同口径阶段。
- **对话收尾尾延迟**：Rust worker 在 `delta.message_done`（非 commentary、无活跃子任务）后 800ms 静默窗口主动收尾，仍保留 `task.status` 终态兜底；普通文本对话不再被媒体等待循环按 daemon `/health` 拖住，流式/非流式收尾压到 1~2s 内。
- **`admin-web` 适配**：`MusePoolView.vue` 按节点 `transport` 显示 `Noise 纯协议`（可带 Rust）或 `CDP 浏览器在线/待机`；新增熔断列（连续失败、冷却剩余、原因、探针结果兼容旧节点），视频冷却/额度列展示 Hades 扩展字段（24h/7d 秒数、重置时间等），冷却筛选与清冷却按钮同时覆盖视频冷却与熔断。
- **低成本兼容项**：`noise`/`auto` 传输下 `POST /admin/accounts/{id}/test` 默认走纯 HTTP（`/api/session` + 额度）探测，保留 `?browser=true` 浏览器回退；`VideoRequest` 补 `seconds` 别名映射 `duration`（显式 `duration` 优先）。

验证记录（独立目录 `:18611` + 单健康账号，未刷单；全部通过）：
- 编译与单测：`cargo build --release`、`cargo test --release` 8 条通过；新增 `tests/test_account_breaker.py`、`tests/test_progress_stage.py` 与既有 `test_noise_client`、`test_video_rolling_cooldown`、`test_async_images`、`test_video_hedge`、`test_video_late_attachment` 通过；`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过。
- `/test` 纯 HTTP 探测 9.88s，未拉起 Chrome（仅 Python + Rust 2 进程，RSS 71.5 → 85.8MB + 1.8MB）。
- 流式对话（同脚本同提示）：收尾尾延迟从 CESH-53 的 8.13s / 11.13s 降至 0.7~1.1s（最终冷/热 `done - 最后正文`：0.27~0.80s；热态总耗时 5.11s / 8.08s，热态 TTFT 4.68s / 5.63s，冷态 TTFT 7.93s / 9.26s，受上游波动影响）；差分无重复重放；7 次采样中 1 次冷启动首轮出现上游下发第二条同文消息（不同 `message_id`），其余 6 次含最终冷/热复测均 0 双气泡。
- 非流式对话：64 字回答总耗时 6.00s（CESH-53 同一句 19.44s）。
- 生图同步任务：建单 7.5ms；进度 5(`preparing`) → 40/60(`generating`, `Generating image`/`Checking aspect ratio`) → 85(`downloading`) → 100(`completed`)，总耗时 17.82s，2048×1152 webp 642,184 字节；80(`fetching`) 在 85 前同序列发出（轮询仅捕获 85）。
- 收尾清理：`:18611` 与 Rust worker 已停止、端口释放；bench 账号已删除（accounts=0），SQLite / 备份 / profile / 媒体 / 临时 env 已清理，密钥扫描 0 命中；`:18610` 原进程 PID 30625 健康在线，主检出 `dev` 工作区干净。

---

## 管理端动态设置、Muse 媒体直链与朋友上手手册（CESH-58）

落实「免对象存储 + 后台改配置即时生效 + Muse 媒体直链渲染并提示尽快下载」三项核心改造；不启用 R2/TOS/OSS 凭据注入，不开放 GitHub/微信 OAuth，不修改 `muse2api/`、不提交任何 `.env`/密钥。

### 动态设置生效链路

- **未发布回退、发布覆盖**：`settings-runtime.ts` 改为按组判断 `version > 0` 才覆盖环境变量；未发布的 auth / billing / mail / rewards / site / storage / content / runtime 全部保留部署 `.env`。`mail` 未发布时不再拦截 `/auth/*`，发码时若既无发布通道也无 `.env` 通道才返回 503。
- **批量快照**：新增 `effectiveMany(db, scopes)` 用两条查询读取所有配置组状态与当前版本，`applyRuntimeSettings` 每请求调用一次；`app.ts` 中间件覆盖全部业务路由（跳过 `/health`、文档、`/assets/local/*`、`/assets/muse/*`）。
- **auth 开关**：注入 `AUTH_PASSWORD_LOGIN_ENABLED` / `AUTH_EMAIL_LOGIN_ENABLED` / `AUTH_PASSWORD_RESET_ENABLED`，控制 `/auth/login`、`/auth/email/code|request|verify`、`/auth/password/reset` 及 `/auth/providers` 能力位；`/auth/email/code` 的 register/login/reset_password 分别校验对应开关。
- **billing 开关**：注入 `TAP_{CHAT,IMAGE,VIDEO,VISION,WORKFLOW}_ENABLED` 与 `TAP_*_BILLING_ENABLED`；`beginChatBilling` 与 `runTaskViaMusePool` 校验能力启用，计费关闭时跳过冻结与结算；`startWorkflowExecution` 校验工作流开关。
- **独立 worker 快照**：新增 `createWorkerSettingsRefresher(env, { ttlMs=15000 })`，async-image / workflow-runtime / inprocess 三个 worker 在任务与 tick 前刷新（TTL 内复用，过期原地更新 env）；workflow-runtime 另设 15s 定时刷新覆盖调度扫描与节点协调器。
- **admin-web 标注**：设置页顶部提示「配置保存并发布后立即生效，无需重启服务」；G02 标注第三方登录暂未启用并禁用 GitHub/公众号字段与密钥输入；G06 标注对象存储暂未启用、无需配置并隐藏对象存储凭据输入。

### Muse 媒体直链与下载提示

- **同源代理路由**：`GET/HEAD /assets/muse/:name`（及 `/thumbnail`）仅接受白名单文件名，服务端携带 `MUSE2API_API_KEY` 转发到已配置号池的 `/v1/media/*`，透传 Range 与 206/416，响应过滤为安全头并附带 `Access-Control-Allow-Origin: *`；`?download=1` 返回 `Content-Disposition: attachment`，绝不回传密钥或上游 Cookie。
- **结果地址改写**：未配置对象存储时，`extractMuseImageAssets` / `extractMuseVideoAssets` 的媒体地址改写为同源代理地址（视频附带代理缩略图）；配置对象存储时保持原上游地址交给既有托管。`asset.hosting.ts` 与 `task.service.ts` 将代理地址视为已托管，跳过上传/报错并仍落资产库记录。
- **用户端**：首页生成媒体卡片（图片/视频）新增一键下载按钮与提示「媒体链接限时有效，请尽快下载保存」，视频封面失败回退首帧；资产库预览与画布预览弹窗同样展示该提示。开发代理新增 `/assets/muse` 同源反代。

### 朋友开箱即用

- `tapcanvas/apps/hono-api/.env.example` 重写为最小配置说明：零对象存储、零第三方登录；补充 `SETTINGS_ENCRYPTION_KEY`（留空自动生成）、`MUSE2API_BASE_URL` 默认值与 `LOCAL_ASSET_PUBLIC_BASE_URL` 默认值；默认管理员改为 `admin / 123456` 并提示首次登录改密。
- `start.sh` 在加载 `.env` 前检查 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY`，缺失或占位时生成 64 位 hex 强随机值写回本机 `.env`（原子写、`chmod 600`、只打印键名不打印值）。
- 新增 `docs/QUICKSTART.md`（技术栈、端口表、默认管理员与改密、管理端 G02/G03/G07/G08 零代码填 Key/测试/发布、建库迁移启动、常见报错排查）与 `scripts/reset-admin-password.mjs`；README 顶部置顶 QUICKSTART 入口。

### 验证记录

- 新增/相关后端单测：`settings-runtime.test.ts`（4）、`muse-media-proxy.test.ts`（4）、`asset.hosting-reuse.test.ts`（2）、`muse-pool.routes.test.ts`（28，含修复既有 DB 桩）、`muse-models.routes.test.ts`（6）、`task.muse-pool-relay.test.ts`（15）全部通过；auth / billing / account / referral 回归中仅既有基线失败（`email-channel` 4、`billing.service` 5、`muse-pricing` 4）保持不变。
- 真实号池代理冒烟：本机 `:18610` 读取既有 webp 文件返回 200 `image/webp` + `Access-Control-Allow-Origin: *`；`Range: bytes=0-15` 返回 206、`Content-Range: bytes 0-15/487262`、`Content-Length: 16`、`Content-Disposition: attachment`，响应无 `authorization`；不存在文件 404；mp4 缩略图 200 `image/jpeg`。
- 真实 PostgreSQL 验证 `effectiveMany` 查询 9 组配置返回 DEFAULT。
- 三端：hono-api `tsc` 存量 130 条（与基线一致，新逻辑 0 新增）、`pnpm build` 通过；web `tsc` 0、生产构建通过；admin-web `vue-tsc` 0、构建通过；web 首页媒体/对话与资产库单测 23 条通过。
- `start.sh` 语法检查通过；在临时 `.env` 上验证缺失/占位密钥会生成两个 64 位 hex 值、权限 600、无占位残留。
- 未执行：重启本机运行中服务与管理员真浏览器端到端验收（按任务边界禁止重启本机服务）。

---

## 用户端充值与会员入口、收银台升级与 ZPAY 开收清单（CESH-59）

在 CESH-58 的动态设置与上手手册之后，补齐用户端购买入口、账号中心收银台完整体验，以及管理端示例商品草稿与 ZPAY 正式开收检查表；不改后端接口与数据库结构，不修改 `muse2api/`，公众收款默认仍保持关闭。

- **顶栏与头像菜单入口**：画布顶栏积分余额旁新增「充值 / 会员」按钮，账户菜单新增同名直达项，均通过 `requestAccountCenter('orders')` 打开账号中心「充值与订单」页；账户菜单监听 `somnia:credits-changed` 在支付到账后自动刷新余额。
- **账号中心 Tab 升级**：原「我的订单」改名为「充值与订单」；积分账单页提供「充值」按钮直接切到该页；首页对话余额不足失败提示与技能购买积分不足弹窗增加「去充值」按钮。
- **收银台（`BillingOrdersView`）**：
  - 套餐按 `PACK` / `MEMBER` 分组展示价格、基础/赠分与有效期，或周期会员的周期、每期积分、每日赠分、并发与容量标签；不再硬编码「个人积分包」。
  - 支付方式（支付宝/微信）切换，`mapi` 二维码展示与支付倒计时，2.5 秒自动轮询到账并刷新余额；`submit` 表单提交兜底；保留手动「核实支付」。
  - 我的订单支持继续支付、查看当前订单、整单原路退款申请；后端 `enabled: false` 或无上架商品时显示「在线充值暂未开放」占位。
- **管理端示例套餐**：「商品与权益」新增「生成默认示例套餐（草稿）」按钮，按已有 SKU 幂等跳过并调用既有创建接口生成基础积分包 / 进阶积分包 / 月度会员草稿，绝不自动发布；列表新增类型列。
- **上手手册**：`docs/QUICKSTART.md` 补充「ZPAY 正式开通 5 步检查表」（pid/key 与无参公网回调 → 连通性测试并发布 → 上架至少 1 个商品 → 解除停收 → 小额受控实测）。

验证记录：
- web 新增/相关单测：`billing/presentation.test.ts`（4）、`billing/BillingOrdersView.test.tsx`（2）、`portal/HomeThread.test.tsx`（10）、`portal/PortalAccountMenu.test.tsx`（3）、`portal/account/AccountCreditsView.test.ts`（3）全部通过；web `tsc --noEmit` 0 错误；`vite build --mode production` 通过（因 worktree 未装导演台依赖，按既有方式绕过 `prebuild` 导演台构建）。
- admin-web `vue-tsc --noEmit` 0 错误、`vite build` 通过；hono-api `tsc --noEmit` 与基线一致（存量 130 条，无新增）、`pnpm build` 通过。
- 未重启本机服务、未做真实支付联调与浏览器端到端验收（按任务边界）。


---

## 本地主线 muse2api 切换纯协议引擎（CESH-64）

在本地 `dev`（已对齐 `origin/main` `5f56ba2`）把 `muse2api/` 从旧 CDP 版切换为 HadesDev99/muse2api 纯协议版（`feat/somnia-hades-upgrade @3ff5ff1`），并完成本机配置同步、服务重启与真机冒烟；未推送到公开仓库。

- **分支对齐**：本地旧历史保留为 `dev-legacy-backup`（`3c0a6f1`），`dev` 重置到 `origin/main`（`5f56ba2`）后提交。
- **引擎替换**：`muse2api/` 同步 bench 全部 214 个跟踪文件（不含 `.git`/`_bench`/`.venv`/`.env`/`data/muse2api.db`/`rust-worker/target`），移除 28 个旧 CDP 文件；重建 `.venv` 依赖并编译 `rust-worker`（`muse-noise-worker`）。`.gitignore` 补齐 `.env*`、`.venv/`、`data/*.db*`、`data/accounts.json*`、`data/profiles/`、`rust-worker/target/` 等忽略项。
- **启动与部署**：`start.sh` 改为 `PYTHONPATH=src python -m uvicorn muse2api.app:app --host 127.0.0.1 --port 18610`（`MUSE2API_HOME` 指向 `muse2api/`），Rust worker 由应用启动钩子自动拉起（`:18619`）；`muse2api/Dockerfile` 改为 Rust 构建阶段 + Python 运行阶段的多阶段镜像；根 `docker-compose.yml`、`.env.example`、README、QUICKSTART 与 Docker 部署说明同步为纯协议配置（`MUSE2API_TRANSPORT=noise`、`MUSE2API_CONCURRENCY=64`、`MUSE2API_MANAGED_DEPLOYMENT=1`、`MUSE2API_MCP_ENABLED=0`、`MUSE2API_RUST_DOWNLOAD_STREAMS=4` 等）。
- **存量保护与账号**：备份 `muse2api/.env`、`muse2api/data/accounts.json` 为 `.cdp-backup`（600、未入库）；新 SQLite 号池从旧 `accounts.json` 自动迁移 2 个账号（13 / 12 个 Cookie），纯 HTTP `/test` 验证 `Session valid`。
- **发信配置同步**：本机 `.env` 的 Resend 通道通过管理员 API 加密写入管理端 `mail` 设置，试发 `ACCEPTED` 后发布；`auth` 的注册/邮箱验证码开关同步发布。修复 `settings.routes.ts` 中 `/mail/test` 被 `/:scope/test` 通配路由吞掉的顺序问题（移到通配路由之前）。
- **验证**：Rust `cargo test --release` 11 passed；Python `test_admin_key` / `test_account_breaker` / `test_progress_stage` 11 passed；`:18610/readyz` 返回 `transport: noise` / `rust_worker: true` / `browser_running: false` / `accounts: 2`；生成 Key 访问 `/admin/status` 401、管理 Key 200；`:8788/health/ready` 200；管理员登录后 `/admin/muse-pool/status`、`/admin/settings/mail`、`/admin/settings/auth`、`/admin/billing/products` 均 200；经 `:8788` 首页轻量对话 SSE 出字正常（自然提问回复「你好，很高兴见到你！」无重复，单条 assistant 消息）；muse2api 进程 RSS ≈ 88 MB、Rust worker ≈ 11 MB。
- **边界**：仅提交本地 `dev` 与任务分支，未 `git push`；敏感凭据、Cookie 与 `.env` 均未入库/未输出原文。

---

## 整合 PR #3 日志系统到纯协议主线并推送 origin/main（CESH-68）

在 CESH-66 将 PR #3 合入 `origin/main`、CESH-67 完成纯协议 `muse2api/` 请求级 ID 适配后，本地 `dev` 完成整合、全量验证、本机重启冒烟与公开发布。

- **整合**：`dev`（`9776144` 纯协议基线）合入 CESH-67 适配提交与 PR #3（`--no-ff` 合并 `3a0969c`）；`muse2api/` 保持纯协议结构（不回退旧顶层 `cdp.py` / `engine.py` / `request_context.py`，`app.py` 保留兼容 shim 并含请求 ID 适配），`tapcanvas/apps/hono-api` 与 `admin-web` 合入请求日志 P0（`X-Request-Id` 全链路贯穿、`/admin/request-logs/:requestId`、管理端「系统 → 请求追踪」页）。修复 PR #3 测试文件中 16 处 TypeScript 类型错误，使 `hono-api` `tsc --noEmit` 与基线一致（0 新增）。
- **验证**：Rust `cargo build --release` / `cargo test --release` 13 passed；Python pytest（`test_request_context` / `test_admin_key` / `test_account_breaker` / `test_progress_stage`）41 passed；hono-api 相关 11 个测试文件 124 passed / 1 skipped、`pnpm build` 通过；admin-web `vue-tsc --noEmit` 0 错误 + `vite build` 通过；web `tsc --noEmit` 0 错误 + `vite build --mode production` 通过。
- **本机重启与冒烟**：全套目标服务以用户级 `TMPDIR` 与用户 shell 代理环境重启；`:18610/readyz` 返回 `transport: noise` / `rust_worker: true` / `browser_running: false` / `accounts: 2`；双 Key 隔离正常（生成 Key 访问 `/admin/status` 401、管理 Key 200；`/v1/models` 相反）；带指定 `X-Request-Id` 请求经 `:8788` 到 `:18610` 时响应头 `X-Trace-ID` 回传同 ID、muse2api 日志按 `[ID]` 记录（含 Rust worker 日志行）、慢请求可在 `/admin/request-logs/:id` 检索到落库行；`:5175/`、`:5176/`、`:8788/health/ready` 均 200。
- **发布**：本地 `dev` 推送至 `origin/main` 并同步本地 `main`；`origin/backup/muse2api-cdp` 保持含 PR #3 的 CDP headless 版（`3a0969c`），`v1.0-cdp-headless` 仍指向 `5f56ba2`。
- **环境备注**：本机当前网络需经 Clash 代理（`127.0.0.1:7890`）访问 `muse.ai` / `hatch.metaaivm.com`；服务已带用户 shell 的代理环境变量重启。纯协议 Rust worker 仅支持账号级代理配置，本次未修改账号数据，真实对话在 Rust worker 直连上游阶段仍受该网络条件限制（非日志链路缺陷）。

---

## 删除更新日志入口、放开支付硬限制并完整展示定价页（CESH-72）

按颜染最新要求做两项用户端/支付侧调整；不改 `muse2api/`、不修改 `.env` 密钥、不 `git push`。

- **更新日志彻底移除**：删除 `tapcanvas/apps/web/src/portal/changelog/` 全部组件、样式与条目数据，移除 `PortalSidebar.tsx` 左下角「更新日志」入口及 `PortalHeader.tsx` 中的 `ChangelogLauncher` 引用，并清理侧栏对应样式与单测；用户端不再提供更新日志入口。
- **放开支付硬限制**：移除 `paymentStatus` 与恢复收款接口中的 `ZPAY_CONTROLLED_ACCEPTANCE=passed` / `CONTROLLED_ACCEPTANCE_REQUIRED` 硬阻塞，改由管理端 G08 渠道总开关 + 全局/渠道停收开关与唯一管理员身份校验控制；保留防误扣保护：未配置 ZPAY `pid`/`key` 时保持关闭并在 `POST /billing/orders` 与支付尝试返回清晰提示，不向外部发无效请求。
- **定价页完整展示**：`BillingOrdersView` 只要后端返回在售商品就完整渲染积分包与周期会员卡片（价格、积分/赠分、有效期/周期、权益、支付方式）；在线支付未开通时仅禁用购买按钮并显示「在线支付未开启」，无商品时才显示「在线充值暂未开放」占位。
- **文档与测试**：同步更新 `docs/QUICKSTART.md`、`README.md`、`settings.test.ts`、`commercial.integration.test.ts` 与 `BillingOrdersView.test.tsx`。

---

## 画布 AI 对话 provider 错误、代理兜底与全对话入口排查（CESH-73）

修复画布右侧「AI 对话」发送长篇小说请求时的 `deepseek_harness_provider_error`、号池错误语义与失败态残留，并逐一实测全部对话入口；未 `git push`。

### 根因与流程断点
- **Rust worker 缺少全局代理兜底**：账号未配置代理时，Python 的 `/api/session`、`/api/hatch/token` 经环境/系统代理（本机 Clash `127.0.0.1:7890`）返回 200，但 `rust_bridge` 只透传账号级 `client.proxy`（本机 2 个号均为 `None`），Rust worker 直连 `hatch.metaaivm.com:443` 被重置或 20s 超时；两个账号很快累计 `consecutive_failures=2` 进入熔断，随后请求被误报为 `No available accounts, import cookies first`。
- **流式首错伪装 200**：账号/上游连接在首 token 前失败时，`/v1/chat/completions` 仍先返回 HTTP 200 SSE，诱导上游 Harness 继续重试；且日志未记录 Rust worker 的 `error_kind`/`message`。
- **Harness 工具协议未启用**：Hono `/agents/llm/v1/chat/completions` 转发工具定义时未向 muse2api 传 `X-Muse2api-Tool-Protocol: 1`，`muse-spark` 不会调用 `report_delivery`/`record_user_intent`，修复代理后仍会以 `delivery_verification_missing` 失败。
- **失败态文案与状态残留**：用户端直接展示 `deepseek_harness_provider_error` 以及上游号池/代理原文；失败终态可能出现「执行失败」徽标与「小 T 正在执行当前回合」同时显示（既有终态路径缺少 `logicalTaskStatus`，旧 active 快照投影会覆盖已失败气泡）。
- **`403 not_team_member`**：与画布对话上下文无关；前端把 `personal` 个人团队 sentinel（及 `personal_<uid>`）直接传给 `/materials/team-assets`、`/materials/folders` 的团队素材接口，后端按协作团队校验成员身份返回 403。

### 改动
- **muse2api 代理与错误**：`proxy.py` 新增 `resolve_effective_proxy`（账号代理严格优先，其次 `MUSE2API_PROXY` → `HTTPS_PROXY`/`https_proxy`/`HTTP_PROXY`/`http_proxy`/`ALL_PROXY`/`all_proxy` → `urllib.request.getproxies()` 系统代理 → 直连），`app._bind_account_proxy`/`engine._resolve_proxy` 与 `rust_bridge`（chat/generate/delete session）统一透传；启动与每请求日志输出脱敏代理模式（`proxy=system:http://127.0.0.1:7890` 等，无用户名密码），Rust worker 失败记录 `error_kind`/`message` 并脱敏 URL 凭据。号池错误区分 `No enabled accounts, import cookies first` 与 `All accounts are temporarily busy or cooling down, retry later`。`/v1/chat/completions` 流式路径在首个真实帧前预取，首 token 前失败改返真实 HTTP 错误（401/502），流中失败仍保留 SSE error 帧。
- **Harness 工具协议**：Hono LLM 代理在请求体带 `tools` 时追加 `X-Muse2api-Tool-Protocol: 1`；纯文本无工具请求保持原样。
- **失败文案与状态机**：agents-cli `chat-lifecycle.ts`、hono 状态/流错误与 web（`replyDisposition.ts`、`chatTurnRecovery.ts`、`agentsStreamError.ts`、`AiChatDialog.tsx`）统一把 `deepseek_harness_provider_error`、`delivery_verification_missing`、号池/代理/额度/超时错误映射为中文提示并保留脱敏请求 ID（如 `public-chat-turn:14da1fd2…7d0952`）。失败/取消终态清理运行中占位、补全 `logicalTaskStatus`，恢复投影不再覆盖已失败气泡，渲染层对失败态禁用 thinking 占位。
- **个人团队素材**：新增 `resolveCollaborativeTeamId`，`MaterialLibraryPanel`、`StyleMaterialLibraryTab`、`StyleImagePickerModal` 不再把 `personal`/`personal_*` 当作协作团队请求团队素材接口。

### 验证记录
- Python：新增 `test_proxy_fallback.py` 10 passed（代理解析优先级、凭据脱敏、账号绑定、号池文案、流式首错/中段错）；`test_anthropic_messages` 14 passed、`test_account_breaker` 6、`test_noise_client` 13、`test_agent_compat` 5、`test_estimated_usage` 7、`test_thread_cache` 8、`test_chat_vision` 15、`test_mcp_server` 7、`test_multimodal_chat_files` 4、`test_runtime_settings` 1 全通过（`test_structured_output_protocol` 7 passed / 1 pre-existing 失败因 venv 缺 `httpx`）。
- agents-cli：`chat-lifecycle.test.js` 6 passed；构建成功。Hono：`agents-llm-proxy.tool-protocol.test.ts` 2、`public-chat-failure-message.test.ts` 3、`public-agents-chat.test.ts` 75 全通过；`pnpm --filter @tapcanvas/api build` 通过（存量类型错误 131 条，无新增）。Web：`replyDisposition.test.ts`(9)、`chatTurnRecovery.test.ts`(25)、`agentsStreamError.test.ts`(5) 共 39 passed；`tsc --noEmit` 0 错误。
- 本机实测（重启后 PID：muse2api `15091`、Rust worker `15100`、tapcanvas-api `13879`、agents-bridge `12840`、web `98627`、admin-web `98641`，均用户级 `TMPDIR`，`proxy=system:http://127.0.0.1:7890`）：

| 入口 | 结果 |
| --- | --- |
| `muse2api /v1/chat/completions` 非流式（短文本） | 200，25.45s，真实回复「收到」 |
| `muse2api /v1/chat/completions` 流式（短文本） | 200，首 token 10.7s / 全程 12.04s，真实回复「收到」 |
| `muse2api /v1/chat/completions` 流式（6028 字 / 17.6KB 长文本） | 200，首 token 3.09s / 全程 7.63s，真实回复「已读」；无截断 |
| `:8788 /agents/llm/v1/chat/completions` 非流式 | 200，7.11s，`收到` |
| `:8788 /agents/llm/v1/auxiliary/chat/completions` | 200，7.0s，`测试对话` |
| `:8788 /public/chat` | 404（该旧路由不存在） |
| `:8788 /public/agents/chat` + `/status`（Harness 完整回合） | 200，20.6s，`logicalTaskState=succeeded` / `delivery_verified`，真实中文回复，状态 `finalResponse` 落库 |
| 用户端首页创作对话（Playwright 1440×900） | 8.58s，真实回复「收到」，无失败态 |
| 画布右侧 AI 对话 `AiChatDialog`（2963 字小说设定，Playwright 1440×900） | 29.7s，`执行完成 · 1 次调用`，真实中文角色/世界观/分镜回复；无 `deepseek_harness`、无「执行失败」、无「小 T 正在执行当前回合」残留；截图 `fix-05-studio-chat-ok.png` |
| 画布导演台 `DirectorDeskFrame` AI 面板（Playwright 1440×900） | 13.26s，`report_delivery` succeeded，真实回复「收到」，状态「任务完成」 |
| 素材团队接口 403 | 修复后本机日志未再出现新的 `not_team_member`；个人态不再请求团队素材接口 |

- **账号状态**：本机 2 个 Muse 账号失败计数已通过管理接口重置为 0（cooldown 清零）。`e4cc5224e572` 为既有上游已解除关联账号（`vm_state=DISABLED`，Rust WS 握手 502），请求仍会先尝试它再自动 failover 到 `5f9c030c8b35`；本次所有实测对话均 100% 返回真实内容，但 `e4cc5224e572` 需重新关联或在号池停用才能消除每次重连延迟。
- **边界**：未 `git push`；未改动 `.env`/Cookie/数据库以外的敏感内容；日志与报告中不打印代理凭据、API Key 或 Cookie。

---

## 用户主动停止对话的退积分规则（CESH-75）

落实 `roadmap.md` 待拍板项，按负责人确认的**方案 1** 收口对话中断结算：用户主动停止/中断（`chat_turn_user_interrupt`）时，**未产出首 token / 有效结果全额退回预扣积分；已产出首 token / 已有有效文本或结果返回按原模型单价正常结算**。上游失败、超时、异常、判定失败与系统恢复中断的全额解冻逻辑保持不变，重复中止 / finalize 回调保持账务幂等。

### 判定与实现
- **首 token 判定**：`public-agents-chat.ts` 新增 `hasAssistantOutputStarted`，识别 `content` 非空 delta、`block` 文本/媒体/数据块、`item.updated` / `item.completed` 非空文本、`artifact-update` 与 `result`；首 token 前用户停止走 `releaseChatBilling` 全额解冻，首 token 后走 `settleChatBilling` 按派发前锁价结算。流式 SSE 与同步非流式路径均接入该判定（`shouldSettleChatTurn`）。
- **用户中断识别**：仅 `cancellationScope: "logical_task"`（`chat_turn_user_interrupt`）视为用户主动停止；`provider_stream_interrupted`（系统恢复 / transport 生命周期中断）仍按失败全额解冻。首页 `homeGenerationStore` 的停止与删除运行中对话补传 `logical_task`（画布对话停止按钮已传），不触碰定价页 `BillingOrdersView.tsx` 与顶栏 `PortalAccountMenu.tsx`。
- **幂等**：`interruptInflightChatTurn` 按 `turnId` 精确中止并删除在飞登记，重复中断返回 `false`；积分账本按 `(team_id, entry_type, task_id)` 唯一键与批次分配结算，重复 settle / release 回调不会重复扣费或退款。
- **未改动**：`muse2api/`、`.env`、定价页与顶栏前端、数据库敏感配置。

### 验收标准
- [x] 路由级单测覆盖 4 类场景：首 token 前用户停止全额解冻；首 token（`content` / `block`）后用户停止正常结算；上游失败 / 超时 / 判定失败 / 系统恢复中断沿用全额解冻；重复中断只触发一次账务。`team-credit-batch.service.test.ts` 覆盖重复 release / settle 不重复记账。
- [x] 前端单测覆盖首页停止按钮透传 `logical_task`。
- [x] 局部单测、类型检查与构建通过；合入本地 `dev` 并平滑重启 `tapcanvas-api`，`/health/ready` 返回 200。

---

## 首页 AI 对话 Markdown 渲染与深色富文本排版（CESH-79）

修复首页创作对话（`/home`，`HomeThread.tsx`）中小 T 回复直接裸露 `**粗体**`、`### 标题`、GFM 表格与行内代码语法的问题，并统一深色主题富文本排版；仅前端改动，未 `git push`。

### 根因与改动
- **根因**：`HomeThread.tsx` 把 `assistant.content` 直接渲染成纯文本 `<span>`，未接入仓库已安装的 `react-markdown` + `remark-gfm`；画布 `AiChatDialog.tsx` 已接入 Markdown。
- **首页对话**：新增 `portal/HomeMarkdown.tsx`，流式（pending）与完成态回复均使用 `react-markdown` + `remark-gfm`；段落含图片时改用 `<div>` 规避 `<p>` 内嵌块级元素告警；用户消息保持原样纯文本，整条「复制」仍复制原始 Markdown；失败态保留纯文本提示。
- **代码块**：围栏代码块带语言标签与一键复制按钮（失败 toast 提示）；行内代码使用暗色圆角胶囊。
- **深色排版**：在 `NeoHomePage.css` 设计曜石紫黑 × 暖金消息排版：GFM 表格外层独立横向滚动容器、柔和紫黑表头、低透明细边框、奇偶行与行 hover 微高亮；h1–h6 克制字号梯度；加粗 / 斜体 / 删除线 / 暖金左边框引用块；有序、无序与 GFM 任务列表（暖金复选框）；分割线；外链 `target="_blank" rel="noopener noreferrer"`。
- **顺带巡检**：`AiChatDialog.tsx` 表格已有横向滚动容器；公开分享页 `PublicConversationPanel.tsx` 的 assistant 消息原为纯文本，改用现有 `tc-ai-chat-markdown` 样式渲染 Markdown 与表格；`DataCardViews.tsx` 的策划文档卡与角色备注卡补齐表格滚动容器、标题 / 列表 / 代码 / 链接组件映射，并修复任务列表 class 被覆盖问题。
- **流式容错**：未闭合加粗、表格与围栏代码块在 pending 流式状态下稳定渲染，不崩溃不抖动。

### 验证记录
- 单测：`HomeThread.test.tsx` 15 项覆盖标题、加粗、斜体、行内代码、GFM 表格（含多列与横向滚动容器）、围栏代码块语言标签与复制、列表 / 任务列表 / 引用 / 分割线 / 外链 / 图片、用户消息原样与整条复制原文、流式未闭合 Markdown 容错；另跑 `ArtifactCardView.test.tsx`、`ChoicesCardView.test.tsx`、`ShareFullPage.test.tsx`、`markdownNesting.test.ts`，共 30 项通过。
- 类型检查 `tsc --noEmit` 0 错误；`vite build --mode production` 通过（0 新增错误）。
- 合入本地 `dev` 并在 `http://localhost:5175/home` 用 Playwright `1440×900` 完成实机截图验收。
- **边界**：未新增第三方依赖；未改 `hono-api/`、`muse2api/`、`canvas/film*`、定价页组件；未 `git push`。

---

## 清理画布遗留的「发布作品到 TcTv」入口与 PublishModal 死代码（CESH-87）

按负责人确认彻底移除上游遗留的「发布作品到 TcTv」发布入口与弹窗，当前暂无合适的对外发布平台，避免误导用户；仅前端清理，未 `git push`。

### 改动
- **入口移除**：画布顶栏分享菜单移除「发布作品」项（`CanvasShareTransferMenu`，菜单更名为「分享与导入导出」）；章节画布顶栏移除「发布到作品广场」图标按钮与相关状态；作品广场（`NeoTvPage`）移除「发布作品」按钮与发布弹窗状态。
- **弹窗与专用链路删除**：删除 `ui/PublishModal.tsx`、`ui/PublishModal.css`、`ui/PublishModal.test.ts`；删除仅服务于该弹窗的 `portal/VideoPublishFlow.tsx`、`portal/PublishSourcePickerModal.tsx`、`portal/PublishSourcePickerModal.test.tsx`、`portal/usePublishProjectChapters.ts`；清理 `portal/portal.css` 中 `tc-tv-publish-modal`、`neo-publish-picker`、`neo-tv-feed__publish` 专属样式。
- **死代码与数据请求**：删除仅被 `PublishModal` 调用的 `api/server.ts` 中 `publishProjectToChannel` 包装函数；`useNeoTvData` 移除仅用于发布选源的我的短片拉取逻辑。
- **保留边界**：通用社区 / 作品列表 / 账号中心已发布作品 API 与页面保持不动；`hono-api` 的 `/community/projects/:id/publish` 路由未改，留待后续评估是否下线；`TcTv` 仅剩内部历史状态键 `tcTvViewer` 与测试夹具命名，无用户可见品牌文案。

### 验证记录
- 受影响单测：`CanvasShareTransferMenu.test.tsx`(6)、`NeoTvProjectShelf.test.tsx`(2)、`neoTvSkillOptions.test.ts`(3) 共 11 项通过。
- `tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- 合入本地 `dev` 后验证运行中的 `:5175` 页面画布顶栏无发布入口、控制台无报错。
- **边界**：未改 `src/billing/`、`src/canvas/workbench/`、`AiChatDialog.tsx`、`hono-api/`、`muse2api/`；未 `git push`。

---

## 章节画布流水线加载、双 500 与工作流卡死修复（CESH-88）

修复章节画布（`/projects/:projectId/chapters/:chapterId/canvas`）三处联动故障：流水线动态加载失败、执行状态同步与 AI 执行诊断双 500、工作流提交后长期停在 `queued / 等待执行`。

### 根因
- **共享主因（端口耗尽）**：`workflow-runtime-worker` 读取了共享 `.env` 中给 API 进程使用的 `WORKFLOW_RUNTIME_REMOTE_BASE_URL`，控制面把请求代理回自身形成递归，进程累积约 1.9 万条 ESTABLISHED 连接并耗尽本机临时端口；导致 Vite 代理请求 `EADDRNOTAVAIL`、Hono 查库 Prisma `P1001`（`/executions/:id/family` 与 `/agents/diagnostics` 偶发 500），以及浏览器动态 `import('./CanvasWorkbench')` 拉取失败。
- **工作流节点策略**：`agents-bridge-tool-policy.ts` 的本机可限制工具白名单缺少 `skill_candidates_page`、`retrieval_rank`、`knowledge_candidates_page`，工作流 `chapter-sequence-agent` 启动即被拒绝。
- **交付校验误报**：冻结意图契约声明 `unresolved` 阻塞项且交付模式为 `async_artifact / state_change` 时，模型无法执行副作用、以 response 自检说明冲突；原校验仅接受 `delivery.mode === "response"` 且 `unresolved` 为空的冻结契约，误报 `delivery_verification_missing`。
- **前端噪音**：画布固定执行卡片每 2 秒固定轮询，单次失败即弹出错误 toast，且成功后清空去重键导致抖动时反复提示。

### 改动
- **工作流运行时**：`createNodeWorkerEnv` 增加 `localExecutionDo` 选项，`workflow-runtime-worker` 显式固定进程内 `ExecutionDO` 命名空间，直线修复控制面自代理递归；补齐 `agents-bridge-tool-policy` 本机检索工具白名单与拓扑 / 策略单测。
- **交付校验**：`agents-cli` `delivery-contract.ts` 新增「冻结契约存在 unresolved 阻塞项」的 response 交付校验分支（仍要求 `report_delivery` 自检且逐字绑定最终正文），同步更新系统提示词与 `delivery-contract.test.ts`（含无自检仍失败、无阻塞项的产物交付不得冒充成功）。
- **前端同步**：`usePinnedWorkflowExecutionProjection` 改为基于 `resolveWorkflowExecutionSyncPollIntervalMs` 的指数退避轮询，连续失败 3 次才提示且同一执行同一错误只提示一次；流水线预取动态导入静默吸收失败，不产生未处理拒绝。
- **AI 执行台**：移除失效的 `8798` 默认诊断外链、`完整诊断` 按钮与过时文案；未配置 `VITE_AGENT_EVAL_DASHBOARD_URL` 时不再伪造端口链接。

### 验收标准
- [x] 流水线切换 `.tc-workbench` 正常渲染，无 `流水线加载失败` / 动态导入报错。
- [x] 打开「AI 执行台 · 当前章节」正常加载，`/agents/diagnostics` 200，无 500 与 `8798` 文案。
- [x] 章节画布 `/executions/:id/family` 200，右侧 AI 对话无 `执行状态同步失败` 红框。
- [x] `workflow-runtime-worker` 正常消费队列，工作流不再停 `queued`，节点推进至执行阶段。
- [x] 交付校验单测、受影响后端 / 前端单测、`hono-api pnpm build`、`web tsc --noEmit` + `vite build --mode production` 通过。
- [x] 合入本地 `dev`，仅重启受影响服务（`tapcanvas-api`、`agents-bridge`、`workflow-runtime-worker`、`tapcanvas-web`），Playwright 1440×900 实机截图验收。
- **边界**：未 `git push`；未改 `src/billing/`、`PortalAccountMenu.tsx`、`PublishModal.tsx`、`AiChatDialog` 视觉与 `muse2api/`；未泄露密钥 / Cookie / 数据库。

---

## 画布右侧「AI 对话」面板曜石紫黑 × 暖金视觉与错误提示重构（CESH-89）

全面美化画布右侧 `AiChatDialog` 面板视觉，并收敛重复的状态同步报错与失败提示；仅前端聊天 UI、对应样式与子组件，未 `git push`。

### 改动
- **面板容器与顶栏**：新增 `ui/chat/AiChatDialog.css`（仅深色主题覆盖旧灰暗样式）：曜石紫黑渐变面板 + 紫灰细描边；顶栏轻玻璃模糊、32px 图标触区整齐对齐；展开/聚焦态卡片改为零内边距分区布局。
- **消息层级**：用户消息改为右对齐深紫微光胶囊（隐藏冗余「你」徽标）；小 T 回复去掉旧版灰底厚卡片，改为开放式排版，对齐 `HomeMarkdown` 的深色标题、暖金左边框引用块、GFM 表格横向滚动、行内代码胶囊与围栏代码块；新增 `ChatCodeBlock` 提供语言标签与一键复制。
- **执行过程 / 工具调用**：`ChatTaskPlan` 改为紧凑折叠胶囊/时间线卡片，默认仅展示摘要与统计（如「当前阶段 · 动作执行 3.1s」「工具调用 1」），点击展开任务/工具步骤；进行中带暖金呼吸灯、耗时与统计。
- **底部输入区**：圆角 18px 输入卡 + 暖金微发光聚焦态；模型选择器与技能入口改为胶囊；发送/纠偏暖金主强调、停止柔和红；移除底部默认「仅支持点击发送…」冗余小字，状态提示仅在需要时展示。
- **错误提示收敛**：`usePinnedWorkflowExecutionProjection` 不再弹全局顶栏 toast，改为写入 `chatSyncAlertStore`，由 `ChatSyncAlertBar` 在对话面板内合并展示执行状态同步失败 / 任务状态同步诊断 / 状态待确认；支持展开技术细节与脱敏请求 ID（可复制）、一键重试、手动关闭；保留 CESH-88 的指数退避与连续失败 3 次才提示的降噪策略（终端状态卡片不再轮询，单次失败即提示一次）。底部不再重复「状态同步暂不可用…」长文案。
- **失败回合卡片**：新增 `chatFailureModel` + `ChatFailureCard`，失败/取消回合拆分为清晰中文原因、可选技术详情、脱敏请求 ID 折叠/复制与醒目暖金「重新生成」（复用上一轮用户消息重发）。
- **边界**：未改动 `src/billing/`、`PortalAccountMenu.tsx`、`src/canvas/workbench/`、`PublishModal.tsx`、`hono-api/`、`muse2api/`；未引入第三方依赖。

### 验证记录
- 单测：新增 `chatFailureModel.test.ts` 6 项；`AiChatDialog.interrupt-contract.test.ts`、`AiChatDialog.session-title-contract.test.ts`、`toolStepPresentation.test.ts`、`chatExecutionStage.test.ts`、`usePinnedWorkflowExecutionProjection.test.tsx` 共 24 项通过。
- 类型检查 `tsc --noEmit` 0 错误；`vite build --mode production` 通过（0 新增错误）。
- 合入本地 `dev` 并在 `:5175` 用 Playwright `1440×900` 完成实机截图验收：正常对话 Markdown / 表格 / 代码块、工具调用折叠态（「已完成：加载技能」+「当前阶段 · 动作执行」+「工具调用 1」）、失败重试卡片与局部同步告警条（含展开详情 / 请求 ID）。为稳定复现对话态，截图脚本通过接口拦截注入样例消息与一次模拟 SSE 工具调用事件，未改动运行时代码。

## 章节画布一键成片受限工具策略失配与画布验收（CESH-78）

修复章节画布（`/projects/:projectId/chapters/:chapterId/canvas`）点击「一键成片 → 生成本章视频节点（不自动生成视频）」时被 `agents_execution_tool_policy_unknown_tool`（`tapcanvas_book_chapter_get`）拒绝的问题，并处理实测过程中暴露的工具策略、实时目录与工作流运行时阻断。

### 根因
- **章节读取工具作用域失配**：`filmChatCommand.ts` 的章节一键成片受限策略固定声明 `tapcanvas_book_chapter_get`；手动新建章节为随机 UUID 且无 `source_book_id`，后端远程工具面按 `project` 作用域隐藏全部 `book_*` 工具，策略校验直接报未知工具。整本导入章节（canonical `book-<bookId>-ch<N>` 或已绑定 `source_book_id`）才有书籍工具。
- **`project_chapter_get` 参数回退缺失**：章节画布请求信封已绑定 `chapterId`，但 `tapcanvas_project_chapter_get` 仅读取 `args.chapterId`，模型仅凭上下文调用时容易因缺少参数报 `chapter_id_required`；`book_chapter_get` 已有 scoped 回退而它没有。
- **实时目录图片规格缺失**：Muse 运行时图片模型的 `imageOptions.resolutionOptions` 是 `{ value, label }` 对象数组，公共对话目录摘要的字符串归一化将其全部丢弃且缺少 `imageSize` 回退，导致模型看到「图片尺寸档位未声明」，无法提交 `tapcanvas_equipped_workflow_run` 所需的 `imageSize` 等必填规格（`1K`）。
- **工作流运行时与节点工具策略阻断**：① `workflow-runtime-worker` 读取共享 `.env` 中给 API 进程使用的 `WORKFLOW_RUNTIME_REMOTE_BASE_URL`，控制面把请求代理回自身形成递归并耗尽本机临时端口，排队执行停滞且波及 Prisma / Vite（与 CESH-88 同一主因）；② 工作流节点代理的受限策略使用 agents-cli 本机检索工具 `skill_candidates_page`、`retrieval_rank`、`knowledge_candidates_page`，但 Hono 可限制工具白名单未登记，`chapter-sequence-agent` 启动即被拒绝。

### 改动
- **前端受限策略按作用域生成**：`web/src/canvas/filmChatCommand.ts` 新增章节作用域推导（显式 `bookId` 或 `book-<bookId>-ch<N>` 判定）；导入书章节声明 `tapcanvas_book_chapter_get`，手动章节声明 `tapcanvas_project_chapter_get`。`useFilmLaunch.ts` 在派发前传入当前章节 `{ bookId, chapterId }`。
- **后端路由与运行时**：`agents-tool-bridge.routes.ts` 的 `tapcanvas_project_chapter_get` 在 `args.chapterId` 缺省时回退到已授权的请求信封 `chapterId`；`agents-bridge-tool-policy.ts` 白名单补入三个工作流本机检索工具；`node-env.ts` 新增 `localExecutionDo` 选项，`workflow-runtime-worker.ts` 显式固定进程内 `ExecutionDO` 命名空间，避免自代理递归。
- **实时目录投影**：`model-catalog.public-chat-summary.ts` 同时归一化字符串/对象形式的 `resolutionOptions`，并在缺少独立 `imageSizeOptions` 时按 Web 能力入口一致的回退规则投影可执行 `imageSize`。
- **测试**：更新/新增 `filmChatCommand.test.ts`、`agents-bridge-tool-policy.test.ts`、`task.agents-bridge.remote-tool-surface.test.ts`、`task.agents-bridge.prompt-specialists.test.ts`、`agents-tool-bridge.routes.test.ts`、`model-catalog.public-chat-summary.loader.test.ts`、`inprocess-worker-topology.test.ts`，覆盖手动/导入章节策略与真实执行面契约、仅生视频节点/完整成片指令、工作流本机工具与实时目录规格。

### 验证记录
- 后端受影响单测：8 个文件 273 项全部通过（含 `public-agents-chat.test.ts` 75 项）；`hono-api pnpm build` 通过（存量类型错误 131 条，无新增；工作区 `tsc --noEmit` 同为 131 条）。
- 前端受影响单测：3 个文件 11 项通过；`web tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- 本机 Playwright（1440×900，真实服务与 `muse-spark` / `muse-image-2.0` / `muse-video-2.0`）：

| 场景 | 结果 |
| --- | --- |
| 章节画布自由对话（结合本章提问） | 正常回复，7 次工具调用，无工具策略/裸错误码；截图 `F-free-chat.png` |
| 「一键成片 → 生成本章视频节点」（整章） | 修复后请求策略为 `tapcanvas_project_chapter_get`（无 `book_chapter_get`），小 T 2 次调用成功受理 `workflow-execution`，不再出现 `agents_execution_tool_policy_unknown_tool`；截图 `D1-film-root-turn-ok.png` |
| 整章 onlyVideoNodes 后续执行 | 根代理受理后 `chapter-sequence-agent` 成功；`chapter-assets-agent` 因本章全量规划产出约 36 万字符输入超出本地 `muse-spark` 单次请求承受范围，上游返回错误文本导致 `structured_output_submission_missing`（非工具策略错误） |
| 15 秒开头片段 + onlyVideoNodes | 根代理受理成功（`executionId: workflow-execution-b13037f3d74b2c64f647378619f571f52e29d249`）；`chapter-sequence-agent`、`chapter-sequence-project`、`chapter-assets-agent` 成功，画布从 2 节点推进至 9 节点（6 个参考图节点 + 1 个 `video` 节点 `Clip 1`，含完整视频提示词与资产引用，未提交视频生成/合成）；随后 `chapter-asset-preview` / `clip-media-pipeline` 因本地 `muse-image` 轮询超时（`muse 请求超时`）失败，与工具策略无关；截图 `E1-film-15s-root.png`、`G-free-chat-and-video-node.png` |
| 其余快捷入口巡检 | 文本节点成片、一句话成片、组节点成片均不携带受限 `executionToolPolicy`，走默认工具面；项目视觉入口工具要求 `project` 作用域，章节画布满足；确认无其他同类受限策略失配 |

- **边界**：未 `git push`；未改动 `muse2api/`、定价页文件（`BillingOrdersView.tsx`、`PortalAccountMenu.tsx`）或 `.env`；未打印密钥/Cookie/密码；本地验收将管理员生成偏好更新为当前实时目录可执行的 `muse-image-2.0` / `muse-video-2.0`（720p）。

---

## Somnia Studio 专属定价页 /pricing 与首页右上角会员入口（CESH-81）

按 CESH-77 审阅通过的设计方案与 CESH-80 落盘的三张透明 3D 图标，落地用户端独立定价页、首页右上角会员入口、双态收银台与账户中心收敛；未改动后端支付安全校验、`muse2api/`、`admin-web/` 与 `.env`。

### 改动
- **首页与门户主入口**：新增 `billing/PricingEntry.tsx`（34px 高、16px 皇冠、浅金描边胶囊、140–180ms 动效与减少动态效果模式），实现未登录「会员定价」、普通用户「会员 / 充值」、有效会员「会员 · 充值」三态；已登录入口位于签到礼盒与头像之间，会员态悬停 title 展示方案与到期日。登录前点击记录定价意图，登录成功后 `PortalRouter` / 独立 `PortalHeader` 续接进入 `/pricing`，取消登录留在来源页。`PortalAccountMenu` 改为受控菜单与互斥导航动作（先关闭菜单和旧弹层再导航/开层），用悬停锁防止 `click-hover` 延迟重开遮挡弹窗；`NeoHomePage.css` 对话顶栏右侧预留由 118px 调整到 244px，实测 1440 与 961 宽度下「转入画布」按钮与右上角入口保持 22.8px 间距。
- **独立 `/pricing` 路由与页面**：`RouteEntrypoint.tsx` 在路由分流前懒加载 `runtime/PricingRuntime.tsx`（Mantine 容器 + 通知）；`App.tsx` 提供兜底路由并把画布顶栏「会员 / 充值」与账户菜单入口接入带保存保护的跳转（未保存且无 flow 时先 `doSave`，失败留在画布，上传中确认，成功后带 `返回画布` 来源进入）；`utils/spaNavigate.ts` 新增 `openPricing` / `readPricingOrigin` / `returnFromPricing` / 登录意图工具，校验站内来源、记录滚动位置、`/pricing` 自身不入栈，来源缺失回 `/home`。新增 `billing/PricingPage.tsx`、`ProductCard.tsx`、`CheckoutDialog.tsx`、`useCheckout.ts`、`pricing.css`：复用 `billingApi.ts` 与 `presentation.ts`，还原曜石紫黑 × 暖金与顶部星轨、宋体标题、余额/身份胶囊、分类切换（全部方案 / 积分包 / 周期会员，`replace` 写 URL）、三张等高卡片引入 CESH-80 的 `pack-basic-coin.webp` / `pack-pro-coins.webp` / `member-crown.webp`、`pack_pro` 暖金描边 + 推荐角标 + 金色主按钮 + 每百积分单价锚点、3 条折叠问答、右侧「我的订单 / 积分账单 / 头像」入口、会员权益弹层；响应式 ≥961 三列、640–960 两列 + 通栏会员、≤639 单列无横向滚动，关键触区 ≥44px；商品与订单请求分离加载，卡片骨架、订单失败不隐藏在售商品，各自支持「重试」。
- **收银台双态（A 方案）**：保持未配置真实 ZPAY 商户号/密钥时的 503 安全拦截，不新增模拟支付接口。支付未开启：卡片可选、确认层可切换支付宝/微信、确认按钮禁用并紧邻显示「在线支付未开启」，零建单写入。支付已开启：按商品 ID / 版本 / 渠道缓存幂等键且同步锁防双击，桌面优先二维码 + 服务端校准倒计时、移动端优先跳转链接；沿用 2s → 2.5s → 5s 核实与回前台立即核实；PAID 显示「已支付，到账处理中」，仅 FULFILLED 显示「已到账 / 会员已开通」并派发 `somnia:credits-changed` 刷新账户概览、会员、订单与账单；退款/冲正状态优先禁付；有效会员卡标「当前」并改为「查看会员权益」。
- **账户中心收敛**：`BillingOrdersView.tsx` 移除旧选购网格，仅保留「我的订单」列表、续付收银台、核实与退款；`AccountCenterDialog.tsx` 将标签由「充值与订单」收敛为「我的订单」；`AccountCreditsView.tsx` 的「充值」按钮与订单空态「去充值」统一先关闭弹窗再跳 `/pricing`；`accountCenterBridge.ts` 新增 `requestPricing / onPricingRequest`，首页对话「积分不足 · 去充值」与技能购买弹窗「去充值」改为进入定价页；`/billing/return` 支付回跳恢复逻辑保持不变。
- **本机商品清理**：核对 `billing_products` 后仅将测试商品 `id=b156ab9d-5d91-4347-a4b2-849ccc8e84ba` / `sku=5000` / `version=1` 的 `state` 从 `LIVE` 更新为 `OFFLINE`；保留 `pack_basic`（基础积分包 ¥10）、`pack_pro`（进阶积分包 ¥50）、`member_monthly`（月度会员 ¥29）与历史订单快照，现 `state='LIVE'` 恰为三款正式商品。

### 验证记录
- 单测：`billing`、`portal`、`RouteEntrypoint.test.tsx`、`utils/spaNavigate.test.ts` 共 44 个测试文件 225 项全部通过；新增/更新入口三态、价格与每百积分单价计算、路由来源返回/来源校验/登录意图续接、支付未开启零写入、已开启幂等建单 / 扫码倒计时 / 2s→2.5s→5s 轮询 / PAID 与 FULFILLED 回执、订单收敛、订单失败不隐藏商品与分类切换等用例。
- 类型检查 `tsc --noEmit` 0 错误；`vite build --mode production` 通过（0 新增错误）。
- 本机 Playwright 实测（`localhost:5175`，真实后端与 `admin` 账号）：首页右上角入口位于签到与头像之间且不重叠；真实对话态顶栏 1440/961 宽度下按钮与入口组间距 22.8px；`/pricing` 三张 3D 图标 512×512 正常加载、三卡等高 366px、页面无商品 `5000`、无横向溢出；进阶积分包确认层按钮禁用并显示「在线支付未开启」；移动端 390×844 单列 358px 无横向滚动；账户中心「我的订单」无选购网格、空态「去充值」与积分账单「充值」关闭弹窗后留在 `/pricing`；`/billing/return` 保留本人订单恢复提示；游客直达 `/pricing` 显示登录门禁且不请求商品接口。
- **边界**：未 `git push`；未改 `muse2api/`、`admin-web/`、后端支付安全校验或 `.env`；未引入仓库原本没有的第三方依赖；未输出密钥、Cookie、密码或 `.env`。

---

## Multica 本地托管环境配置与用户端持久预览（CESH-90）

为仓库新增 Multica Local Environments 配置，让 Agent 可通过 `multica env start` 拉起跨回合持久保活的预览服务。

### 改动
- **`.multica/environments.toml`**：声明 `stack`（label「Somnia 全套托管环境」）、`app`（label「Somnia 用户端全栈」）、`admin`（label「Somnia 商业化管理端」）与 `muse`（label「Somnia 号池 muse2api」），均以 `http://localhost:$MULTICA_PORT` 为 `url` / `ready`（`muse` 的 `ready` 为 `/readyz`），`ttl = "24h"`。
- **`scripts/multica-env.sh`**：`app` 模式在同一进程组内顺序拉起 `agents-bridge`（`MULTICA_PORT+2`）、`tapcanvas-api`（`MULTICA_PORT+1`）、`workflow-runtime-worker` / `async-image-worker` / `inprocess-worker`（workflow 控制端口 `MULTICA_PORT+3`）与 `tapcanvas-web`（`MULTICA_PORT`），等待健康检查与就绪文件后进入前台进程巡检；收到 `SIGTERM`/`SIGINT` 或子进程退出时统一回收。通过环境变量覆盖 `.env` 固定端口（`PORT`、`AGENTS_BRIDGE_*`、`WORKFLOW_RUNTIME_*`、`TAPCANVAS_API_INTERNAL_BASE`、`LOCAL_ASSET_PUBLIC_BASE_URL`、`CORS_ALLOWED_ORIGINS`），复用共享 PostgreSQL `:5432`、Redis `:6379`、muse2api `:18610`；`workflow-runtime-worker` 使用自身 `localExecutionDo` 避免自代理递归。不调用 `start.sh` 的 `spawn_detached`、`setsid` 或 `nohup`。
- **`stack` 全套托管模式**：在 `app` 基础上增加 `admin-web`（`MULTICA_PORT+4`，Vite `/api` 代理自动指向同组 `API_PORT`）与托管 `muse2api`（`MULTICA_PORT+5`，Rust Noise worker `MULTICA_PORT+6`）；`tapcanvas-api` 的 `MUSE2API_BASE_URL` 与兜底网关 `AGENTS_API_BASE_URL` 自动指向同组号池，全部子服务留在同一进程组并由脚本统一回收（退出时按托管专用 Rust 端口兜底清理 Noise worker，不触碰本机 `:18619`）。
- **`muse` 独立托管模式**：`muse2api` 使用 `MULTICA_PORT` 与 Rust 端口 `MULTICA_PORT+1`；托管号池使用独立数据目录 `/tmp/somnia-multica-muse-<MUSE_PORT>`，首次启动从主检出只读快照 `muse2api.db`（sqlite3 `.backup`，不可用则回退 `accounts.json`）及小型 JSON 配置，不写主检出的号池数据库、不停止本机 `:18610`。
- **启动前置自检**：`ensure_shared_infra` 校验 PostgreSQL `:5432` 与 Redis `:6379`（未运行且数据目录存在时按 `start.sh` 方式拉起，失败即报错）；`ensure_hono_secret_defaults` 在 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY` 缺失或为占位值时本地生成并写回（不打印值）；`admin-web/.env` 缺失时从 `.env.example` 生成；`ensure_muse_ready` 校验 muse2api 虚拟环境、`.env` 中的 `MUSE2API_KEY` 是否存在及 Rust worker 可执行文件。
- **worktree 兼容**：`resolve_runtime_root` 在独立 worktree 缺少 gitignored 的 `node_modules` / `.env` / `dist` 时回退到主检出（git common dir 所在目录）；仅在依赖确实缺失时执行 `pnpm install --frozen-lockfile` / `pnpm build` 或从 `.env.example` 复制占位配置。脚本与日志不输出 `.env`、密钥或 Cookie。
- **`admin-web/vite.config.ts`**：代理目标优先读取 `process.env.VITE_API_PROXY_TARGET`，默认仍为 `http://127.0.0.1:8788`。
- **文档**：`README.md` 与 `docs/QUICKSTART.md` 补充 `multica env start stack|app|admin|muse`、端口派生表、前置自检与托管号池数据隔离说明。

### 验证记录
- `multica env start stack` 就绪并保持在线，详见 Issue CESH-90 评论中的实测 URL、日志与停止方式；旧 `app` 预览已停止。
- 用户端 `/`、`/pricing`、`/api/health/ready`，管理端 `/` 与经代理的 `/api/health/ready`，托管号池 `/readyz`，`agents-bridge /health` 均返回 200；托管日志无异常报错与密钥泄漏。
- **边界**：未 `git push`；未改动业务逻辑（仅管理端 Vite 代理读取环境变量的 1 处兼容），未改动 `muse2api/`、主检出 `.env` 或号池数据库。

## 恢复 Docker 统一栈、重写 tapcanvas/AGENTS.md 与清理上游过时文档/备份分支（CESH-94）

依据 CESH-84 只读审计的 P1 条目（#2/#3/#4/#5/#20/#21）与负责人拍板，恢复根级 `docker-compose.yml` 的完整可构建链路（B2）、重写 `tapcanvas/AGENTS.md` 并清理/归档上游过时文档（B1）、安全清理本机旧备份与已合入分支（B11/B12）。全程未改动任何业务源码（`web/src`、`hono-api/src`、`admin-web/src`、`muse2api/src`、`agents-cli/skills`），未 `git push`，未触碰在线托管服务。

### 改动
- **B2 · 恢复构建输入**：以 `85a0826~1` 为参考、按现行架构重写 6 个被 CESH-30 误删的文件——`tapcanvas/apps/hono-api/Dockerfile`（`postgresql-client-16→15` 对齐 PG15、`libgl1-mesa-glx→libgl1`（bookworm 已无前者）、`PNPM_STORE_DIR` 与 compose 的 `pnpm_store:/app/.pnpm-store` 同路径、CMD 改为 compose 同款 `prepare-container-start && node dist/main.js`、去掉 daocloud syntax 指令与 `admin-web`/`muse2api` Dockerfile 风格一致）、`Dockerfile.agents-bridge`（补 `APT_MIRROR` 构建参数）、`docker/agents-bridge-lb.haproxy.cfg`（原样恢复）、`scripts/prepare-container-start.mjs`（build 产物列表改为与 `scripts/build.mjs` 六个 entryPoints 一致，移除已删的 `codex-remote-builder.ts`，`sql/patch→sql` 整目录指纹）、`tapcanvas/apps/web/Dockerfile` + 新建 `web/nginx.conf`（对齐 vite 四条代理 `/api`、`/public`、`/assets/local`、`/assets/muse`）、`tapcanvas/.dockerignore` 与 `hono-api/.dockerignore`。
- **B2 · 清理 compose**：移除 `media-worker` 服务（与 B3 对齐），`api` / `credit-finalizer-worker` / `workflow-runtime-worker` 的 `MEDIA_WORKER_GRPC_ADDR` 显式置空（防 `env_file` 透传旧值，代码未设即走本地 ffmpeg）并移除 `workflow-runtime-worker` 对其的 `depends_on`；移除 CDP 残留 `MUSE2API_CHROMIUM` / `MUSE2API_CDP_PORT`（muse2api 代码已有同值默认）与悬空注释；`postgres` 镜像 `pg16→pg15` 对齐 `start.sh` 的 `postgresql@15`；删除上游单服务 `muse2api/docker-compose.yml`。服务 13 → 11。
- **B2 · 对齐配置与文档**：`.env.example` 补 `SETTINGS_ENCRYPTION_KEY`（32 字节主密钥，`docker-deploy.sh init` 自动生成）、`pg16→pg15`、删 `MUSE2API_CDP_PORT`、补"本地路线读 `apps/hono-api/.env`"定位说明；`docs/docker-deploy.md` 整篇重写（双路线对照、11 服务构建输入表、`SETTINGS_ENCRYPTION_KEY` 说明、两条路线不可同时运行的端口冲突提示）；`README.md` Docker 章节去掉 media-worker 并补端口冲突提示、文档导航改指 `docs/history/`；`spec.md` 定案 7 由「统一走宿主机」改为「双路线并存」。
- **B1 · 重写 `tapcanvas/AGENTS.md`**：433 行 / 42.9 KB 上游描述（含 `GPT-5.1 running in Codex CLI`、`/Users/libiqiang/...` 本机路径、Cloudflare Workers/wrangler 指引）→ 67 行 / 5.8 KB Somnia Studio 子仓约定：端口 5175/8788/8799/18610、PG15+Redis、纯协议 Muse 号池、按改动范围的局部验证命令表、与根 `spec.md`/`roadmap.md` 的真源关系。
- **B1 · 删除/归档**：删除 6 份上游文档（`tapcanvas/docs/README.zh-CN.md` 41 KB、`README.md`、`AI_RUNTIME_ARCHITECTURE.md`、`tapcanvas-high-level.architecture.json`、`AI_VIDEO_REALISM_GUIDE.md`、`apps/web/DESIGN.md`，共 90 KB / 1,804 行）；`docs/security-and-cleanup-report.md`、`spec-home.md`、`spec-admin-web.md` 移入 `docs/history/` 并修正 `README.md` / `roadmap.md` / `spec.md` 引用；`tapcanvas/.tapcanvas/context/GLOBAL_RULES.md` 解除跟踪并加入 `tapcanvas/.gitignore`（服务读取的是 `process.cwd()/.tapcanvas/`，该文件位于 `tapcanvas/` 根、非运行时必需）；`tapcanvas/README.md` 文档导航改指 `AGENTS.md` 并移除两条死链。
- **B11 · 本机旧备份**：删除主仓 `data/backups/`（20 MB，4 个 12-24 快照：CESH-23 预部署 dump 与 CESH-37 重启前备份，未入 Git）；保留 `data/pgdata`、`data/redis`、`data/dsh-home`、`tapcanvas/.pnpm-store/`（1.2 GB）与 `muse2api/rust-worker/target/`（321 MB）。
- **B12 · 本地分支**：对 67 个 `agent/*` 本地分支做三层判据干跑（dev 祖先 / `git cherry` patch-id 全等 / 改动文件 blob 与 `merge-tree` 零增量），仅删除 6 个零歧义已合入且未被任何 worktree 占用的分支：`agent/deepseek/cesh-89`（dev 祖先）、`cesh-70`、`cesh-71`、`cesh-74`、`cesh-93` 与 `agent/gpt/cesh-80`（cherry 全等 + 逐文件 blob 一致或 `merge-tree` 结果树 == dev 树）。保守保留：7 个 cherry 全等但 dev 后续演进同文件、`merge-tree` 冲突的分支（`cesh-67/72/73/75/81/87/88`）；35 个与 `dev`/`main` 无共同祖先（独立根 `ccfe7c5`）无法用合并判据确认的旧分支；`cesh-90`（某 worktree 的 detached HEAD）与全部 worktree 占用分支。`dev`、`main`、`dev-legacy-backup`、`feat/*`、`origin/*`、全部 `backup/*` Tag 与 `v1.0-cdp-headless` 未动。

### 验证记录
- `docker compose config --quiet` 通过（Compose v5.3.1，临时 env 文件，未拉起任何容器）；解析 JSON 后逐项核验：5 个 Dockerfile 的 build context / dockerfile / 全部 `COPY` 源（含 `Cargo.lock*` 通配）100% 存在；compose 引用的 Dockerfile、haproxy/nginx 配置、`prepare-container-start.mjs`、`validate-tapcanvas-runtime.mjs`、agents-cli bootstrap 复制源、`packages/`、两份 hono-api 契约文件等 80 个构建/配置/脚本路径全部存在（`data/*` 运行时目录由 `init` 创建、已 gitignore，不计入）。`postgres` 镜像在未设 `POSTGRES_IMAGE` 时解析为 `docker.io/pgvector/pgvector:pg15`。
- `node --check` 通过 `prepare-container-start.mjs`；`bash -n` 通过 `docker-deploy.sh`。
- 新 `tapcanvas/AGENTS.md` grep `Codex|GPT-5|/Users/|libiqiang|beqlee|Cloudflare Workers|wrangler|graphify|agents-world` 零命中。
- `git check-ignore` 确认 `tapcanvas/.tapcanvas/` 忽略生效且 `artifacts/` 等既有规则未受影响。
- **未做**：Docker daemon 本机未运行，未实际 `docker compose build` / `up`；`RUN --mount=type=cache` 与 `libgl1`、`postgresql-client-15` 的 apt 包名按 Debian bookworm 与 pgdg 仓库口径核对，未实测构建。

---

## 章节流水线的素材重试、回执同步与视频预排（CESH-103）

### 数据与行为

- 现场首轮 6 项图片在任务表内均因 Muse 请求超时失败。5 张占位卡没有收到终态。章节预览的失败项嵌在管线步骤中，分镜管线又引用同一张图。最新执行的顶层节点列表无法直接对应卡片的运行时 ID。恢复执行已产出 6 张图，分镜管线仍保留了 4 项旧失败记录。
- 继承已有的管线步骤解析、同阶段批量恢复及图片终态回填。读写章节时按所有者、特效和任务身份核对结果。原图和重试卡均可收敛，章节内新旧执行按执行族对账，保留本地编辑和已成功的版本。工作流结束后仍有图片在途时继续核对。
- 只在明确点击重新生成，或恢复请求尚未提交且找不到原失败回执时，允许独立生成。服务端核验已保存节点、执行族、父任务终态及后继版本，按父任务确定新版本身份，沿用原有图片提交的原子认领。禁止在工作流活跃、身份冲突或提交结果不明时自动重发。失败信息使用中文，排除内部标识。
- 预排 Clip 缺少冻结模型合同时，首次提交按保存的模型读取实时目录，继续校验时长、模式和参考图数量。引用沿同一素材的重试链取最新成功图，失败版本不能挤掉有效参考图。号池无健康账号且无繁忙或排队任务时，独立重生成和预排视频在认领前给出可重试提示。
- 并行实例曾因旧实例遗留 PostgreSQL 会话锁而阻塞章节加载。章节及分镜表初始化、同项目章节创建改用同一事务连接的 advisory lock，提交或回滚时释放。初始化成功标记仅在事务提交后设置。

### 2026-12-30 真实页面验收进度

Playwright 操作《我做的魔法卡牌绝无问题！》第 1 章。任务分支的 Web 和 API 连接本单托管服务，未改写数据库或伪造产物。

| 步骤 | 已验证 | 未完成 |
| --- | --- | --- |
| 1 故事剧本 | 1/1，展开查看原章正文 | — |
| 2 角色与场景 | 6 张已有成功图在画布和流水线均解码为 2048×1152。哥布林卡重新生成及失败重试都提交到真实任务，收到上游 401 后结束转圈，保留旧图 | 新版本生成成功待复验 |
| 3 分镜设计 | 1/1，展开 Clip 1 的 15 秒、8 个镜头 | — |
| 4 视频片段 | 点击阶段生成和单卡重试，通过模型与四张参考图校验。号池无可用账号，提交前返回中文提示，保留待生成状态 | 真实视频生成及播放 |
| 5 最终成片 | 无片段时页面提示先生成所有视频片段 | 实际合成、持久化、刷新播放 |

共享与本单号池的上游会话均已失效。账号恢复后须在本章重新验证，禁止使用其他章节的成品替代。
