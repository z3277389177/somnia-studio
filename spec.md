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
- 持久任务账本、工作流执行内核、对象存储读写；未配置对象存储的 Node 运行时降级为本地资产目录（`GET /assets/local/*`）。
- 管理端接口（用户、项目、模型目录、首页配置等）。
- 对话计费：回合产出有效回复才按模型单价结算，上游失败、超时、异常与判定失败全额解冻预扣积分（CESH-33）。

### 模型网关与号池
- `tapcanvas/apps/hono-api` 直连 Muse 号池（CESH-13）：对话、生图、生视频、模型目录与就绪探测统一以号池为唯一上游；模型启停与积分定价由 hono-api 自有数据维护。
- `muse2api/`：CDP 号池反代，提供 OpenAI 兼容接口与管理台；管理台自 v1.6.20 起使用独立登录页（CESH-37）。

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
- `POST /assets/upload` 在未配置对象存储时写入本地资产目录并落库，返回 `/assets/local/<key>` 可访问地址；用户端开发代理补上 `/assets/local` 同源反代。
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

#### 登录报错、短页页脚与失败回合计费（CESH-33）

三处用户可感知的问题，由 CESH-33 在独立分支修复，随 CESH-38 与阶段一清理（CESH-30）一起合入本地 `dev`。

功能清单：
- 登录报错：`POST /auth/login` 的账号或密码未填返回 `400 请输入账号和密码`（`code: login_credentials_required`）；其余校验不过（长度、格式）与账号不存在、密码不匹配同为 `401 账号或密码错误`，不带校验明细。用户端把没有业务错误码的 400 / 401 一律显示为「账号或密码错误」，登录按钮只在提交中禁用。
- 页脚：`.tc-portal-scroll-area` 与 `.prompt-library-page` 改为纵向 flex，内容不足一屏时 `.neo-portal-footer` 沉底，背景透明加细顶边框；内容超过一屏时照常随内容滚动。`.canvas-hub-main` 与 `.prompt-library-page__content` 不再保留整屏 `min-height`。
- 计费：`handlePublicAgentsChatRoute` 只在回合产出有效回复（`isBillableChatTurn`：判定不是 failed，逻辑任务不是 failed / cancelled）时 `settleChatBilling`；上游失败、超时、异常、未启动即被拒绝，以及以失败判定结束的续跑窗口都改为 `releaseChatBilling`。

本期不做：
- 用户主动中断（`chat_turn_user_interrupt`）的回合仍按模型单价结算：模型已按请求执行过，否则可以看完全文再中断免单。

验收标准：
- [x] hono-api 路由级计费单测覆盖成功结算、上游 502 / 超时解冻、失败判定解冻、执行器不可用解冻与在飞拒绝解冻；web 单测覆盖登录报错文案、空账号提示与带错误码时保留服务端说明。
- [x] 类型检查与构建通过；CESH-38 在合入后的本地 `dev` 复跑上述单测（hono-api 13 条、web 11 条）与 web `tsc --noEmit`、生产构建，全部通过。
- [x] 本机 `dev` 合入并重启后实测（CESH-38）：`POST /auth/login` 传 5 位短密码返回 `401 账号或密码错误`，登录层显示同样文案；未登录的 `/canvas`、`/assets`（1280×800）页脚底边与视口底边重合。
- [ ] 负责人确认：用户主动中断的回合是否也改为不扣积分。

### 独立管理端
- `admin-web`（Vue 3 + TS + Element Plus）：从用户端剥离后台功能，对接号池与全量后台接口。

### 上游遗留模块去留定案（CESH-24 审计 8.2 节，2026-12-24 定案）

清理任务（CESH-30、CESH-31 及之后）以这张表为准。审计全文见 CESH-24 交付的 `docs/full-codebase-audit-and-cleanup-plan.md`。

| # | 模块 / 方向 | 决定 | 执行边界 |
| --- | --- | --- | --- |
| 1 | Codex 宿主机控制面 | A · 下线删除 | 阶段二整体删除 `modules/codex/`（19 文件 22 路由）、用户端约 2,900 行及 `/preview/:id`、`scripts/codex-remote-builder.ts`、`.codex-redis-proxy.cfg`、`@vercel/sandbox` |
| 2 | 上游模型架构 | A · 仅保留号池 | 阶段二下线旧多供应商 `/models/*` 17 条路由与特定厂商请求分支（Kling / 云雾 / 语音等），收口到 `muse2api` 号池模型与积分定价 |
| 3 | 商业化路线 | B · 完整商业支付方向（当前先不做） | 本期不做支付开发；保留商品 / 订单 / 积分账本的演进位置，不误删基础积分 / 签到 / 会员骨架 |
| 4 | 小说改编工作台 | A · 保留核心，仅删死接口 | 保留书籍上传 / 解析 / 分镜 / 角色卡核心（衔接桌面端方案 B）；阶段二仅删 22 条死接口 |
| 5 | 社区评论与付费技能市场 | 待定（暂不动） | 严禁删除或大改，保持现状等待后续定夺 |
| 6 | `muse2api` 更新策略 | 先保持现状 | 严禁改动或提交 `muse2api/` 目录及其未提交升级文件 |
| 7 | 部署形态（Docker） | B · 清理 Docker | 清理仓库内冗余 Docker Compose / Dockerfile / `docker/` / `deploy.*`，统一走宿主机脚本部署路线（CESH-30 已执行，`muse2api/` 自带的不动） |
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
- 上游老文档、部署脚本、CI 与 Docker：删除 33 个文档 / 脚本文件与 25 个 Docker 资产（`muse2api/` 的除外），`package.json` 去掉对应失效脚本。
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

依据 `CESH-43-spec.md` 第 2–6、8.2、8.3 节，在任务分支 `agent/deepseek/cesh-44-89f6540add41` 落地阶段 1（`S1-1 ~ S1-5`）与 `hono-api` 侧 `S2-6`。仅改动 `tapcanvas/` 与根目录文档；未改动 `muse2api/`，未 push，未重启本机服务。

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

## 阶段 2 实施：号池自愈、热页面复用、双气泡根治与取片优化（CESH-45）

依据 `CESH-43-spec.md` 第 2.4、3.3、7、8.3 节，在任务分支 `agent/deepseek/cesh-45` 落地 `muse2api` 侧 `S2-1 ~ S2-5`。仅改动 `muse2api/`（`app.py`、`config.py`、`engine.py`、`store.py` 与测试）；未改动 `tapcanvas/` 与文档，未 push，未重启本机服务。

- **S2-1 解绑秒判与连续失败熔断器**：`engine.py` 识别解绑 / 登录引导等致命页面文案，命中即抛 `MuseAuthError`，不再等 12s 首轮重导航；`store.py` 新增 `consecutive_failures` / `cooldown_until` / `cooldown_reason` 与阶梯冷却（连续 2 次冷却 5 分钟、3 次 30 分钟、4 次及以上 6 小时），失败刷新 `last_used`；对话与生成按实际使用账号记账，成功清零；新增只读页面健康探针与告警字段；`MUSE2API_ACCOUNT_BREAKER` 默认开启，清除冷却接口一并清除熔断状态。
- **S2-2 免强制续签、热页面复用与对话独立额度**：切号仅对状态未确认的账号强制续签，10 分钟内已续签账号直接复用；按账号缓存热页面（跨线程、带锁、代理 / 账号校验、空闲 TTL 600s、上限 4、异常即销毁）；对话改用独立 `CHAT_LOCK`，不再被媒体任务占满 `GEN_LOCK`；新增 `MUSE2API_PAGE_REUSE` / `MUSE2API_PAGE_IDLE_TTL` / `MUSE2API_MAX_HOT_PAGES` / `MUSE2API_CHAT_CONCURRENCY`。
- **S2-3 对话双气泡根治**：`_POLL_CHAT_JS` 只取最内层助手气泡并写入 `data-m2a-id`；`_chat_stream_turn` 按气泡 id 追踪增量，同气泡回退只对齐不重发，切换时按归一化相似度判重；新增气泡切换 / 回退诊断日志，单测覆盖同内容切换、新内容切换、文本回退与分组容器。
- **S2-4 真实接单文案与取片阶段进度透传**：助手状态文本经白名单、黑名单、内部指令标记过滤与首句截断后随 `on_progress` 上报 `stage` / `status_text`；成片出现 / 领取前补报 `fetching(80)` 与 `downloading(85)`；`/v1/videos/{task_id}` 与 `/v1/images/tasks/{task_id}` 透出 `stage` 与 `status_text`，纳入进度节流且保持原 `status` / `progress` 语义兼容。
- **S2-5 视频取片改 CDP 下载与对话收尾消抖**：视频成片优先经 CDP 下载目录落盘（页内 `fetch` blob + `<a download>`，判定 `.crdownload` 完成），超时 / 失败回落 `extract_bytes`；对话在已见过 Stop 且同一气泡连续 3 次不变时收尾，未见过 Stop 仍保留 10 次消抖；`_pace_text` 单次大块文本额外拖字封顶 120ms。

验证记录（任务分支 worktree）：
- 新增 5 个独立测试脚本全部通过：`test_account_breaker.py`、`test_chat_bubble_dedup.py`、`test_page_reuse.py`、`test_progress_status.py`、`test_video_cdp_download.py`；`test_release_integration.py` 同步更新。
- 未重启本机服务、未在真实浏览器 / 号池上跑端到端，未合入本地 `dev`。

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

- [x] 完成 `tapcanvas/` 与 `muse2api/` 全量安全后门与外连域名审计，产出 `docs/security-and-cleanup-report.md`。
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
