# Somnia Studio 路线图

按阶段拆解，进度随任务完成勾选。任务编号对应 Multica 中的 issue。

## Phase 0 · 基础落地

- [x] 拉取并在本地跑通 TapCanvas 与 muse2api（CESH-4）
- [x] 整理三目录架构，初始化运行环境、Git Worktree 与 GitHub 空仓（CESH-5）

## Phase 1 · 并行建设

- [x] 全项目安全后门审计与开源/来源/品牌/联系方式清理，产出保留清单（CESH-7，报告见 `docs/security-and-cleanup-report.md`）
  - [ ] 自查并替换默认口令与 `JWT_SECRET`，确认后端端口未对外暴露
  - [x] 处理“流量默认发往上游”：beqlee Worker 默认值与域名改写（鲁班共享 Key 渠道与启动同步已随网关于 CESH-13 移除；默认出口与 Google 域名改写已随 CESH-31 删除，S-06 消除）
  - [ ] 修复鉴权缺口：Host 头放行、Agents Bridge Token、登录限速（无鉴权的 `POST /public/consult` 已随 CESH-30 删除）
  - [ ] 确定 muse2api 更新策略（`MUSE2API_MANAGED_DEPLOYMENT=1` / 自有仓库 / 移除）
- [x] 仿商业版首页改造用户端门面与导航（CESH-8）
- [x] 用户端核心体验修复与 Somnia Studio 原创 UI 改版（CESH-12）：粘贴参考图、发送后清空、最近会话与生成记录恢复、受控账号密码注册、全站品牌清理（同批交付的暖白/深靛蓝视觉统一已于 CESH-17 回退）
  - [x] 用户端品牌组件、登录/注册页、侧栏、账户中心、技能页、更新日志与作品广场可见品牌统一切换
  - [x] 后端 API 文档与邮件模板品牌切换（接口文档标题、发件人别名与管理端邮件正文随 CESH-31，验证码邮件的 HTML 模板随 CESH-39，均已由 CESH-40 合入本地 `dev`）
- [x] 用户端视觉回退为原深色商业版 UI，保留 CESH-12 全部 5 项功能与 `/muse-models` 号池直连（CESH-17）
- [x] 修复本地粘贴参考图上传 500，并重构首页为「空态创作台 + 沉浸式对话态」（CESH-19）
  - [x] 无对象存储时 `POST /assets/upload` 降级本地磁盘，可经 `/assets/local/*` 读回
  - [x] 首页对话态：底部停靠输入框、消息流操作条、`?conversation=` 恢复会话、创作记录抽屉
  - [ ] 画布音视频 / 大图直传接口（`/assets/upload/presign`、`/commit`）在无对象存储时的降级
- [x] 落地方案 A：Codex 式左侧栏常驻对话列表、富媒体会话持久化、「我的画布」正名与独立「我的资产库」（CESH-20，规格见 `docs/spec-scheme-a-workspace-ia.md`）
  - [x] 后端：会话重命名 / 删除、生成回合落库、对话参考图持久化与单测
  - [x] 前端：左侧栏「最近对话」、对话态富媒体恢复与「转入画布」、`/assets` 资产库与单测
  - [x] 文档同步、合入本地 `dev`、重启本机服务与浏览器验收
  - [ ] 负责人用有额度的账号复验真实对话与生图、生视频链路
- [ ] 邮箱验证码注册与找回密码、右上角登录注册入口、新号送 50 积分、签到修复与本机调试密码重置（CESH-23）
  - [x] 文档先行：`spec.md`、`roadmap.md`、`README.md` 与 `.env.example` 写明 SMTP / 阿里云 / Resend 配置方式
  - [x] 后端：邮件通道（阿里云 / SMTP / Resend / 开发回显）、验证码策略、`GET /auth/providers`、邮箱验证码注册与自动登录、忘记密码、用户名或邮箱登录、签到兜底配置
  - [x] 前端：右上角「登录」「注册」、左下角移除「登录 / 注册」、登录层双 Tab 与找回密码视图、`/login` `/register` `/forgot-password` 直达、技能页登录拦截
  - [x] 单测、类型检查与构建，合入本地 `dev`、重启本机服务、浏览器验收（不 `git push`，不动 `muse2api/`）
  - [ ] 负责人用真实 SMTP / 阿里云 / Resend 凭证复验发信（本机无凭证，验收走开发回显）
- [x] 登录后账户入口统一收归右上角，移除侧栏左下角的账户行（CESH-26）
- [x] 用户端按曜石紫黑 × 暖金方案统一门户、账户中心、认证舞台与画布，并实现双层鼠标星尘和减少动态效果模式（CESH-27）
  - [x] 前端：移除侧栏已登录态账户行与账户菜单的 `sidebar` 变体，保留「领积分」与「更新日志」，「领积分」已登录打开个人中心「赚取积分」页
  - [x] 单测、类型检查与构建，合入本地 `dev`、重启 `tapcanvas-web`，核对六个门户页与移动端抽屉的账户入口并截图验收（不 `git push`，不动 `muse2api/`）
- [x] 排查 muse2api 对话失败、清理 DeepSeek Harness 与 4455、首页轻量对话及缩略图 / 空模板修复（CESH-28）
  - [x] P0-1 排查结论：号池账号被 muse.ai 上游解除关联，需人工提交反馈工单或更换账号；不是本机服务、选择器、超时或代理问题（未改动 `muse2api/`）
  - [x] P0-2 本机 `.env` 的 `AGENTS_API_BASE_URL` / `AGENTS_API_KEY` 改指 Muse 号池，全仓代码零 `4455`
  - [x] P0-3 Bridge 用户可见文案与发往模型的身份提示统一为 Somnia 创作引擎 / 小 T，关闭 SDK 自带身份开场白
  - [x] P0-4 首页纯对话轻量直连号池（请求体由约 163 KB 降到约 0.6 KB），`TAP_HOME_CHAT_DIRECT` 可回到完整 Agent Harness
  - [x] P2-1 补回 12/22 视频缩略图（`GET /assets/local/...` 返回 200），资产库与首页媒体卡加载失败时显示占位
  - [x] P2-2 `/canvas` 无公开模板时不渲染模板区
  - [x] 单测、类型检查、构建与接口 / 浏览器层验收（任务分支临时实例，不合并 `dev`、不重启 5175、不 `git push`）
  - [ ] 负责人恢复号池账号：在 muse.ai 提交反馈工单重新关联或导入新账号，恢复后复测 `muse-spark` 真实出字
  - [ ] 合入本地 `dev` 并重启 `tapcanvas-api`、`agents-bridge`、`tapcanvas-web`
  - [x] 对话失败仍按模型单价扣积分的问题已由 CESH-33 修复（失败回合全额解冻）
- [x] 体验 Bug 修复：登录报错文案、门户短页页脚与对话失败回合解冻积分（CESH-33，规格见 `spec.md`）
  - [x] `POST /auth/login` 校验不过统一返回「账号或密码错误」，用户端同步文案
  - [x] 门户短页页脚沉底、背景透明
  - [x] 对话失败回合（上游失败、超时、异常、判定失败）释放预扣积分，含续跑窗口
  - [x] 合入本地 `dev` 并重启 `tapcanvas-api`、`inprocess-worker`、`tapcanvas-web`（CESH-38）
  - [ ] 用户主动中断的回合仍按模型单价结算，是否改为不扣待负责人确认
- [x] 验证码邮件改为 Somnia Studio 品牌的 HTML 与纯文本双版本（CESH-39，规格见 `spec.md`）
  - [x] 后端：注册 / 登录 / 重置密码三类验证码邮件统一由 `email-templates.ts` 渲染主题、纯文本与 HTML，Resend、SMTP、阿里云三条通道都带上 HTML 正文，阿里云发件人别名缺省为 Somnia Studio
  - [x] 单测：`email-templates`、`email-channel`、`auth.email-code`、`smtp-email` 四个文件（任务分支 `agent/gpt/cesh-39`，不真实发信）
  - [x] 合入本地 `dev`（CESH-40：`cfa4117` → `f507b6c`，与阶段二品牌收口在 `email-channel.ts`、`email-channel.test.ts` 各冲突一处）
- [x] 阶段 1 实施：对话 SSE、跨对话并行与同对话 FIFO、视频实时进度、9 档时长与计费修复（CESH-44，规格见 `spec.md`，分支 `agent/deepseek/cesh-44-89f6540add41`）
  - [x] S1-1 视频计费修复：`vendor_task_refs.pid` 恒写，补 finalizer 单测与视频 `pid` 用例
  - [x] S1-2 进度契约：`TaskResult.progress`、五阶段映射、`/public/tasks/result` 脱敏、秒级接单与满 3 秒计时、分档轮询预算
  - [x] S1-3 全局任务管理器：`homeGenerationStore` / `homeGenerationQueue`、跨对话并行、同对话 FIFO（取消 / 编辑）、`pending` 占位落库与刷新续轮询、侧栏呼吸点与轻提示
  - [x] S1-4 首页对话 SSE：`agentsChatStream` 与 `VITE_HOME_CHAT_STREAM=0` 回退，`home-direct-chat` 增量合并
  - [x] S1-5 首页视频时长目录化与生图原图标签
  - [x] S2-6 hono-api 生图异步接口：`TAP_IMAGE_ASYNC_RELAY`、`/v1/images/tasks` 提交与轮询、图片进度、worker 并发提升与 404 失败释放
  - [x] 局部单测、类型检查与构建（不 push、不改 `muse2api/`、不重启服务）
  - [x] 合入本地 `dev` 并重启 `tapcanvas-api`、`inprocess-worker`、`async-image-worker`、`tapcanvas-web` 验收（CESH-47：9 笔逐笔 cherry-pick，含 622f88e 失焦 detached 回合修正）
  - [x] 与 S2-3（`muse2api` 双气泡根治）一同合入验收；补齐真实浏览器三条链路端到端与截图（CESH-47，实测记录见 `spec.md`）
- [x] 阶段 2 实施：号池自愈、热页面复用、双气泡根治与视频取片优化（CESH-45，规格见 `spec.md`，分支 `agent/deepseek/cesh-45`）
  - [x] S2-1 解绑秒判与连续失败熔断器：`MuseAuthError` 秒判、阶梯冷却、实际使用账号记账与页面健康探针
  - [x] S2-2 免强制续签、热页面复用与对话独立额度
  - [x] S2-3 对话双气泡根治：气泡身份标识 `data-m2a-id` 与防重去重
  - [x] S2-4 真实接单文案与取片阶段进度透传（`stage` / `status_text` 脱敏）
  - [x] S2-5 视频取片改 CDP 下载与对话收尾消抖
  - [x] 局部单测：5 个新增测试脚本全部通过（`test_account_breaker` / `test_chat_bubble_dedup` / `test_page_reuse` / `test_progress_status` / `test_video_cdp_download`）
  - [x] 合入本地 `dev` 并重启本机全套服务验收（CESH-47：6 笔逐笔 cherry-pick，跳过规格附件增删提交）
- [ ] 剥离 Web 管理端并新建独立管理端 `admin-web`，对接号池与全量后台接口（CESH-6）
- [ ] hono-api 管理端接口梳理与新增 Muse 号池对接模块（CESH-9）
- [x] 全项目清理网关依赖，hono-api 直连 Muse 号池（CESH-13）
  - [x] 清理 hono-api 中面向其他厂商的请求体分支与历史模型键（CESH-31：删除 `/models/*`、`/model-catalog/*` 与厂商直连分支；豆包语音链路、用户端写死的历史模型键见「代码清理」阶段二遗留）
  - [x] 确认并清理本地旧网关的数据目录、二进制、日志与数据库（CESH-15）
- [x] 合并 PR #1：muse2api 同步上游 v1.6.20 并新增管理台独立登录页，重启本机 18610 并验证与 hono-api 的联动（CESH-37，规格见 `spec.md`）
  - [x] 合并前审阅：变更范围、与上游逐字节比对、密钥扫描、鉴权单测与兼容性探针
  - [x] Squash 合并到公开仓库 `main`，cherry-pick 到本地 `dev`，工作区恢复干净
  - [x] 重启 `muse2api`，实测登录页、Header Key 兼容、hono-api 就绪探测与号池管理接口
  - [ ] 落实 muse2api 更新策略：独立登录页不在上游，管理台的在线更新会把它覆盖（承接上方 CESH-7 的待办）
  - [ ] 负责人决定是否清理 `muse2api/README.md` 里上游新增的第三方产品推广段落

## Phase 2 · 首版验收与发布

- [x] 核心链路端到端验收并输出验收报告（CESH-47：对话 SSE / 生图 / 生视频 / 跨对话并行与同对话 FIFO / 号池自愈字段，实测记录见 `spec.md`）
- [ ] 许可证评估：muse2api 业务合规（AGPL-3.0 网关已于 CESH-13 移除）
- [x] 清理上游部署脚本与 CI 残留（CESH-30：`deploy.*`、`release-images.sh`、`.github/workflows`，连同 Docker Compose、Dockerfile 与 `docker/` 一并清理）
- [x] 推送公开仓库首个版本：干净首发单提交，不含旧网关历史（CESH-15）

## 代码清理（按 CESH-24 审计方案分阶段）

去留定案见 `spec.md`「上游遗留模块去留定案」。清理在独立交付分支上进行；阶段一与 CESH-33 已由 CESH-38 逐笔 cherry-pick 合入本地 `dev`，阶段二连同 CESH-39 的邮件模板已由 CESH-40 以同样方式合入。

- [x] 阶段一：无风险瘦身、无鉴权死路由与 Docker / 上游老文档清理（CESH-30，分支 `agent/glm/cesh-30`）
  - [x] 1.1 后端孤立文件 89 个与死测试 79 个；5 个测试辅助文件归位 `src/test-utils/`
  - [x] 1.2 死路由与安全面：号池别名 17 条、无鉴权示例路由 4 条（含 `tasks` 表迁移）、`/public/consult`、`/auth/guest`、`/tasks/gemini/result`
  - [x] 1.3 后端冗余配套文件与 6 个无引用依赖
  - [x] 1.4 用户端孤立文件 19 个、无引用样式 4 个；2 个测试辅助文件归位 `_test/`
  - [x] 1.5 用户端无引用导出（`api/server.ts` 122 个及其它文件 141 个）、12 个无引用依赖与 3 个失效脚本
  - [x] 1.6 管理端死函数 2 个（协议包 `generation-contract` 核实为运行时加载，保留）
  - [x] 1.7 上游老文档、部署脚本与 CI 33 个文件；Docker 资产 25 个
  - [x] 1.8 `.env.example` 去上游域名、`dev-secret` 与默认口令
  - [x] 1.9 定案与清理结果写入 `spec.md`、`roadmap.md`、`README.md`
  - [x] 合入本地 `dev`（21 笔提交连同 CESH-33 的 3 笔由 CESH-38 逐笔 cherry-pick；`auth.routes.ts`、`api/server.ts` 两处同文件改动自动合并，只有 `README.md`、`spec.md` 与 CESH-37 的文档在同位置新增而冲突，两侧都保留；备份标签 `backup/pre-phase1-and-c33-merge-6da4923`）
  - [x] 合入后执行一次 `pnpm --filter @tapcanvas/api db:pg:migrate` 删掉本机库的 `tasks` 表，再重启 `tapcanvas-api`、`inprocess-worker`、`tapcanvas-web`（CESH-38）
  - [ ] 阶段一遗留：`video-orchestrator.source-units.ts`（在用测试的夹具构造器）与 5 处提到已删 Docker 文件的注释
- [x] 阶段二：按定案摘除废弃业务模块与死接口、品牌收口（CESH-31，分支 `agent/glm/cesh-31`，备份标签 `backup/pre-phase2-cleanup-400abb2`，规格见 `spec.md`）
  - [x] 2.1 Codex 宿主机控制面：后端 22 条路由、用户端节点 / 对话派发 / 预览页与 `@vercel/sandbox`（`faf8794`）
  - [x] 2.2 飞书接入：9 条路由与画布里的飞书面板（`b513759`，测试收尾 `41d5996`）
  - [x] 2.3 即梦绑定：8 条路由与项目面板入口，安全项 S-09 消除（`49e2b58`）
  - [x] 2.4 知识库管理：4 条恒 501 路由与管理端页签（`670ea75`）
  - [x] 2.5 电商详情页样例：7 条路由与技能包（`87b07bb`）
  - [x] 2.6 旧多供应商模型管理：`/models/*` 17 条、`/model-catalog/*` 13 条与厂商直连分支，安全项 S-06 消除（`00fcd06`）
  - [x] 2.7 实时语音识别：WebSocket 与两处麦克风入口（`a35ceb2`）
  - [x] 2.8 提示词爬虫采集：5 条管理路由、Agent 同步工具与管理端页签（`dd94d8c`）
  - [x] 2.9 小说书籍链路 22 条死接口（`4445a6f`，孤立文件收尾 `0c58ecb`）
  - [x] 2.10 第三方图床与外部角色库代理（`6480539`）；个人写作技能包 `khazix-writer`（`e7add19`）
  - [x] 2.11 小 T 头像与案例封面本地化，安全项 S-15（`9997bf5`）；品牌收口（`446dec0`，内置问候工作流新版本 `4c30a4c`）
  - [x] 合入本地 `dev`（17 笔由 CESH-40 逐笔 cherry-pick，`faf8794` → `865ff1b` 落为 `beba829` → `0e5a1f8`，补丁与原提交逐一等价；上面括号里的仍是任务分支的 SHA），依赖同步、构建与冒烟通过，本机服务按合入后的构建启动（CESH-40）
  - [ ] 阶段二遗留：豆包语音合成与配音链路的替代方案（`audio-speech.ts`、`seed-audio-voices.ts`）；`seedance-*` 16 个技能包与 `gpt-image-2-gen` 的去留；38 段技能案例演示视频仍指向上游文件服务器；用户端写死的历史模型键；已下线模块独占的 14 个 Prisma model 待观察一版后发删表迁移；上游 README 与接口文档的改写
- [ ] 阶段三：管理端补齐（站点设置、首页装修、内容审核、积分总账与任务排查、角色与审计、号池告警）
- [ ] 阶段四：桌面端方案 B 的数据模型与接口预留

## 后备规划 · 桌面端

- [ ] 方案 B：项目大容器模式（项目 = 多对话 + 画布 + 专属资产 + 角色 / 世界观设定）。单个项目下挂多条对话、独立的项目资产与角色 / 世界观设定，适合桌面端的长时间深度创作；待方案 A 的双轨分轨（CESH-20）在网页端稳定后再评估启动。
