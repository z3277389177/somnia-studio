# Somnia Studio 验收记录归档

本文件归档 `spec.md` 各任务章节原有的「验收说明 / 验证记录 / 合入记录」过程性日志（来源：CESH-84 审计 P1-9 指定的 16 段，其中 CESH-37 / CESH-45 两段已随 CESH-93 归档至 `muse2api-cdp-spec.md`，其余 14 段于 CESH-102 移入本文件）。内容原样保留，仅供历史追溯；现行规格以 `spec.md` 为准。

注意：文中的 cherry-pick SHA、任务分支名与 `backup/pre-*` 标签均对应 CESH-64 将 `dev` 重置到 `origin/main` 之前的本地历史线（现保留于 `dev-legacy-backup`），在当前 `dev` 上不是祖先提交，不可直接 `git revert` / `git reset`。


## CESH-23 · 邮箱验证码注册与找回密码 · 验收说明

- 全量单测与基线一致：hono-api 6377 条、web 2110 条，失败的仍是基线里原有的 12 条与 2 条，无新增失败。
- 本机验收用无头 Chromium 走真实服务：接口层 17 项、浏览器层 21 项全部通过（首轮另含一轮真实对话，共 39 项也全部通过）；新号带积分后可正常发出对话并进入对话态，右上角账户菜单与「转入画布」不重叠。
- 本机数据库只做了三处改动：`admin` 密码重置为 `123456`、补一行内置管理员的账户中心配置（每日签到 20 积分）、启动时自动为 `email_login_codes` 加 `purpose` 与 `attempts` 两列；改动前已用 `pg_dump` 备份到 `data/backups/`。
- 历史测试账号（`cesh14`–`cesh21`）与本次验收产生的临时账号均经管理端删除接口软删除，用户列表只剩 `admin`，数据行保留可恢复。


## CESH-26 · 登录后账户入口统一收归右上角 · 验收说明

- 无头 Chromium 走重启后的本机 5175 真实服务，61 项核对全部通过。桌面端六个门户页的右上角头像均无遮挡可点，账户菜单可进个人中心、经「切换账号 → 添加账号」唤起登录层换成另一个账号、退出后回到右上角「登录 / 注册」；「签到有礼」一键签到后菜单与「赚取积分」页同步为 70 积分；左下角只剩「领积分」「更新日志」，「领积分」打开「赚取积分」页且只开一个弹窗。
- 移动端（390×844）顶栏账户菜单同样可进个人中心、签到与退出登录；抽屉里点「领积分」先收起抽屉再打开个人中心，也只开一个弹窗。
- 本次只跑相关单测（9 个文件 36 条），未跑全量。测试号经管理端删除接口软删除，用户列表只剩 `admin`；未 `git push`，未改动 `muse2api/`。


## CESH-28 · 首页轻量对话、SDK 名称清理与资产兜底 · 验收说明

- `muse2api` 对话失败的根因是账号被上游解除关联，不是本机服务、选择器、超时或代理问题。号池里唯一的账号 `e4cc5224e572`（未登记邮箱，标签即 ID）在 muse.ai 页面上显示「Muse已解除关联：为保护你的信息，我们已解除关联Muse。请提交反馈工单来重新关联。」；`/api/session` 仍返回 `assigned`（Cookie 有效），但 `vm_state=DISABLED`、`cvm_eligibility=NOT_ELIGIBLE`。最后一次成功的生成任务是 2026-12-23 09:39 的视频，之后号池日志里再没有对话或生成的成功记录；2026-12-24 09:04 起状态文件里出现这条文案。
- 号池之所以报「找不到聊天输入框」，是因为页面服务端渲染阶段带输入框，客户端接管后输入框被上述提示替换；号池的就绪判断恰好落在两者之间，随后按「找不到输入框」报错，并把账号继续标记为可用。
- 恢复步骤：用该账号登录 `https://muse.ai`，点「提交工单」申请重新关联（或导入新的可用账号），再到号池管理台对该账号点「测试」，最后直连 `POST http://127.0.0.1:18610/v1/chat/completions` 确认返回正文。
- 请求体对比：首页首轮 639 字节（系统提示 198 字 + 当前消息），第二轮带历史 827 字节；关闭 `TAP_HOME_CHAT_DIRECT` 后同一句「你好」经 Agent Harness 发出 163,041 字节、29 个工具定义。
- 计费观察（未改动）：成功回合按模型单价扣 1 积分；失败回合也被扣 1 积分，因为公开对话路由在成功与失败路径都调用 `settleChatBilling`，`releaseChatBilling` 只用于续跑链路。已列入 `roadmap.md` 待负责人决定，后由 CESH-33 改为失败回合全额解冻。
- 验收产生的测试号已全部经管理端接口软删除，临时实例与 worktree 内的 `.env` 副本已清理；未合并 `dev`、未重启 5175、未 `git push`、未改动 `muse2api/`。


## CESH-30 · 无风险瘦身、死路由与 Docker / 上游老文档清理 · 验收说明

- 全量单测与基线逐用例比对：hono-api 6389 → 5754 条，web 2118 → 2103 条；消失的用例全部位于被删除或裁剪的测试文件，保留下来的文件没有新增失败。hono-api 失败数 12 → 8，少掉的 4 条在两个只在 Docker 部署下成立、并读取已删 compose 文件的测试里，已随 Docker 资产一起删除或裁剪。
- 路由按同一脚本在基线与清理后各算一次：572 → 548，减少的 24 条正好是别名 17、示例 4、`gemini/result` 1、游客登录 1、业务问答 1。
- 过程中的一次误删由全量单测拦下：`generation-contract` 包删除后 105 个测试文件在加载阶段失败，已单独提交恢复（`bf4444f`）。运行时按拼接路径 `require` 的模块不进静态引用图，后续删文件前要先查非字面量 `require` / `import()`。
- 与并行的 CESH-33 有两个同文件改动：`hono-api/src/modules/auth/auth.routes.ts`（本任务删 `/guest`，对方改登录报错）与 `web/src/api/server.ts`（本任务删无调用导出，对方改 `loginWithCredentials`），改动区域不重叠。把 CESH-33 截至 `fa40c59` 的改动叠加到本分支做了验证：补丁无冲突，其涉及的后端 22 个、前端 10 个测试文件共 275 条用例通过（只做了这一步联合验证，未跑合并后的全量）。
- 冒烟：进程内 `createTapCanvasApp()` 确认已删路由不再响应、`/docs.md` 与 `/openapi.json` 不再包含示例路由。未启动临时实例做浏览器层验收。
- 合入（CESH-38）：21 笔提交与 CESH-33 的 3 笔按序 cherry-pick 到本地 `dev`（`6da4923` → `25e4ba7`），逐笔核对作者、提交信息与补丁都和原提交等价。与 CESH-37 的文档提交在 `README.md`、`spec.md` 的同一位置各新增一段，两段都保留。备份标签 `backup/pre-phase1-and-c33-merge-6da4923`。
- 合入后在主检出执行 `pnpm install --frozen-lockfile`、`prisma generate` 与 `pnpm --filter @tapcanvas/api db:pg:migrate`：`tasks` 表（迁移前 0 行，无外键、视图与触发器依赖）已删除；同一批还登记了 CESH-23 留下未记录的 `20261224100000_email_login_codes_purpose`（列早已由 `schema.sql` 补上，这次是空操作）。hono-api 构建门禁仍是存量 147 条类型错误、0 条未声明标识符，web `tsc --noEmit` 与生产构建、admin-web `vue-tsc --noEmit` 均通过。
- 重启（CESH-38）：`tapcanvas-api`、`inprocess-worker`、`tapcanvas-web` 按合入后的构建重启，其余服务未动。已下线路由里 `GET /api/tasks`、`POST /auth/guest` 与号池别名匿名访问返回 404；`POST /public/consult`、`POST /tasks/gemini/result` 匿名访问返回 401——路由已删，请求先落到 `/public`、`/tasks` 路由器的鉴权中间件，凭据有效时才会到 404（依据源码与在线 `/openapi.json`，未用真实凭据实测）。


## CESH-31 · 废弃业务模块与死接口摘除、品牌收口 · 验收说明与回退命令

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


## CESH-44 · 阶段 1 实施 · 验证记录（任务分支 worktree）

- 局部单测：hono-api `task.credit-finalizer` / `task.muse-pool-relay` / `task.progress` / `task.polling` / `home-direct-chat` / `memory.home-sessions`（含 routes）/ `async-image.processor` / `async-image.queue` / `muse-models.service` / `task.muse-3d` / `task.muse-enhance` 共 12 个文件 121 条全部通过；web `useHomeComposer` / `SidebarConversations` / `homeConversation` / `homeComposerModel` / `HomeThread` / `homeGenerationQueue` / `homeGenerationStore` / `PortalSidebar` 共 8 个文件 70 条全部通过。
- 类型检查与构建：web `tsc --noEmit` 0 错误；hono-api `tsc --noEmit` 存量 130 条、改动文件 0 新增错误；`pnpm --filter @tapcanvas/api build` 门禁放行（存量 130 条、未声明标识符 0 条）；web `vite build --mode production` 通过。


## CESH-47 · 合入验收：CESH-44 + CESH-45 合入、真实端到端与公开发布

- **合入**：`agent/deepseek/cesh-44-89f6540add41` 9 笔（`aac9b8d` → `622f88e`）与 `agent/deepseek/cesh-45` 6 笔（`59c1a7d` → `29cabc4`）逐笔 cherry-pick 到本地 `dev`，跳过两端 `chore(agent): baseline` 脚手架提交与 `CESH-45` 临时 `attachments/CESH-43-spec.md` 增删提交；`git diff --name-only de73e70..HEAD` 共 53 个文件，仅含 `tapcanvas/`、`muse2api/`、`spec.md`、`roadmap.md`，无 `attachments/`；备份标签 `backup/pre-cesh47-merge-de73e70`。
- **构建与迁移**：`hono-api` 构建门禁放行（存量类型错误 130 个、ReferenceError 族 0 个），web `vite build --mode production` 通过；`public_chat_messages` 增量列 `turn_status` / `turn_task_id` 已生效并观察到 `pending` 占位落库（`taskId` 随会话消息返回）；本机全套 10 个服务冷启动就绪（PostgreSQL、Redis、`muse2api`、`agents-bridge`、`tapcanvas-api`、`workflow-runtime-worker`、`async-image-worker`、`inprocess-worker`、`tapcanvas-web`、`admin-web`），进程 `TMPDIR` 均为用户级临时目录。
- **端到端实测（真实浏览器 + 本机号池，管理员单会话）**：
  - 对话 SSE：两轮接单 209ms / 115ms，首字（DOM）3.08s / 3.80s，总耗时 6.86s / 6.75s；SSE `content` 帧 12 / 16 条，增量拼接与 DOM 文本逐字一致（补测 6 帧 38 字）；0 双气泡重复，`【对话气泡切换】duplicate=False`；两轮均命中保温页面。
  - 跨对话并行与同对话 FIFO：生图进行中新建会话并发送对话，侧栏保持 1 个运行呼吸点且可正常新建 / 切换；同会话第二条显示「排队中 · 第 1 位」，其请求严格在生图任务结束后发出；以生图 `pending` 占位（`task_85105fe8…`）刷新页面，1.6s 内恢复并续轮询至终态。
  - 生图：接单「任务排队中…」→「准备生成」→「正在绘制」→ 30.96s 成图；原图 2048×1152 webp 840,892 字节可访问；目录分辨率标签「原图直出 · 约 250 万像素」；账本 reserve 1 / deduct 1，`vendor_task_refs.pid` 非空。
  - 视频（6s）：时长下拉 9 档 `4/5/6/8/10/12/15/20/30s`，默认 6s，`muse-video` / `muse-video-2.0` 各档同价 1 积分；接单 128ms「收到，正在生成 6 秒视频…」，满 3 秒显示「已等待 N 秒」；`status_text` 已脱敏（无内部指令标记），池侧 `fetching(80)` → `downloading(85)` → `completed(100)`（76.45s → 86.76s → 88.41s），CDP 下载取片 1.65s，总耗时 90.71s；成片 1280×720 / 6s / 5,218,095 字节 mp4 可访问；`vendor_task_refs.pid = task_ee0f8c6c4c29486ba6bd` 非空，账本 reserve 1 / deduct 1（13:26:00 实扣，credits 99988→99987，frozen 0），无 `finalizer:orphan_release`；`/public/tasks/result` 不含 `raw.response.account` / `raw.response.api_prompt`。
  - 号池自愈字段：`/admin/accounts` 输出 `consecutive_failures` / `cooldown_until` / `cooldown_reason` / `last_probe_at` / `probe_result`；失效账号 `e4cc5224e572` 连续失败 2 次进入 5 分钟冷却后被熔断避开，视频任务直接命中 `5f9c030c8b35` 并命中保温页面。
- **发布**：全树安全扫描通过（0 密钥 / `.env` / `accounts.json` / `attachments`），以 `origin/main` 为基生成增量提交并快进推送 `origin/main`；本地 `main` 与 `dev` 同树。


## CESH-48 · 商业化 Phase A · 验证记录（任务分支实测）

- `src/modules/commercial` 全部 5 个文件 36 条通过（含 4 组 ZPAY MD5 向量、100 次并发通知只产生一笔主收款/两批积分/一次通知、退款不误扣签到 20 分、补偿后只退本单 5250 分、CSV 坏行拒绝与跨日结算、查单差异、经营总览、紧急下架、含 key 日志零泄露检查）。
- 相关既有回归：`public-agents-chat.billing`、`task.credit-finalizer`、`chat-billing`、`team-credit-batch.service` 4 个文件 41 条全部通过。
- 类型检查：hono-api `tsc --noEmit` 存量 131 条（唯一涉及改动文件的是既有 `public-agents-chat.ts:3043` 类型不匹配，本次新增逻辑 0 条错误）；web `tsc --noEmit` 0 错误；admin-web `vue-tsc --noEmit` 0 错误。
- 构建：hono-api `pnpm build` 门禁放行（存量 131 条、ReferenceError 族 0 条）；web `vite build --mode production` 通过；admin-web `vite build` 通过。


## CESH-49 · 商业化 Phase B · 验证记录与合入重启验收（CESH-57）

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


## CESH-54 · HadesDev99/muse2api 纯协议升级与双轨灰度 · 验证记录（独立目录）

- 编译与单测：`cargo build --release`、`cargo test --release` 8 条通过；新增 `tests/test_account_breaker.py`、`tests/test_progress_stage.py` 与既有 `test_noise_client`、`test_video_rolling_cooldown`、`test_async_images`、`test_video_hedge`、`test_video_late_attachment` 通过；`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过。
- `/test` 纯 HTTP 探测 9.88s，未拉起 Chrome（仅 Python + Rust 2 进程，RSS 71.5 → 85.8MB + 1.8MB）。
- 流式对话（同脚本同提示）：收尾尾延迟从 CESH-53 的 8.13s / 11.13s 降至 0.7~1.1s（最终冷/热 `done - 最后正文`：0.27~0.80s；热态总耗时 5.11s / 8.08s，热态 TTFT 4.68s / 5.63s，冷态 TTFT 7.93s / 9.26s，受上游波动影响）；差分无重复重放；7 次采样中 1 次冷启动首轮出现上游下发第二条同文消息（不同 `message_id`），其余 6 次含最终冷/热复测均 0 双气泡。
- 非流式对话：64 字回答总耗时 6.00s（CESH-53 同一句 19.44s）。
- 生图同步任务：建单 7.5ms；进度 5(`preparing`) → 40/60(`generating`, `Generating image`/`Checking aspect ratio`) → 85(`downloading`) → 100(`completed`)，总耗时 17.82s，2048×1152 webp 642,184 字节；80(`fetching`) 在 85 前同序列发出（轮询仅捕获 85）。
- 收尾清理：`:18611` 与 Rust worker 已停止、端口释放；bench 账号已删除（accounts=0），SQLite / 备份 / profile / 媒体 / 临时 env 已清理，密钥扫描 0 命中；`:18610` 原进程 PID 30625 健康在线，主检出 `dev` 工作区干净。


## CESH-58 · 管理端动态设置、Muse 媒体直链与朋友上手手册 · 验证记录

- 新增/相关后端单测：`settings-runtime.test.ts`（4）、`muse-media-proxy.test.ts`（4）、`asset.hosting-reuse.test.ts`（2）、`muse-pool.routes.test.ts`（28，含修复既有 DB 桩）、`muse-models.routes.test.ts`（6）、`task.muse-pool-relay.test.ts`（15）全部通过；auth / billing / account / referral 回归中仅既有基线失败（`email-channel` 4、`billing.service` 5、`muse-pricing` 4）保持不变。
- 真实号池代理冒烟：本机 `:18610` 读取既有 webp 文件返回 200 `image/webp` + `Access-Control-Allow-Origin: *`；`Range: bytes=0-15` 返回 206、`Content-Range: bytes 0-15/487262`、`Content-Length: 16`、`Content-Disposition: attachment`，响应无 `authorization`；不存在文件 404；mp4 缩略图 200 `image/jpeg`。
- 真实 PostgreSQL 验证 `effectiveMany` 查询 9 组配置返回 DEFAULT。
- 三端：hono-api `tsc` 存量 130 条（与基线一致，新逻辑 0 新增）、`pnpm build` 通过；web `tsc` 0、生产构建通过；admin-web `vue-tsc` 0、构建通过；web 首页媒体/对话与资产库单测 23 条通过。
- `start.sh` 语法检查通过；在临时 `.env` 上验证缺失/占位密钥会生成两个 64 位 hex 值、权限 600、无占位残留。
- 未执行：重启本机运行中服务与管理员真浏览器端到端验收（按任务边界禁止重启本机服务）。


## CESH-59 · 用户端充值与会员入口、收银台升级与 ZPAY 开收清单 · 验证记录

- web 新增/相关单测：`billing/presentation.test.ts`（4）、`billing/BillingOrdersView.test.tsx`（2）、`portal/HomeThread.test.tsx`（10）、`portal/PortalAccountMenu.test.tsx`（3）、`portal/account/AccountCreditsView.test.ts`（3）全部通过；web `tsc --noEmit` 0 错误；`vite build --mode production` 通过（因 worktree 未装导演台依赖，按既有方式绕过 `prebuild` 导演台构建）。
- admin-web `vue-tsc --noEmit` 0 错误、`vite build` 通过；hono-api `tsc --noEmit` 与基线一致（存量 130 条，无新增）、`pnpm build` 通过。
- 未重启本机服务、未做真实支付联调与浏览器端到端验收（按任务边界）。


## CESH-73 · 画布 AI 对话 provider 错误、代理兜底与全对话入口排查 · 验证记录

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


## CESH-79 · 首页 AI 对话 Markdown 渲染与深色富文本排版 · 验证记录

- 单测：`HomeThread.test.tsx` 15 项覆盖标题、加粗、斜体、行内代码、GFM 表格（含多列与横向滚动容器）、围栏代码块语言标签与复制、列表 / 任务列表 / 引用 / 分割线 / 外链 / 图片、用户消息原样与整条复制原文、流式未闭合 Markdown 容错；另跑 `ArtifactCardView.test.tsx`、`ChoicesCardView.test.tsx`、`ShareFullPage.test.tsx`、`markdownNesting.test.ts`，共 30 项通过。
- 类型检查 `tsc --noEmit` 0 错误；`vite build --mode production` 通过（0 新增错误）。
- 合入本地 `dev` 并在 `http://localhost:5175/home` 用 Playwright `1440×900` 完成实机截图验收。
- **边界**：未新增第三方依赖；未改 `hono-api/`、`muse2api/`、`canvas/film*`、定价页组件；未 `git push`。
