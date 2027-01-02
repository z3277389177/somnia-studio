# Somnia Studio 规格说明

## 目标

构建 AI 无限画布、对话、生图与生视频创作中转平台：用户端提供无限画布与对话式创作，后端直连自建 Muse 号池，做到模型可配置、资产可追溯、计费可核对。

## 功能清单（现状）

### 用户端（`tapcanvas/apps/web`）
- 无限节点画布与创作流水线双视图，支持图片、视频、文本节点编排；流水线为五阶段生产看板——顶部阶段进度条、角色/场景卡的锁定·引用·来源徽标、分镜关键帧条、每步空态主动作与「画布｜流水线」文字分段切换（CESH-122）；字幕与视频合成器；作品广场与提示词灵感库。
- AI 对话与 Agent 工作流（Skills、MCP、子代理），支持剪贴板粘贴参考图（截图 / 复制文件）与发送草稿状态协同。
- 首页分空态创作台与沉浸式对话态：对话 / 生图 / 生视频结果进入同一条消息流，输入框停靠底部，`/home?conversation=<sessionKey>` 恢复会话；首页纯对话走轻量直连号池（`TAP_HOME_CHAT_DIRECT`），小 T 回复以 Markdown 渲染。
- 双轨分轨工作区：左侧栏常驻「最近对话」（新建、切换、重命名、删除），对话内的参考图与生图 / 生视频结果完整持久化；画布、对话、素材分别归入「我的画布」「创作对话」「我的资产库」，三者可互相带入。
- 邮箱验证码注册、登录与找回密码：门户右上角未登录并排「登录」「注册」，已登录为账户菜单（个人中心、签到、切换账号、退出登录）；`/login`、`/register`、`/forgot-password` 直达对应视图。账号密码登录失败统一提示「账号或密码错误」。
- 中性科技灰视觉 2.0（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA + 琥珀金积分强调）覆盖门户、账户中心、登录注册、无限画布与管理端（CESH-116），配套图标、氛围背景、起步卡与技能封面素材（CESH-117）；画布右侧 AI 对话面板与历史暖金消息排版保持兼容。
- 专属定价页 `/pricing` 与首页右上角「会员 / 充值」入口；账户中心「我的订单」提供收银台、继续支付与退款申请；门户公告横幅与首页弹窗。
- 音色库 `/voices` 已下线（CESH-161）：当前平台未接入语音合成引擎，门户「音色库」导航与页面、画布音频节点的豆包选音 / 语速 / 音调 / 响度与声音克隆 UI 一并移除；历史书签访问 `/voices` 回退门户首页并把地址栏落到 `/home`。
- 创作记忆 `/memory`：浏览、搜索、编辑、归档、删除 Somnia 在对话与画布里沉淀的记忆，一键引用到新对话或新画布（CESH-131）；画布任务收件箱的记忆镜头提供「管理全部」入口与单条复制。
- 3D 导演台顶部提供运镜 / 光影预设快捷菜单，成片上传与工程下载在导演台内显示宿主进度与可行动的错误说明（CESH-131）。
- 游客轻量官网 `/`（CESH-128）：未登录访问根路径呈现电影级落地页（极简导航、交互式四能力演示窗、精选成片放映室与页内试看、复用公开定价数据的透明计费区、收尾 CTA），登录 / 注册在页内浮层完成；已登录访问 `/` 自动进入 `/home` 工作台。
- 画布底部工具栏「视觉方向」工作室（CESH-130）：项目角色资产按默认 / 变装 / 神态姿态 / 群像 / 声音锚聚合成定妆板并读出四视图定妆合同；画布出图 / 项目风格 / 风格预设 / 对比生成结果最多 4 方案并排比较；选中方案一键锁定为项目风格、本章风格或交给小T 编译新的项目视觉圣经版本，不改画布 AI 生图默认画风与提示词。

### 独立管理端（`admin-web/`）
- Vue 3 + TS + Element Plus 单管理员后台：用户、项目、技能与节点预设、号池与告警、模型与定价、系统设置（十组配置，发布即生效）、商品与权益、订单与退款、对账与差异、积分总账、公告与站内通知、门面与模板、作品审核、会话与操作日志、请求追踪。

### 后端（`tapcanvas/apps/hono-api`）
- 用户、团队、积分计费、API Key 与 Public API；持久任务账本与工作流执行内核；async-image / workflow-runtime / inprocess 三个 worker。
- 对象存储暂未启用：上传落本地资产目录 `tapcanvas/assets/public/`（`GET /assets/local/*`），Muse 生成媒体经同源代理 `/assets/muse/*` 流式转发号池媒体。
- 对话计费：回合产出有效回复才按模型单价结算；上游失败、超时、异常与判定失败全额解冻预扣积分；用户主动停止时未产出首 token 全额退回、已产出首 token 正常结算。
- 商业化：ZPAY 在线支付（异步通知、主动查单、幂等履约发分、整单原路退款）、CSV 对账与差异案件、周期会员与邀请奖励预算、全站公告、分群站内通知、门面版本与作品审核、号池真实探活与告警。公众收款默认关闭，由管理端 G08 渠道开关控制。

### 号池（`muse2api/`）
- `hono-api` 直连 Muse 号池：对话、生图、生视频、模型目录与就绪探测统一以号池为唯一上游；模型启停与积分定价由 hono-api 自有数据维护。
- 号池管理路径在反代剥离 `/api` 前后均跳过完整 HTTP 调试日志。请求追踪保留状态码和请求 ID，遮盖结构化 Cookie、令牌和连接码字段，保留 `cookie_count` 等非敏感计数。
- 浏览器扩展一键导出/导入 Muse Cookie（CESH-110）：`hono-api/assets/muse-cookie-extension/` 内置 Chrome MV3 扩展（`GET /admin/muse-pool/extension.zip` 用 Node 内置 zlib 实时打包，Docker 镜像同步内置），扩展用 `chrome.cookies` 读取当前窗口 `muse.ai` 含 HttpOnly 的 `hatch_sess` / `hatch_vml`，提供「一键复制 Cookie」与「一键导入到 Somnia 管理端」；后者由管理端 `POST /extension/token` 签发 15 分钟 HMAC 短时令牌并封装为 `somnia-ext:` 一键连接码，扩展 `POST /extension/import`（唯一跳过全局 Origin 守卫的入口，CORS 仅放行 `chrome-extension://` 与 loopback），Hono 验签并查库确认管理员有效后转发 `POST /admin/accounts`，`MUSE2API_ADMIN_KEY` 不出 hono-api。管理端「Muse 号池」工具栏提供「扩展导入」弹窗（下载 ZIP + 生成/复制连接码 + 倒计时）。
- `muse2api/`：HadesDev99/muse2api 纯协议版号池服务（Python FastAPI + Rust Noise worker `:18619`，热路径零 Chromium），提供 OpenAI 兼容接口；管理面由管理端经 header 管理 Key 转发 `/admin/*`，双 Key（`m2a_` 生成 / `adm_` 管理）严格隔离。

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
- [x] 真实凭证复验发信：Resend 通道已由 CESH-64 以真实凭证试发 `ACCEPTED`（SMTP / 阿里云本机未配置）。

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
- 左侧栏左下角移除已登录态的账户行（头像、昵称、积分与下拉菜单），登录前后的底部停靠区一致，只有「领积分（签到·邀请）」与「更新日志」（后者已由 CESH-72 移除，现只剩「领积分」）；账户菜单的 `sidebar` 变体及其样式、单测一并清理。
- 「领积分」：未登录呼起登录层；已登录关闭移动端抽屉，并请求右上角账户菜单打开它持有的个人中心「赚取积分」页（每日签到与邀请好友），签到后的积分与右上角菜单保持同步。
- 账户中心、签到、切换账号、退出登录统一由门户右上角的账户菜单提供（移动端为顶栏账户菜单）：菜单内「账户中心」「赚取积分」「退出登录」，「签到有礼」按钮一键签到，账户中心的「切换账号」页经「添加账号」唤起登录层换成另一个账号。

本期不做：
- 左侧栏「领积分」的一键签到：一键签到保留在右上角账户菜单的「签到有礼」按钮与「赚取积分」页。

验收标准：
- [x] web 单测覆盖侧栏底部入口在登录前后的行为、账户菜单响应外部打开请求与右上角「签到有礼」一键签到，`tsc --noEmit` 0 错误，生产构建通过。
- [x] 桌面端 `/home`、`/canvas`、`/assets`、`/neo-tv`、`/prompts`、`/skills` 与移动端抽屉在已登录状态下均可经账户菜单进入个人中心、签到、切换账号与退出登录。
- [x] 本机 `dev` 合入并重启 `tapcanvas-web` 后，已登录首页截图确认左下角无账户行、右上角账户菜单正常。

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
- [x] 号池真实出字：`muse-spark` 经 `:8788` 与直连 `:18610` 均已真实出字（CESH-47 / CESH-64 / CESH-73 实测，记录见 `docs/history/acceptance-logs.md`）；原被上游解除关联的账号 `e4cc5224e572` 另见 `roadmap.md` 待办。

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
- `seedance-*` 16 个技能包与 `gpt-image-2-gen`：被 `tapcanvas-video-prompt-writer`、`tapcanvas-style-pack` 等自有技能引用，号池视频 / 生图模型的底层来源无法从代码确认，是否删除待负责人定。只删了与本项目无关的个人写作技能包 `khazix-writer`。（`seedance-*` 16 个技能包已由 CESH-96 实测适配为 Somnia Studio 可用并保留，`gpt-image-2-gen` 去留仍待定。）
- 技能案例的 38 段演示视频（约 600 MB）不适合入库，仍指向远程文件服务器，只在点开案例播放时请求。（38 条上游外链与案例播放器已由 CESH-97 移除，技能卡片回退为「N 人使用」。）
- 已下线模块独占的数据表与 Prisma model（14 个，清单见 `docs/history/acceptance-logs.md` 的 CESH-31 节），以及运行时自建的 `dreamina_*` 表。
- 用户端仍写死的历史模型键（`gpt-image-2`、`minimax-h3` 等：默认生成偏好、图片编辑动作；邀请海报已随 CESH-97 删除 `src/promo/` 一并移除），替换成号池模型需要逐项实测。
- 目录名、包名、环境变量前缀、请求头 `X-TapCanvas-Source`、MCP `serverInfo.name` 与工具名等内部契约，面向模型的英文工具描述和代码注释里的 TapCanvas。
- 社区评论、作品广场、付费技能市场、商业化骨架、i18n 基础设施与 20 份第三方 LICENSE / NOTICE 文件，均未改动。

验收标准：
- [x] hono-api：`prisma generate` + `tsc --noEmit` 无新增错误 + `pnpm build` 门禁放行。
- [x] web：`tsc --noEmit` 0 错误，`vite build --mode production` 通过。
- [x] admin-web：`vue-tsc --noEmit` 0 错误，`vite build` 通过。
- [x] 全量单测失败数不超过基线，消失的用例全部落在被删或被裁剪的测试文件里。
- [x] 路由 554 → 442；没有产生新的孤立文件；安全项 S-06、S-09 消除，S-15 的静态图本地化。
- [x] 端到端回归：注册、登录、积分、对话、生图、画布、资产库与管理端各页通过，无 404 断链。

## 阶段 1 实施：对话 SSE、并行队列、视频进度与计费修复（CESH-44）

依据 CESH-43 规格（原规格文档未入库）第 2–6、8.2、8.3 节，在任务分支 `agent/deepseek/cesh-44-89f6540add41` 落地阶段 1（`S1-1 ~ S1-5`）与 `hono-api` 侧 `S2-6`。仅改动 `tapcanvas/` 与根目录文档；未改动 `muse2api/`，未 push，未重启本机服务。

- **S1-1 视频计费修复**：`runTaskViaMusePool` 视频引用写入恒写 `pid`，不再因对外任务号与号池任务号相同而跳过；finalizer 结算时从预留账本备注 `model:` 补回模型键（轮询结果本身不带模型名）；新增 `task.credit-finalizer.test.ts`，`task.muse-pool-relay.test.ts` 补视频 `pid` 用例。
- **S1-2 进度契约与秒级接单**：`TaskResultSchema` 增量增加 `progress`（`stage / progress / elapsedSeconds / queueElapsedSeconds / statusText`），`task.progress.ts` 增加 `buildTaskProgressSnapshot()`，`task.polling.ts` 三处返回点接入；`/public/tasks/result` 剔除 `raw.response.account` 与 `raw.response.api_prompt`；前端接单文案、满 3 秒计时、阶段文案与 1.5s / 3.5s 分档轮询，轮询预算按 6/10s、15s、20/30s 分档按墙钟计算。
- **S1-3 全局任务管理器**：新增 `homeGenerationStore.ts`（zustand 单例）与 `homeGenerationQueue.ts`（纯逻辑）；解除左侧栏 `busy` 锁定，跨对话并行，同对话 FIFO 排队（支持取消、编辑排队项）；拿到任务号先落 `pending` 占位再轮询，`public_chat_messages` 增量增加 `turn_status` / `turn_task_id` 两列；刷新后按 `pending` 占位续轮询；删除进行中会话后不再写终态重建；侧栏运行呼吸点与非当前会话完成轻提示。
- **S1-4 首页对话 SSE**：`useHomeComposer` 改走 `agentsChatStream`（`VITE_HOME_CHAT_STREAM=0` 回退阻塞式），`home-direct-chat.ts` 增量合并（累计 48 字或 50ms 冲刷），流途断线不重发、按 3.5s 拉会话对齐。
- **S1-5 首页视频时长目录化**：删除 `HOME_VIDEO_DURATIONS`，新增 `resolveHomeVideoDurations()` 从所选模型目录 + 定价过滤读取时长（目录不可用回落 `[6,10,15]`），首页下拉展示目录全部档位；服务端对号池视频按目录分辨率 + 时长推导规格键（`video:720p:{N}s`，未配置规格价时回落基础价）；生图分辨率标签改为「原图直出 · 约 250 万像素」（value 保持 `1K`，定价键不变）。
- **S2-6 生图异步接口（hono 侧）**：`TAP_IMAGE_ASYNC_RELAY` 开关（默认开，仅对带 `forceTaskId` 的异步生图 worker 生效）下提交 `/v1/images/tasks` 并记录 `vendor_task_refs.pid`，`fetchMuseImageTaskResult()` 轮询 `/v1/images/tasks/{id}` 透出图片进度；worker 并发默认 2 → 4（`ASYNC_IMAGE_WORKER_CONCURRENCY` 可调）；`task.polling` 支持图片任务轮询，`credit-finalizer` 不再跳过有 `pid` 的图片任务，号池重启 404 时按失败释放预留。

本期不做与遗留：
- 阶段 2 的 `muse2api` 补丁（S2-1 ~ S2-5）与双气泡根治（S2-3）不在本任务范围；S1-4 流式上线需与 S2-3 一同验收。
- 未重启本机服务、未在真实浏览器/号池上跑端到端；`S2-6` 与 `S1-1` 需重启 `tapcanvas-api`、`inprocess-worker`、`async-image-worker` 后生效。
- 已由 CESH-47 逐笔 cherry-pick 合入本地 `dev`（记录见 `docs/history/acceptance-logs.md`）。

### 工程约束
- worktree 并发开发；目录名、workspace 包名、环境变量前缀、协议字段与持久化键保持不变（CESH-13 例外：随网关移除，网关专属路由与环境变量一并更名）。
- 严禁提交 `.env`、密钥、Cookie、数据库；公开仓库只接收经安全复检的干净提交，不推送本地 `dev` 的开发历史。

> 旧 CDP 路线时期的阶段 2 实施记录（CESH-45）已归档至 `docs/history/muse2api-cdp-spec.md`。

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

依据商业化管理端改版设计（原始设计稿未入库）第 2–4、6、8.1、9.1–9.3、10.1–10.4、11–12 章，在任务分支 `agent/deepseek/cesh-48` 落地商业化 Phase A（`A1 → A8`）。仍坚持单管理员架构、不引入卡密/兑换码、公众收款默认关闭；未改动 `muse2api/`，已合入本地 `dev` 并随 CESH-58/59 收口推送 `origin/main`（`5f56ba2`）。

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

### 上线前闸门与遗留

- 公众真实收款仍默认关闭；须按第 11 章在隔离环境完成商户受控小额实收、回调、查单、发分、整单原路退款与银行日账逐笔核对（T24）后再单独开放。
- 本任务未重启本机服务、未做真实商户联调、未在真实浏览器跑 admin-web 全链路（仅服务级集成测试与构建）；管理端联调需在部署侧注入 `SETTINGS_ENCRYPTION_KEY`、`PAYMENT_NOTIFY_URL`、`PAYMENT_RETURN_URL`、`ZPAY_PAYMENT_ORIGINS` 后重启 API 生效。

## 商业化 Phase B：运营与风控治理（CESH-49）

依据商业化管理端改版设计（原始设计稿未入库）第 2、4、5、6.10、7、8.2、9.4、10.5、12.2 章，在 Phase A 基线上落地 `B1 → B6`。未改动 `muse2api/`；已合入本地 `dev`（CESH-57）并随 CESH-58/59 收口推送 `origin/main`（`5f56ba2`），迁移已应用并重启本机服务。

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

### 遗留与部署注意

- 新增迁移 `202612270001_commercial_phase_b` 需在部署/测试库执行；`schema.sql` 已同步幂等建表/加列，`schema.prisma` 已补充 `subscriptions` 与 `user_notifications` 新列。
- 阿里云 OSS 适配器尚未接入，G06 保存 `oss` 会被 422 拒绝；隔离存储试写需在部署凭据可用后验证（已由 CESH-155 收敛为通用 `s3` 并接入真实 `HeadBucket` 探测）。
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

---

## 管理端动态设置、Muse 媒体直链与朋友上手手册（CESH-58）

落实「免对象存储 + 后台改配置即时生效 + Muse 媒体直链渲染并提示尽快下载」三项核心改造；不启用 R2/TOS/OSS 凭据注入，不开放 GitHub/微信 OAuth，不修改 `muse2api/`、不提交任何 `.env`/密钥。

### 动态设置生效链路

- **未发布回退、发布覆盖**：`settings-runtime.ts` 改为按组判断 `version > 0` 才覆盖环境变量；未发布的 auth / billing / mail / rewards / site / storage / content / runtime 全部保留部署 `.env`。`mail` 未发布时不再拦截 `/auth/*`，发码时若既无发布通道也无 `.env` 通道才返回 503。
- **批量快照**：新增 `effectiveMany(db, scopes)` 用两条查询读取所有配置组状态与当前版本，`applyRuntimeSettings` 每请求调用一次；`app.ts` 中间件覆盖全部业务路由（跳过 `/health`、文档、`/assets/local/*`、`/assets/muse/*`）。
- **auth 开关**：注入 `AUTH_PASSWORD_LOGIN_ENABLED` / `AUTH_EMAIL_LOGIN_ENABLED` / `AUTH_PASSWORD_RESET_ENABLED`，控制 `/auth/login`、`/auth/email/code|request|verify`、`/auth/password/reset` 及 `/auth/providers` 能力位；`/auth/email/code` 的 register/login/reset_password 分别校验对应开关。
- **billing 开关**：注入 `TAP_{CHAT,IMAGE,VIDEO,VISION,WORKFLOW}_ENABLED` 与 `TAP_*_BILLING_ENABLED`；`beginChatBilling` 与 `runTaskViaMusePool` 校验能力启用，计费关闭时跳过冻结与结算；`startWorkflowExecution` 校验工作流开关。
- **独立 worker 快照**：新增 `createWorkerSettingsRefresher(env, { ttlMs=15000 })`，async-image / workflow-runtime / inprocess 三个 worker 在任务与 tick 前刷新（TTL 内复用，过期原地更新 env）；workflow-runtime 另设 15s 定时刷新覆盖调度扫描与节点协调器。
- **admin-web 标注**：设置页顶部提示「配置保存并发布后立即生效，无需重启服务」；G02 标注第三方登录暂未启用并禁用 GitHub/公众号字段与密钥输入；G06 标注对象存储暂未启用、无需配置并隐藏对象存储凭据输入（G06 的存储配置与真实探测已由 CESH-155 重建）。

### Muse 媒体直链与下载提示

- **同源代理路由**：`GET/HEAD /assets/muse/:name`（及 `/thumbnail`）仅接受白名单文件名，服务端携带 `MUSE2API_API_KEY` 转发到已配置号池的 `/v1/media/*`，透传 Range 与 206/416，响应过滤为安全头并附带 `Access-Control-Allow-Origin: *`；`?download=1` 返回 `Content-Disposition: attachment`，绝不回传密钥或上游 Cookie。
- **结果地址改写**：未配置对象存储时，`extractMuseImageAssets` / `extractMuseVideoAssets` 的媒体地址改写为同源代理地址（视频附带代理缩略图）；配置对象存储时保持原上游地址交给既有托管。`asset.hosting.ts` 与 `task.service.ts` 将代理地址视为已托管，跳过上传/报错并仍落资产库记录。
- **用户端**：首页生成媒体卡片（图片/视频）新增一键下载按钮与提示「媒体链接限时有效，请尽快下载保存」，视频封面失败回退首帧；资产库预览与画布预览弹窗同样展示该提示。开发代理新增 `/assets/muse` 同源反代。

### 朋友开箱即用

- `tapcanvas/apps/hono-api/.env.example` 重写为最小配置说明：零对象存储、零第三方登录；补充 `SETTINGS_ENCRYPTION_KEY`（留空自动生成）、`MUSE2API_BASE_URL` 默认值与 `LOCAL_ASSET_PUBLIC_BASE_URL` 默认值；默认管理员改为 `admin / 123456` 并提示首次登录改密。
- `start.sh` 在加载 `.env` 前检查 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY`，缺失或占位时生成 64 位 hex 强随机值写回本机 `.env`（原子写、`chmod 600`、只打印键名不打印值）。
- 新增 `docs/QUICKSTART.md`（技术栈、端口表、默认管理员与改密、管理端 G02/G03/G07/G08 零代码填 Key/测试/发布、建库迁移启动、常见报错排查）与 `scripts/reset-admin-password.mjs`；README 顶部置顶 QUICKSTART 入口。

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

## 核心文档瘦身纠偏、补全商业化契约、start.sh 大日志轮转与 .env 权限加固（CESH-102）

依据 CESH-84 审计 P1-9 / P1-11 / P1-12 / P1-26 / P1-27 与 P2 清单，对核心文档做瘦身与事实纠偏，并修复本机日志与 `.env` 权限两处运维隐患；未改动任何业务源码（`web/src`、`admin-web/src`、`muse2api/`、`agents-cli/skills`），未 `git push`，未触碰在线托管服务。

### 改动
- **`spec.md` 瘦身**：14 段过程性验收日志（CESH-23/26/28/30/31/44/47/48/49/54/58/59/73/79，152 行）原样移入 `docs/history/acceptance-logs.md`；顶部功能清单重写为纯现状清单（去掉「统一对接多家模型」「更新日志」与嵌套的历史变更叙事，补齐独立管理端、商业化与号池双 Key）。
- **`roadmap.md` 事实纠偏**：对照 `dev` 与 `origin/main` 真实状态勾选 Phase A/B、CESH-6/9/23/28/54/58/59/64 等已交付条目并改写「未合入 / 未 push」描述；精简各 CESH 段重复的单测 / 构建 / 重启套话；保留安全待办、画布直传降级、未推送公开仓库等真实待办。
- **`docs/admin-api-contract.md` 补全**：新增「商业化 Phase A/B」章节，按模块收录 `modules/commercial` 实际挂载的 108 条路由（管理端 88、用户侧 15、公开 5），并补录 `/admin/muse-pool/apikey`、`/apikey/rotate` 与 `/admin/request-logs/:requestId`。
- **`README.md`**：失效的 `feat/ui-reskin-obsidian-gold` 回退命令改指 `dev-legacy-backup`（CESH-64 已把 `dev` 重置到 `origin/main`，旧 `backup/pre-*` 标签不再是 `dev` 祖先）；补全 `docs/` 索引并声明 `tapcanvas/` 源于开源 fork（MIT，保留归属）；Phase B 推送状态同步。
- **子目录文档纠偏**：`tapcanvas/README.md`（5173 → 5175、删 `media-worker` / 对象存储表述、号池改为仓内目录）、`tapcanvas/docs/PROJECT_INDEX.zh-CN.md`（Somnia Studio、Hono、删不存在的 `packages/sdk|cli` 与 `StoryboardImageContent`）、`tapcanvas/docs/PublicAPI.zh-CN.md`（删多供应商回退与 grsai/comfly 渠道表述，改为号池目录下发）、`docs/spec-scheme-a-workspace-ia.md`（文首标注历史落地规格与更新日志已移除）、`tapcanvas/apps/hono-api/README.md`（NestJS / SQLite 过时段落改为 Hono + PG15 + Redis 现状）、`hono-api/.gitignore`（去掉 bower / lerna / grunt / DynamoDB / Nuxt / Gatsby / wrangler 等模板残留）。
- **`hono-api/src/app.ts`**：移除过时的 `VERCEL_GIT_COMMIT_SHA` / `VERCEL_GIT_COMMIT_TIMESTAMP` 环境变量读取（全仓仅此两处引用，`TAP_BUILD_GIT_SHA` / `GIT_COMMIT_SHA` / `TAP_BUILD_TIME` / `BUILD_TIME` 回退链保留）。
- **`start.sh` 日志轮转**：`spawn_detached` 启动前若 `logs/<name>.log` 超过 20 MB，则 `os.replace` 覆盖备份为 `logs/<name>.log.prev` 并从空文件起写（`logs/` 已被 `.gitignore` 忽略）；只在服务（重）启动时触发，对运行中的进程无影响。
- **`.env` 权限**：主仓 `tapcanvas/apps/web/.env` 与 `admin-web/.env` 由 644 改为 600（仅 `chmod`，未读取内容）；`scripts/multica-env.sh` 两处从 `.env.example` 复制生成 `.env` 的分支补上 `chmod 600` 防复发。

### 验收标准
- [x] `bash -n start.sh` 通过；轮转逻辑在临时目录用 21 MB 文件实测：生成 `.prev`、原文件清空、低于阈值不触发。
- [x] `pnpm --filter @tapcanvas/api build` 门禁放行（存量类型错误数不变、未声明标识符 0）。
- [x] `stat -f "%Lp"` 确认 `web/.env` 与 `admin-web/.env` 均为 600。
- [x] 契约文档新增路由逐条与 `*.routes.ts` 挂载点核对；`docs/history/acceptance-logs.md` 与原 `spec.md` 段落逐行一致。

## 清理 media-worker、hono-api 一次性脚本/孤儿子包与 admin-web 3 个 Phase A 孤儿页（CESH-98）

依据 CESH-85（后端）与 CESH-86（admin-web）只读审计的 P1 条目与负责人拍板，执行 B3 / B4 / B8 三组清理；与 CESH-92 并行、改动文件零重叠。除本节列出的文件外未改动 `web/src`、`muse2api/`、`docker-compose.yml`、`agents-cli/skills/`，未 `git push`，未触碰在线托管服务。

### 改动
- **B3 · 删除 media-worker 整条链路**：删除 `tapcanvas/apps/media-worker/`（Go，19 文件 5,134 行）、`hono-api/src/platform/media-worker/client.ts` + `client.test.ts`（640 行），从 `package.json` 移除仅被其使用的 `@grpc/grpc-js` / `@grpc/proto-loader` 并同步 lockfile（−95 行）。15 个调用点按「有本地 ffmpeg 回退的收敛为纯本地路径、纯探测/strict 路径收敛为与下线前等价的 `null`/显式失败」处理：抽帧 / 切段 / 混流 / 代理片 / 上传 poster 删去 worker 优先分支；`probeMediaViaMediaWorker` 全部替换为 `null`（compose 早已置空 `MEDIA_WORKER_GRPC_ADDR`，生产探测一直恒 null，`evaluateWorkflowMediaProbe` 走 `media_probe_unavailable` 分支不变）；`execution.node-executors.ts` 两处 `isMediaWorkerEnabled()` 门控的 readiness 探测关卡从未进入，连同 `probeWorkflowVideoUrls` / 相关常量一并删除；`ProbeMediaResult` 类型迁入叶子模块 `execution.media-probe.ts`；视频理解前置预处理（无本地替代）收敛为 `agents-video-understand.transport.ts` 的 `prepareVideoUnderstandingProxy`，运行时仍抛错并由既有 catch 转为 `video_analysis_proxy_failed`。
- **B4 · 删除一次性脚本 / 失效 worker / 孤儿子包**：删除 `hono-api/scripts/` 下 20 个脚本（3,462 行：19 个一次性生成 / 导入 / 迁移脚本 + 失效的 `prompt-evolution-worker.mjs`）及 `package.json` 对应的 `gen:style-cards` / `db:migrate:sqlite-to-pg` / `migrate:runtime-assets:tos` / `prompt-evolution:worker` 4 条 scripts；删除 `packages/schemas/script-structure-protocol/`（201 行，全仓 0 导入）及其 4 处别名（审计列 3 处，grep 另发现 `web/tsconfig.json` 1 处）。`y-websocket` 仍被 `yjs-realtime.integration.test.ts` 引用，不满足归零条件，保留。`credit-finalizer-worker.mjs`、阿里云邮件通道、第三方登录路由等 Keep 项未动。
- **B8 · 删除 admin-web 3 个 Phase A 孤儿页**：删除 `DashboardView.vue` + `api/dashboard.ts`、`CommerceTeamsView.vue`、`ContentOpsView.vue` + `api/content.ts`（5 文件 1,490 行）；`api/commerce.ts` 精简至仍被 `UsersCreditsView` 使用的 `ProductDto` + `listProducts`（188 → 26 行，删 21 个死导出）；`router/index.ts` 删除 `/commerce` / `/content` / `/system` 3 条死重定向，`/dashboard→/overview` 按 CESH-99 分工保留。
- **文档同步**：`tapcanvas/AGENTS.md` 删除 `apps/media-worker` 行、子包数 43 → 42、Worker 拓扑改为本地 ffmpeg 表述；`hono-api/README.md` 更新 `db:migrate:sqlite-to-pg` 已删除的说明。

### 验收标准
- [x] `hono-api` `tsc --noEmit` 与改动前基线逐文件对比 0 新增错误（同环境 742 → 742；`prisma generate` 后 131，门禁族 ReferenceError 0）；`pnpm --filter @tapcanvas/api build` 放行，6 个 entry 产物齐全。
- [x] `hono-api` 受影响 21 个测试文件 331 用例通过、1 跳过（存量）。
- [x] `admin-web` `vue-tsc --noEmit` 与 `vite build` 均 0 错误。
- [x] `web` `tsc --noEmit` 0 错误（删别名无影响）。
- [x] 全仓 `git grep` 确认 `platform/media-worker` / `ViaMediaWorker` / `script-structure-protocol` 代码引用归零；20 个脚本在 `start.sh` / compose / CI 中零引用。

---

## 全项目 P0 + P1 + P2 瘦身治理（CESH-91 ～ CESH-102）

依据 CESH-83 / 85 / 86 三份只读审计执行，均为零行为变化的删除或收敛，类型检查与构建不低于基线。CESH-93 / 94 / 95 / 96 / 98 / 101 / 102 的逐项结论见上文各自章节与 `roadmap.md`；本节补记当时按「仅改动单一目录」红线交付、未写入本文件的五单。

- **CESH-91（用户端 P0，A4 / A5 / A2）**：删除 Agent 诊断面板整簇死代码 30 文件 / 9,713 行（唯一被引用的 `AgentTraceContextSelection` 迁入 `AgentProjectContextContent`，保留在用的 `runtimeKnowledgeEvidence`）、`server.ts` 六组死符号 776 行、`promptLibrary` / `homeGenerationStore` / `homeConversation` / `i18n` 零引用导出、`styles.css` 死样式 4,531 行、废弃脚本 `upload-to-r2.mjs` 与 `_harness/index.html`。
- **CESH-92（后端 + 管理端 P0，A3 / A6 / A2）**：删除 `hono-api/results/` 7 个生成产物、孤儿脚本 `export-system-one-click-workflow.ts` 与运行时不可达的 `video-orchestrator.source-units.ts`（在用测试的夹具构造器迁入 `src/modules/task/test-fixtures/source-coverage-selection.ts`）；删除 admin-web `SystemOpsView.vue` 与 10 处零引用死导出。
- **CESH-97（用户端 P1，B6 / B7）**：移除 `oiioiiSkillCatalog` 38 条 `file.beqlee.icu` 演示视频外链与案例播放器、8 个文件 38 处 `hostedAssetUrl` 上游对象存储硬编码及该 helper，相关组件改为站内图标 / 色板 / 文字降级；删除 `src/promo/` 整目录与 `App.tsx` 挂点、`/work/*` 死路由与 Tapshow 面板、`IONode` 与 7 处防御判断；`CanvasPerformanceHarness` 改为 DEV 门控 `React.lazy`。
- **CESH-99（管理端 P2，C3）**：`admin-web/README.md` 按 Phase B 导航重写；`vite.config.ts` 补 `/assets/local` 与 `/assets/muse` 开发代理，`nginx.conf` 补 `/assets/muse` 反代与基础安全头；默认跳转改 `/overview`；修复经营总览对账入口整页刷新与三处 `ElMessageBox.confirm` 取消时报未处理拒绝。
- **CESH-100（用户端 P2，C2）**：清理 15 个样式表 966 条零引用死规则（约 5,000 行）；移除唯一未用依赖 `mp4-muxer` 与冗余 `mammoth` 类型声明；11 张技能封面图 4.23 MB → 1.0 MB（最长边 900px，文件名与引用不变）。
- **验收标准**：
  - [x] 各单受影响单测通过、`tsc --noEmit` / `vue-tsc --noEmit` 0 错误、生产构建通过；全仓 `IONode` / `src/promo` / `hostedAssetUrl` / `mp4-muxer` 代码引用归零。
  - [x] 各单合入本地 `dev`（`e0c4fc3` / `7bbe81f` / `f0037ba` / `487e3cf`），并随 CESH-111 推送 `origin/main`。

---

## 管理端浏览器扩展一键导出/导入 Muse Cookie（CESH-110）

参照老号池扩展（`c0dd7cd~1:muse2api/extension/`）的 `chrome.cookies` 读 Cookie 原理，为 Somnia 独立管理后台补齐 Chrome MV3 扩展 + 短时连接码的安全导入链路。扩展不接触 `MUSE2API_ADMIN_KEY`，只持 15 分钟单用途令牌；未改动 `tapcanvas/apps/web/`、`muse2api/`，未读取 `.env` 或真实 Cookie，未 `git push`。

### 改动
- **扩展源码** `tapcanvas/apps/hono-api/assets/muse-cookie-extension/`：`manifest.json`（MV3，`cookies` / `storage` / `activeTab`，host 仅 `muse.ai`、loopback 与 https）、`popup.html`、`popup.js`、`安装说明.txt`。暗色 UI 两个按钮：「一键复制 Cookie」（零配置，校验 `hatch_sess` 存在，含 `__Host-` 前缀，按当前窗口选 Cookie 存储区以兼容无痕窗口）与「一键导入到 Somnia 管理端」（粘贴 `somnia-ext:` 连接码或展开手填 URL/Token，可选账号标签）。`popup.js` 纯逻辑段无 DOM / chrome 依赖并以 CommonJS 导出，供 hono-api 单测加载。
- **hono-api 接口**（`modules/muse-pool/`）：
  - `GET /admin/muse-pool/extension.zip`：`muse-extension-zip.ts` 用 Node 内置 `zlib.deflateRawSync` + `crc32` 手写最小 ZIP 容器（UTF-8 文件名、deflate/store 择优），实时打包 `assets/muse-cookie-extension/`，零新依赖。
  - `POST /admin/muse-pool/extension/token`：`muse-extension-token.ts` 签发 `<claims>.<HMAC-SHA256>` 两段式令牌（与三段式 JWT 结构互不兼容；签名输入带域前缀 `somnia-muse-ext:v1`；`timingSafeEqual` 校验；绑定 `sub` / `exp` / `jti` / `purpose=muse_pool_extension_import`），基于显式 `origin` 或请求来源推导 `{origin}/api/admin/muse-pool/extension/import`，返回 `{token, expiresAt, importUrl, connectCode}`。
  - `POST /admin/muse-pool/extension/import`（独立 `museExtensionImportRouter`）：CORS 仅放行 `chrome-extension://<32 位 a-p>` 与 loopback Origin；Bearer 验签 + 查库确认签发管理员仍为未禁用 `admin`；沿用 `importAccounts` Zod 校验后转发 `requestMusePool(POST /admin/accounts)`。该路由在 `app.ts` 中先于 `app.route("/admin", commercialAdminRouter)` 挂载——其 `use("*", authMiddleware)` 通配 `/admin/*`，后挂载会被拦成 401；同时 `app.ts` 对该路径跳过全局 `browserOriginGuard` 与全局 `cors()`。
  - `Dockerfile` 补 `COPY assets ./assets`，容器内 `/app/assets/muse-cookie-extension/` 与本地一致。
- **管理端** `admin-web`：`api/musePool.ts` 新增 `createMuseExtensionToken(origin)`、`getMuseExtensionDownloadUrl()`、`downloadMuseExtensionZip()`（同源 fetch 取回后以附件保存，401 时提示刷新而非打开 JSON 页）；`api/http.ts` 导出 `resolveUrl`。`MusePoolView.vue` 工具栏「导入账号」旁新增「扩展导入」弹窗：下载 ZIP + 3 行加载指引；生成连接码（一键复制 + `mm:ss` 倒计时，过期可重新生成）；一行提示可用「一键复制 Cookie」贴到「导入账号」；弹窗关闭即刷新列表。
- **文档**：`docs/admin-api-contract.md`「Muse 号池」补录 3 条 `/extension/*` 接口与 4 个错误码；`roadmap.md` 新增 CESH-110 段。

### 验收标准
- [x] `unzip -t` 校验成品 `somnia-muse-cookie-extension.zip` 无损；单测内用最小 ZIP 读取器逐项解压并校验 CRC，确认四个文件与源码逐字节一致、`manifest_version` 为 3、无上游仓库链接残留。
- [x] 令牌：签发/验签往返、过期、篡改 payload、篡改签名、错密钥、错用途、三段式 JWT 输入一律拒绝；扩展令牌不能当登录态访问其他号池接口，登录 JWT 也不被 `extension/import` 接受。
- [x] 导入接口：预检与 POST 仅放行 `chrome-extension://` 与 loopback Origin，其余 403 且不下发 ACAO；缺 Bearer / 篡改 / 过期 / 游客签发 → 401；签发管理员被禁用、降权、删除 → 403 且不触达节点；合法请求转发到 `/admin/accounts`，出站头含 `X-API-Key` 且不含 `Authorization` / `Cookie`；非法来源与非法请求体在入口拒绝。
- [x] `DEBUG_HTTP_LOG=1` + `DEBUG_HTTP_LOG_UNSAFE=1` 全开时，控制台与追踪日志不含 Cookie、管理 Key、令牌与连接码；`request_finished` 追踪事件保留。
- [x] 扩展纯逻辑单测：`connectCode` 解析（含与后端 `buildMuseExtensionConnectCode` 互通）、Cookie 拼接去重、`hatch_sess` 缺失检测（含 `__Host-`）、手填地址 / 令牌回退。
- [x] 受影响 `hono-api` 单测 57 项通过；`pnpm --filter @tapcanvas/api build` 门禁放行（存量类型错误数不变、未声明标识符 0）；`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过。
- [x] 和平合入本地 `dev`，未 `git push`。

---

## 章节流水线的素材重试、回执同步与视频预排（CESH-103）

- 章节预览和分镜管线可能引用同一素材。按执行族、管线内步骤、画布尝试和任务身份恢复失败项，同一步骤的失败图片合并恢复。原图及重试版本均按任务终态对账，工作流结束后仍在处理的图片继续同步。
- 显式重新生成或恢复前缺少精确失败回执时，服务端核对已保存的节点、所有者、执行族、父任务终态和后继版本，按父任务确定新版本身份。工作流活跃、身份冲突、提交结果未知时不重复派发。号池没有可用账号且没有排队或在途任务时，独立重生成和预排视频保留重试入口并给出中文提示。
- 预排片段首次提交缺少模型能力记录时，按已保存模型查询目录，校验时长、输入模式和参考图上限。沿同一素材的唯一重试链取最新成功图。预排任务对账期间暂停通用轮询，远端回读不触发本地自动保存。
- 章节、分镜初始化和同项目章节创建使用 PostgreSQL 事务锁，避免连接池的不同会话加锁、解锁导致其他实例一直等待。
- 最终成片直接读取 Muse 和本地媒体代理，开发机跨端口时通过当前画布同源代理取流。30 MiB 以内的合成视频由 `/assets/upload` 接收，可落在本地磁盘。更大的文件仍需对象存储直传。流水线取得持久地址后才发布成片，失败遗留的临时地址不计入产出。

### 验收结论

2026-12-30，Playwright 在《我做的魔法卡牌绝无问题！》第 1 章实测五步通过。正文 1/1，重生成哥布林卡后参考图 6/6，分镜 1/1，15 秒 Clip 1 经 `/assets/muse/*` 播放，最终成片经 `/assets/local/*` 持久化，重开章节后完整播放。过程截图及测试明细见 CESH-103。

---

## 角色与世界工作台与 worldinfo 注入预览（CESH-129）

把后端已接入生成链路的 `worldinfo` 引擎产品化为可见、可编辑的「角色与世界」工作台。条目复用 `material_assets` / `material_asset_versions`（`data.imageUrl` 与 `data.wi`），与 `world-info.loader` 的加载口径保持一致；不修改画布默认画风与生成提示词，`WORLD_INFO_INJECT` 仍为灰度开关。

### 改动
- **后端**（`hono-api/src/modules/worldinfo/`）：新增 `world-info.routes.ts` 并挂载 `/world-info`。
  - `GET /world-info/workspace?projectId=`：返回项目条目（含最新版本 data）、`injectionEnabled`、项目风格上下文（`styleImages` / `styleLock`）与当前激活 Look Bible 摘要。
  - `POST /world-info/entries`、`PUT /world-info/entries/:assetId`、`DELETE /world-info/entries/:assetId`：新建 / 保存（保留既有 data 字段，支持清空参考图与 wi）/ 删除条目，沿用 `material.service` 的归属校验；保存时规范化触发词与空白，无实质变化不追加版本。
  - `POST /world-info/preview`：用 `createProjectWorldInfoLoader` + `resolveWorldInfo` 同源计算，返回 `prompt` / `negativePrompt` / `referenceImages` / `hitCount` / `hits`。
  - `world-info.service.ts`：`resolveWorldInfo` 增加 `hits`（条目 id / 名称 / 类型 / 命中词 / 常驻标记）并暴露 `isWorldInfoInjectEnabled(env)`；`WorldEntry` 增加可选 `name`。
  - `material.service.ts`：新增 `getMaterialAssetForOwnerAccess` 供工作台读写前校验。
- **前端**：新增门户路由 `/world` 与 `portal/WorldPage.tsx` / `WorldPage.css` / `worldPageModel.ts`。
  - 项目选择（URL `?project=` + 本地记忆）、类型筛选（全部 / 角色 / 场景 / 道具 / 风格 / 其他）、搜索；条目编辑含参考图 URL 与上传、触发词、正向锁定、负向提示、常驻注入、尾部重述、优先级；删除二次确认；新建条目弹窗；从 AI 角色库导入为角色条目。
  - 实时注入预览：分镜脚本输入 240ms 防抖调用后端同源引擎，展示命中条目、正向 / 负向上下文与参考图；项目风格上下文展示锁定风格、风格图与 Look Bible（可跳转画布编辑）。
  - 侧栏与移动端导航新增「角色与世界」；视觉采用中性科技灰 token（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA + 琥珀金强调），640px 以下单列适配。

### 验收标准
- [x] `hono-api` 受影响单测通过：`worldinfo` 4 文件 35 项、`material` 8 文件 39 项；`pnpm build` 通过（未新增类型错误）。
- [x] `web` 受影响单测通过：`WorldPage` / `worldPageModel` / `PortalRouter` / `PortalSidebar` / `RouteEntrypoint` 共 7 文件 29 项；`tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status --short` 干净；UI 变更附 Playwright 实机截图。

---

## 视频节点首尾帧输入端口与参考帧链路打通（CESH-125）

把后端已就绪的首尾帧视频生成能力接到无限画布视频节点：在通用输入 `in-any` 之外提供独立的 `in-first-frame` / `in-last-frame` 图像输入端口，不改变画布 AI 生图默认画风与生成提示词。

### 改动
- **节点端口与校验**：`taskNodeSchema.ts` 为 `video` 节点新增 `in-first-frame` / `in-last-frame`（`image` 类型，标签「首帧」「尾帧」）；`edgeRules.ts` 与 `validation.ts` 增加端口级校验，仅允许图像节点连入首尾帧端口，拒绝非图像来源与错误目标节点；`Canvas.tsx` 在拖拽吸附、ReactFlow `isValidConnection` 与精确端口命中中接入校验，拖到节点主体仍默认连 `in-any`。
- **缩略图与能力提示**：`TaskNodeHandles.tsx` 在端口旁渲染已连参考图缩略图；`TaskNode.tsx` / `TaskNodeCard.tsx` 从连线或已存帧 URL 取缩略图；`modelCatalogMeta.ts` 新增 `getVideoFirstLastFrameCapabilityNotice`，在不支持首尾帧的模型上于视频节点工具条展示中文提示。
- **连线同步与复制**：`store.ts` 在连接首尾帧端口时写入 `firstFrameFromNodeId` / `lastFrameFromNodeId`，同端口覆盖旧连线，移除连线或删除节点时清理引用；`copyGraphTransform` 复制粘贴时重映射帧节点引用并保留目标端口句柄。
- **Runner 传参**：`nodeReferenceInputs.ts` 新增 `resolveVideoFramePortUrls` 解析端口上游图像 URL；`remoteRunner.ts` 在 `prepareVideoTaskInput` 中优先使用端口 URL 填充 `firstFrameUrl` / `lastFrameUrl`，经 `videoReferenceAssetPrep` 预处理上传或 `buildVeoTaskExtras` 透传（支持仅连接尾帧）；首尾帧连线不再重复进入通用参考图集合。

### 验收标准
- [x] 受影响单测通过：`edgeRules` / `copyGraphTransform` / `prepareVirtualizedTaskNodes` / `TaskNodeHandles` / `nodeReferenceInputs` / `videoReferenceAssetPrep` / `storeFramePorts` / `modelCatalogMeta` 与 `directVideoGeneration` 共 9 文件 46 项；`web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status --short` 干净；UI 变更附 Playwright 实机截图。

---

## 音色库浏览试听/克隆选择、创作记忆页面化与 3D 导演台 web-native 深化（CESH-131）

打包收口 P2 三项增强（CESH-114 T33 / T34 / T35）。视觉严格延续中性科技灰暗色（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA，琥珀金只用于偏好类型标签等关键状态），不触碰画布 AI 生图默认画风与提示词；不引入 Godot / 重型音乐工作室，导演台坚持纯浏览器导出。

> 注：本节的「音色库（P2-D）」已随 CESH-161 整体下线（平台未接入语音合成引擎），下文仅作历史记录；创作记忆与导演台部分不受影响。

### 改动
- **音色库（P2-D）**
  - `ui/voice-catalog/voiceCatalogModel.ts`：从 `voice_type` / `gender` 推导性别，按名称关键词推导温柔 / 甜美 / 活泼 / 霸气 / 解说 / 角色 / 童声 7 类风格，场景列表按目录实际取值去重；`filterVoices` 多条件取交集；`buildVoiceCanvasPrompt` / `buildVoiceCloneCanvasPrompt` 把音色或参考音频包成给画布 Agent 的请求。
  - `ui/voice-catalog/VoiceCatalogBrowser.tsx`：门户页与画布弹层共用的音色卡片网格——场景 / 性别 / 风格三排筛选芯片 + 搜索，单个共享 `<audio>` 轮流试听（无试听地址的音色按钮置灰），`onSelect` 直接回填，`renderActions` 挂「去画布配音」。
  - `ui/voice-catalog/CustomVoiceClonePicker.tsx`：拖入 / 点击选择参考音频（仅音频、≤30 MB，读取时长并对 10–45 秒建议区间外给出提示），`<audio>` 预览后交给 `onUpload` 托管。
  - `canvas/nodes/taskNode/voiceCloneReference.ts`：`attachVoiceCloneReference` 把参考音频上传为音频资产，在目标音频节点左侧落一个音频节点并连到它的 `in-audio`，运行时由既有 `resolveAudioNodeReferences` 收集成 `referenceAudioUrls` 走豆包声音复刻；连线后清除 `pendingFocusNodeId` 不劫持视口。
  - `DoubaoVoicePicker`：Popover 内新增「浏览音色库」（大面板 Modal，点名称即选用并回写 `doubaoVoiceId` / `voiceLabel` / 配音卡 label）与「克隆我的声音」（传入 `nodeId` 时开放）；`TaskNode` 只补一个 `nodeId={id}`。
  - 门户 `portal/VoiceLibraryPage.tsx`（`/voices`）：「在线音色」内嵌浏览器，「克隆我的声音」上传后经 `openCanvas` 带进画布；侧栏新增「创作工具」分组。
- **创作记忆（P2-E）**
  - 后端 `modules/memory`：新增 `PATCH /memory/entries/:id`（`title` / `summaryText` / `status` / `tags`，空 body 400，不属于当前用户 404）与 `DELETE /memory/entries/:id`；`updateMemoryEntry` 只改用户可读字段与归档状态（scope / type / content 不动，既有 scope 检索仍能命中），`deleteMemoryEntry` 先确认归属再按 tags → links → entry 级联。
  - 门户 `portal/MemoryPage.tsx`（`/memory`）：后端 `search` 接 `query` / `status`（limit 100），范围类型与记忆类型在前端二次筛选；按 scope 分组、组内按更新时间倒序；卡片操作：引用到新对话（`startHomeConversation`）、带入新画布（`openCanvas`）、复制引用文本、编辑标题/摘要/标签、归档/恢复、删除（确认弹层）。
  - `ui/CreativeMemoryLens.tsx`：notice 行加「管理全部」跳 `/memory`，每条记忆悬停出现复制按钮。
- **导演台深化（P2-F）**
  - `directorConsole/directorDeskPresets.ts` 镜像上游 14 个运镜与 6 个光影预设 key，单测对着 `apps/director-desk` 源码校验防漂移。
  - `directorDeskHost.ts`：暴露 `runTool` / `applyCameraPreset` / `applyLightingPreset`（先 `director_read` 取 revision 与机位——`cameraId` 为 `program` 时取第一个摄影机，运镜时长钉在场景时长内——再 `director_apply` 的 `camera-motion` / `lighting-preset`，错误含 `REVISION_CONFLICT` 原样透出）；新增 `kind:'notice'` 把成片上传进度（`uploadServerAssetFile` 直传路径新增 `onProgress` 透传）与结果推给 iframe；`describeExportError` 把 OSS PUT / 网络中断 / 401 / 413 翻译成可行动说明；处理 `toolsReady` 回调。
  - `DirectorDeskFrame`：顶部控制条左侧新增「运镜」「灯光」两个 Menu，工具执行器就绪前禁用，成功 / 失败 toast。
  - 导演台桥接脚本 `apps/director-desk/public/tapcanvas-host-bridge.js`：接收 `notice` 在右下角渲染宿主状态条（真实上传百分比 / 已添加到画布 / 工程下载提示 / 失败原因），不改上游 UI；`VENDORING.md` 差异补第 7 条。
- **文档**：`spec.md` / `roadmap.md` / `README.md` 同步；截图脚本 `apps/web/scripts/cesh131-ui-screenshots.mjs`。

### 验收标准
- [x] `web` 受影响单测：`voiceCatalogModel` 9、`VoiceCatalogBrowser` 6、`voiceCloneReference` 4、`memoryPageModel` 5、`directorDeskHost` 9、`directorDeskPresets` 2 及既有 `PortalSidebar` / `PortalRouter.*` / `RouteEntrypoint` / `useMemoryLens` 全部通过（路由测试 mock 补齐 `loadVoiceLibraryPage` / `loadMemoryPage`）。
- [x] `hono-api` `modules/memory` 13 个测试文件 61 项通过（新增 `memory.repo.entry-mutations` 5、`memory.entry-mutations.routes` 6）。
- [x] `web` `tsc --noEmit` 0 错误；`vite build --mode production` 通过（含导演台子应用构建）；`hono-api` 本次新增 / 修改文件零新增类型诊断（存量历史诊断不变）。
- [x] Playwright 1440×900 实机截图 11 张：音色库游客态 / 登录态 / 筛选 / 克隆 tab，创作记忆真实后端空态 / 样例数据列表 / 展开 / 按范围筛选 / 编辑弹层 / 删除确认；登录态与样例记忆由 `page.route` 注入（Web 会话为 HttpOnly cookie，脚本环境无法取得真实登录态），不写库。
- [ ] 画布内音频节点弹层与导演台顶部菜单的实机截图：本地环境没有真实登录态、豆包模型目录与项目作用域，未补拍；行为由单测覆盖。
- [x] 和平合入本地 `dev`，未 `git push`。

## 技能页焕新与资产库一键存为角色/风格（CESH-123）

整合 CESH-112 P0-3/P1-3/P1-4 与 CESH-114 T11/T25/T27，让技能库与资产库可见、可复用；不修改画布 AI 生图默认画风与提示词。

### 改动
- **技能封面兜底**：`ui/skills/skillCoverFallback.ts` 按 key / 分类稳定映射 `public/theme-assets/skill-*.webp` 科技灰分类封面或 `public/skill-cases/covers/*` 本地封面，并派生首字与渐变底色；`SkillLogo.tsx` 在无 `logoUrl` 或图片加载失败时依次回退到兜底封面与渐变首字，不再出现「无图」。`SkillPortalPage.css` 统一卡片高度、标题与简介两行截断及亮白主 CTA。
- **内置方法论 SOP 技能包**：`ui/skills/builtinSopSkills.ts` 从 agents-cli 精选 8 个方法论技能（视频提示词诊断与优化、角色定妆 / 视觉 DNA 锁定、反转带货短剧、爆款视频复刻、分镜导演、连续性审查、一键成片编排、视觉焦点分析），补齐中文简介、内容摘要、适用场景、封面与 2 组案例；`skillMarketplaceViewModel` 始终置顶内置 SOP；`SkillPortalPage` 合并展示并去重同 key 商城条目，新增「内置 SOP」分类与置顶徽标。
- **案例播放器**：新增 `ui/skills/SkillCasePlayer.tsx` / `.css`，展示案例图或本地视频、工艺说明与缩略图切换，提供「带入新对话」（`startHomeConversation` 带入案例提示词）与「收藏」；详情弹窗展示内容摘要、适用场景与案例播放器。
- **资产库存为角色 / 风格**：`portal/assetLibraryModel.ts` 新增图片判定与角色库 / 风格库载荷构造；`AssetLibraryPage.tsx` 卡片与预览层新增「存为角色」「存为风格」动作，分别调用 `POST /assets/character-library/characters` 与 `POST /materials/assets`（kind=style）；视频不显示这两个动作，失败以 toast 提示。
- **已锁定资产摘要**：`ui/materialAssetPresentation.ts` 新增 `formatMaterialAssetLabel`；`ui/projectLookBible/lockedAssetSummaryModel.ts` 与 `LockedAssetSummary.tsx` 汇总当前锁定风格与已锁定角色卡（`identity_anchor` 或已确认）；`ProjectLookBibleChip` 与 `ChapterCreativeSettingsPopover` 嵌入该摘要，角色卡以「主身份锚 · 已确认」等中文标签展示。

### 验收标准
- [x] `web` 受影响单测通过：`skillCoverFallback` 3、`builtinSopSkills` 3、`SkillCasePlayer` 2、`SkillPortalPage` 3、`assetLibraryModel` 10、`AssetLibraryPage` 12、`lockedAssetSummaryModel` 2、`LockedAssetSummary` 2 及 `ProjectConfigChip` / `SkillPickerPopover` / `PortalRouter` / `RouteEntrypoint` / `projectLookBibleChatCommand` 全部通过（共 14 文件 51 项）。
- [x] `web` `tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- [x] Playwright 1440×900 实机截图：技能页内置 SOP 置顶、案例播放器详情、资产库卡片与预览层新动作；实测存为风格 / 角色写入成功并清理测试记录。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status --short` 干净。

---

## 项目级积分明细、消费分类汇总与门户 640px 移动端适配（CESH-127）

补齐计费透明化最后一公里与移动端可用性（CESH-114 T28 + T29 移动端）；只读聚合既有账本，不改写账本契约与画布生图默认画风。

### 改动
- **后端**（`hono-api/src/modules/account/`）：
  - `GET /account/projects/:projectId/credits`：校验项目归属后按项目团队只读查询 `team_credit_ledger`；`task_id` 经 `public_chat_turn_runs.request_id`、`task_results.result.raw.generationContext`、`task_statuses.data.job.request.extras.generationContext` 关联 `projectId`；返回 `frozenCredits` / `deductedCredits` / `releasedCredits` / `settlingCount` / `settledCount` / `failedTaskCount` 汇总、分页明细（`settlementState` 为 `settling` / `settled` / `released`，含失败原因、`nodeId` 与 `workflowExecutionId` 重试锚点）。
  - `GET /account/credits/summary`：按对话 / 生图 / 生视频 / 合成 / 其他五类汇总 `entry_type = deduct` 的笔数与积分；`account.credit-categories.ts` 负责 `task_kind` 归类。
- **前端**：
  - 新增 `portal/account/ProjectCreditsDetailModal.tsx` / `.css`：汇总卡片、结算状态标签、失败任务提示与重试按钮（有 `workflowExecutionId` 时调用既有 `resumeWorkflowExecution`，否则定位画布节点）、加载失败与加载更多的重试；`ProjectCreditsDetailHost` 监听 `somnia:open-project-credits` 事件，在画布与门户各挂一次。
  - 入口：画布顶栏积分徽标改为按钮、`ProjectConfigChip` 新增「积分明细」、`ProjectCardActionsMenu` 新增「积分明细」。
  - `AccountCreditsView` 新增按类型消费汇总条（并行请求 `/account/credits/summary`，失败可单独重试）；`accountApi.ts` 增加响应合同解析与单测。
  - 640px 移动端：统一补充各门户 CSS 的 640px 规则（侧栏抽屉宽度与安全区、移动端顶栏收起会员入口到账户菜单、画布顶栏折叠次要动作、画布与流水线控件 40px 触控、`safe-area-inset-*`、画布卡片 / 作品货架单列、移动端隐藏桌宠）；顶部工具栏与流水线无横向溢出。

### 验收标准
- [x] `hono-api` account 模块 36 项单测通过（新增 `account.project-credits.test.ts` 16 项）；`pnpm build` 通过（存量类型诊断 134 条不变）。
- [x] `web` 受影响单测 13 项通过（`accountApi.test.ts` 7、`ProjectCreditsDetailModal.test.ts` 3、`AccountCreditsView.test.ts` 3）；`tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- [x] Playwright 实机：1440×900 积分弹窗、390×844 积分弹窗与门户七页 / 画布 / 流水线 / 侧栏抽屉截图；所有实测页面无横向溢出，画布顶栏控件均在视口内且满足 40px 触控。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status --short` 干净。

---

## 游客轻量官网首屏（LandingPage，中性科技灰电影级落地页）（CESH-128）

补齐未登录游客第一眼转化门户（CESH-114 T30 & CESH-112 P2-1）：未登录访问 `/` 呈现专业电影级 AI 创作平台形象，登录后仍直达 `/home` 工作台。视觉严格延续中性科技灰暗色（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白胶囊主 CTA，琥珀金只用于计费区的积分数值），复用 Stage 1 的 `theme-assets/` 氛围图，不修改画布 AI 生图默认画风与提示词；全部使用 Somnia Studio 品牌与本地 / 自有素材，零第三方外链。

### 改动
- **路由（`RouteEntrypoint.tsx`）**
  - 订阅 `useAuth` 登录标记：未登录访问 `/` 懒加载 `LandingPage`；已登录访问 `/` 渲染门户首页，并由 `HomeRoute` 把地址栏 `spaReplace('/home')`。登录标记同步取自可读 cookie，已登录用户刷新 `/` 首帧即进入工作台、不会闪现官网；`/home`、`/login`、`/register`、`/forgot-password` 与其余门户路径行为不变。
- **官网页面（`portal/LandingPage.tsx` + `LandingPage.css`）**
  - 结构：吸顶极简导航（核心能力 / 精选成片 / 计费方式 + 登录 / 免费开始）→ 电影感 Hero（64px 无衬线主张、亮白胶囊「立即在线创作」、交互式四能力演示窗：对话 / 生图 / 生视频 / 一键成片轮播，悬停暂停、点击切换）→ 核心能力区 → 精选成片放映室（主卡 + 关键帧条，点击页内试看浮层，ESC / 遮罩关闭并锁定背景滚动）→ 核心优势与透明计费（`GET /site/plans` 积分消耗示例 + 最低价积分包 / 会员起步价，直达 `/pricing`）→ 收尾 CTA → 页脚。
  - 登录 / 注册复用 `PortalLoginRuntime` 浮层：「免费开始」在邮箱注册开放时直达注册视图，未开放时落到登录视图；登录成功后由路由进入 `/home`。
  - 样式：局部变量 `--lp-*` 全部映射到 `--tc-*` token；基础重置放在 `:where()` 内以保证单类选择器可覆盖；试看浮层经 portal 挂在 body 下，变量与重置同时覆盖 `.lp-dialog`。
- **数据（`portal/landingPageModel.ts`）**
  - `buildLandingShowcase`：门面官方精选（`GET /site/showcase?slot=home-showcase`）优先，已发布公开作品（`GET /assets/published?surface=homepage`）补足、按 id 去重、最多 6 条；两者皆无时落到本地演示片 `brand/auth-stage/tide-loop.mp4` 的 5 帧。无封面的条目由前端用视频首帧代替封面；已发布作品带 `/neo-tv?watch=<id>` 观看地址。
  - `pickLandingPlanSummary`：各取价格最低的在售积分包与会员作为起步价。
- **文档**：`spec.md` / `roadmap.md` / `README.md` 同步；截图脚本 `apps/web/scripts/cesh128-landing-screenshots.mjs`。

### 验收标准
- [x] `web` 新增单测 21 项（`landingPageModel` 8、`LandingPage` 8、`RouteEntrypoint.landing` 5）及既有 `RouteEntrypoint` / `PortalRouter.*` 14 项全部通过。
- [x] `web` `tsc --noEmit` 0 错误；`vite build --mode production` 通过（官网拆为独立 chunk：JS 15.8 KB / CSS 16 KB）。
- [x] Playwright 1440×900 实机截图 10 张：游客首屏、完整长图、演示窗切换、精选成片、试看浮层、透明计费、收尾与页脚、注册浮层、登录态 `/` 直达 `/home`、390×844 移动端首屏；脚本断言游客停留在 `/`、登录态落到 `/home` 且不渲染官网。登录态由 `page.route` 注入（Web 会话为 HttpOnly cookie，脚本环境无法取得真实登录态），不写库。

---

## 视觉定妆板与视觉方向工作室（CESH-130）

落地 CESH-114 T32（P2-C）。基于既有 `identity_anchor` 角色资产与 `identity-board` 四视图合同做装配与展示，不自造新生成协议；视觉严格延续中性科技灰暗色 token（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA），**不修改画布 AI 生图默认画风与默认提示词**——所有锁定都只落在当前项目 / 章节作用域。

### 改动
- **入口与挂载**：底部工具栏 `FloatingNav` 新增「视觉方向」按钮（`activePanel='visual-direction-studio'`），`App.tsx` 与 `ChapterCanvasFullPage.tsx` 挂载 `<VisualDirectionStudio />`；无项目或只读画布时按钮禁用。
- **`canvas/components/VisualDirectionStudio/visualDirectionModel.ts`**（纯逻辑）
  - `buildCharacterCastingBoards`：项目素材按 `roleName` / `characterName` / `displayName` / 资产名聚合成角色定妆板，按 `characterAssetRole` 分到默认（`identity_anchor`）/ 变装（`state_variant`）/ 神态·姿态（`pose`）/ 群像（`ensemble`）/ 声音锚（`voice`）；`pose` / `ensemble` / `voice` 类素材按 kind 归组；身份锚优先取「已确认」的一张，有锚且资产多的角色排前。
  - `readIdentityBoardReadout`：只读镜像后端 `CHARACTER_IDENTITY_BOARD_SPEC`，`layout=identity_board_four_view` 且面部 `[front, profile]`、全身 `[front, back]` 齐全才认定携带四视图合同，否则不猜测补齐。
  - `collectVisualDirectionCandidates`：候选来源 = 受控对比生成结果（节点 `visualDirectionCompare` 标记）> 画布已有出图（复用 `listCanvasStyleReferenceCandidates`）> 项目风格素材（`kind=style`）> 风格预设（`useStylePresets`），同图去重。
  - `buildVisualDirectionCompareNodeDraft`：复用既有 `imageEdit` 节点合同（与角色裂变同构：`referenceImages=[身份锚]`、`sampleCount=1`、`characterAssetRole='design_candidate'`、`productionEligible=false`、`skipCanvasIndexSync=true`、`needs_confirmation`），提示词锁定身份、只切换画风 / 影调 / 色调 / 灯光 / 材质 / 摄影质感；仅附加展示用 `visualDirectionCompare` 标记。
  - `buildVisualDirectionLockedStyle` / `buildVisualDirectionLookBibleDocument`：风格锁预设，以及交给小T 编译的第一方视觉规范原文（只写视觉方向本身，不把角色 / 地点 / 剧情提升为项目全局规则）。
- **`useVisualDirectionStudio.ts`**：加载 `listMaterialAssets({ projectId })`、风格预设、画布节点（关闭时不订阅）、图片编辑模型目录、当前 Look Bible 与章节风格覆盖；动作：应用到画布（`buildMaterialAssetCanvasNodeData`）、受控对比生成（复用画布上同源身份锚节点，否则按素材节点合同新建；逐方案建 imageEdit 节点连 `out-image → in-image` 并 `runNodeDagToTarget`）、三条锁定路径。
- **一键锁定到项目（三选一，均不触碰系统默认画风与提示词）**
  - 项目风格：`setLockedStyle`（与风格库同一 `LockedStyle` 合同，`styleId=visual-direction:<候选 id>`）。
  - 本章风格：`updateChapter(chapterId, { styleProfileOverride })`（`buildChapterOverrideWithStyle`，仅章节画布内可用，保留导演人格等未覆盖字段）。
  - 项目视觉圣经：与 `ProjectLookBibleChip` 同一链路——新增 `semanticKind=projectLookBible` 原文节点 → `saveCurrentCanvasSnapshot` → 受限工具策略（`tapcanvas_project_look_bible_get` / `_confirm`）派发小T 编译新版本，Web 不直接写 Look Bible。
- **UI**：`VisualDirectionStudio.tsx`（Modal 外壳：标题 / 项目徽标 / 定妆板⇄视觉方向切换）；`CastingBoardView.tsx`（角色轨 → 状态分组切换 → 缩略图条 → 身份锚主图 + 合同读数：四视图 2×2、8 项合同标志、身份锚点、禁止漂移、状态说明、资料版本、审批状态；「应用到画布」「对比视觉方向」）；`DirectionCompareView.tsx`（身份锚选择 + 来源筛选 → 候选多选 ≤4 → 并排对比列：方向参考 + 定妆预览（已生成显示结果，未生成显示身份锚幽灵图与「待生成」）→ 右侧锁定面板：项目风格 / 本章风格 / 视觉圣经当前状态、锁定范围切换、主 CTA、「生成对比图 · N 张」经 `openConfirmModal` 确认后发起）；`VisualDirectionStudio.css` 全部使用 `--tc-*` token。
- **文档**：`spec.md` / `roadmap.md` / `README.md` 同步；截图脚本 `apps/web/scripts/cesh130-ui-screenshots.mjs`。

### 验收标准
- [x] `web` 受影响单测：`visualDirectionModel` 9、`VisualDirectionStudio` 6（定妆板分组与合同读数、候选去重与来源优先级、imageEdit 合同、三条锁定路径、受控对比生成建节点并连线）及既有 `FloatingNav` 4 / `CanvasCharacterLibraryPanel` 1 全部通过（`AddNodePanel.test.tsx` 1 项失败为主仓基线既有，与本次无关）。
- [x] `web` `tsc --noEmit` 0 错误；`vite build --mode production` 通过（含导演台子应用构建）。
- [x] Playwright 1440×900 实机截图 10 张：画布入口、定妆板默认 / 变装 / 神态姿态 / 群像 / 第二角色、视觉方向空态 / 四方案并排 / 锁定面板 / 画布内全貌；登录态、项目 / 画布 / 素材 / 预设由 `page.route` 注入样例（Web 会话为 HttpOnly cookie，脚本环境无法取得真实登录态），不写库。
- [ ] 真实模型下的受控对比生成出图与「编译为项目视觉圣经」的小T 实跑：本地脚本环境无真实登录态与模型目录，待 Stage 5 全链路实测覆盖；建节点 / 派发逻辑由单测覆盖。
- [x] 和平合入本地 `dev`，未 `git push`。

---

## 五步流水线看板化、分镜 Clip 缩略图、锁定/引用徽标与空画布起步体验（CESH-122）

整合 CESH-112 P0-4 / P1-1 / P1-3 与 CESH-114 T15–T17，把五步流水线从单列文件柜升级为高密生产看板，并打磨空画布与首次引导体验。属 CESH-115 Stage 2。视觉严格延续中性科技灰暗色 token（亮白主 CTA、琥珀金仅用于「已锁定」这类关键状态），不修改画布 AI 生图默认画风与提示词（新关键帧节点只复用镜头脚本文本作为提示词）。

### 改动
- **看板化（T15）**
  - `canvas/workbench/CanvasWorkbench.tsx`：内容区顶部新增横向阶段进度条 `nav.tc-board`（阶段名 + 状态点 + `已产出 / 待生成 / 生成中 / 异常` 计数，段间连线在左侧阶段完成后填实），数据复用 `pipelineStages.ts` 的 `projectPipelineStages` / `pipelineStageState`，与左轨导航同源、点击同样切步；内容区改为 `rail + main` 两栏，阶段面板在 `main` 内独立成面。
  - `canvas/workbench/pipelineStages.ts`：`PipelineStageProjection` 新增 `waitingCount`（无产出、未在跑、未报错的项）。
  - `canvas/workbench/workbench.css`：`grid` 最小列宽 220→260、`reading` 限宽 860→1040、场景块单元 220→260 / 分镜 320→340；≤650px 时隐藏顶部进度条（左轨已横向化）。
  - `canvas/workbench/CanvasViewSwitcher.tsx`：改为带文字的分段控件「画布｜流水线」（`role="group"`，两项各带 `aria-pressed`），悬停「流水线」仍预加载工作台。
  - `projects/ChapterCanvasFullPage.tsx` + 新增 `ChapterCanvasFullPage.css`：顶栏按钮全部带文字标签并分组——「首页 · 项目画布」｜「画布｜流水线」｜「导演 · 视觉 · 技能」｜「执行台 · 整理 · 保存」；自带的三个图标触发器（本章导演、项目视觉、角色技能配置）以 `::after` 补文字，不改其组件。
- **卡片元数据与分镜缩略图（T16）**
  - `canvas/workbench/workbenchModel.ts`：`WorkbenchItem` 新增 `productionLayer`、`locked`（`approvalStatus === 'approved'` 或 `characterAssetRole === 'identity_anchor'`）、`library`（`source === 'ai_character_library'` / `characterLibraryCharacterId` → `character`，`sourceMaterialAssetId` → `material`）与 `frameInputIds`（经首帧 / 尾帧端口接入的上游）。
  - 新增 `canvas/workbench/assetBadges.ts`：`countClipReferences` 按视频片段的 `upstreamIds` 与 `sceneRefs` 统计每个资产被多少镜头引用；`assetBadges` 产出「已锁定（琥珀金）」「被 N 镜头引用」「来自角色库 / 来自资产库」徽标，`WorkbenchCard` 在名称下渲染。
  - `canvas/workbench/shotDesign.ts`：`ShotDesign` 新增 `keyframes`（首尾帧端口输入 + 绑定到本 Clip 的分镜图）与 `references`（本 Clip 引用的角色 / 场景 / 道具卡）；站位图仅限 `productionLayer === 'blocking_diagram'`；新增 `keyframePrompt`（取镜头脚本的第一场标题 + 第一个「镜头N」行，无结构则原文）。
  - `canvas/workbench/ShotDesignCard.tsx`：标题按「镜头 N」显示（自定义标签保留原标签并加数字角标），元信息为「时长 · N 张关键帧」；新增关键帧缩略图条（16:9 可点开预览，生成中显示占位），无图且非只读时提供「生成关键帧」。
  - 新增 `canvas/workbench/StageEmptyAction.tsx` 的 `addClipKeyframe`：新建 `kind: 'image'`、`productionLayer: 'keyframe'`、继承 Clip 的 `clipIds / clipIndex` 的图片节点，把同一组参考卡连到它，再连到视频节点的 `in-first-frame`，随后走既有 `generateWorkbenchTargets` 生成。
- **空态主动作（T17）**
  - 新增 `canvas/workbench/StageEmptyAction.tsx`：`emptyStageAction` 为每个空步骤给出唯一主动作——故事剧本「导入小说」；角色与场景「生成角色卡」（`generate_scene_references`）/ 分镜设计「生成分镜」（`generate_shot_placeholders`），二者经既有 `IntentConfigModal` 选模型与分辨率后 `dispatchIntent`；视频片段在有分镜图时「生成视频」（`generate_video_nodes`）；最终成片在片段齐备时保留原「合成视频」入口。缺输入时主动作改为指路：无正文→「导入小说」，无分镜→「先生成分镜」，无片段→「先生成视频片段」，点击切到对应步骤。
- **空画布与引导（T17）**
  - `canvas/components/CanvasEmptyOverlay.tsx` + 新增 `CanvasEmptyOverlay.css`：3 张起步卡接入 CESH-117 的 `public/theme-assets/empty-*.webp` 电影级封面（按 `manifest.json` 的 key 对应），步骤角标叠在封面上，标题在图下。
  - `ui/FloatingNav.tsx` + 新增 `FloatingNav.css`：底部 Dock 常用 4 项显示文字——「一键成片」「添加」「风格」「角色」（`aria-label` 仍为「添加节点 / 风格库 / 角色库」），Agent 配置 / 视觉方向工作室（CESH-130 合入后并入）/ 工作流 / 生成历史 / 创作动态（含未读角标）收进「更多」菜单，`?` 快捷键按钮保留在末位。
  - `ui/tour/FeatureTour.tsx` + 新增 `FeatureTour.css`：改为 SVG 遮罩 spotlight，整层 `pointer-events: none`（引导中可直接点「+」等任意控件），仅引导卡片可点；卡片放置时避开底部 Dock（会盖住 Dock 的方位让位给不会盖住的，夹紧后落到 Dock 上则抬到其上方）；以 rAF 逐帧跟随目标与 Dock 位置；Esc / 跳过 / 完成关闭。
  - `canvas/Canvas.tsx`（仅 fitView）：首屏退档系数 `DEFAULT_ZOOM_MULTIPLIER` 0.32→0.72（fitView padding 0.2 的 83% × 0.72 ≈ 60%）；新增 `fitThenSettle` 等 `fitView()` 的 promise 落位后再退档（React Flow 12 的 fitView 是排队执行，原先下一帧就读缩放会被后到的 fitView 覆盖，导致占比漂移），600ms 兜底；首进、切章重框、节点后到三条路径统一走它。
- **文档与脚本**：`spec.md` / `roadmap.md` / `README.md` 同步；截图脚本 `apps/web/scripts/cesh122-ui-screenshots.mjs`。

### 验收标准
- [x] `web` 受影响单测 113 项通过：`CanvasWorkbench` 19（看板计数与切步、三类徽标、关键帧条与生成关键帧、五步空态动作与指路、只读无动作）、`CanvasWorkspace` 2、`FloatingNav` 5、`FeatureTour` 5（高亮几何、避让 Dock、点击穿透、Esc / 跳过）、`assetBadges` 2、`StageEmptyAction` 3、`shotDesign` 5、`pipelineStages` 7 及其余工作台测试。
- [x] `web` `tsc --noEmit` 0 错误；`vite build --mode production` 通过（3635 modules）。
- [x] 章节画布首进视口占比：本机真实章节实测由 zoom 0.10、占视口 23%×27% → zoom 0.23、占视口 51%×60%，三次复测一致（≥ 50%）。
- [x] Playwright 1440×900 实机截图 15 张：章节首进（顶栏标签分组 + 分段切换 + Dock 标签）、Dock 更多菜单、看板第 2 步徽标、第 3 步关键帧条与生成关键帧、第 4 步片段、第 5 步成片、第 1 步剧本限宽、四步空态主动作、空画布起步卡封面、引导第 1 / 2 步与引导中点开添加面板。登录为真实管理员会话，流水线截图以 `page.route` 注入样例画布（PUT 全部拦截，不写库）。
- [x] 和平合入本地 `dev`，未 `git push`。
- [ ] 引导文案：`App.tsx` 的「浮动菜单」一步仍写「把鼠标移到图标上会在上方展开对应面板」（现为点击唤起），文案在本单文件边界外，待后续顺手修订。

---

## 登录态首页工作台化：状态总览、最近画布、精选横滑、启航进度与一键成片/文学入口（CESH-121）

整合 CESH-112 P0-2 与 CESH-114 T04–T07、T29（首页文学入口），把登录后的 `/home` 空态升级为高密、顺手的中性科技灰创作工作台。保留方案 A 的「+ 新建对话」主 CTA 与空态 / 对话态双轨分轨：内容带只出现在空态下方，进入对话后仍是沉浸阅读。视觉严格延续 Stage 1 的中性科技灰 token，不触碰画布 AI 生图默认画风与提示词。

### 改动
- **状态总览 `HomeStatusHeader`**：画布项目 / 生成中 / 待确认三数。画布项目复用 `useProjectLibrary`（`GET /projects` 分页结果），生成中 = `GET /tasks/inbox` 中 `queued` / `running` 的任务数，待确认 = 未读任务通知数（`unreadCount`）；接口未返回或失败显示「—」，首帧不闪 0（`useProjectLibrary` 初始 `loading` 改为按登录态）。首页进入与回到前台各读一次收件箱，不轮询。
- **最近画布 `HomeRecentCanvasBand`**：空态输入框下方固定 4 列网格，复用 `CanvasHubProjectGrid` 与项目封面读取，展示最近 4 个画布 + 新建虚线卡（满 4 个时新建卡落到第二行成为通栏动作条），带「全部 / 个人 / 协作」tab 与搜索，「所有画布 ›」进 `/canvas`；无项目时只显示新建卡；首页不提供画布管理菜单。
- **精选与模板 `HomeShowcaseBand`**：横滑 6–8 张卡片（封面 + 类型标签 + 时长）。数据优先级：门面「首页精选成片」位（`GET /site/showcase?slot=home-showcase`，新增 `fetchSiteShowcase` 客户端与 `loadHomeShowcase`）→ 首页精选成片（`/assets/published?surface=homepage`）→ 首页轮播（`/assets/homepage-carousel`）；视频卡进 `/neo-tv?watch=`，模板卡进 `/canvas`；没有封面或没有数据时整段不占位。
- **侧栏分区与启航进度**：导航改为「创作（创作对话 / 我的画布 / 我的资产库 / 角色与世界 / 音色库 / 创作记忆）」「社区（作品广场）」「灵感（提示词灵感 / 技能与模板）」，最近对话保留单行省略 + tooltip。侧栏底部新增本地「启航进度 0/4」（首次对话 / 创建画布 / 生成一张图 / 上传资产，`localStorage` 键 `somnia.onboarding.v1`，可折叠、可关闭，不引入后端表）；已有画布、打开过对话、出过图或上传过参考图即记为完成，回访用户不从 0 开始。
- **入口卡与一键成片 / 文学入口**：入口卡升级为「自由画布工作流」「影游互动·文学创作」（登录态多一张「一键成片」），封面消费 S1-2 的 `public/theme-assets/`；首页四角氛围图兜底同步换成 `ambient-*` / `skill-character`（按 `manifest.json` 的 `homeFallback` 与竖裁定位）。「影游互动·文学创作」与同名快捷芯片切到「进画布」模式并带入文学创作意图（输入框有内容时不覆盖），复用小说导入 / 故事板向导，不新造路由。「一键成片」弹层沿用画布一键成片工作台的四个来源：一句话（新建画布 + 挂起 prompt 携带 `tapcanvas-video-workflow` 技能自动发起）、小说按章（新建或选已有画布，打开资产抽屉「目录」页）、画布剧本 / 当前章节（选已有画布 / 章节，直达画布并打开一键成片工作台）。`useOpenCanvas` 相应增加 `requiredSkills` / `panel` 与 `openProject`。
- **Mantine 边界**：`/home` 路由不挂全局 Mantine 运行时（保游客首屏体积），登录态才渲染的最近画布（含卡片菜单）与一键成片弹层按需 lazy 包一层 `homeMantineSurface`。
- **截图脚本**：`apps/web/scripts/cesh121-home-screenshots.mjs`（真实账号登录，只读浏览；精选横滑样例态由 route 注入三个只读接口）。

### 验收标准
- [x] `web` `tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- [x] 受影响单测：拉齐 `dev` 后 `src/portal` + 路由入口 52 文件 281 项通过（新增 `onboardingProgress` 5、`SidebarOnboardingProgress` 4、`HomeStatusHeader` 5、`HomeRecentCanvasBand` 5、`HomeShowcaseBand` 3、`HomeFilmLauncher` 7、`useOpenCanvas` 6、`homeComposerModel` 新增 5），画布卡片网格等既有测试通过。
- [x] Playwright 1440×900 实机截图：登录态 `/home` 首屏与整页（画布项目 / 生成中 / 待确认、最近画布 + 新建卡、入口卡、启航进度）、协作 tab、一键成片四个来源弹层、启航进度折叠态、精选横滑样例态整页、游客态；并实测「画布剧本」落到已有画布自动打开一键成片工作台、「小说按章」落到画布并打开资产抽屉「目录」页。
- [ ] 一句话成片的新建画布 + 自动发起链路未在在线栈上实点（会真实消耗生成额度），由 `useOpenCanvas` / `homeComposerModel` 单测覆盖。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status --short` 干净。

---

## 验收记录归档

各任务的过程性验收日志（单测条数、cherry-pick SHA、实测耗时 / 字节数、进程 PID、合入与重启记录等）已归档至 [`docs/history/acceptance-logs.md`](docs/history/acceptance-logs.md)（CESH-84 审计 P1-9 指定的 16 段：CESH-23/26/28/30/31/44/47/48/49/54/58/59/73/79，以及更早归档至 `docs/history/muse2api-cdp-spec.md` 的 CESH-37/45）。本文件只保留功能清单、边界与验收标准；后续新增章节同样只写结论，实测明细放归档文件或 Issue 评论。公开仓库 `main` 各发布批次的内容见根目录 [`CHANGELOG.md`](CHANGELOG.md)。

## 全面升级 Stage 1–4 接口与契约摘要（CESH-116 / 117 / 118 / 119 / 120 / 124 / 126）

- **视觉与素材（CESH-116 / 117）**：全站 Token 切换中性科技灰 2.0；`web/public/theme-assets/` 提供图标、氛围背景、起步卡与技能封面，并以 manifest 映射。
- **游客定价与邀请码（CESH-118）**：`GET /site/plans` 匿名可读，返回在售积分包 / 会员与消费示例；注册表单捕获 `?ref=` 邀请码（`sessionStorage`）并从地址栏移除，提交注册时随 `x-tapcanvas-ref-code` 头进入后端绑定逻辑。
- **内容与门面运营（CESH-119）**：管理端技能管理页（`GET/POST/DELETE /admin/agents/skills`）、提示词库 CRUD（`/admin/prompt-library/entries*`，含 28 条内置种子）；门面新增 `home-showcase` 展示位与首页装修 `GET/PUT /admin/showcase/homepage-decoration`，公开读取 `GET /assets/homepage-decoration`。
- **顶栏与门户微缺陷（CESH-120）**：顶栏与门户交互反馈统一、未知路由 404 容错。
- **一键成片治理（CESH-124）**：`PUT /chapters/:id/film-spec` 增量合并 `filmMode`（`quick` / `premium`）、`shotDurationStrategy`（`uniform` / `fast_cut` / `slow_narrative` / `custom` + `customShotSeconds`）、`skillKeys`、`segmentPlan`；`GET /chapters/:id/film-spec` 回读冻结规格；`POST /chapters/:id/film-plan/preview` 纯计算分段（不写库、不扣费、不派发），目标时长超过单次规划上限（64 镜）时返回分段方案、预计积分与 `planHash`；缺确认写超限规格返回 409 `chapter_film_plan_confirmation_required`，带一致 `planHash` 的完整分段计划后冻结。前端 `ChapterFilmSpecModal` / `DurationOverflowConfirmModal` / `FilmTracePanel` / `FilmSkillLoadoutModal` 与成片工作台消费同一合同。
- **字幕 17 字段（CESH-126）**：`SubtitleStyle` 合法字段恰为 17 个——`fontFamily`、`fontSizeRatio`、`color`、`bold`、`strokeColor`、`strokeWidth`、`backgroundColor`、`backgroundOpacity`、`position`、`verticalMarginRatio`、`alignment`、`autoStroke`、`shadowColor`、`shadowBlur`、`shadowOffset`、`secondary`（`color` / `fontScale`）、`platformSafeZone`；`parseSubtitleStyle` 拒绝未知字段与越界值，`resolveSubtitleStyle` 产出默认值，预览与 WebAV 导出共用 `paintSubtitle`，合成器支持双语第二轨、字幕轨与平台安全区。

---

## 核心 AI 创作真链路与全站实测（CESH-132）

Stage 5 在最终本地 `dev` 的完整托管栈（用户端 `:41010`、API `:41011`、Bridge `:41012`、Workflow `:41013`、管理端 `:41014`、号池 `:41015` / Rust Noise `:41016`）按真实 HTTP / SSE 接口、真实 PostgreSQL 与真实号池完成验收，不伪造结果：

- **游客与转化**：`/site/config`、`/site/plans`、`/site/showcase`、`/prompt-library` 列表与筛选、`/auth/providers`、`/api/referral/campaign`、`/assets/published` / `homepage-carousel` / `homepage-decoration` 全 200；`?ref=5SF26J` 在浏览器中捕获并预填注册表单、从地址栏移除；验证码注册 201 且新号命中 50 积分欢迎额度。
- **登录态门户与资产**：项目 / 任务收件箱 / 积分总览与分类汇总 / 账号总览 / 资产库 / 角色库 / 素材库 / 技能目录与商城 / 邀请 / 提示词样例与节点预设正常；角色与世界 `workspace` / `entries` 增改删 / `preview` 同源命中；素材「存为风格」、角色库「存为角色」创建与删除；创作记忆写入 / 检索 / 更新 / 删除；`/assets/upload` 落本地磁盘并由 `/assets/local/*` 读回。
- **核心 AI 创作**：首页轻量直连对话 SSE（12.74s，14 个事件，扣 1 积分，会话落库）；Agent Harness 对话 SSE（24.25s，`验收通过`，扣 1 积分）；真实生图 `muse-image-2.0`（22.89s，图片 200 加载且资产落库）；真实图生视频 `muse-video-2.0`（70.55s，首帧参考 + 4s / 720p，`/assets/muse/*` Range 206、缩略图 200）；`muse-video-2.0` 未声明 `first_last_frame` 时节点正确显示首尾帧能力提示；UI 超限分段确认（20 分钟 / 300 镜 / 5 段）取消后积分不变；字幕 17 字段解析 / 解析值往返 / 未知字段拒绝，真实合成 4.9 MB 成片上传落盘 `/assets/local/*` 并可 206 播放。
- **管理端**：技能新增 / 删除（API 与页面闭环）、提示词新增 / 更新 / 显隐 / 删除、首页装修读取 / 保存 / 公开读取、门面版本、号池状态 / 账号 / 队列 / Key 概览 / 扩展打包与导入令牌、模型目录与就绪、经营总览、号池健康；门面「实时预览」在托管端口下正确指向用户端。
- **现场修复**：① 创作记忆 `searchMemoryEntries` 绑定顺序与 SQL 占位符错位导致任意关键词查询恒空，改为按文本顺序绑定并补标题 / 摘要 / 内容子串匹配与回归测试；② 首页 390px 状态总览标签折行，收紧移动端间距并保持单行；③ Multica 托管栈为管理端传入 `VITE_PORTAL_BASE_URL`。

## 全站视觉与布局验收（CESH-133）

- 用户端沿用中性科技灰、亮白主操作与琥珀金积分。低对比度辅助文字使用三级文本色，画布小地图使用中性灰。保留创作素材原色、生成默认画风与管理端浅色信息表。
- 门户导航与最近对话共用一个滚动区域，启航进度及领积分入口固定在下方。窄屏抽屉始终显示导航文字，不继承桌面收起状态。390px 下顶栏与常用操作保留至少 40px 触控区，画布分组、搜索与视图切换同排。
- 我的资产库在本地开发及托管预览中，先将历史回环地址的 `/assets/local/` 和 `/assets/muse/` 媒体与缩略图指向当前同源代理，再按 URL 合并任务结果和资产记录。保留查询串、外部地址与数据库原值。
- 画布首进仅沿用已有的适配视口与缩放流程，避免延迟重框覆盖留白。视频节点上方工具栏与图片工具栏共用边界校正。成片规格操作区随表单滚动保持可见，模态对话框打开时隐藏浮动助手。定妆板优先展示当前组中有图的素材，保留手动选取纯文字条目的能力，不改变身份锚合同。
- 管理端「首页装修」中的问候副标题、占位文案和技能卡作用于作品广场 `/neo-tv`。预览与实际展示页一致，登录工作台 `/home` 保留独立布局。用户端仅接收父窗口来自同源或指定管理端 `VITE_ADMIN_PREVIEW_ORIGIN` 的预览快照，管理端校验 iframe 来源与窗口。托管栈按实际端口传值，独立部署跨源预览时需在用户端构建时指定管理端 origin，在管理端配置 `VITE_PORTAL_BASE_URL`。临时预览不写入正式配置。

## 画布小T交付校验、对话身份与并发稳定性修复（CESH-135）

针对 `dev@625cff3` 真实使用反馈的三类高优问题完成根因修复：

- **非媒体 `state_change` 交付不再误杀**：画布只建节点 / 改结构、用户明确暂不运行时，冻结合同是 `state_change + mediaType=null`。此前 `deliveryEvidenceCatalog` 只认工作流回执，`delivery_contract` 只接受 `response` / 阻塞态合同，导致 `report_delivery` 两次失败；即使最后改走 response 自检成功，最终物理退出仍报 `delivery_verification_missing`。现在成功的结构化画布变更工具（`tapcanvas_flow_patch` 等）输出会作为 `state_change_output` 证据暴露给 `get_delivery_evidence`，artifact 自检可直接引用；response 自检在存在成功变更且保留完整冻结合同时也可绑定通过。失败的重复 `report_delivery` 不再清空此前已成功的交付报告。
- **消除源码探测工具循环**：关闭 Harness 默认暴露的本地 `bash` / 文件读写 / 搜索 / 网络 / 工程说明注入插件，画布能力全部走 TapCanvas 结构化工具；在 `tapcanvas-api` 与 `tapcanvas-public-chat` 技能文档补充豆包语音音频节点与声音克隆参考的字段示例和 `state_change` 自检说明；`tapcanvas_flow_patch` 工具描述补充音频节点字段。声音克隆入口额外传入托管资产 ID。审计门户所有新建画布入口（`/voices`、`/home` 入口卡与快捷芯片、`/projects`、`/skills`、`/prompts`、`/world`、`/assets`、`/neo-tv`、`/memory`）参数与预填指令，统一走 `tapcanvas_flow_patch` + 非运行态交付合同。
- **对话身份与上游记忆隔离**：首页轻量直连与画布/Agent Harness 全部注入当前登录的 Somnia Studio 用户昵称（缺失或内部 id 时回退「创作者」），同时在 system 与用户回合前置强约束，禁止使用账号资料 / 长期记忆里的其他人名、项目或章节；首页直连向 muse2api 传递 `x-session-id`（`userId:sessionKey`），Harness LLM 代理按用户会话透传，`ThreadCache` 对显式会话键间严格隔离，禁止相同前缀跨会话复用上游 Muse 会话。
- **单轮回复去重**：上游号池偶发在同一用户回合返回两个 `message.assistant`（不同 message_id）；Rust worker / Python Noise 回退在收到后续 message_id 时先缓冲，完成后与已输出消息按归一化文本相似度比对，重复消息丢弃；首页直连最终正文再做保守段落去重。正常多段回答不受影响。
- **并发稳定性**：Bridge SSE 增加 15s 心跳保活；Harness 子进程默认握手时限 10s → 60s，并避免首次 profile 自检失败被永久缓存；同一会话新物理回合接管前显式中止旧回合控制器；不同会话之间互不影响。首页前端多会话流式隔离补回归测试。
- **交付链路收口**：画布变更 artifact 终态交付证据归一化为 Hono 公开对话传输合同（`tool_call` + `requirementIds` + 标量 attributes + criteria `reason`）；来源证据同样压平嵌套字段并绑定 requirement；号池升级工具信封 `_nonce` 不匹配改为标记 malformed 并带正确 nonce 进入修复，不再把原始 JSON 信封当正文回显导致画布小T中断。

### 验收标准
- [x] `agents-cli` 构建通过，新增/受影响单测覆盖非运行态 `state_change` 交付（artifact/response）、失败重试不清空已接受报告、会话并发隔离、默认握手超时与系统提示约束。
- [x] `hono-api` 构建通过、类型错误无新增；新增单测覆盖用户名注入、上游记忆禁令、重复段落去重、会话头隔离与前端多会话并发。
- [x] `muse2api` `test_thread_cache.py` / `test_chat_dedupe.py` / Rust `cargo test --release` 通过。
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过，受影响单测通过。
- [x] 真实 E2E（本地 `dev` 托管栈 `http://localhost:41010`，真实 PostgreSQL 与号池）：首页发送「你好」14.8s 返回「你好，验收用户小橙。今天想一起构思什么图像或视频想法？」（单份回复、无 Regina/第001章）；音色库画布建节点 50.3s、6 次工具调用（`record_user_intent` → `get_tool_schema` → `tapcanvas_flow_patch` → `get_delivery_evidence` → `report_delivery` 1 次失败后成功）→ `logical_succeeded` / `tool_delivery_verified`，无 `bash`/`grep`/`read` 源码探测循环（原 3 分 37 秒 / 28 次工具调用）。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 多入口建画布、用户称呼隔离、小T多轮与多任务并发压力验收（CESH-136）

在 CESH-135 修复基线（`dev@0fc7a57`）上，基于最新 `dev` 重建唯一在线托管全栈，对全部新建画布入口、用户身份防泄露、画布小T创作稳定性与多任务并发做真实链路多轮重复与并发压力实测；实测暴露的残留异常就地修复并复测。共 10 个修复提交（前任执行者 5 个 + 收尾 5 个），修复当时仅合入本地 `dev`，后随 CESH-137 一并发布。

- **实测中修复（前任执行者，`be09d63`…`83e05a0`）**：资产库 / 参考图转入画布丢失参考图与澄清回复交付校验误失败；上游静默卡顿重试加快（此前单次 300s 超时才回退，自由画布 / 角色与世界入口各出现一次 6 分钟回合）；画布异步媒体提交回执作为 `async_artifact` 终态交付证据，并识别 Hono 工具桥响应 `data` 内层包裹的回执；首页对话身份问句确定性兜底上游账号记忆泄漏；首页直连先缓冲再做身份泄漏兜底与去重后统一下发，避免流式增量泄露上游记忆名。
- **工具 schema 两端前缀归一（`25e6948` / `efecb2f`）**：Harness 向模型暴露的工具名带 `mcp__tapcanvas__` 前缀，Hono `tapcanvas_tool_schema_get` 此前只认裸名，并发批次 4/4 画布任务首调 404；现按裸名归一，agents-cli 的 `loadedDeferredSchemas` 缓存键同为裸名（只改一端会得到「schema 已加载仍提示未加载」的回归）。
- **report_delivery 两套证据 ID 互认（`2d093dc` / `ea003ec`）**：`get_delivery_evidence` 同时返回 `evidence`（`state-change:N:[…]` / `tool-output:N:[…]` / `async-submission:N`）与 `sourceEvidence`（`source:N`），但 `expectedDelivery` 路径只认前者、旧 `requirements` 路径只认后者，模型混用即被拒后重试；现按工具执行序号互认，criteria 回写解析后的 ID 以保持 Hono `criteria.evidenceIds ⊆ deliveryEvidence` 结构一致。执行不在证据目录内（内部工具 / 失败执行 / 越界）仍视为未知，媒体交付仍须真实 URL 或异步回执。
- **「先不运行」不再被前端自动运行（`5c4061e`）**：`AiChatDialog` 在 agent 写画布后会自动运行新建的可执行节点，节点数据上的 `aiChatAutoRun=false` 开关自 V1.0 起无任何写入方；音色库入口自带的「节点建好后先不要运行」被 agent 正确执行（idle 节点），前端却因 SSE 实时落画布与 reload 的先后竞态自动合成占位文案，并因号池无启用且定价的豆包音频模型而显示「失败」。现本轮用户指令含明确「不要 / 先不 / 暂不运行（执行）」或 do not run 时跳过两条自动运行路径。

### 验收标准
- [x] 唯一在线托管全栈基于最新 `dev` 重建重启（`multica env start stack`，`41000–41006`），保留健康账号 `ce3cebdd52d7`；Web / Admin / API `/health/ready` / Bridge `/health` / 号池 `/readyz` 全部就绪。注意停栈后需等待 30s 工作流运行时租约过期再启动，否则 `workflow_runtime_owner_already_active` 导致整栈退出。
- [x] 全入口新建画布 11/11 入口回合 `satisfied`、节点 / 参数正确：音色库 `/voices` 配音·甜美桃子（建好先不运行）、首页自由画布 / 一键成片 / 文学作品三大入口卡、首页快捷起步卡（生图 / 漫剧）、我的画布 `/projects`、技能与模板 `/skills`、提示词灵感 `/prompts`、角色与世界 `/world`、资产库 `/assets` 转入画布、作品广场 `/neo-tv`。
- [x] 用户称呼隔离：跨 5 个构建累计 23 轮（首页「你好」「我是谁」+ 创作指令、画布「我是谁」、并发会话中的身份问句；最终构建 6 轮）0 次出现 `Regina` / 上游账号名 / 串台章节，0 次重复拼接问候，均采用当前平台用户称呼。
- [x] 画布小T 5 轮（仅建节点不运行 / 文本节点修改 / 真实生图 / 多轮追问 / 切换画布后继续）5/5 `satisfied`，无 `bash` / `grep` / `read` 类探测；最终构建补跑真实生图 1/1（图片节点 `success`、资产 HTTP 200）。
- [x] 并发压力 2 组 × 3 会话（首页 + 画布 A + 画布 B）：最终构建 6/6 会话 `satisfied`、0 串台、0 中断、0 error 事件，4 个画布任务工具调用 5/5 零失败；墙钟 77s / 85s（修复前同批次 99s / 130s）。
- [x] 单测：`hono-api` 新增带前缀名查 schema 用例（去修复即失败）；`agents-cli` bridge 目录 92 条通过 91（既有 `skill-preload` 基线失败，主仓未改动构建同样失败），新增 4 条用例去修复即失败；`web` `tsc` 0 错误，`canvasMutation` / `autoRunCanvasNodes` 7 条通过。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

### 已知残留（不在本单修复范围）
- 入口自动发送路径（音色库 / 首页入口卡等 `openCanvas` 带指令自动发送）在回合完成后，对话卡片可能停在「任务处理中 / 小 T 正在执行当前回合」，刷新页面即正确显示最终回复；服务端持久状态始终为 `succeeded`，节点与回复均已正确落库。手动在画布输入的回合不受影响。控制台伴随一条 `[canvas-sync] SSE connection failed`，属 `AiChatDialog` 既有前端状态竞态，建议另开单跟进。
- 首页直连偶发自称「我是 Muse」（上游品牌名）而非「Somnia Studio 的小 T」；用户称呼正确，属品牌自称口径，建议在系统提示中收口。
- 号池唯一账号 `ce3cebdd52d7` 会话约 2027-01-02 16:36（+0800）到期（池状态 `expiring: 1`），Free plan 周配额已用 41%，需在此之前续登。

## 大版本收口发布：安全体检、文档收口、合入并推送 origin/main（CESH-137）

负责人授权的大版本收口发布：把已验收的本地 `dev`（`9206a87`，领先 `origin/main@354fd80` 92 个提交）收口后推送公开仓库 `main`。推送只动 `origin/main`：不强推、不推 `dev` / `agent/*` 与本地备份标签，不触碰 `origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless`；在线托管全栈（`:41000–41006`）全程不重启。各批次内容见根目录 `CHANGELOG.md`，逐项勾选见 `roadmap.md`。

- **推前核查**：GitHub 开放 PR 为 0；`origin/main` 仍为 `354fd80` 且 `dev..origin/main` 为空；主仓 `git status --short` 干净。
- **安全体检范围**：`origin/main..dev` 的全部新 blob（不只是净 diff），避免「先加后删」的文件随中间提交公开。模式覆盖私钥、常见厂商 API Key、JWT、Cloudflare / Muse Cookie、Bearer / Basic、URL 内嵌凭证与中文凭证短语；文件名层面核对 `.env*`、数据库、密钥、截图、日志与构建产物。
- **合并方式**：本地打保护标签 `backup/pre-main-release-<shortsha>`（不推送）；`dev` 以 `--no-ff` 合并到 `main`（合并提交不触碰任何工作区文件），仅执行 `git push origin main`；推送后 `dev` 与 `main` 拉齐到最新已推送 SHA。

### 验收标准
- [x] 无开放 PR、无远端冲突提交、主仓干净。
- [x] 595 个新 blob 扫描：高危模式 0 命中；13 个二进制均为 `public/theme-assets/` webp 主题素材；树内仅 `.env.example` 模板，无数据库 / 实机截图 / 临时产物；低危命中均为测试占位值与文档描述。
- [x] `CHANGELOG.md` 合并为 2026-12-31 发布条目（补录 CESH-120 / 133，CESH-135 / 136 归位）；`README.md` / `roadmap.md` 去除「待发布」描述并勾选各单「发布到公开仓库」。
- [x] `git push origin main` 成功，`git ls-remote` 核验 `refs/heads/main` 前进到发布合并提交，`backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）不变；主仓 `dev` = `main` = `origin/main`，`git status` 干净。

## 批量生图（generate_advanced + reconcile）交付校验假失败修复（CESH-140）

真实 Trace `public-chat-turn:e423086843bd59967689ba293012e0544f2318bb88156ab4e82827bdd952726c` 中，画布流水线第 2 步 `tapcanvas_image_generate_to_canvas`（`generate_advanced`，3 张批量参考图）已全部真实生成并落库，`tapcanvas_image_reconcile` 与 `tapcanvas_material_assets_sync` 也返回成功，但末尾 `report_delivery` 连续两次报 `Media delivery requires a real persistent HTTP(S) asset locator from terminal workflow output or an accepted async submission receipt.`。

- **批量异步回执识别**：`artifact-delivery-report.ts` 的 `asyncMediaSubmissionEvidences`（兼容导出单数 `asyncMediaSubmissionEvidence`）与 `deliveryEvidenceCatalog` 现识别 `generate_advanced` 的 `batch: true + results[]` 多节点回执，按节点拆分为 `async-submission:<执行序号>:<结果序号>` 的 `async_submission` 证据，保留 `nodeId`/`taskId`/`status`/`completionBoundary`/`mediaType`；空 `taskId`/`nodeId`、失败项与被拒绝批次（`ok: false`）不产出证据。`response-source-evidence.ts` 的 `evidenceExecutionIndex` 同步解析批量证据 ID，`source:N` 与 `verifiedAsyncMediaSubmissionDelivery` 兜底均可落到批量执行。
- **媒体终态证据识别**：`report_delivery` 的媒体校验不再硬性要求公网绝对 HTTP(S) URL。终态工作流输出接受持久本地 `/assets/...` 定位符；引用成功的 `tapcanvas_image_reconcile` / `tapcanvas_video_reconcile` 成功明细（`status: "success"` + 真实 `nodeId`，以及 `taskId` 或 `assetId` 或持久定位符之一）或 `tapcanvas_material_assets_sync` 的 `synced` / `canvas_authoritative` + `assetId` 真实落库回执、终态媒体生成成功回执，均可满足媒体交付。`running` / `failed` / `lookup_failed` / 缺少 `nodeId` / 没有任何真实任务或资产凭据的假成功、以及媒体类型错配（例如视频回执冒充图片）仍被严格拦截。`verifiedAsyncMediaSubmissionDelivery` 兜底路径在无异步回执时同样接受上述终态媒体回执，并保持异步提交证据优先。
- **Hono 传输合同**：核对 `hono-api` 侧 `public-chat-delivery-verifier.ts`，批量异步回执、reconcile 与素材同步证据投影后的 `tool_call` 信封（`sourceRef`、`requirementIds`、标量 `attributes` 与 criteria 回写）均满足现有结构校验，生产代码无需放宽；新增回归单测锁定该契约，避免 `agents_bridge_terminal_delivery_protocol_invalid`。

### 验收标准
- [x] `agents-cli` `tsc` 构建通过；`artifact-delivery-report` / `response-source-evidence` / `delivery-contract` / `tool-delivery-evidence` 共 35 条单测通过；全量 `scripts/run-tests.mjs` 96/97 通过（仅既有 `skill-preload` 基线失败）。
- [x] `hono-api` `public-chat-delivery-verifier.test.ts` 13 条通过（含批量回执与 reconcile 证据信封）。
- [x] 新增单测覆盖：`generate_advanced` 批量多节点提交与回执拆分、reconcile 本地资产成功回执、素材同步 `assetId` 回执、视频 reconcile、终态本地 `/assets/...` 定位符，以及未真实生图 / 假成功 / 媒体类型不匹配负例。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。


## 五步流水线生成参数联动与小T对话 UI 修复（CESH-138）

章节五步流水线（`/projects/:projectId/chapters/:chapterId/canvas`）第 2 步「角色与场景」等复用 `IntentConfigModal` 的生成参数弹窗与右侧 AI 对话面板体验修复：

- **生成参数与 `/muse-models` 实时能力联动**：新增 `intentImageOptions.ts`，按当前选中图片模型的 `meta.imageOptions` 实时派生可选分辨率与比例（`imageSizeOptions` 优先，缺失时回退 `resolutionOptions`；默认值取模型声明的默认规格，如号池图片模型仅发布 `1K`）；不支持的分辨率不再显示，模型未声明能力时下拉明确禁用且不提交未声明规格；`modelCatalogMeta.ts` 解析 `defaultResolution` 作为默认分辨率回退。弹窗按可执行请求模型键提交 `generationConfig`（`imageModel` / `imageSize` / `imageAspect`），模型显示名与请求键不一致时同时展示请求键，确保 UI 所选与实际提交给小T的入口参数一致。
- **AI 对话标题过滤结构化 JSON**：`chatSessionTitle.ts` 解析 `{"mode":"reply","text":"…"}` 等结构化包装（含 Markdown 代码块与字段兜底），无法解析或被截断的 JSON 包装回退为空并由面板显示默认「AI 对话」；读取 / 写入 / 展示标题均经 `sanitizeSessionTitle`，旧版本地存储的原始 JSON 标题不再泄露。
- **生成参数弹窗视觉统一**：新增 `IntentConfigModal.css`，将亮蓝主按钮改为中性科技灰主题的亮白主操作按钮（`--tc-cta-fill` / `--tc-color-on-cta`），同步统一弹窗底色、边框、下拉框与下拉面板、取消按钮、复选框、开关与分段控件。
- **三栏同屏顶部 5 步进度条响应式**：`workbench.css` 对 `.tc-pipeline-main` 启用容器查询；主区宽度 ≤ 720px（左侧目录 + 中间流水线 + 右侧 AI 对话同屏）时阶段条横向平滑滚动，各阶段保持完整名称与计数、不再被压成单字省略。

### 验收标准
- [x] 仅修改 `tapcanvas/apps/web` 前端代码与测试，不触碰 `agents-cli`。
- [x] 新增 / 更新单测：`IntentConfigModal.test.tsx` 4 项（仅展示模型支持分辨率、切换模型联动、无能力元数据禁用且省略规格、分镜 16:9 默认）、`intentImageOptions.test.ts` 5 项、`chatSessionTitle.test.ts` 新增 5 项、`IntentActionGroup.test.tsx` 更新为目录驱动参数；相关 28 个测试文件 198 项全部通过。
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过。
- [x] 同步 `spec.md` / `roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 管理端 admin-web 20 页收敛为 3 组 8 页（CESH-142）

按负责人批准的导航精简方案重构 `admin-web/`（仅前端与文档，不改动 `tapcanvas/apps/web`、`agents-cli`、后端接口与 `muse2api/`），把原 5 组 20 个入口收敛为 3 组 8 页，并保留旧路由兼容重定向与全部既有业务能力。

- **导航与路由**：经营与用户（`/overview` 经营总览、`/users` 用户与增长、`/commerce` 商品与订单）、内容与算力（`/content` 内容与门面、`/models` 模型与定价、`/pool` 号池管理）、系统与排障（`/settings` 系统设置、`/diagnostics` 日志与排障）。合并页通过 `TabbedPage` + `useQueryTab` 实现 `?tab=<name>` 双向同步与首次切换懒加载（`defineAsyncComponent`），复用原成熟视图组件；移除嵌入页签内与一级页签重复的卡片标题，并压缩内层页签的页头尺寸。
- **页签合并**：`/users`（用户与团队 / 签到奖励 / 邀请裂变）、`/commerce`（商品与权益 / 订单与退款 / 积分总账）、`/content`（门面与模板 / 提示词库 / 技能管理 / 公告与通知）、`/pool`（账号维护 / 健康与实时队列，合并号池健康与 Muse 生成队列）、`/diagnostics`（请求追踪 / 平台调用日志 / 操作与会话审计）。`RequestLogsView.vue` 保持独立组件不变，供后续 CESH-141 在其内升级全景聚合追踪。
- **系统设置**：原 `GrowthOpsView` 的会话有效期、最大活跃设备数、开放会员购买分别落在 `SettingsView` 既有 G02（注册登录与会话）与 G04（签到、邀请与会员）配置组，沿用原有统一设置校验 / 草稿 / 发布接口与完整保存生效链路，仅对齐字段标签；`CheckinRewardsPanel` 仅保留每日签到与周期会员订阅管理，`ReferralRewardsPanel` 合并原邀请配置与拉新数据总览。
- **下线入口与旧路由兼容**：移除作品审核（`/moderation`）、对账与差异（`/reconciliation`）、服务接入 / Key 管理（`/service-access`）一级入口与对应视图文件，后端接口保留；为全部旧路由配置重定向（`/products`→`/commerce?tab=products`、`/billing`→`/commerce?tab=orders`、`/ledger`→`/commerce?tab=ledger`、`/growth`→`/users?tab=checkin`、`/showcase`→`/content?tab=showcase`、`/prompts`→`/content?tab=prompts`、`/skills`→`/content?tab=skills`、`/announcements`→`/content?tab=announcements`、`/muse-pool`→`/pool?tab=accounts`、`/pool-health`→`/pool?tab=health`、`/request-logs`→`/diagnostics?tab=request-logs`、`/queue`→`/diagnostics?tab=platform-logs`、`/audit`→`/diagnostics?tab=audit`，以及上述 3 个下线入口回 `/overview`）。经营总览移除指向已下线对账页的入口链接。
- **验证**：`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过；Playwright 在本地真实后端与临时用户端预览实例上完成 59 项检查全过（3 组 8 页侧边栏、全部合并页签切换与 `?tab=` 同步、按需加载的懒加载验证、16 条旧路由重定向、`RequestLogsView` 渲染、首页装修实时预览 iframe 快照同步、G02/G04 字段展示），浏览器控制台 0 错误。

### 验收标准
- [x] 侧边栏与路由收敛为 3 组 8 页，多 Tab 合并页支持 `?tab=` URL 同步与切换懒加载，无功能回退。
- [x] 旧路由全部配置重定向，3 个多余一级入口下线且后端接口未删除；`RequestLogsView.vue` 保持独立清晰。
- [x] 系统设置保留会话有效期、最大活跃设备数、开放会员购买字段与原有保存生效链路。
- [x] `admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过；Playwright 实测 59/59 通过并附关键截图。
- [x] 同步 `admin-web/README.md`、`spec.md`、`roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 全链路唯一 ID 追踪后端核心（CESH-143）

`hono-api` 侧全链路追踪改造：异常与关键写必落库、`AsyncLocalStorage` 贯通 DB 与外调、管理端多维全景聚合查询。与 `CESH-138`（`web`）/ `CESH-140`（`agents-cli`）/ `CESH-142`（`admin-web`）并行，只改 `tapcanvas/apps/hono-api/` 与本文档。

- **落库策略**：`api_request_logs` 从「仅慢（默认 ≥30s，`REQUEST_TRACE_SLOW_MS` 可配）或中止」扩展为 `aborted || isSlow || status >= 400 || isCriticalWriteRoute(method, path)`。关键业务写白名单覆盖登录注册 `/auth/*`、下单支付/退款（`/billing/orders*`、`/billing/subscriptions*`、`/payments*`、含 `refund` 的写路由）、生图/生视频/成片 `/tasks` 与 `/chapters/*/film*`、小T对话 `/public/agents/chat*`；反代误留 `/api` 前缀先剥离再匹配。普通 200 读请求仍不落库以控制表体积。
- **异常快照**：`middleware/error.ts` 在 4xx `AppError` 与 500 未捕获异常分支，把脱敏后的 `code` / `message` / 精简异常栈（≤8 行）写入当前请求 trace 快照（`trace_json.error` 并追加 `request:error` 事件）。凭据键值对、`Authorization` / `Cookie`、`Bearer` / `Basic` 与 URL 查询参数中的凭据字段统一脱敏。
- **请求上下文**：新增 `src/trace-context.ts`，基于 `AsyncLocalStorage`；`requestTraceMiddleware` 在入口用 `runWithRequestTrace(...)` 包裹 `next()`，业务函数签名不变。`src/db/db.ts` 统一包装 `$queryRawUnsafe` / `$executeRawUnsafe`，在上下文内记录失败 SQL（`db:error`）与慢 SQL（`db:slow`，默认阈值 500ms，`DB_TRACE_SLOW_MS` 可配）的脱敏 SQL 模板（字符串字面量替换为 `'?'`）、耗时与错误摘要，不记录绑定参数。`src/outbound-trace.ts` 的 `tracedFetch` 接入 agents-bridge、muse2api（含管理面、LLM 代理与任务出站）、ZPAY、Resend：自动透传 `X-Request-Id`（已有头不覆盖），记录脱敏目标（origin + pathname，不含 query / URL 内嵌凭证）、方法、状态码、耗时、错误摘要与下游 `taskId` / `turnId`（成功 `outbound:call`、HTTP ≥400 / 网络异常 `outbound:error`）。`/public/agents/chat` 额外写入 `public:chat:turn_identity`（turnId）事件，任务执行写入 `task:vendor:result`（taskId）事件。
- **管理端多维聚合查询**：新增 `GET /admin/request-logs/lookup?q=<requestId | public-chat-turn:* | taskId>`（也接受 `requestId` / `turnId` / `taskId` / `id` 参数；缺参或超 256 字符返回 400，全未命中 404）。返回结构：
  - `matchedBy`: `"requestId" | "turnId" | "taskId"`；
  - `request`: `api_request_logs` 原字段 + `trace`（解析后的 `trace_json`，含 `events` / `error`）+ `timeline`（事件数组），无请求记录时为 `null`；
  - `executionTraces: { traces, turnRuns }`：`traces` 为关联 `execution_traces`（含解析后的 `toolCalls` / `decisionLog` / `meta`、`error_code` / `error_detail`）；`turnRuns` 为关联 `public_chat_turn_runs`（含 `turn_verdict` / `run_outcome` 与解析后的 `turnVerdictReasons` / `toolStatusSummary` 等）；
  - `tasks`: 命中的 `task_statuses` 与 `task_results` 摘要（`source` 标明来源）。
  - 聚合时从 `request.trace` 与执行 trace 内继续提取 `taskId` / `turnId` 展开关联；原有 `GET /admin/request-logs/:requestId` 响应结构保持不变。

### 验收标准
- [x] 单测覆盖：4xx / 5xx / 关键写必落库、普通 200 读不落库与慢请求兜底；异常快照脱敏；`AsyncLocalStorage` 下 DB 慢/错 SQL 与外调事件挂入同一 `requestId` 时间线且脱敏；按 `requestId` / `turnId` / `taskId` 聚合查询与旧路由兼容。
- [x] `hono-api` 类型检查无新增错误、构建通过；新增与受影响模块单测通过（`email-channel`、`public-agents-chat.billing` 两条为既有基线失败，主仓对照同样失败）。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。


## 全链路追踪前端 / 管理端对接与联合验收（CESH-141）

在 CESH-143 后端聚合查询、CESH-142 新版管理端与 CESH-138 / 140 修复合入 `dev` 后，完成第 3–4 步前端接入并在重建重启后的唯一托管全栈上做四单联合验收（与 `tapcanvas/apps/web`、`admin-web`、`hono-api` 的少量错误响应补齐及根文档；未改 `muse2api/` 与 `agents-cli/` 业务代码）。

- **用户端统一追踪码（第 3 步）**：
  - 新增 `tapcanvas/apps/web/src/utils/traceCode.ts`：统一完整追踪码规范化、展示遮蔽（`fe_12345…abcdef` / `public-chat-turn:14da1fd2…7d0952`）、`（追踪码：<完整 ID>）` 追加与拆分，以及从响应 JSON / `details.requestId` / CORS 暴露的 `X-Trace-ID` / fetch 拦截器标记读取完整 ID；复制始终使用完整 ID（保证能在管理端检索还原）。
  - `auth/fetch401Interceptor.ts` 继续为所有内部 API 注入 `X-Trace-ID`，并在 `Response` 上记录生效追踪 ID（小T对话优先响应头重写后的 `public-chat-turn:*`）。
  - `api/server.ts` 的 `throwApiError`、认证（登录 / 验证码 / 注册 / 重置密码 / 微信会话）、账户（`portal/accountApi.ts`）与计费（`billing/billingApi.ts`）请求错误统一附加追踪码并携带 `requestId`；登录失败仍显示「账号或密码错误」统一文案，仅追加追踪码不泄露校验细节。
  - `ui/toast.tsx` 自动识别消息中的追踪码：展示遮蔽形式并附复制图标按钮，点击复制完整 ID 后轻提示「追踪码已复制」；表单行内错误逐处改用 `ui/TraceErrorText.tsx`（登录 / 注册 / 找回密码 / 支付收银台），同样展示遮蔽追踪码与一键复制，并支持附带 `回合 ID`。
  - 画布小T「本轮执行失败」卡片底部常显「追踪码 + 回合 ID」行（不再藏在折叠详情里），分别复制完整 ID；`AiChatDialog` / `homeGenerationStore` 把响应 `trace.requestId`（完整）与 `turnId` 写入失败消息，首页失败气泡复用 `TraceErrorText`。
  - `hono-api` 500 未捕获异常响应体补顶层 `requestId`（与 4xx `AppError` 一致），并补单测。
- **管理端全景还原（第 4 步）**：`admin-web/src/api/observability.ts` 新增 `lookupTraceAggregate` 与聚合类型；`RequestLogsView.vue` 改为调用 `GET /admin/request-logs/lookup?q=<requestId | public-chat-turn:* | taskId>`，分四块展示：请求概况与异常（`trace.error` code/message/status/stack 或 `request:error` 事件）→ 阶段 / SQL / 第三方外调时间线（`db:*` / `outbound:*` / `request:error` 分类计数与临时色标签）→ 小T 工具调用与判决详情（`turnRuns` 判决/原因/诊断标记/工具状态摘要/Agent 判决 + `traces` 工具调用表/决策日志/meta/错误）→ 关联生成任务状态（`task_statuses` / `task_results` 可展开 data/result）。移除「普通报错查不到请翻 stdout grep」旧提示与空态文案，404 展示后端固定提示。
- **验证**：`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过；`web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；`hono-api` 构建通过、`error.test.ts` / `request-logs.*.test.ts` 27 项通过；web 相关单测（`traceCode`、`TraceErrorText`、`chatFailureModel`、`authForm`、`toast`、登录/注册/找回、计费、首页对话等）通过。Playwright 在 `multica env start stack` 托管的唯一全栈（端口 41000-41009，保留号池账号 `ce3cebdd52d7`）完成四单联合实测并附截图：CESH-138 生成参数弹窗仅 `1K`、亮白主 CTA（`rgb(244,245,247)` / 深色字）、字符无原始 JSON、960px 三栏视图顶部五步条完整可读；CESH-140 真实跑通章节画布「生成角色卡」批量生图（`muse-image · 1K · 1:1`，3 张异步任务全部 `succeeded`，18/18 工具调用成功，回合 `satisfied` / `promote` / `tool_delivery_verified`，324s）；CESH-142 三组八页、8 条路由、旧路由重定向与诊断 3 Tab 正常；CESH-143+141 登录 401 表单行内错误展示并一键复制完整 `fe_*` 追踪码（「追踪码已复制」），`POST /tasks` 缺模型 `AppError 400 model_not_configured` 在管理端还原出请求概况 / 异常 code/message/stack / 时间线，登录 200 关键写与真实小T回合（`/public/agents/chat`，含 `outbound:call`、回合运行 `satisfied` 与执行 trace，批量生图回合含 3 个成功任务）可按 `requestId` / `public-chat-turn:*` 一键还原。

### 验收标准
- [x] 用户端通用 API 报错 Toast、表单 / 支付弹窗错误、画布小T失败卡片统一展示可读追踪码与一键复制（复制完整 ID，复制后提示「追踪码已复制」），小T失败卡片同时展示 / 关联 turnId。
- [x] 管理端「日志与排障 → 请求追踪」对接 `GET /admin/request-logs/lookup`，支持 requestId / turnId / taskId 检索并分块展示请求概况与异常、阶段 / SQL / 外调时间线、小T工具调用与判决、关联生成任务状态；旧 grep 提示已移除。
- [x] 后端补齐 500 响应顶层 `requestId`；`hono-api` / `web` / `admin-web` 类型检查与构建通过，相关单测通过。
- [x] 唯一托管全栈（`multica env start stack`，41000-41009，保留健康账号 `ce3cebdd52d7`）重启后完成 CESH-138 / 140 / 142 / 143+141 真实联合验收并附实机截图。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`，和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 增量发布：安全体检、文档收口、合入并推送 origin/main（CESH-149）

负责人授权的增量发布：把已联合验收的本地 `dev`（`25d4585`，领先 `origin/main@023c03a` 7 个提交，覆盖 CESH-138 / 140 / 142 / 143 / 141）收口后推送公开仓库 `main`。推送只动 `origin/main`：不强推、不推 `dev` / `agent/*` 与本地备份标签，不触碰 `origin/backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）；在线托管全栈（`:41000–41006`）全程不重启。各批次内容见根目录 `CHANGELOG.md`，逐项勾选见 `roadmap.md`。

- **推前核查**：GitHub 开放 PR 为 0；`origin/main` 仍为 `023c03a` 且是 `dev` 的祖先（无远端冲突提交）；远端无 `dev` / `agent/*` 分支；主仓 `git status --short` 干净。
- **安全体检范围**：`origin/main..dev` 的全部 103 个新 blob（不只是净 diff），避免「先加后删」的文件随中间提交公开。模式覆盖私钥、常见厂商 API Key、JWT、Cookie / 会话 ID、Bearer / Basic、URL 内嵌凭证、硬编码凭据赋值、环境变量赋值、中文凭证短语、高熵随机串与邮箱 / 手机号；文件名层面核对 `.env*`、数据库、密钥、截图、日志与构建产物。
- **合并方式**：本地打保护标签 `backup/pre-main-release-<shortsha>`（不推送）；`dev` 以 `--no-ff` 合并到 `main`（合并提交不触碰任何工作区文件），仅执行 `git push origin main`；推送后 `dev` 与 `main` 拉齐到最新已推送 SHA。

### 验收标准
- [x] 无开放 PR、无远端冲突提交、主仓干净。
- [x] 103 个新 blob 扫描：高危模式 0 命中；全部为 ts / tsx / vue / css / md 文本、无二进制；无 `.env` / 密钥 / 数据库 / 截图 / 临时产物；低危命中均为设置项标签文案、存储键名、模型名与测试占位值。
- [x] `CHANGELOG.md` 新增 2027-01-01 发布条目；`roadmap.md` 勾选 CESH-138 / 140 / 142 / 143 / 141「发布到公开仓库」并新增发布记录；`README.md` 补记本批次已发布。
- [x] `git push origin main` 成功，`git ls-remote` 核验 `refs/heads/main` 前进到发布合并提交，`backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）不变；主仓 `dev` = `main` = `origin/main`，`git status` 干净。


---

## 通用 S3/MinIO/OSS 适配与管理端 G06 存储设置真实接线（CESH-155）

覆盖双模型盲审 C-18 / C-19 / A21 / B-17。仅改动 `rustfs.client.ts`、`settings-schema.ts`、`settings-runtime.ts`、`settings.routes.ts`（存储测试分支）、`node-env.ts`、`types.ts`、`admin-web/src` 与根文档；不改 `asset.hosting.ts` / `asset.routes.ts` / `tapcanvas/apps/web`。

### 通用 S3 契约
- `OBJECT_STORAGE_PROVIDER` 新增 `s3`（兼容 MinIO / RustFS / 阿里云 OSS / 任意 S3），保留 `tos` / `r2` 既有语义；`S3_*` 环境变量契约：`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`、`S3_SESSION_TOKEN`（可选）、`S3_ENDPOINT_URL`、`S3_REGION`（留空默认 `us-east-1`）、`S3_BUCKET`、`S3_PUBLIC_BASE_URL`（留空按端点与路径风格推导）。
- 移除 `tos-s3-*` / `*.r2.cloudflarestorage.com` 域名白名单；通用 `s3` 允许内网 `http://` 端点，TOS / R2 仍要求 https。`OBJECT_STORAGE_FORCE_PATH_STYLE` 可覆盖路径风格（`true/false/1/0`），默认 `s3` 为 `true`、`tos`/`r2` 为 `false`，`S3Client` 与 `createObjectStorageClientFromConfig` 实际透传 `forcePathStyle`。
- `OBJECT_STORAGE_PROVIDER=local` 显式视为对象存储关闭：即使部署环境残留 `TOS_*`/`R2_*`/`S3_*` 也不再抛 `OBJECT_STORAGE_PROVIDER is required`；env 快照中显式空串优先于进程环境变量，用于管理端发布 local 时硬屏蔽残留配置。

### 管理端 G06 设置真实接线与探测
- `settings-schema.ts` 的 storage 组收敛为 `provider: local | tos | r2 | s3`，移除 `oss` 半成品枚举与运行期零引用的死字段（直传开关、各类上限、MIME、临时保留小时、provider 的 `cdnUrl`/`prefix`/`signedUrlTtlSeconds`）；旧草稿里的 `oss` 与已移除字段在读回时自动归一丢弃，不破坏历史版本解析。provider 段落新增 `forcePathStyle`（`s3` 默认 `true`），`endpoint` / `publicBaseUrl` / `localPublicBaseUrl` 支持 `http(s)` 绝对地址。
- `settings-runtime.ts` 将发布后的 `provider`、`endpoint`、`region`、`bucket`、`accessKeyId`、`secretAccessKey`、`sessionToken`、`publicBaseUrl`、`forcePathStyle`、`localPublicBaseUrl` 完整映射到 `TOS_*` / `R2_*` / `S3_*` / `OBJECT_STORAGE_FORCE_PATH_STYLE` / `LOCAL_ASSET_PUBLIC_BASE_URL`，并清空非当前 provider 的残留存储变量；`node-env.ts` 补齐 `S3_*` 与 `OBJECT_STORAGE_FORCE_PATH_STYLE` 投影。
- `POST /settings/storage/test` 改为真实探测：本地模式在本地资产目录真实写入并读回探测文件后清理；TOS / R2 / S3 模式按草稿配置与已存凭据构造 S3 客户端（单次尝试、8s 超时）发送真实 `HeadBucket`，成功 `CONNECTED · head_bucket`，404 / 401|403 / 其他网络错误分别落到 `bucket_not_found` / `access_denied` / `network|timeout`，并回传 `httpStatus` / `errorCode`。
- 管理端 G06 开放存储类型选择（`local/tos/r2/s3`），按当前 provider 渲染端点、区域、存储桶、公开前缀、路径风格与该 provider 的凭据输入；「测试连接」按钮直接走真实探测。

### 管理端门户预览基址
- 新增 `admin-web/src/utils/portalBase.ts`：优先 `VITE_PORTAL_BASE_URL`，开发态未配置回退 `http://localhost:5175`，生产态未配置回退当前站点 origin；`ShowcaseView.vue` 与 `PromptLibraryView.vue` 改用该工具并在未配置时给出明确提示，不再在公网构建里写死 localhost。

### 验收标准
- [x] `rustfs.client` 通用 s3 / 路径风格 / local 屏蔽 / 域名白名单移除单测通过；`settings-runtime` 存储映射与真实探测单测通过。
- [x] `hono-api` 相关单测与构建通过（`rustfs.client` 25 项、`settings-runtime` 11 项、商业模块 66 项）；`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过。
- [x] 同步 `spec.md` / `roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
## 公网生产配置与安全基线加固（CESH-158）

双模型盲审（CESH-150 / CESH-151）交叉对比后的 Stage 1 生产安全加固子单，仅改动部署配置、鉴权/安全中间件、启动脚本、容器前置脚本与文档。

- **Docker 公网部署与配置修正**：
  - `docker-compose.yml`：移除 `LOCAL_ASSET_PUBLIC_BASE_URL` 的 `127.0.0.1:5175` 写死默认值（改留空按请求 Origin 推导，生产在 `.env` 显式填写 `https://<域名>/assets/local`）；`web` 构建默认 `VITE_OBJECT_STORAGE_PROVIDER=local` 并去掉 TOS/R2 上游域名内置；移除死变量 `AUTH_PHONE_OTP_TRACE`、`CONSULT_AGENTS_DOCS_ROOT`；全部 11 个服务统一 json-file 日志轮转（`max-size: 50m`、`max-file: 5`）；生产默认 `NODE_ENV=production`、`DEBUG_HTTP_LOG=0`、`AGENTS_BRIDGE_DEBUG_LOG=0`、`WORKFLOW_LOCAL_JAVASCRIPT_ENABLED=false`；Redis 支持可选 `REDIS_PASSWORD`（自动 `--requirepass` 与 AUTH URL）；Node 服务加 `no-new-privileges`。
  - `.env.example`：显式列出 `LOCAL_ASSET_PUBLIC_BASE_URL`、`VITE_PORTAL_BASE_URL`、`VITE_ADMIN_PREVIEW_ORIGIN`、`VITE_OBJECT_STORAGE_PROVIDER=local`、`REDIS_PASSWORD`；`TAPCANVAS_ADMIN_PASSWORD` 改为留空（由 `docker-deploy.sh init` / `start.sh` 自动生成随机强口令），移除 `change-me-admin-password` 占位弱口令。`admin-web/Dockerfile` 透传 `VITE_PORTAL_BASE_URL`，`web/Dockerfile` 透传 `VITE_ADMIN_PREVIEW_ORIGIN` 并默认 `local`。
  - `tapcanvas/apps/web/nginx.conf`：补 `/canvas-presence/` 与 `/yjs/` WebSocket 反代（Upgrade/Connection + 3600s 超时）；`$host` 全部改 `$http_host`；`server_tokens off` 与安全响应头；`/assets/local/` 优先从只读共享卷 `/var/www/assets/local` 静态直出（`try_files` 未命中回退 API）；compose 给 `web` 挂载 `assets-public`。
- **生产安全基线收口**：
  - 消除默认弱口令：`start.sh` 自动生成随机高强度 `TAPCANVAS_ADMIN_PASSWORD` 写回本机 `.env`（不打印明文，仅首次打印一次读取指引）；`bootstrap-admin.ts` 在 `NODE_ENV=production` 下拒绝空值、`123456`、`change-me-*` 及不足 8 位口令；`hono-api/.env.example`、`docs/QUICKSTART.md`、`docs/docker-deploy.md` 同步改为随机口令流程与查看命令。
  - `logRedaction.ts` 新增脱敏 `otp`、`verificationCode`、`inviteCode`（原含裸 `code`，CESH-160 收窄为仅入站请求体遮盖，错误码保留明文）。
  - `app.ts`：HSTS 仅在 `X-Forwarded-Proto=https` 时下发且移除 `includeSubDomains`；生产默认关闭无鉴权 `/`、`/docs`、`/docs.md`、`/openapi.json`、`/openapi.public.json`（可用 `PUBLIC_API_DOCS_ENABLED=1` 显式开启）；`httpDebugLog.ts` 生产未显式配置时默认关闭。
  - `http-security.ts` 与 `auth.cookies.ts`：仅在直连 Host 缺失/内网服务名时才信任 `X-Forwarded-Host`，本地开发来源放行与 Cookie `secure:false` 需同时满足非生产、回环 Host、无跨回环转发 Host、非 HTTPS，防止伪造 `Host: localhost` / `X-Forwarded-Proto` 绕过。
  - `prepare-container-start.mjs`：检测到 schema/migration 变更时在迁移前真实执行 `pnpm db:pg:backup`（保留最近 `PG_BACKUP_KEEP_LATEST` 份）。
  - `workflow-runtime-ownership.ts`：续约瞬断允许连续 3 次失败重试（成功后清零计数），连续 3 次才判定 `workflow_runtime_ownership_renewal_failed`；代次被替换仍立即失主。
  - `recipes.json`：14 条 `https://file.beqlee.icu/...` 外部图床预览链接改为内联 SVG 空占位；`docs/docker-deploy.md` 新增公网 TLS 反代 + 登录限流 + 默认 server 444 模板。

### 验收标准
- [x] `bash -n start.sh` 通过；`docker compose --env-file .env config -q`（含 `REDIS_PASSWORD` 有/无值）校验通过。
- [x] `hono-api` 相关安全 / Cookie / 日志脱敏 / ownership / bootstrap / app 生产加固 / 配方读取单测全部通过；`hono-api` 类型检查无新增错误、`pnpm build` 通过。
- [x] 同步 `spec.md` / `roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 双模型盲审修复 Stage 1 · 本地/云端资产双模与成片链路打通（CESH-154）

在不引入新依赖、不改 `rustfs.client.ts` 的前提下，收口 `hono-api` 在「无对象存储」本地模式下的资产生命周期与 ffmpeg/ffprobe 成片链路：

- **统一 `AssetStore` 双模抽象**：新增 `src/modules/asset/asset.io.ts`，提供 `resolveAssetIo(c)`（有对象存储走 S3，无对象存储走 `assets/public` + `/assets/local/<key>`）与 `resolveReadableAssetUrl(c, url)` / `resolveReadableAssetFilePath(c, url)`（命中 `LOCAL_ASSET_PUBLIC_BASE_URL` 或 `/assets/local/` 前缀时直接映射本机文件路径，避免服务端 / ffmpeg / ffprobe 绕 `127.0.0.1:5175` 回环）；`resolveOwnAssetFetchUrl(c, url)` 让服务端主动取自家 `/assets/local*`、`/assets/muse*` 时优先走 API 内部源站。
- **图片与视频参考图本地降级**：`image-reference-hosting.ts` 与 `video-reference-transport.ts` 保持云对象存储优先；未配置对象存储且处于本地模式时不再抛 `image_reference_transport_storage_unavailable` / 存储未配置错误——`/assets/local/*` 直接读盘校验、`/assets/muse/*` 经同源代理读取校验、外部图下载校验 MIME 与体积后落盘 `assets/public`，统一以 `data:` URI 内联转交 `muse2api`；参考图收集器同步接受本地路径与 `data:image/*`。
- **解除多段视频拼接与混音死闸门**：移除 `concatVideosFromUrls` 的 `allowLocalMediaProcessing !== true` 恒拒检查（所有调用方统一显式传入），`concatVideosFromUrls` / `muxAudioOntoVideo` 输入支持本地磁盘直读、输出经 `AssetStore` 落本地 `assets/public`（`/assets/local/*`）或 S3，不再要求对象存储。
- **商业后期技术核验**：`finishing-verification.ts` 新增本地 `ffprobe` 默认探测（`parseFfprobeJson` / `probeMediaWithLocalFfprobe`，本机资产走磁盘路径）；编排器在探测确实失败时降级为非阻塞告警并继续推进（源片提交前告警后继续、母版核验失败返回成功并附 `verificationWarning`），不再永久停在 `running`。
- **号池 `/assets/muse/*` 产出持久化**：本地模式下任务托管把 `/assets/muse/*` 媒体转存进 `assets/public`（落本地 `/assets/local/*`），号池清理媒体后画布不再永久裂图；转存失败时保留原代理 URL 并告警，不阻断任务。
- **下载代理与本地流式上传**：`GET /public/asset-download` 识别自家本地资产直接流式读盘返回（不再被 403 SSRF 误拦）；本地 `POST /assets/upload` 改为流式管道写盘，上限默认 200MB（`ASSET_UPLOAD_MAX_BYTES` 可配），先校验 `content-length` 并在写入过程中限流防 OOM。

### 验收标准
- [x] `resolveAssetIo` / `resolveReadableAssetUrl` 双模解析与内网直读映射落地；无对象存储下图片 / 视频参考图传输、多段视频拼接、混音、后期 ffprobe 探测、下载代理本地放行、本地流式上传均有针对性单测通过。
- [x] `hono-api` 类型检查无新增错误（基线存量不变），新增与相关单测全部通过。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 双模型盲审毛刺根治与能力门禁（CESH-157）

基于 CESH-150 / CESH-151 双模型盲审交叉对比，集中根治三类体验毛刺与死入口，并修正 TTS 单价偏差（仅改动 `web` 聊天/门户/节点面板、`hono-api` 身份与音频模块、`muse2api` 线程缓存增量路径及相关单测与根文档）。

- **openCanvas 首轮卡「任务处理中」与 `localhost` 误判**：
  - `AiChatDialog.tsx` 删除把 `localhost` / `127.0.0.1` 视为占位域名的错误（仅保留 `example.*`），本机资产地址不再被丢弃或反复转存。
  - `replyDisposition.ts` 新增 `isTerminalChatStreamResult`：`result` 事件仅在终态响应（`succeeded` / `failed` / `cancelled` / `waiting_input`，或缺失生命周期投影）时收尾本地传输；`physical_suspended` 等非终态帧不提前 abort 流、不终止 `activePublicTurnId` 对账。`AiChatDialog` 与 `homeGenerationStore` 均按此判定，并忽略 `done` 的 `physical_suspended` 中间帧。
  - `AiChatDialog` `send()` 的 `finally` 始终解除 `sending` 锁，`ownsCurrentTurn` 只决定是否清理 `activePublicTurnId` / 执行态投影；渲染期 `effectiveChatSessionKey` 与会话作用域改为直接复用 `resolveLiveChatSessionScope` 同一真源（章节 project 权威、flow 归属校验、director 锚点统一解析）。
  - 首页挂起 prompt 按 `projectId` 记录消费、定时器引用统一清理、未发送即卸载/切换项目时回写 pending 供重挂载消费；`chatCommandStore.enqueueUntilFlow` 对同项目同章节同文案的重复排队去重。
- **首页 & Agent Harness 自称「我是 Muse」**：
  - `chat-platform-identity.ts` 新增上游自称拦截（`我(是|叫|名为) Muse/豆包/火山`、`I am Muse`），身份问句扩展「你叫什么 / 你的名字 / 自我介绍」；`buildPlatformUserIdentityPrompt` 与 `buildPlatformUserTurnDirective` 每轮强化「你是 Somnia Studio 的创作助手小T，不要自称 Muse」。
  - `chat-base-system.ts` 基础系统提示品牌文案改为 Somnia Studio；`task.agents-bridge.ts` 在 Agent Harness 最终文本出口挂载 `sanitizeUpstreamIdentityLeak`；`home-direct-chat.ts` 同步强化系统提示。
  - `muse2api` 线程缓存增量路径（`/v1/chat/completions`、`/v1/responses`、`/v1/messages`）在 `[CONVERSATION UPDATE]` 中持续保留首条 system 约束，避免续聊轮次丢失平台身份提示。
- **音色库 TTS 能力门禁、死入口收敛与计费口径修正**：
  - `audio-speech.ts` 新增 `resolveDoubaoSpeechCapability`（动态检查号池模型目录中是否存在启用、已定价的 speech + doubao 引擎模型）；无可执行 speech 模型时合成返回 `503 tts_unavailable`（「当前环境未接入语音合成引擎」）。`/public/audio/doubao-voices` 返回 `capability: { ttsEnabled }`；`/public/audio/speech` 入口前置能力检查并保留 `AppError` 状态码。豆包语音计费由 20 积分/秒修正为 `2 积分/秒`（1.2 元/分钟，封顶 120s = 240 积分）。
  - 前端音色库在 `ttsEnabled === false` 时顶部提示「当前环境暂未接入语音合成引擎，仅可浏览音色参数」并禁用「去画布配音」按钮；`AddNodePanel` 在模型目录无可用模型时隐藏「音频(Beta)」「视频分析」入口；`VideoComposeEditorModal` 在无视频理解模型时隐藏「智能字幕」自动转写入口。

### 验收标准
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；聊天/恢复/身份/音色/节点面板相关单测通过。
- [x] `hono-api` 身份清洗、首页直连与音频能力/计费单测通过，类型检查无新增错误。
- [x] `muse2api` 线程缓存与 Anthropic 兼容单测通过，增量更新保留 system 约束。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`，和平合入本地 `dev`（未 `git push`）。

---

## 前端 P0 踩空修复：图片编辑模型硬编码、上传回退与构建去上游域名（CESH-156）

覆盖双模型盲审 B-01 / C-05 / C-06 / C-14 / C-16 / C-22 / B06 / B07。仅改动 `TaskNode.tsx`、`hostedUploadUrl.ts`、`reliableClipFetch.ts`、`VideoComposeContent.tsx`（成片持久化提示位）、`api/server.ts` 上传段、`config/objectStorageAssets.ts`、`config/generationPrefs.ts`、`vite.config.ts`、`imageUrlTransform.ts`、`homeComposerModel.ts`、`canvas/utils/serialization.ts`、`videoPosterUrl.ts`、`hono-api/src/modules/auth/generation-prefs.ts`、`web/.env.example` 与根文档；不改 `AiChatDialog.tsx` / `VoiceLibraryPage.tsx` / `AddNodePanel.tsx` / `PortalSidebar.tsx`。

### 图片编辑模型与默认偏好
- `TaskNode.tsx` 9 处 `resolveImageEditModelForAction('gpt-image-2')`（图片视图编辑操作、人像质感、角色裂变、高清宫格、蒙版擦除重绘、元素编辑、高清增强、情绪调节、扩图）改为无参调用：按当前节点 `imageModel` 匹配动态目录，未设置时取目录首个可用模型；目录未加载、加载失败或无模型时沿用既有 toast 并中止。
- 新账号初始偏好两端同步改为 `muse-image`（`1K`）/ `muse-video`（`720p`·`16:9`）：`web/src/config/generationPrefs.ts` 的 `DEFAULT_GENERATION_PREFS` 与 `hono-api` 的 `DEFAULT_USER_GENERATION_PREFS`；消费方仍以实时目录校验，不可用时显式失败，不换模型。

### 视频 / 音频 / 大文件上传本地回退
- `api/server.ts`：`VITE_OBJECT_STORAGE_PROVIDER=local` 构建下 `shouldUseDirectUpload` 恒为 false，视频 / 音频 / 大文件直接走服务端；非 local 构建下 `presignAssetUpload` 非 2xx（典型：后端未配置对象存储固定 500）返回 null，由 `uploadServerAssetFileDirect` 回退 `uploadServerAssetFileViaServer`，不再直接抛 500。服务端中转上传抽为独立函数：有元数据走 multipart，否则原始流式 body；失败仍抛 `upload asset failed: <status>` 以保留既有 401 / 413 恢复逻辑。
- `TaskNode.tsx` 浏览器合成成片：后台持久化抽为 `persistComposedVideo`，失败时保留 blob: 现场并以节点内状态驱动 `VideoComposeContent` 常驻「成片未持久化，刷新后会丢失 · 重试」横幅（错误详情进 title），重试成功后清除；上传结果缺少成片地址同样视为未持久化，不再静默保留临时地址。
- `reliableClipFetch.ts`：local 构建跳过 `/assets/storage-stream` 代理；`/assets/(storage|local|muse)/` 片段一律直读；代理返回 400 / 500 立即切换原始地址，不再重试 3 次。

### 本地资产不再被误判为外站图 + 相对路径兼容
- `hostedUploadUrl.ts`：`/assets/(storage|local|muse)/` 路径与当前站点 origin 均视为已托管；站内根路径按 `globalThis.location.origin` 补全。`TaskNode.tsx` / `remoteRunner.ts` / `videoReferenceAssetPrep.ts` 共用该判定，本地资产不再反复下载重传。
- `homeComposerModel.ts` 新增 `resolveHttpAssetUrl`：绝对 HTTP(S) 原样、根相对路径补当前站点 origin、`data:` / `blob:` / 非根相对字符串判无效；`isHttpAssetUrl` / `extractUploadedAssetUrl` / `sanitizeReferenceImageUrls` 统一走它，发给服务端的参考图一律为绝对地址。
- `serialization.ts` `isRemoteUrl` 与 `videoPosterUrl.ts` `readDisplayableImageUrl` 接受站内根路径：本地资产图片 / 视频节点不再被持久化过滤丢弃，`/assets/muse/*` 封面可直接作 poster。

### 构建期去上游域名，支持 local 零云存储构建
- `VITE_OBJECT_STORAGE_PROVIDER` 新增 `local`（`local | tos | r2`）。`vite.config.ts` 与 `objectStorageAssets.ts` 在 local 下不再要求 `VITE_TOS_PUBLIC_BASE_URL` / `VITE_R2_PUBLIC_BASE_URL`，填写了仍按 https 校验并纳入托管 host 识别；`tos` / `r2` 仍要求两套域名齐全。
- local 下无任何云存储域名时不注册 Service Worker 对象存储缓存规则（避免空 alternation 正则匹配全部 https 请求）；`imageUrlTransform.ts` 在无 TOS 域名时不再 `new URL('')`。`web/.env.example` 默认改为 `local` 并移除占位域名。`Dockerfile` / `docker-compose.yml` 的构建默认值由 CESH-158 处理。

### 验收标准
- [x] `TaskNode.tsx` 中 `gpt-image-2` 0 处；两端默认偏好单测断言 `muse-image` / `muse-video` / `720p`。
- [x] `web` `tsc --noEmit` 0 错误；触及改动面的 27 个测试文件 147 项通过（含新增 `hostedUploadUrl`、`objectStorageAssets.local`、`reliableClipFetch.local`、`server.uploadLocal`、`VideoComposeContent.persistFailure`、`serialization.persistence`、`generationPrefs.defaults`）；`hono-api` `generation-prefs` 13 项通过。
- [x] `VITE_OBJECT_STORAGE_PROVIDER=local` 且无任何云存储域名时 `vite build --mode production` 通过，产物 `sw.js` 无 `object-storage-assets-v1` 规则、无空 alternation 正则、不含上游域名；`tos` 模式回归构建通过且保留对象存储缓存规则；缺域名 / http 域名 / 未知取值仍被构建期拒绝。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`）。

---

## 产品瘦身：彻底下线用户端音色库与豆包选音/克隆 UI（CESH-161）

所属 CESH-153 Stage 2。当前平台走 `muse2api`（仅对话 / 生图 / 生视频），未接入语音合成引擎，负责人决策「方案 2：彻底删除用户端音色库」以保持界面简洁一致。仅改动 `tapcanvas/apps/web` 与根文档，不触碰 `hono-api`（`/public/audio/speech` 的 `503 tts_unavailable` 门禁与 `/public/audio/doubao-voices` 端点保持不变）。

### 门户：导航、路由与页面
- `PortalSidebar` 移除「音色库」导航项与 `IconMicrophone` 图标；`PortalHeader` / `portalRouteModules` 的 `PortalRoute` / `PortalModuleRoute` 去掉 `voices`，`PortalRouter` 去掉 `voice-library` 路由类型、标题映射、lazy loader 与页面渲染；删除 `portal/VoiceLibraryPage.tsx` 与 `VoiceLibraryPage.css`。
- `/voices` 与 `/voices/` 登记为已下线门户路径（`RETIRED_PORTAL_PATHS`）：`resolvePortalPageRoute` 解析为 `home`，`RouteEntrypoint` 的 `HomeRoute` 把地址栏落到 `/home`，历史书签与外链不再落入 404。

### 画布：音色目录与豆包选音 / 克隆 UI
- 删除 `ui/voice-catalog/`（`VoiceCatalogBrowser`、`CustomVoiceClonePicker`、`voiceCatalogModel` 及单测）、`taskNode/components/DoubaoVoicePicker.tsx`、`seedAudioVoiceService.ts`、`doubaoSeedAudioVoices.ts`（静态音色目录）、`taskNode/voiceCloneReference.ts` 及单测。
- `TaskNode` 音频节点控制芯片移除整组豆包语音参数（音色选择器 + 语速 / 音调 / 响度）及 `isDoubao` 目录标签判定，仅保留通用「模型」芯片；`taskNode/audioControlOptions.ts` 与 `ControlChips` 仅为富音色选择器服务的 `render` 自定义渲染逃生口随之删除。
- 兼容：音频节点数据面的 `doubaoVoiceId` / `speechRate` / `pitchRate` / `loudnessRate` 字段不再由 UI 读写，但 `audioRunner` 与 `SynthesizeSpeechRequestDto` 保留读取与透传，历史画布 JSON 原样保留、反序列化与打开不受影响；音频上传、参考音频收集与模型芯片不变。

### API 封装与残留清理
- `api/server.ts` 删除不再被任何页面调用的 `fetchDoubaoSeedAudioVoiceCatalog` / `fetchDoubaoSeedAudioVoices` / `DoubaoSeedAudioVoiceDto` / `DoubaoSpeechCapabilityDto` / `DoubaoSeedAudioVoiceCatalogDto`；`synthesizeSpeechAudio` 保留给 `audioRunner`。
- `canvasMutation.ts` 注释去掉音色库示例；`scripts/cesh131-ui-screenshots.mjs` 去掉音色库截图段，仅保留创作记忆截图。

### 验收标准
- [x] `web` 源码与 `dist` 产物中「音色库」「克隆我的声音」「doubao-voices」「VoiceCatalog」0 处，`/voices` 仅剩回退首页用的已下线路径集合。
- [x] `web` `tsc --noEmit` 0 错误；相关单测 183 个文件 960 项通过（含新增 3 项：`PortalRouter.test` `/voices` 解析为首页、`RouteEntrypoint.test` 书签落地 `/home` 不出 404、`PortalSidebar.test` 导航无音色库）。
- [x] `VITE_OBJECT_STORAGE_PROVIDER=local` `vite build --mode production` 通过（工作树无 `apps/web/.env` 时需显式声明 `VITE_GITHUB_CLIENT_ID` / `VITE_GITHUB_REDIRECT_URI`，留空即关闭 GitHub 登录）。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`，和平合入本地 `dev`（未 `git push`）。
## 媒体工具本地降级、资产 GC、号池临期告警与追踪补盲（CESH-159）

双模型盲审修复 Stage 2（S2-1），直接复用 Stage 1 的 `resolveAssetIo` / `resolveReadableAssetUrl` 双模抽象，不引入新依赖：

- **共享双模写入器**：新增 `src/modules/asset/asset.store.ts`，提供 `requireAssetIo(c)`（有对象存储走 S3，否则落 `assets/public`，两者皆不可用才抛 `asset_storage_unconfigured`）、`putAssetBytes` 与 `putAssetFile`（磁盘文件流式写入，不整段读入堆），统一返回 `{ key, url }`；`streamDownloadToFile` 的 `storage` / `s3` 参数允许为 `null`，裸磁盘路径（`resolveReadableAssetUrl` 对本机资产的映射结果）直接 `copyFile`，不再要求对象存储。
- **智能体媒体工具全面本地降级**：`annotate-shot`、`blocking-diagram`（含 `storeBlockingDiagram` staging）、`decompose-video`、`extract-frames-at`、`extract-last-frame`、`fetch-video-from-url`、`video-split-io`（切段与理解代理片）、`referral.service.ts` 邀请海报、`video-canvas-poster.ts` 视频封面全部切换至 `requireAssetIo` + `putAsset*`；源片 / 底图命中本机资产时直接读盘（不再抛 `object_storage_unconfigured` / `object_storage_not_configured`）。`fetch-video-from-url` 改为流式上传（原 `readFile` 整段入堆），`decompose-video` 与 `fetch-video-from-url` 的临时目录统一走 `createTaskWorkspace`（落在受管临时根下，可被 GC 清扫）。`extract-last-frame` 资产行接受 `/assets/local/<key>` 同源地址；`image-understanding-content.ts` 对本机图片直接读盘内联，`decompose-video` 把关键帧补成绝对地址再交视觉模型。
- **视频理解本地模式**：`agents-video-understand.transport.ts` 移除恒抛「media-worker 已下线」的 stub，`prepareVideoUnderstandingProxy` 改用本地 ffmpeg 代理转码 + ffprobe 实测时长；`createVideoUnderstandingModelInputUrl` 对象存储仍签短期 URL，本地模式直接给本机资产公开地址（需 `LOCAL_ASSET_PUBLIC_BASE_URL` 对上游可达）。`analyze-video.ts` 在本地模式（无对象存储或源片已落本机盘）下走「读盘 → ffprobe → 均匀抽 ≤16 帧 → 逐帧视觉打标 → 按时间合并」，不再把本地 URL 交给上游 `input_video`。
- **一键成片无 TTS 优雅降级**：`execution.video-runner.ts` 新增 `hasWorkflowVoiceCardTtsModel(c)`（号池需存在已启用且已定价的豆包 speech 模型）；`prepareWorkflowVideoProductionAssets` 在无 TTS 时跳过配音卡物化，返回空 manifest 并带 `skippedReason: "tts_unavailable"`；`WorkflowVoiceManifest` 类型与解析器接受该字段，`video.production.handoff` 据此把参考音频策略降级为 `optional`，成片按「无参考音频」继续而不中断。
- **资产删盘 + 定时孤儿 GC**：新增 `src/modules/asset/asset.gc.ts`。`DELETE /assets/:id` 在行删除后同步清理后端文件（仅 `gen/` 生成物，且确认没有其他资产行 / 画布共享同一 key；本地删盘、对象存储删对象；失败只记日志不影响 204）。`startAssetGcScheduler` 启动 10s 后首扫、之后每小时：本地 `gen/**` 下超过宽限期（默认 24h）且无任何资产 / 画布引用的文件（含 `gen/reference-transport/` 与 `staging-*` 中转产物），以及 `TAPCANVAS_TEMP_ROOT` 下超过 1h 的残留任务目录；单次最多删 500 个文件。
- **号池定时探活 + Cookie 临期告警**：新增 `src/modules/commercial/pool-health.monitor.ts`。`startPoolMonitorScheduler` 按 `muse.probeIntervalSeconds` 周期调用 `runPoolProbe(kind=CONNECTION)`，汇总未静默的 `OPEN` / `ISOLATED` 号池事件、连接探活失败（`pool_unreachable`）与 `/admin/accounts` 中 Cookie 剩余有效期 `< 12h` 的启用账号；同一指纹按 `muse.quietWindowSeconds` 防抖（进程内 `lastSentAt`），按 `muse.alertChannels`（`log` 缺省 / 含 `email` 时发信）推送：始终输出结构化 `pool_alert` 日志，`email` 渠道且配置 `ADMIN_ALERT_EMAIL`（逗号 / 空格分隔）时经 `sendAuthEmail`（Resend / SMTP / DirectMail）发送。
- **全链路追踪补盲**：`isCriticalWriteRoute` 白名单新增 `/assets/upload*`、`/public/video/concat`、`/public/video/mux-audio` 与全部 `/admin/*` 写操作（GET 不落库）；`OutboundService` 新增 `asset-storage`，`stream-download.ts`、`pool-health.service.ts` OUTPUT 探活、`annotate-shot` 底图拉取、`video-split-io` HEAD 探体积全部收口到 `tracedFetch`（`email-channel.ts` 原已收口）。
- **计费解冻补盲**：`task.service.ts` 的 `releaseReservationOnThrow` / `bindReservationToTaskId` 不再静默吞错，分别输出 `billing_reserve_release_failed` / `billing_reserve_bind_failed` 结构化告警；`findDanglingChatReservations` 新增 `taskKinds`（`null` 为全部类型），`main.ts` 悬挂冻结 sweep 在对话 30min 之外增加「全部 reserve 类型、超过 6h」一轮（6h 远超 `executeTimeoutSeconds` 上限 1h，不误释放在途长任务）。
- **文档顺手清理**：根 `README.md` 与 `tapcanvas/apps/hono-api/README.md` 中 `admin / 123456` 旧口令描述改为随机强口令生成与查看指引（对齐 CESH-158），并补充对象存储默认本地盘、管理端 G06 可切换 S3 的说明。

### 验收标准
- [x] 无对象存储下 `extract-last-frame` / `split-video` / `understanding-proxy` / `blocking-diagram staging` 真实落本地盘并返回 `/assets/local` 可读 URL（真实临时目录，不构造 S3 客户端）；`asset.store` 双模写入器本地 / S3 两条路径均有单测。
- [x] `asset.gc`：key 收集只认 `gen/`、共享引用拒绝删盘、损坏 data 静默、GC 只删超期且无引用的 `gen/` 文件（保留被引用 / 未过期 / 非 `gen`）、临时根超 1h 目录被清扫，均有单测。
- [x] `pool-health.monitor`：Cookie 临期识别（秒 / 毫秒时间戳、禁用 / 无过期 / 估算标记）、冷却防抖、渠道与收件人解析、一次巡检的告警合并与 email 发送 / 防抖、探活抛错不中断，均有单测。
- [x] `requestTrace` 白名单新增路由 200 落库、管理端 GET 不落库；`stream-download` 裸路径 `copyFile` 与 `storage=null` 回退 HTTP 流；`video-canvas-poster` 本地读盘抽帧与无存储诊断；`execution.video-runner` 无 TTS 跳过配音轨不触发音频生成。
- [x] `hono-api` `pnpm build` 通过（ReferenceError 族 0，存量类型错误 142 ≤ 基线 143）；相关模块回归 2143 项通过，11 项失败均为主仓 `dev@3be63ee` 基线存量（`billing.service` / `muse-pricing` / `execution.history-focus` / `requestTrace` 脱敏 `code`），与本单无关。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 联合验收：重建重启唯一在线全栈与端到端真实联合验收（CESH-160）

双模型盲审修复 Stage 3（S3-1）：Stage 1（CESH-154~158）与 Stage 2（CESH-159 / 161）全部合入本地 `dev` 后，重建并重启唯一在线托管全栈，并对核心高危修复做无 Mock 的真实端到端联合验收。仅改动 `hono-api` 日志脱敏与 HTTP 调试日志及根文档，其余为验收。

- **重建前修复 `logRedaction` 误脱敏错误码**（CESH-158 遗留）：`logRedaction.ts` 的裸 `code` 移出全局凭据字段集，改为 `otp` / `verificationCode` / `inviteCode` / `smsCode` / `emailCode` / `authCode`。裸 `code` 同时是 `AppError` 与上游响应的错误码，全局脱敏会让 `requestTrace` 的 `request:error` 事件与管理端「请求追踪」只剩 `***`。邮箱验证码 / OAuth 授权码这类入站请求体的 `code` 仍需遮盖：`httpDebugLog.ts` 的 `readBodySnippetForLog` / `safeJsonForLog` 增加 `redactCode` 开关，仅 `httpDebugLogger` 入站路径开启；`fetchWithHttpDebugLog` 的上游请求 / 响应保留 `code` 明文便于排障。
- **重启纪律**：停止旧托管环境后等待 ≥30s 待 Redis `workflow-runtime-worker` lease 释放再 `multica env start stack`，全机仅保留 1 套在线托管全栈；严禁按进程名 kill `multica` daemon；全程不 `git push`。
- **验收范围**（全部真实链路、附实机截图）：带 3 张角色 / 场景锚点图的分镜设计板生图（本地模式）、服务端多段视频拼接、视频 / 音频上传 presign 回退、首页多轮对话身份与 `openCanvas` 收敛、音色库 / 死入口能力门禁与 `muse-image`、管理端 G06 本地读写探活与 `/assets/upload`、`/admin/*` 写操作的追踪码还原；补充门户无「音色库」入口与 `/voices` 回退、4xx 请求追踪错误 `code` 明文可见。

### 验收标准
- [x] `logRedaction.test.ts` / `requestTrace.test.ts` / `httpDebugLog.test.ts` / `trace.test.ts` 100% 通过；`hono-api` 类型检查无新增错误。
- [x] `hono-api` / `agents-cli` / `web`（`VITE_OBJECT_STORAGE_PROVIDER=local`）/ `admin-web` 全部构建通过，0 新增类型错误。
- [x] 全机仅 1 套在线托管全栈就绪且健康号池账号在线；5 大验证场景与 2 项补充验收全部通过并附实机截图。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。

## 收口与发布：/studio 深链水合修复、本机 web/.env 对齐、安全体检与推送 origin/main（CESH-162）

负责人授权的收口发布：完成 CESH-160 留下的 2 处备选修复，并把已联合验收的本地 `dev`（`61a833e`，领先 `origin/main@5f0a203` 18 个提交，覆盖 CESH-153 双模型盲审修复 Stage 1–3：CESH-154 ～ 161）收口后推送公开仓库 `main`。推送只动 `origin/main`：不强推、不推 `dev` / `agent/*` 与本地备份标签，不触碰 `origin/backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）。各批次内容见根目录 `CHANGELOG.md`，逐项勾选见 `roadmap.md`。

### 根因与改动
- **根因**：`App` 首帧以 `!auth.user` 判定未登录并渲染 `RedirectToRoot`（`spaReplace('/')`，再由 `HomeRoute` 落到 `/home`）；而 auth store 在「`tap_session_present` Cookie 标记仍在、`localStorage.tap_user` 缺失」时的初始态是 `user: null`、`loading: true`，且唯一触发 `hydrate()` 的 `GithubGate` 挂在 `CanvasApp` 内部，被该提前 return 跳过后永不执行。
- **改动**：新增 `auth/WorkspaceSessionGate.tsx`。`App` 的公共路由（定价 / 支付回跳 / 分享 / MCP 文档 / OAuth 回调）保持在前，其余需要登录的工作台路由移入 `WorkspaceRoutes` 并由闸门包裹：`user` 存在直接渲染；`user` 缺失且 `loading` 为真时渲染统一加载态并触发一次 `hydrate()`；水合结束仍无身份才渲染 `RedirectToRoot`。已缓存身份的正常加载不增加请求，`/share`、`/docs/mcp` 等公共路由不触发水合。
- **本机 `web/.env` 对齐 `local`（未入仓）**：主仓 `tapcanvas/apps/web/.env` 的 `VITE_OBJECT_STORAGE_PROVIDER` 由 `tos` 改为 `local`（该文件被 `tapcanvas/.gitignore` 的 `apps/**/.env` 忽略，不进暂存区与提交），`shouldUseDirectUpload` 在 `local` 下恒为 `false`，视频 / 音频上传不再先触发一次必然失败的 presign 再回退。
- **发布方式**：本地打保护标签 `backup/pre-main-release-<shortsha>`（不推送）；`dev` 以 `--no-ff` 合并到 `main`（合并提交不触碰任何工作区文件），仅执行 `git push origin main`；推送后 `dev` 与 `main` 拉齐到最新已推送 SHA。
- **安全体检范围**：`origin/main..dev` 的全部新 blob（不只是净 diff），避免「先加后删」的文件随中间提交公开。模式覆盖私钥、常见厂商与 muse2api API Key、JWT、Cookie / 会话 ID、Bearer / Basic、URL 与数据库连接串内嵌凭证、硬编码凭据赋值、环境变量赋值、中文凭证短语、高熵随机串与邮箱 / 手机号；文件名层面核对 `.env*`、数据库、密钥、截图、日志与构建产物。
- **在线前端生效**：`41000` 托管栈的用户端是从主仓 `tapcanvas/apps/web` 启动的 Vite dev server，合入主仓 `dev` 后源码即时拾取，`.env` 变更触发 Vite 自动重载（同一 pid），全程不重启托管栈，无需等待 Redis 工作流租约。

### 验收标准
- [x] `web` `tsc --noEmit` 0 错误；`WorkspaceSessionGate.test.tsx` 4 项（Cookie 有效 + `tap_user` 清空留在画布、无 Cookie 与 Cookie 失效两种真实未登录回首页、已缓存身份不额外水合）与 auth、路由相关单测全过。
- [x] `VITE_OBJECT_STORAGE_PROVIDER=local` `vite build --mode production` 通过。
- [x] 主仓 `web/.env` 为 `local`，未被 git 跟踪或暂存。
- [x] 无开放 PR、无远端冲突提交、主仓干净。
- [x] 209 个新 blob 扫描：真实高危命中 0；无二进制；树内仅 5 个 `.env.example` 模板；低危命中均为 compose 变量插值、文档示例连接串、模板占位与测试夹具。
- [x] 实测 `http://localhost:41000` 200；清空 `localStorage.tap_user` 保留 Cookie 直访 `/studio?projectId=…` 停留在画布不踢回 `/home`，游客直访仍回首页；`local` 模式视频上传 0 次 presign、直接 `/assets/upload` 200。
- [x] 仅推送 `origin/main`；远端无 `dev` / `agent/*`；主仓 `git status` 干净；`origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless` 未变动。
- [x] 同步 `CHANGELOG.md` / `roadmap.md` / `README.md`。
