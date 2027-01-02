# Somnia Studio（织梦工坊）

> **第一次上手？** 先读 [上手手册（docs/QUICKSTART.md）](docs/QUICKSTART.md)：环境准备、端口一览、管理员随机强口令的生成与查看、管理端零代码填 Key（Resend/SMTP、Muse 号池、ZPAY）、建库迁移启动与常见报错排查。

AI 无限画布、对话、生图与生视频创作中转平台。本仓库为当前 Git 版本目录，采用 worktree 并发开发模式。`tapcanvas/` 源自开源项目 TapCanvas 的 fork，`muse2api/` 源自 HadesDev99/muse2api，两者均为 MIT 许可并保留原作者版权声明（见「许可证」）；本项目在其上做了品牌收口、直连号池、商业化与清理改造。

## 目录

| 目录 | 说明 |
| --- | --- |
| `tapcanvas/` | 无限画布用户端（`apps/web`，React + TS + Vite）、主后端（`apps/hono-api`，Hono + Prisma + PostgreSQL，直连 Muse 号池）、Agents Bridge（`apps/agents-cli`）与 3D 导演台（`apps/director-desk`）；子目录开发约定见 [`tapcanvas/AGENTS.md`](tapcanvas/AGENTS.md) |
| `admin-web/` | 独立管理端（Vue 3 + TS + Element Plus） |
| `muse2api/` | HadesDev99/muse2api 纯协议版号池反代（Python FastAPI + Rust Noise worker，热路径零 Chromium），提供 OpenAI 兼容接口；管理面由管理端经 header 管理 Key 转发 |
| `docs/` | 项目级文档（上手手册、Docker 部署说明、管理端 API 契约、工作区信息架构规格；历史快照与验收记录归档见 `docs/history/`） |
| `CHANGELOG.md` | 更新日志：公开仓库 `main` 各发布批次的内容，按时间倒序 |
| `spec.md` / `roadmap.md` | 规格说明（功能现状清单、边界与验收标准）与路线图（分阶段进度勾选） |
| `start.sh` / `status.sh` / `stop.sh` | 本地一键启动、状态查看、停止 |

## Docker 部署（统一栈）

仓库根目录提供统一 `docker-compose.yml`，一次启动 PostgreSQL 15(pgvector)、Redis、muse2api 号池、Agents Bridge(+HAProxy)、hono-api、三个后台 Workers、用户端与管理端：

```bash
scripts/docker-deploy.sh init         # 生成/检查 .env：占位或缺失密钥自动替换为随机值（权限 600）
scripts/docker-deploy.sh up           # 构建并后台启动
scripts/docker-deploy.sh ps          # 查看服务状态
scripts/docker-deploy.sh down        # 停止（保留数据卷）
```

访问地址：用户端 `http://localhost:5175`、管理端 `http://localhost:5176`、hono-api `http://localhost:8788`；号池管理面在管理端「服务接入 / Key 管理」与「号池与告警」。详细配置、健康检查、数据卷与待确认项见 [Docker 部署说明](docs/docker-deploy.md)。Docker 栈与下方宿主机路线端口相同，**不要同时运行**。

## 本地运行（非 Docker）

```bash
./start.sh    # 启动 PostgreSQL、Redis、Muse 号池、Bridge、Hono、Worker 和两个前端
./status.sh   # 查看各服务状态
./stop.sh     # 停止全部服务
```

在 Multica 任务中也可用仓库根目录的 `.multica/environments.toml` 启动跨回合持久预览：`multica env start stack`（全套托管：用户端、API、Bridge、3 个 workers、管理端与托管号池 `muse2api`，端口均由 `MULTICA_PORT` 派生）、`multica env start app`（仅用户端全栈，复用本机 PostgreSQL `:5432`、Redis `:6379` 与 muse2api `:18610`）、`multica env start admin`（独立商业化管理端）或 `multica env start muse`（独立托管号池）；`multica env stop stack` 停止。worktree 缺少 `node_modules` / `.env` 时自动回退到主检出依赖，启动前会自检 PostgreSQL/Redis 连通性并补齐缺失的本地密钥默认值。

启动前在 `admin-web/` 执行 `pnpm install --frozen-lockfile`。在本地 `tapcanvas/apps/hono-api/.env` 中配置 `MUSE2API_BASE_URL` 和 `MUSE2API_API_KEY`，密钥使用 Muse 服务端 `MUSE2API_KEY` 的配置值；管理面另配 `MUSE2API_ADMIN_KEY`（见下文「muse2api 双 Key 管理面」）。管理端默认通过 Vite 的同源 `/api` 代理访问 Hono。管理端直连 Hono 时，用 `CORS_ALLOWED_ORIGINS` 列出实际启用的管理端来源。

用户端为 `http://localhost:5175`，独立管理端为 `http://localhost:5176`。hono-api 的对话、生图、生视频与模型目录均直连号池，模型启停与积分定价在管理端「模型与定价」中维护，号池账号与接入 Key 在管理端「号池与告警」「服务接入 / Key 管理」中维护。
管理端「Muse 号池」已适配 HadesDev99/muse2api 纯协议节点（CESH-54）：状态标签按节点 `transport` 显示 `Noise 纯协议` 或 `CDP 浏览器`，账号表兼容熔断列与扩展额度字段。默认生产 `muse2api/` 已于 CESH-64 切换为纯协议引擎（HadesDev99/muse2api v2.1.3 + 双 Key 严格隔离 + 并行取片；`start.sh` 以 `MUSE2API_TRANSPORT=noise` 启动并自动拉起 Rust Noise worker `:18619`，热路径不再启动 Chromium）。

未配置云端对象存储（`OBJECT_STORAGE_PROVIDER`）时，hono-api 在 Node 运行时把上传文件写入本地 `tapcanvas/assets/public/`，由 `GET /assets/local/*` 提供访问；`LOCAL_ASSET_PUBLIC_BASE_URL` 指定写进资产记录的访问前缀。本地 `/assets/upload` 采用流式管道写盘，默认上限 200MB（`ASSET_UPLOAD_MAX_BYTES` 可配）；参考图传输与 ffmpeg / ffprobe 直接读本机磁盘，不再绕回环地址。Muse 生图、生视频结果先经 hono-api 的同源流式代理 `GET /assets/muse/*` 转发号池媒体（支持 Range 拖动播放视频与 `?download=1` 附件下载，绝不向前端暴露 `MUSE2API_API_KEY`），并在本地模式下自动转存进 `assets/public`（落 `/assets/local/*`）避免号池清理媒体后裂图；用户端开发代理与 nginx 都把 `/assets/local`、`/assets/muse` 同源反代到 API。`GET /public/asset-download` 对自家本地资产直接流式读盘返回；画布上传音视频与大图仍可走直传接口（`/assets/upload/presign`、`/commit`，要求对象存储）。

Agents Bridge 自身的兜底模型网关由 `AGENTS_API_BASE_URL` / `AGENTS_API_KEY` 指定，本地同样指向 Muse 号池（`http://127.0.0.1:18610/v1`，密钥与 `MUSE2API_API_KEY` 相同）；正常对话时 hono-api 每轮都会下发用户级的网关地址与短期凭据，不走这组兜底值。

### 部署形态与环境变量模板

仓库同时提供两条部署路线：Docker 统一栈（根目录 `docker-compose.yml` + `scripts/docker-deploy.sh`，环境变量模板为根目录 `.env.example`）与宿主机直跑（根目录 `start.sh` / `status.sh` / `stop.sh` 或 `.multica/environments.toml`，环境变量模板为 `tapcanvas/apps/hono-api/.env.example`）。`tapcanvas/` 下的 `pnpm dev`、`compose:*`、`deploy` 脚本已移除（CESH-30）；根级统一栈所需的 Dockerfile 与 HAProxy/nginx 配置于 CESH-94 恢复。

`apps/hono-api/.env.example` 与 `apps/web/.env.example` 只给占位值：`TAPCANVAS_ADMIN_PASSWORD` 留空或为弱口令时，`start.sh` 首次启动会自动生成随机强口令写回本机 `.env`（`chmod 600`，不打印原文，用 `grep '^TAPCANVAS_ADMIN_PASSWORD=' tapcanvas/apps/hono-api/.env` 查看），`NODE_ENV=production` 下 API 会拒绝默认/弱口令启动；`JWT_SECRET` 与 `SETTINGS_ENCRYPTION_KEY` 留空或保持占位值时同样自动生成强随机值写回（`chmod 600`，不打印原文）。对象存储默认本地盘模式，可在管理端「G06 存储与媒体」切换通用 S3/MinIO/OSS；第三方登录当前版本暂未启用。管理端「系统设置与渠道配置」保存并发布后立即生效（未发布的配置组回退 `.env`）。

### muse2api 双 Key 管理面

`muse2api` 在 Somnia 中作为号池服务运行（不依赖其内置管理台页面）：管理面由管理端「服务接入 / Key 管理」经 hono-api 转发 `/admin/*`，使用 header 管理 Key 鉴权。纯协议引擎要求先编译 Rust worker：`(cd muse2api/rust-worker && cargo build --release)`（未编译时自动回退到 Python Noise 层）。

- `MUSE2API_API_KEY`（`m2a_` 前缀）：`/v1/*` 生成接口凭证，hono-api、Agents Bridge 与脚本都走这条路。
- `MUSE2API_ADMIN_KEY`（`adm_` 前缀）：`/admin/*` 管理面专用凭证，必须与 `MUSE2API_API_KEY` 不同值；`muse2api/.env` 与 `tapcanvas/apps/hono-api/.env` 需配置为同值。未配置时回退校验生成 Key（仅开发/回滚形态，生产请显式配置）。根目录 `.env.example` 已留位，`scripts/docker-deploy.sh init` 会自动生成随机管理 Key。

管理端「服务接入 / Key 管理」可查看 Key 掩码与接入地址；轮换 Key 在部署形态下返回 409 并给出重建步骤。

### 浏览器扩展一键导入 Muse Cookie（CESH-110）

管理端「Muse 号池」工具栏的「扩展导入」弹窗可下载内置的 Chrome MV3 扩展（`hono-api/assets/muse-cookie-extension/`，经 `GET /admin/muse-pool/extension.zip` 实时打包）。在已登录 `muse.ai` 的浏览器里，「一键复制 Cookie」读取当前窗口含 HttpOnly 的 `hatch_sess` / `hatch_vml`，可离线贴进「导入账号」弹窗；「一键导入到 Somnia 管理端」粘贴管理端生成的 15 分钟一键连接码（`somnia-ext:` 前缀）即可直接入库。扩展只持短时单用途令牌，`MUSE2API_ADMIN_KEY` 不出 hono-api。接口契约见 [管理端 API 契约](docs/admin-api-contract.md)「Muse 号池」。

### 号池对话不可用时

首页对话提示「创作引擎暂时无法回复」，或画布对话提示「找不到聊天输入框」时，先用号池里的账号打开 `https://muse.ai/thread/new`：如果页面显示「Muse已解除关联」，说明上游解除了该账号的 Muse 关联，与代理、Cookie 有效期和本机服务无关。点页面上的「提交工单」申请重新关联，或用「扩展导入」一键导入新的可用账号，再到管理端「号池与告警」对该账号点「测试」确认。号池返回的原始原因可在 `logs/tapcanvas-api.log` 的 `[home-direct-chat] upstream failed` 行里查看。

### 用户端界面

用户端沿用中性科技灰暗色界面。左侧导航栏自上而下是「+ 新建对话」、按「创作（创作对话 / 我的画布 / 我的资产库 / 角色与世界 / 创作记忆）」「社区（作品广场）」「灵感（提示词灵感 / 技能与模板）」分区的主导航和底部的「领积分」。登录后导航下方常驻「最近对话」，可切换、重命名与删除；有回合正在进行时暂不可切换或新建。再往下是只记在本机浏览器的「启航进度 0/4」（首次对话 / 创建画布 / 生成一张图 / 上传资产），可折叠、可关闭，做过的步骤自动打勾。

未登录访问 `/` 先进入游客官网首屏（CESH-128），页内「登录」「免费开始」呼起登录 / 注册浮层，已登录访问 `/` 自动进入 `/home`；门户各页右上角未登录并排「登录」「注册」；`/login`、`/register`、`/forgot-password` 分别直达登录、注册与忘记密码。登录后账户入口统一在右上角的账户菜单（移动端为顶栏账户菜单）：个人中心、签到、切换账号与退出登录都从这里进入。左下角的「领积分」未登录呼起登录，已登录打开个人中心的「赚取积分」页（签到与邀请）。账号密码登录失败时统一提示「账号或密码错误」。

首页分为两种状态：

- **空态创作台**：主标题、居中输入框、快捷玩法与入口卡片。登录后同时是工作台（CESH-121）：顶部「画布项目 / 生成中 / 待确认」三项状态（接口失败显示 `—`），入口卡下方依次是「最近画布」（最近 4 个画布 + 新建卡，可按全部 / 个人 / 协作筛选并搜索）与「精选与模板」横滑（门面「首页精选成片」位、首页精选成片与轮播，没有内容时整段不占位）；进入对话后这些内容带收起。
- **沉浸式对话态**：发出第一条消息或从左侧栏打开会话后进入。用户消息为右对齐气泡（附带参考图缩略图），小 T 回复左对齐展示，生成结果以媒体卡呈现，消息下方提供「查看技术详情」「编辑后重发」「重试」「引用」「复制」；输入框停靠在页面底部，消息流独立滚动。地址同步为 `/home?conversation=<sessionKey>`，刷新后原位恢复。顶栏的「转入画布」把整段对话带进新画布，媒体卡上的「转入画布」只带这一轮的素材。

支持粘贴或拖入参考图。失败或积分不足时以小 T 提示呈现并可直接重试；对话回合失败（上游失败、超时或异常）不扣积分。对话、生图与生视频的结果随会话保存；被直接拒绝或尚未结束的生成任务不写入对话历史。

首页纯对话走轻量直连：hono-api 不经 Agent Harness，带精简的 Somnia 小 T 系统提示、最近几轮会话历史和本轮参考图直接请求 Muse 号池，结果照常落库、计费并出现在「最近对话」里。需要画布编排、Skills 与工具的对话在 `/studio` 内仍走完整 Agent Harness；把 `TAP_HOME_CHAT_DIRECT` 设为 `false` 可让首页对话也回到完整链路。

- **我的画布**（`/canvas`）：画布目录、分组与画布模板，在页面内新建画布；后台没有配置公开模板时不显示模板区。
- **我的资产库**（`/assets`）：当前用户的上传参考图与生成的图片、视频，按分类或关键词筛选，可预览、下载、「带进新对话」、「转入画布」或对图片一键「存为角色」「存为风格」；缩略图或原图加载失败时显示占位图，视频封面失效时改由视频渲染首帧。
- **技能与模板**（`/skills`）：内置 8 个方法论 SOP 技能包置顶展示（含中文简介、适用场景、封面与案例播放器，可一键「带入新对话」或收藏），其余技能缺少封面时按分类回退到中性科技灰主题封面或本地案例封面与渐变首字。

### 曜石暖金视觉改版与回退

用户端使用中性科技灰暗色视觉系统 2.0（`#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA，琥珀金只用于积分 / 会员 / 关键状态），覆盖门户、账户中心、登录注册与无限画布；此前的曜石紫黑材质已被替换。指针经过门户和画布时会点亮局部十字星芒和微尘。画布平移、拖节点或缩放时淡出。系统选择减少动态效果后保留静态星纹。

改版前的本地历史保留在分支 `dev-legacy-backup`（CESH-64 把 `dev` 重置到 `origin/main` 之前的完整旧线，含 `feat/ui-reskin-obsidian-gold` 的两次合并 `fae0e82` / `c58e4bf` 与 `backup/pre-ui-reskin-031c73a` 等全部 `backup/pre-*` 标签）。这些标签与合并提交在当前 `dev` 上不是祖先，`git revert` / `git reset` 回退命令只在该分支上有效，且当前 `dev` 已在此后叠加大量功能改动，整体回退不再现实；如需查看改版前视觉，从 `dev-legacy-backup` 单独检出查看即可。

### 注册、登录与找回密码

注册必须使用邮箱验证码：在登录层「注册」Tab 填入邮箱，收到 6 位验证码后设置 6–128 位密码，注册成功即自动登录，并赠送新用户积分（`AUTH_REGISTER_WELCOME_CREDITS`，默认 50）。已注册账号可用「用户名或邮箱 + 密码」登录，也可在登录层切换为邮箱验证码登录；忘记密码时经「忘记密码」用邮箱验证码重置，重置后该账号已登录的设备全部下线。

Hono 默认关闭自助注册。在管理端「系统设置与渠道配置 → G02 注册登录与会话」打开「开放注册 / 密码注册 / 验证码登录 / 找回密码」并发布后立即生效（未发布时使用 `.env` 的 `AUTH_PASSWORD_REGISTRATION_ENABLED=1` 等基线配置）。验证码 10 分钟内有效，同一邮箱同一用途 60 秒内只能发送一次。

#### 邮件服务配置

发码需配置以下任意一种邮件通道，按「阿里云 → SMTP → Resend」取第一个配置完整者，均未配置时发码接口返回 `503 邮件服务未配置`。也可以在管理端「G03 发件邮箱与通知通道」填写、测试并发布，发布后优先覆盖 `.env`（未发布时回退 `.env`）。

| 通道 | 环境变量 | 说明 |
| --- | --- | --- |
| 阿里云 DirectMail | `ALIYUN_EMAIL_ACCESS_KEY_ID`、`ALIYUN_EMAIL_ACCESS_KEY_SECRET`、`ALIYUN_EMAIL_FROM` | 发信地址须已在控制台创建；`ALIYUN_EMAIL_FROM_ALIAS` 为可选发信人名称 |
| 标准 SMTP | `SMTP_HOST`、`SMTP_PORT`、`SMTP_SECURE`、`SMTP_USER`、`SMTP_PASS`、`SMTP_FROM` | QQ 邮箱：`smtp.qq.com`、端口 `465`、`SMTP_SECURE=1`，`SMTP_PASS` 填授权码，`SMTP_FROM` 与 `SMTP_USER` 保持一致；163 邮箱：`smtp.163.com`、端口 `465`、`SMTP_SECURE=1`；Resend SMTP：`smtp.resend.com`、端口 `465`、`SMTP_SECURE=1`，`SMTP_USER=resend`，`SMTP_PASS` 为 API Key |
| Resend HTTP API | `RESEND_API_KEY`、`RESEND_FROM` | `RESEND_FROM` 须为已验证域名下的地址 |

`SMTP_PORT` 留空时按 `SMTP_SECURE` 取 `465`（SSL）或 `587`（STARTTLS）。

注册、登录、重置密码三类验证码邮件都带 Somnia Studio 品牌的 HTML 与纯文本两个版本，三条通道一致（CESH-39）。

仅本地开发可设 `AUTH_EMAIL_DEV_ECHO=1`：未配置邮件通道时，验证码打印到 hono-api 日志（`logs/tapcanvas-api.log`）并随响应返回 `devCode`，用于联调与自动化验证。对外环境切勿开启。

向公网开放前需为 `POST /auth/email/code`、`POST /auth/register`、`POST /auth/login` 与 `POST /auth/password/reset` 配置网关限流。

### 签到与账户中心配置

每日签到开关、奖励积分、会员中心、会话时长与设备数上限归于 `COMMERCE_PLATFORM_OWNER_ID` 指向的平台账号，未配置时使用内置管理员 `tapcanvas_admin`。在管理端保存「账户中心配置」并开启签到后，用户点右上角账户菜单的「签到有礼」按钮即可一键签到；左侧栏「领积分」与菜单里的「赚取积分」进入签到与邀请页。

### 本机调试账号

本机管理员登录名为 `TAPCANVAS_ADMIN_USERNAME`（默认 `admin`），密码为 `TAPCANVAS_ADMIN_PASSWORD`——首次启动若为空或弱口令会自动生成随机强口令写回 `.env`（查看：`grep '^TAPCANVAS_ADMIN_PASSWORD=' tapcanvas/apps/hono-api/.env`），只传 `TAPCANVAS_ADMIN_*` 不会重置已有账号；已有库改密用 `scripts/reset-admin-password.mjs`（见上手手册）。该账号可同时登录用户端与管理端。

### 已下线的上游遗留模块

仓库沿用自上游的废弃模块已按定案摘除，本地运行与验收时不要再找这些入口：

- 后端不再有 `/codex/*`、`/models/*`、`/model-catalog/*`、`/lark/*`、`/dreamina/*`、`/admin/knowledge*`、`/admin/prompt-library/*`、`/commerce/detail-page-*`、`/assets/external/character-library/*`、`/public/video/understand`、`/public/audio/music` 与 `/ws/asr/realtime`，带着登录态访问返回 404。小说书籍链路的 22 条死接口一并下线，上传、解析、分镜与角色卡不受影响。
- 环境变量模板不再包含 `CODEX_*`、`PIXELVAULT_*`、`YUNWU_GENERATE_CONTENT_*`；`.env` 里残留这些值不影响启动，可以清掉。
- 用户端不再有 Codex 节点与 `/preview/:id`、项目面板的即梦绑定、对话与作品广场的麦克风输入、「模型设置」里的 vendorCandidates 勾选；管理端 `/content` 只剩「项目与模板」「技能与节点预设」，`/models` 只剩号池模型与积分定价。
- 2026-12-30 批次追加下线（CESH-91 / 92 / 97 / 98 / 99 / 100，详见 [更新日志](CHANGELOG.md)）：用户端的 `/work/*` 路由与 Tapshow 面板、`src/promo/` 邀请弹窗、`IONode` 节点、Agent 诊断面板死代码与 AI 执行台，性能面板改为仅开发环境懒加载；后端的 `media-worker` 整条链路（改走本地 ffmpeg）与 `hono-api/scripts/` 一次性脚本；管理端的邮件群发入口与 Phase A 孤儿页（`/dashboard` 跳转已改为 `/overview`）。全仓不再引用 `file.beqlee.icu` 演示视频与上游对象存储硬编码，未用依赖 `mp4-muxer` 已移除。
- 仍在保留的部分：豆包语音合成与配音链路、`seedance-*` 技能包（16 个已于 CESH-96 实测适配为可用）与已下线模块的数据表（观察一版后再删）；技能案例的 38 段上游演示视频外链已随 CESH-97 移除。

逐项清单与前后对比见 [规格说明](spec.md)「废弃业务模块与死接口摘除、品牌收口（CESH-31）」，当时的回退命令与合入记录见 [验收记录归档](docs/history/acceptance-logs.md)。清理前的备份标签 `backup/pre-phase2-cleanup-400abb2` 属于 CESH-64 重置前的历史线（现保留于 `dev-legacy-backup`），在当前 `dev` 上不可直接回退。

## 商业化 Phase A（CESH-48）

管理端新增商业化 Phase A：单管理员与审计、系统设置与渠道配置（邮箱三通道 / ZPAY）、积分包商品版本与锁价、用户端收银台与订单恢复、ZPAY 异步通知与主动查单、积分总账与失败补偿、整单原路退款与人工终态、批量查单、CSV 对账与经营总览、最小紧急下架。公众收款默认关闭，须在隔离环境完成商户受控联验后通过部署开关开放；密钥由 `SETTINGS_ENCRYPTION_KEY` 加密落库，接口只回掩码。实现边界见 [规格说明](spec.md)「商业化 Phase A」，接口清单见 [管理端 API 契约](docs/admin-api-contract.md)「商业化 Phase A/B」，验证记录见 [验收记录归档](docs/history/acceptance-logs.md)。

## 专属定价页 /pricing（CESH-81）

首页与门户右上角签到与头像之间新增「会员定价 / 会员 / 充值 / 会员 · 充值」三态主入口，点击进入独立全宽 `/pricing`：分类切换「全部方案 / 积分包 / 周期会员」、三张等高清透明 3D 图标卡片、推荐档暖金高亮与每百积分单价锚点、折叠问答，移动端单列无横向滚动。确认收银台在在线支付未开启时禁用支付并提示，已开启后支持支付宝/微信、二维码/跳转链接、服务端校准倒计时与 PAID/FULFILLED 区分回执。账户中心原「充值与订单」收敛为「我的订单」，账单充值、订单空态与「去充值」统一跳转 `/pricing`；画布入口保留保存保护。详见 [规格说明](spec.md)「Somnia Studio 专属定价页 /pricing 与首页右上角会员入口（CESH-81）」。

## 充值与会员入口（CESH-59）

画布顶栏积分旁与账户菜单新增「充值 / 会员」入口，账号中心「充值与订单」页按积分包 / 周期会员展示套餐、支持支付宝/微信扫码与表单收银台、倒计时与到账轮询、订单继续支付与整单退款；未开收款时显示「在线充值暂未开放」。管理端「商品与权益」可一键生成示例套餐草稿（幂等、不自动上架），`docs/QUICKSTART.md` 补入 ZPAY 正式开通 5 步检查表。详见 [规格说明](spec.md)「用户端充值与会员入口、收银台升级与 ZPAY 开收清单」。

## 安全约定

- 严禁提交或泄露任何 `.env`、密钥、Cookie 或数据库文件（已在 `.gitignore` 中忽略）。
- 公开仓库 [z3277389177/somnia-studio](https://github.com/z3277389177/somnia-studio) 的 `main` 只接收经安全复检的 `dev` 合并：推送前确认 GitHub 无开放 PR、`origin/main..dev` 全量 diff 不含 `.env` / 密钥 / Cookie / 数据库 / 截图 / 构建产物、主仓 `git status --short` 干净，并在本地打 `backup/pre-main-release-<shortsha>` 保护标签（不推送）。只推 `main`，不推 `dev`、`agent/*` 分支与本地备份标签；`origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless` 为 CDP 无头备用存档，严禁覆写。各批次内容见 [更新日志](CHANGELOG.md)。
- 首次启动的管理员账号、`JWT_SECRET`、`SETTINGS_ENCRYPTION_KEY` 等默认值必须在使用前替换，背景见 [安全审计与清理报告（历史快照）](docs/history/security-and-cleanup-report.md)。

## 文档

- [更新日志（CHANGELOG）](CHANGELOG.md)（公开仓库 `main` 各发布批次的内容，按时间倒序；2027-01-02 增量发布见首条）
- [上手手册（QUICKSTART）](docs/QUICKSTART.md)（环境准备、端口、默认管理员、后台填 Key、建库迁移启动与常见报错）
- [Docker 部署说明](docs/docker-deploy.md)（统一栈服务清单、环境变量、健康检查、数据卷、与宿主机路线对照）
- [管理端 API 契约](docs/admin-api-contract.md)（鉴权约定、号池、用户与积分、商品与团队、统计、商业化 Phase A/B 全部路由）
- [规格说明](spec.md) · [路线图](roadmap.md)（规格里含上游遗留模块去留定案、CESH-30 与 CESH-31 清理记录、验证码邮件品牌模板；路线图里含分阶段清理进度与各任务勾选）
- [工作区信息架构规格（方案 A：对话 / 画布 / 资产库分轨）](docs/spec-scheme-a-workspace-ia.md)
- [tapcanvas 说明](tapcanvas/README.md) · [tapcanvas 开发约定](tapcanvas/AGENTS.md) · [tapcanvas 项目索引](tapcanvas/docs/PROJECT_INDEX.zh-CN.md) · [Public API 说明](tapcanvas/docs/PublicAPI.zh-CN.md) · [muse2api 说明](muse2api/README.md)
- 历史快照（`docs/history/`）：[验收记录归档](docs/history/acceptance-logs.md)（各任务的单测条数、cherry-pick SHA、实测耗时与合入记录） · [安全后门审计与来源/品牌信息清理报告](docs/history/security-and-cleanup-report.md) · [首页规格](docs/history/spec-home.md) · [管理端规格](docs/history/spec-admin-web.md) · [v1 验收报告](docs/history/v1-acceptance-report.md) · [muse2api CDP 旧规格](docs/history/muse2api-cdp-spec.md)

`tapcanvas/` 是开源项目 TapCanvas 的 fork：目录名、`@tapcanvas/*` 包名、`TAPCANVAS_*` 环境变量前缀与协议字段为兼容性保留；`tapcanvas/docs/` 仅保留项目索引与 Public API 说明两份现行文档，其余上游文档已随 CESH-94 删除。

## 许可证

仓库内代码来源多元、许可证并存（MIT、Apache-2.0、CC0-1.0），分发前请逐一核对各目录下的 `LICENSE` / `NOTICE` 文件：`tapcanvas/` 为 MIT（Copyright (c) 2025 Beq，对照表见 [tapcanvas/README.md](tapcanvas/README.md#许可证)），`muse2api/` 为 MIT（Copyright (c) 2026 MUSE2API Authors）。不得删除原始版权与许可声明。

## 商业化 Phase B（CESH-49）

管理端继续补齐运营与风控治理：十组系统设置（品牌/登录安全/发件/签到邀请预算/计费限流/存储媒体/号池告警/支付/内容字典/任务调度）；全站公告（横幅/首页弹窗/紧急维护、时间窗、游客隔离与关闭策略）；分群站内通知（受众快照、模板、分批投递、停发与撤回未读、送达与有效已读率）；门面版本发布/回滚、作品审核与下架申诉；周期会员（月/季/年锚点发分、跨月末与闰年不漂移、停机补发不重复）与邀请预算并发防超支；号池真实探活分层告警与隔离恢复、模型定价历史与任务成本分析。实现边界与迁移见 [规格说明](spec.md)「商业化 Phase B」，验证记录见 [验收记录归档](docs/history/acceptance-logs.md)。已随 CESH-57 合入本地 `dev` 并应用迁移，并随 CESH-58/59 收口推送公开仓库（`5f56ba2`）。

## 画布 AI 对话稳定性（CESH-73）

修复画布 AI 对话框的 `deepseek_harness_provider_error`：`muse2api` 增加账号代理 → 环境变量 → 系统代理的统一兜底并透传 Rust worker；号池错误区分无启用账号与全部冷却/繁忙；流式首 token 前失败返回真实 HTTP 错误；Hono Harness 工具请求启用 `muse2api` 工具协议，恢复 `report_delivery` 交付链路。失败态不再裸露内部错误码，并清理「小 T 正在执行当前回合」残留；个人团队不再误请求团队素材接口。全部对话入口（号池直连、Hono LLM 代理、`/public/agents/chat`、首页、画布 AI 对话、导演台）已完成实机验收，详见 [规格说明](spec.md)「画布 AI 对话 provider 错误、代理兜底与全对话入口排查（CESH-73）」。

## 用户主动停止对话的退积分规则（CESH-75）

用户主动停止对话时按方案 1 结算：未产出首 token / 有效结果的回合全额退回预扣积分，已产出首 token / 有效文本或结果的回合按原模型单价正常结算；上游失败、超时、异常、判定失败与系统恢复中断仍全额解冻，重复中止 / finalize 回调保持账务幂等。流式与同步非流式路径统一判定，首页停止按钮透传用户逻辑中断标记，详见 [规格说明](spec.md)「用户主动停止对话的退积分规则（CESH-75）」。

## 首页对话 Markdown 排版（CESH-79）

修复首页创作对话中小 T 回复直接显示裸 Markdown 语法的问题：流式与完成态回复接入 `react-markdown` + `remark-gfm`，围栏代码块带语言标识与一键复制；`NeoHomePage.css` 新增曜石紫黑 × 暖金消息排版（可横向滚动的 GFM 表格、暖金左边框引用块、暗色行内代码胶囊、任务列表等）。同时对齐公开分享页与画布文档卡的 Markdown/表格渲染，详见 [规格说明](spec.md)「首页 AI 对话 Markdown 渲染与深色富文本排版（CESH-79）」。

## 画布 AI 对话面板视觉与错误提示（CESH-89）

画布右侧「AI 对话」统一为曜石紫黑 × 暖金视觉：深紫微光用户胶囊、开放式小 T 回复（对齐首页 Markdown 标题/表格/引用/行内代码与可复制代码块）、紧凑折叠的工具调用时间线、暖金微发光输入区。同步失败与状态诊断合并为面板内单一柔和告警条（展开详情/脱敏请求 ID/重试/关闭），回合失败卡片提供中文原因、可复制请求 ID 与「重新生成」，详见 [规格说明](spec.md)「画布右侧「AI 对话」面板曜石紫黑 × 暖金视觉与错误提示重构（CESH-89）」。

## 章节画布一键成片与画布 AI 对话修复（CESH-78）

修复章节画布触发「一键成片 → 生成本章视频节点」时的 `agents_execution_tool_policy_unknown_tool`：受限工具策略改为按章节绑定书籍与否选择 `tapcanvas_book_chapter_get` / `tapcanvas_project_chapter_get`，并补齐 `project_chapter_get` 请求信封回退、Muse 实时目录图片规格归一化与尺寸投影、工作流运行时本地 `ExecutionDO` 固定及节点本机检索工具白名单。画布自由对话、受限章节一键成片与 15 秒开头片段视频节点创建均完成真实浏览器验收，详见 [规格说明](spec.md)「章节画布一键成片受限工具策略失配与画布验收（CESH-78）」。

## 章节画布五步流水线闭环（CESH-103）

章节画布「正文 → 参考图 → 分镜 → 片段 → 最终成片」五步已实测闭环：同一张卡的素材可独立重生成，原图与重试版本按任务终态对账，回执缺失时服务端核对节点、所有者与父任务终态后确定新版本身份，不重复派发；预排视频按已保存节点校验模型能力，并沿同一素材的最新成功图提交，对账期间暂停通用轮询避免二次保存；最终成片经画布同源代理合成 Muse 片段，30 MiB 内由 `/assets/upload` 落本地磁盘并经 `/assets/local/*` 持久播放（更大的文件仍需对象存储直传）。并行实例的章节 / 分镜初始化改用 PostgreSQL 事务锁。详见 [规格说明](spec.md)「章节流水线的素材重试、回执同步与视频预排（CESH-103）」。

## 音色库、创作记忆与导演台深化（CESH-131）

> 音色库（`/voices` 页面、导航入口与画布豆包选音 / 克隆 UI）已随 CESH-161 整体下线，本段仅作历史记录。

门户新增两页「创作工具」：音色库 `/voices` 可按场景、性别、风格筛选并试听豆包在线音色，一键带进画布配音，或上传 10–45 秒参考音频克隆自己的声音；创作记忆 `/memory` 集中浏览、搜索、编辑、归档、删除 Somnia 在对话与画布里沉淀的记忆，并一键引用到新对话或新画布。画布音频节点的音色芯片可直接打开音色库大面板选用，或把参考音频节点连到 `in-audio` 走声音复刻；3D 导演台顶部新增运镜 / 光影预设快捷菜单，成片上传与工程下载在导演台内显示宿主进度与可行动的错误说明。后端为记忆补 `PATCH` / `DELETE /memory/entries/:id`，详见 [规格说明](spec.md)「音色库浏览试听/克隆选择、创作记忆页面化与 3D 导演台 web-native 深化（CESH-131）」。

## 游客轻量官网首屏（CESH-128）

未登录访问 `/` 现在呈现电影级落地页：极简导航、交互式四能力演示窗、精选成片放映室（页内试看）、复用公开定价数据的透明计费区与收尾 CTA，全部使用 Somnia Studio 品牌与本地素材；登录 / 注册在页内浮层完成，已登录访问 `/` 自动进入 `/home` 工作台。详见 [规格说明](spec.md)「游客轻量官网首屏（LandingPage，中性科技灰电影级落地页）（CESH-128）」。

## 视觉定妆板与视觉方向工作室（CESH-130）

画布底部工具栏新增「视觉方向」工作室：把项目里的角色资产按默认 / 变装 / 神态姿态 / 群像 / 声音锚聚合成定妆板，身份锚旁直接读出四视图定妆合同、身份锚点与禁止漂移，可一键应用到画布；「视觉方向」页把画布出图、项目风格、风格预设与已生成的对比图最多 4 个方案并排比较，需要时以身份锚为准发起受控对比生成（复用既有图片编辑节点，只切换画风 / 影调，身份不变）。选中的方案可一键锁定为项目风格、本章风格，或交给小T 编译成新的项目视觉圣经版本——三条路径都只作用于当前项目 / 章节，不改画布 AI 生图的默认画风与默认提示词。详见 [规格说明](spec.md)「视觉定妆板与视觉方向工作室（CESH-130）」。

## 五步流水线看板化与空画布起步体验（CESH-122）

章节画布的创作流水线从单列文件柜升级为生产看板：内容区顶部横向铺开「故事剧本 → 角色与场景 → 分镜设计 → 视频片段 → 最终成片」五个阶段的状态点与已产出 / 待生成 / 生成中 / 异常计数，网格与阅读列加宽铺满 1440 宽屏；角色 / 场景 / 道具卡直接标出「已锁定」「被 N 镜头引用」「来自角色库」，分镜步骤每个镜头显示关键帧缩略图条、时长与镜头号，没有关键帧时可一键生成并接到片段首帧；每一步为空时都给出明确的主动作（导入小说 / 生成角色卡 / 生成分镜 / 生成视频 / 合成）。画布与流水线的切换改为「画布｜流水线」文字分段控件，章节画布顶栏全部带文字标签并分组。空画布起步卡换上电影级封面，底部 Dock 常用的「一键成片 / 添加 / 风格 / 角色」带文字、其余收进「更多」，首次引导改为不挡操作的 spotlight 并避开 Dock，章节画布首进内容占视口约 60%（原约 25%）。详见 [规格说明](spec.md)「五步流水线看板化、分镜 Clip 缩略图、锁定/引用徽标与空画布起步体验（CESH-122）」。

## 登录态首页工作台（CESH-121）

登录后 `/home` 空态升级为工作台：顶部三项状态（画布项目 / 生成中 / 待确认），输入框下方是「最近画布」（最近 4 个画布 + 新建卡，全部 / 个人 / 协作与搜索）和「精选与模板」横滑（门面「首页精选成片」位 → 首页精选成片 → 轮播），侧栏按「创作 / 社区 / 灵感」分区并在底部给出本机「启航进度 0/4」。入口卡改为「自由画布工作流」「影游互动·文学创作」，登录态多一张「一键成片」：选一句话直接新建画布并自动发起成片，选小说按章 / 画布剧本 / 当前章节则直达已有画布对应的一键成片工作台或小说上传目录；文学入口复用进画布模式与小说导入 / 故事板向导。首页四角氛围图与入口卡封面统一使用 `public/theme-assets/` 的中性科技灰素材。详见 [规格说明](spec.md)「登录态首页工作台化：状态总览、最近画布、精选横滑、启航进度与一键成片/文学入口（CESH-121）」。

## 全面升级（CESH-115，2026-12-31）

全站视觉切换为「中性科技灰」2.0 并完成 P0/P1/P2 全面升级：游客官网首屏与公开定价、`?ref=` 邀请码、管理端技能 / 提示词 / 门面运营、登录态首页工作台、五步流水线看板、一键成片治理层（快速 / 精品与镜头时长策略、超限分段确认）、视频首尾帧端口、字幕 17 字段合成器、项目积分明细与移动端适配、角色与世界工作台、视觉方向工作室、音色库与创作记忆。Stage 5 已完成全链路真实 API 实测与全站截图，并修复创作记忆检索参数错位、移动端状态总览折行与托管管理端预览地址。本批次连同 Stage 6 视觉布局终审（CESH-133）与画布小T交付校验 / 身份隔离 / 并发稳定化修复（CESH-135 / 136）已随 CESH-137 收口推送公开仓库 `main`。详见 [更新日志](CHANGELOG.md)、[规格说明](spec.md) 与 [路线图](roadmap.md)。


## 画布小T交付校验、对话身份与并发稳定性（CESH-135）

修复画布小T「只建节点/暂不运行」被交付校验误判失败与源码探测工具循环：非媒体 `state_change` 画布写入可直接通过 `get_delivery_evidence` 自检，失败重试不再清空已接受报告，并关闭 Harness 默认本地 bash/文件搜索工具，补齐豆包语音音频节点技能文档。首页直连与画布/Agent Harness 均注入平台用户昵称并禁止使用上游号池账号资料或记忆中的名字，`muse2api` 线程缓存按会话键隔离，上游重复 assistant 回复在网关与首页正文去重。Bridge SSE 增加心跳，Harness 默认握手超时提升到 60s，同一会话新回合接管时中止旧回合。详见 [规格说明](spec.md)「画布小T交付校验、对话身份与并发稳定性修复（CESH-135）」。

## 多入口、多轮与并发压力验收收口（CESH-136）

在 CESH-135 基线上完成全入口建画布、用户称呼隔离、画布小T多轮与多任务并发的真实链路多轮重复实测，并修复实测残留：Hono 工具 schema 查找与 agents-cli 缓存键统一按裸名归一 `mcp__tapcanvas__` 前缀工具名；`report_delivery` 两套证据 ID（`state-change` / `tool-output` / `async-submission` 与 `source:N`）按工具执行序号互认并在 criteria 回写；用户明确要求「先不运行」时前端不再自动运行 agent 新建的节点。托管栈停栈后需等待 30s 工作流运行时租约过期再启动。详见 [规格说明](spec.md)「多入口建画布、用户称呼隔离、小T多轮与多任务并发压力验收（CESH-136）」。


## 全链路追踪前端 / 管理端对接与联合验收（CESH-141）

用户端报错统一露出可读追踪码并支持一键复制完整 ID 到剪贴板：通用 API 报错 Toast 自动识别追踪码并附复制按钮（复制后提示「追踪码已复制」），登录 / 注册 / 找回密码与支付弹窗行内错误使用统一追踪码组件，画布小T失败卡片底部常显追踪码与回合 ID。管理端「日志与排障 → 请求追踪」改接 `GET /admin/request-logs/lookup`，支持输入 requestId / `public-chat-turn:*` / taskId 分块还原请求概况与异常、阶段 / 慢或错 SQL / 第三方外调时间线、小T工具调用与判决详情及关联生成任务状态，移除旧的 stdout grep 提示。已在重建重启后的唯一托管全栈上完成 CESH-138 / 140 / 142 / 143+141 真实联合验收（含真实批量生图 3 张 `tool_delivery_verified`、401 追踪码复制还原、AppError 400 异常快照与真实小T回合外调链路）并附实机截图。详见 [规格说明](spec.md)「全链路追踪前端 / 管理端对接与联合验收（CESH-141）」。本批次（CESH-138 / 140 / 142 / 143 / 141）已随 CESH-149 推送公开仓库 `main`，详见 [更新日志](CHANGELOG.md)。

## 双模型盲审毛刺根治与能力门禁（CESH-157）

根治三条高频体验毛刺并收敛死入口：`openCanvas` 首轮对话不再卡「任务处理中」（非终态 `result` 不提前结束流、持续对账，`finally` 解锁发送态，本机会话作用域统一真源）；首页直连与 Agent Harness 不再自称「我是 Muse」（自称拦截与身份问句改写、每轮平台身份强化、Harness 最终文本兜底、`muse2api` 增量续聊保留 system 约束）；音色库与节点面板按模型目录能力位收敛（无 TTS 时提示「当前环境暂未接入语音合成引擎，仅可浏览音色参数」并禁用配音按钮，无可用模型时隐藏音频/视频分析/智能字幕入口），同时修正豆包语音计费为 2 积分/秒。详见 [规格说明](spec.md)「双模型盲审毛刺根治与能力门禁（CESH-157）」。

## 前端 P0 踩空修复：图片编辑模型硬编码、上传回退与构建去上游域名（CESH-156）

图片节点的编辑类操作（运镜打光、人像质感、角色裂变、高清宫格、擦除重绘、元素编辑、高清增强、情绪调节、扩图）不再写死 `gpt-image-2`，改为使用节点当前图片模型 / 目录首个可用模型；新账号默认偏好改为 `muse-image` / `muse-video` / `720p`。免对象存储部署下视频 / 音频 / 大文件上传在 presign 失败时自动回退服务端流式上传，浏览器合成成片持久化失败时节点内常驻「未持久化 + 重试」入口；同源 `/assets/(storage|local|muse)/` 资产不再被当作外站图反复转存，站内根路径在首页参考图、画布持久化与视频封面中均可直接使用。前端 `VITE_OBJECT_STORAGE_PROVIDER` 新增 `local`，零云存储域名即可完成生产构建。详见 [规格说明](spec.md)「前端 P0 踩空修复：图片编辑模型硬编码、上传回退与构建去上游域名（CESH-156）」。

## 产品瘦身：彻底下线用户端音色库与豆包选音/克隆 UI（CESH-161）

当前平台走 `muse2api`（对话 / 生图 / 生视频），未接入语音合成引擎，按负责人决策彻底删除用户端「音色库」：门户侧栏「音色库」导航与 `/voices` 页面、音色目录浏览器、声音克隆选择器、画布音频节点的豆包音色 / 语速 / 音调 / 响度芯片与「浏览音色库」「克隆我的声音」入口一并移除，`/public/audio/doubao-voices` 前端封装随之下线；历史书签访问 `/voices` 回退门户首页并把地址栏落到 `/home`，不再落入 404。音频节点的模型芯片、音频上传与参考音频收集链路保持不变，历史画布 JSON 中的 `doubaoVoiceId` / `speechRate` 等字段原样保留、打开与反序列化不受影响；`hono-api` 侧 `/public/audio/speech` 的 `503 tts_unavailable` 门禁与 `/public/audio/doubao-voices` 端点未改动。详见 [规格说明](spec.md)「产品瘦身：彻底下线用户端音色库与豆包选音/克隆 UI（CESH-161）」。
## 媒体工具本地降级、资产 GC、号池临期告警与追踪补盲（CESH-159）

小T 的运镜标注、俯视站位图、视频拆解、按时间戳 / 尾帧抽帧、从链接抓取视频、长视频切段、邀请海报与视频封面在免对象存储部署下全部直接落本地盘并返回 `/assets/local` 可读地址，源片命中本机资产时直接读盘；视频理解在本地模式下改为读盘抽关键帧交视觉模型，一键成片在号池没有可用 TTS 时自动跳过配音轨继续出片。服务端新增资产删盘（删除资产同步清理 `gen/` 后端文件，无共享引用才删）、每小时孤儿 GC（默认 24h 宽限的中转产物与无引用本地文件、启动清扫超 1h 的残留任务目录）、按 `probeIntervalSeconds` 的号池定时探活与 Cookie 临期（<12h）/ `OPEN` / `ISOLATED` 事件告警（`quietWindowSeconds` 防抖，`alertChannels` 含 `email` 且配置 `ADMIN_ALERT_EMAIL` 时发信）。请求追踪白名单补齐资产上传、服务端拼接 / 混音与全部管理端写操作，资产存储与号池探活出站调用统一进 trace；计费预占释放失败不再静默，悬挂冻结 sweep 扩展到全部 reserve 类型（>6h）。详见 [规格说明](spec.md)「媒体工具本地降级、资产 GC、号池临期告警与追踪补盲（CESH-159）」。

## 联合验收：重建重启唯一在线全栈与端到端真实联合验收（CESH-160）

Stage 1（CESH-154~158）与 Stage 2（CESH-159 / 161）全部合入后重建并重启唯一在线托管全栈，对带参考图分镜、服务端视频拼接、上传回退、首页身份与 `openCanvas` 收敛、能力门禁、管理端存储探活与请求追踪做无 Mock 的真实端到端验收。顺手收窄日志脱敏：`AppError` / 上游响应的错误码 `code` 不再被 `logRedaction` 误打成 `***`，管理端「日志与排障 → 请求追踪」的 `request:error` 事件可直接看到 `asset_storage_unconfigured` 等错误码；邮箱验证码 / OAuth 授权码所在的入站请求体 `code` 仍由 HTTP 调试日志单独遮盖，`otp` / `verificationCode` / `inviteCode` / `smsCode` / `emailCode` / `authCode` 照旧脱敏。详见 [规格说明](spec.md)「联合验收：重建重启唯一在线全栈与端到端真实联合验收（CESH-160）」。本批次（CESH-154 ～ 161）已随 CESH-162 推送公开仓库 `main`，详见 [更新日志](CHANGELOG.md)。

## /studio 深链会话水合（CESH-162）

HttpOnly 会话 Cookie 仍在但本地缓存身份 `localStorage.tap_user` 缺失（清过站点数据、换浏览器）时，直访 `/studio?projectId=…` 不再被误踢回首页：需要登录的工作台路由由 `WorkspaceSessionGate` 把关，先完成一次 Cookie 会话水合，水合通过直接进入目标画布，确认未登录才回首页；已缓存身份的正常加载不增加请求，分享 / MCP 文档等公共路由不受影响。免对象存储的本机部署建议把未入仓的 `tapcanvas/apps/web/.env` 设为 `VITE_OBJECT_STORAGE_PROVIDER=local`，视频 / 音频上传会跳过必然失败的 presign 直接走 `/assets/upload`。详见 [规格说明](spec.md)「收口与发布：/studio 深链水合修复、本机 web/.env 对齐、安全体检与推送 origin/main（CESH-162）」。
