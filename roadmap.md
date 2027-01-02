# Somnia Studio 路线图

按阶段拆解，进度随任务完成勾选。任务编号对应 Multica 中的 issue。合入 / 重启 / 单测条数等过程记录不在此重复，统一归档在 `docs/history/acceptance-logs.md` 与各 Issue 评论；括号里的任务分支 SHA 与 `backup/pre-*` 标签对应 CESH-64 把 `dev` 重置到 `origin/main` 之前的历史线（现保留于 `dev-legacy-backup`），在当前 `dev` 上不是祖先提交。

## Phase 0 · 基础落地

- [x] 拉取并在本地跑通 TapCanvas 与 muse2api（CESH-4）
- [x] 整理三目录架构，初始化运行环境、Git Worktree 与 GitHub 空仓（CESH-5）

## Phase 1 · 并行建设

- [x] 全项目安全后门审计与开源/来源/品牌/联系方式清理，产出保留清单（CESH-7，报告见 `docs/history/security-and-cleanup-report.md`）
  - [ ] 自查并替换默认口令与 `JWT_SECRET`，确认后端端口未对外暴露
  - [x] 处理“流量默认发往上游”：beqlee Worker 默认值与域名改写（鲁班共享 Key 渠道与启动同步已随网关于 CESH-13 移除；默认出口与 Google 域名改写已随 CESH-31 删除，S-06 消除）
  - [ ] 修复鉴权缺口：Host 头放行、Agents Bridge Token、登录限速（无鉴权的 `POST /public/consult` 已随 CESH-30 删除）
  - [x] 确定 muse2api 更新策略：自有仓库主线 + 关闭在线升级（`/admin/update/*`、`/admin/repo/*` 路由与 Tauri 桌面壳已随 CESH-95 删除，`MUSE2API_MANAGED_DEPLOYMENT=1`）
- [x] 仿商业版首页改造用户端门面与导航（CESH-8）
- [x] 用户端核心体验修复与 Somnia Studio 原创 UI 改版（CESH-12）：粘贴参考图、发送后清空、最近会话与生成记录恢复、受控账号密码注册、全站品牌清理（同批交付的暖白/深靛蓝视觉统一已于 CESH-17 回退）
  - [x] 用户端品牌组件、登录/注册页、侧栏、账户中心、技能页与作品广场可见品牌统一切换
  - [x] 后端 API 文档与邮件模板品牌切换（接口文档标题、发件人别名与管理端邮件正文随 CESH-31，验证码邮件的 HTML 模板随 CESH-39）
- [x] 用户端视觉回退为原深色商业版 UI，保留 CESH-12 全部 5 项功能与 `/muse-models` 号池直连（CESH-17）
- [x] 修复本地粘贴参考图上传 500，并重构首页为「空态创作台 + 沉浸式对话态」（CESH-19）
  - [x] 无对象存储时 `POST /assets/upload` 降级本地磁盘，可经 `/assets/local/*` 读回
  - [x] 首页对话态：底部停靠输入框、消息流操作条、`?conversation=` 恢复会话、创作记录抽屉
  - [ ] 画布音视频 / 大图直传接口（`/assets/upload/presign`、`/commit`）在无对象存储时的降级
- [x] 落地方案 A：Codex 式左侧栏常驻对话列表、富媒体会话持久化、「我的画布」正名与独立「我的资产库」（CESH-20，规格见 `docs/spec-scheme-a-workspace-ia.md`）
  - [x] 后端：会话重命名 / 删除、生成回合落库、对话参考图持久化与单测
  - [x] 前端：左侧栏「最近对话」、对话态富媒体恢复与「转入画布」、`/assets` 资产库与单测
  - [ ] 负责人用有额度的账号复验真实对话与生图、生视频链路
- [x] 邮箱验证码注册与找回密码、右上角登录注册入口、新号送 50 积分、签到修复与本机调试密码重置（CESH-23）
  - [x] 文档先行：`spec.md`、`roadmap.md`、`README.md` 与 `.env.example` 写明 SMTP / 阿里云 / Resend 配置方式
  - [x] 后端：邮件通道（阿里云 / SMTP / Resend / 开发回显）、验证码策略、`GET /auth/providers`、邮箱验证码注册与自动登录、忘记密码、用户名或邮箱登录、签到兜底配置
  - [x] 前端：右上角「登录」「注册」、左下角移除「登录 / 注册」、登录层双 Tab 与找回密码视图、`/login` `/register` `/forgot-password` 直达、技能页登录拦截
  - [x] 真实凭证复验发信：Resend 通道已由 CESH-64 以真实凭证试发 `ACCEPTED`（SMTP / 阿里云本机未配置）
- [x] 登录后账户入口统一收归右上角，移除侧栏左下角的账户行（CESH-26）
- [x] 用户端按曜石紫黑 × 暖金方案统一门户、账户中心、认证舞台与画布，并实现双层鼠标星尘和减少动态效果模式（CESH-27）
- [x] 排查 muse2api 对话失败、清理 DeepSeek Harness 与 4455、首页轻量对话及缩略图 / 空模板修复（CESH-28）
  - [x] P0-1 排查结论：号池账号被 muse.ai 上游解除关联，需人工提交反馈工单或更换账号；不是本机服务、选择器、超时或代理问题（未改动 `muse2api/`）
  - [x] P0-2 本机 `.env` 的 `AGENTS_API_BASE_URL` / `AGENTS_API_KEY` 改指 Muse 号池，全仓代码零 `4455`
  - [x] P0-3 Bridge 用户可见文案与发往模型的身份提示统一为 Somnia 创作引擎 / 小 T，关闭 SDK 自带身份开场白
  - [x] P0-4 首页纯对话轻量直连号池（请求体由约 163 KB 降到约 0.6 KB），`TAP_HOME_CHAT_DIRECT` 可回到完整 Agent Harness
  - [x] P2-1 补回 12/22 视频缩略图（`GET /assets/local/...` 返回 200），资产库与首页媒体卡加载失败时显示占位
  - [x] P2-2 `/canvas` 无公开模板时不渲染模板区
  - [x] `muse-spark` 真实出字已复测通过（CESH-47 / CESH-64 / CESH-73 实测）；原被上游解除关联的账号 `e4cc5224e572` 另见 CESH-73 待办
  - [x] 对话失败仍按模型单价扣积分的问题已由 CESH-33 修复（失败回合全额解冻）
- [x] 体验 Bug 修复：登录报错文案、门户短页页脚与对话失败回合解冻积分（CESH-33，规格见 `spec.md`）
  - [x] `POST /auth/login` 校验不过统一返回「账号或密码错误」，用户端同步文案
  - [x] 门户短页页脚沉底、背景透明
  - [x] 对话失败回合（上游失败、超时、异常、判定失败）释放预扣积分，含续跑窗口
  - [x] 用户主动中断的回合按方案 1 结算：未产出首 token / 有效结果全额退回，已产出首 token / 有效结果正常结算（CESH-75 落实，规格见 `spec.md`）
- [x] 验证码邮件改为 Somnia Studio 品牌的 HTML 与纯文本双版本（CESH-39，规格见 `spec.md`）：注册 / 登录 / 重置密码三类验证码邮件统一由 `email-templates.ts` 渲染主题、纯文本与 HTML，Resend、SMTP、阿里云三条通道都带上 HTML 正文，阿里云发件人别名缺省为 Somnia Studio
- [x] 阶段 1 实施：对话 SSE、跨对话并行与同对话 FIFO、视频实时进度、9 档时长与计费修复（CESH-44，规格见 `spec.md`）
  - [x] S1-1 视频计费修复：`vendor_task_refs.pid` 恒写，补 finalizer 单测与视频 `pid` 用例
  - [x] S1-2 进度契约：`TaskResult.progress`、五阶段映射、`/public/tasks/result` 脱敏、秒级接单与满 3 秒计时、分档轮询预算
  - [x] S1-3 全局任务管理器：`homeGenerationStore` / `homeGenerationQueue`、跨对话并行、同对话 FIFO（取消 / 编辑）、`pending` 占位落库与刷新续轮询、侧栏呼吸点与轻提示
  - [x] S1-4 首页对话 SSE：`agentsChatStream` 与 `VITE_HOME_CHAT_STREAM=0` 回退，`home-direct-chat` 增量合并
  - [x] S1-5 首页视频时长目录化与生图原图标签
  - [x] S2-6 hono-api 生图异步接口：`TAP_IMAGE_ASYNC_RELAY`、`/v1/images/tasks` 提交与轮询、图片进度、worker 并发提升与 404 失败释放
  - [x] 与 S2-3（`muse2api` 双气泡根治）一同合入本地 `dev`，补齐真实浏览器对话 / 生图 / 生视频三条链路端到端验收（CESH-47，实测记录见 `docs/history/acceptance-logs.md`）
- [x] 阶段 2 实施：号池自愈、热页面复用、双气泡根治与视频取片优化（CESH-45，旧 CDP 路线，规格与记录见 `docs/history/muse2api-cdp-spec.md`）
  - [x] S2-1 解绑秒判与连续失败熔断器：`MuseAuthError` 秒判、阶梯冷却、实际使用账号记账与页面健康探针（熔断器已回移到纯协议版，见 CESH-54）
  - [x] S2-2 免强制续签、热页面复用与对话独立额度
  - [x] S2-3 对话双气泡根治：气泡身份标识 `data-m2a-id` 与防重去重
  - [x] S2-4 真实接单文案与取片阶段进度透传（`stage` / `status_text` 脱敏）
  - [x] S2-5 视频取片改 CDP 下载与对话收尾消抖
- [x] 剥离 Web 管理端并新建独立管理端 `admin-web`（Vue 3 + TS + Element Plus，CESH-6）：已交付 23 个视图，随 CESH-57 合入并推送 `origin/main`
- [x] hono-api 管理端接口梳理与新增 Muse 号池对接模块（CESH-9）：`modules/muse-pool/` 路由、服务、注册表与契约文档 `docs/admin-api-contract.md`「Muse 号池」
  - [x] 号池日志防泄漏（CESH-109 安全部分）。反代误留 `/api` 时仍跳过完整报文，HTTP 调试日志和追踪快照共用凭据字段脱敏规则。
  - [x] 浏览器扩展一键导出/导入 Muse Cookie（CESH-110）：Chrome MV3 扩展随 `hono-api/assets/muse-cookie-extension/` 内置并实时打包下发，15 分钟 HMAC 短时连接码替代管理 Key，管理端「扩展导入」弹窗。
- [x] 全项目清理网关依赖，hono-api 直连 Muse 号池（CESH-13）
  - [x] 清理 hono-api 中面向其他厂商的请求体分支与历史模型键（CESH-31：删除 `/models/*`、`/model-catalog/*` 与厂商直连分支；豆包语音链路、用户端写死的历史模型键见「代码清理」阶段二遗留）
  - [x] 确认并清理本地旧网关的数据目录、二进制、日志与数据库（CESH-15）
- [x] 合并 PR #1：muse2api 同步上游 v1.6.20 并新增管理台独立登录页（CESH-37，旧 CDP 路线，规格见 `docs/history/muse2api-cdp-spec.md`）
  - [x] 合并前审阅：变更范围、与上游逐字节比对、密钥扫描、鉴权单测与兼容性探针
  - [x] Squash 合并到公开仓库 `main`，cherry-pick 到本地 `dev`，工作区恢复干净
  - [x] 落实 muse2api 更新策略：独立登录页与在线更新入口已随 CESH-64 引擎替换、CESH-95 删除升级路由而失效，不再需要（承接上方 CESH-7 的待办）
  - [x] `muse2api/README.md` 已由 CESH-101 重写为 Somnia Studio 纯协议号池中文说明，上游第三方产品推广段落已清理

## Phase 2 · 首版验收与发布

- [x] 核心链路端到端验收并输出验收报告（CESH-47：对话 SSE / 生图 / 生视频 / 跨对话并行与同对话 FIFO / 号池自愈字段，实测记录见 `docs/history/acceptance-logs.md`）
- [ ] 许可证评估：muse2api 业务合规（AGPL-3.0 网关已于 CESH-13 移除）
- [x] 清理上游部署脚本与 CI 残留（CESH-30：`deploy.*`、`release-images.sh`、`.github/workflows`；同批清理的 Docker 构建输入已由 CESH-94 按现行架构恢复为根级统一栈）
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
  - [ ] 阶段一遗留：`video-orchestrator.source-units.ts`（在用测试的夹具构造器）与 5 处提到已删 Docker 文件的注释
- [x] 阶段二：按定案摘除废弃业务模块与死接口、品牌收口（CESH-31，分支 `agent/glm/cesh-31`，规格见 `spec.md`）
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
  - [ ] 阶段二遗留：豆包语音合成与配音链路的替代方案（`audio-speech.ts`、`seed-audio-voices.ts`）；`gpt-image-2-gen` 技能包的去留（`seedance-*` 16 个技能包已由 CESH-96 实测适配保留）；用户端写死的历史模型键（邀请海报已随 CESH-97 删除 `src/promo/` 一并移除；38 段技能案例演示视频外链已随 CESH-97 移除）；已下线模块独占的 14 个 Prisma model 待观察一版后发删表迁移；`hono-api/README.md` 正文仍为上游 AI 架构长文
- [ ] 阶段三：管理端补齐（站点设置、首页装修、内容审核、积分总账与任务排查、角色与审计、号池告警）
- [ ] 阶段四：桌面端方案 B 的数据模型与接口预留

## 后备规划 · 桌面端

- [ ] 方案 B：项目大容器模式（项目 = 多对话 + 画布 + 专属资产 + 角色 / 世界观设定）。单个项目下挂多条对话、独立的项目资产与角色 / 世界观设定，适合桌面端的长时间深度创作；待方案 A 的双轨分轨（CESH-20）在网页端稳定后再评估启动。

## 商业化 Phase A · 单管理员、系统设置与 ZPAY 支付闭环（CESH-48）

规格见 `spec.md`「商业化 Phase A」；原始设计基线文档未入库。已合入本地 `dev`，并随 CESH-58/59 收口推送 `origin/main`（`5f56ba2`）。

- [x] A1 单管理员底座、会话与踢下线、幂等/CSRF、高危操作确认与操作日志
- [x] A2 版本化设置与 AES-256-GCM 密钥托管、邮箱三通道试发、ZPAY 全字段、停收与连通性测试
- [x] A3 个人积分包商品版本、个人钱包绑定、模型/规格锁价与缺价拒绝派发
- [x] A4 用户端收银台、唯一支付尝试、mapi 扫码 / submit 表单与本人订单恢复
- [x] A5 GET 异步通知验签、主动查单、到期与晚到款、唯一主收款与幂等履约发分
- [x] A6 积分总账、任务排查、手工调账、失败补偿与停止对话计费口径收口
- [x] A7 整单全额原路退款、来源批次闭包冻结、未知结果隔离与人工终态
- [x] A8 批量查单、CSV 导入对账、差异重跑与结算凭据、经营总览、最小紧急下架与单条作者通知
- [x] admin-web Phase A 管理页面与接口联调：经营总览 / 商品与权益 / 订单与退款 / 对账与差异 / 积分总账 / 系统设置与渠道配置 / 会话与操作日志
- [x] 合入本地 `dev` 并重启服务（CESH-57）；收银台 / 定价页真浏览器验收见 CESH-81
- [ ] 受控商户小额实收、真实回调/查单/退款与银行日账核对（T24）后开放公众收款
- [x] 发布到公开仓库

## 商业化 Phase B · 运营与风控治理（CESH-49）

规格见 `spec.md`「商业化 Phase B」；原始设计基线文档未入库。已合入本地 `dev`（CESH-57），并随 CESH-58/59 收口推送 `origin/main`（`5f56ba2`）；迁移 `202612270001_commercial_phase_b` 已在隔离库与本机开发库应用。

- [x] B1 十组系统设置补齐（G01–G10）、敏感字段托管、交叉校验、运行时快照与通道测试、旧字典写入收口
- [x] B2 全站公告（列表/编辑/预览/发布排期/下线、游客与登录受众、关闭策略、三个展示面与事件统计）
- [x] B3 分群站内通知（受众规则与快照、模板、分批投递、停发/撤回未读/重试失败、批次统计与守恒校验、活动偏好）
- [x] B4 门面版本发布与回滚（旧版不绕过审核）、下架即时隐藏、审核队列决定与申诉、单次作者通知
- [x] B5 周期会员（月/季/年商品、锚点发分、跨月末/闰年、停机补发去重、订阅纠错）与邀请预算并发防超支
- [x] B6 号池真实探活（连接/账号/真实输出分层、告警去重与隔离恢复、探测预算不扣用户）、定价历史与任务成本分析
- [x] admin-web 页面与用户端公告宿主/通知偏好接入
- [ ] 管理员真浏览器端到端验收（公告/站内信/门面审核/会员/号池探测）
- [x] 发布到公开仓库

## HadesDev99/muse2api 纯协议升级与双轨灰度（CESH-54）

规格与实测见 `spec.md`「HadesDev99/muse2api 纯协议升级与双轨灰度」。引擎改造在独立目录 `muse2api-hades-bench` 的 `feat/somnia-hades-upgrade`（`eebc5f6`）；管理端适配已合入本地 `dev`，引擎随后由 CESH-64 直接切换为纯协议版（未走双轨灰度）。

- [x] 隔离部署 env 模板与启动脚本（固定 Noise、独立 CDP 19211 / profile / worker 18619、关闭 MCP、MANAGED_DEPLOYMENT、私有参考图抓取）
- [x] 回移 CESH-45 S2-1 连续失败熔断器并补单测
- [x] Rust worker 生成 NDJSON 进度（40/60 生成中、80/85 取片）与任务 `stage` / `status_text` 透传
- [x] 对话收尾 `delta.message_done` 短静默判定与普通文本媒体等待收口
- [x] `admin-web` 按 `transport` 展示 Noise / CDP 标签、熔断列与扩展字段兼容
- [x] noise 传输 `/admin/accounts/{id}/test` 默认纯 HTTP 探测（保留 `?browser=true`）与 `VideoRequest.seconds` 别名
- [x] 替换 `03-somnia-studio/muse2api` 为纯协议版（由 CESH-64 直接完成，双轨灰度与回滚不再需要）

## 管理端动态设置、Muse 媒体直链与朋友上手手册（CESH-58）

规格见 `spec.md`「管理端动态设置、Muse 媒体直链与朋友上手手册」。未改 `muse2api/`；已合入本地 `dev` 并随 CESH-58/59 收口推送 `origin/main`（`5f56ba2`）。

- [x] 修复 `/auth/*` 误锁：移除未发布 mail 时拦截整个 `/auth/*` 的 `MAIL_NOT_PUBLISHED`，未发布配置组回退 `.env`、发布后优先覆盖；`effectiveMany` 两条查询读取全部配置组快照
- [x] 请求级设置中间件覆盖 `/account`、`/admin/muse-pool`、`/api/referral` 等全部业务路由（静态文档、健康检查与本地/Muse 媒体路由除外）
- [x] `auth` 开关注入：`passwordLoginEnabled` / `emailLoginEnabled` / `passwordResetEnabled` 控制登录、验证码与找回密码接口及能力位
- [x] `billing` 分能力启用与逐能力计费开关接入运行时（对话/图片/视频/图像理解/工作流），对话与任务按开关拒绝或免计费
- [x] 3 个独立 worker（async-image / workflow-runtime / inprocess）接入带 TTL 缓存的 DB 设置快照刷新
- [x] admin-web 设置页标注「发布即生效」，对象存储与第三方登录标注暂未启用/无需配置
- [x] 免对象存储时 Muse 生图/生视频结果改走同源流式代理 `/assets/muse/*`（Range、`?download=1` 附件、不暴露号池密钥），托管链路跳过上传并保留资产库记录
- [x] 用户端生成媒体卡片与预览提供一键下载，并提示「媒体链接限时有效，请尽快下载保存」
- [x] `.env.example` 开箱即用说明（零对象存储、零第三方登录）、`start.sh` 自动生成 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY`（chmod 600、不打印原文）、`docs/QUICKSTART.md` 与 README 置顶入口
- [x] 发布到公开仓库

## 用户端充值与会员入口、收银台升级与 ZPAY 开收清单（CESH-59）

规格见 `spec.md`「用户端充值与会员入口、收银台升级与 ZPAY 开收清单」。未改 `muse2api/`；已合入本地 `dev` 并推送 `origin/main`（`5f56ba2`）。

- [x] 顶栏积分余额旁与头像菜单新增「充值 / 会员」入口，直达账号中心「充值与订单」；支付到账后自动刷新余额
- [x] 账号中心 Tab 改为「充值与订单」，积分账单页与余额不足提示增加一键充值入口
- [x] 收银台按积分包 / 周期会员展示套餐与权益、支付宝/微信切换、mapi 二维码 + 倒计时 + 自动轮询、submit 表单兜底、核实支付、订单继续支付与退款、未开收款占位
- [x] 管理端「商品与权益」新增幂等示例套餐草稿生成（积分包 + 月度会员，不自动上架）
- [x] `docs/QUICKSTART.md` 补充 ZPAY 正式开通 5 步检查表
- [x] 发布到公开仓库

## 本地主线 muse2api 切换纯协议（CESH-64）

规格见 `spec.md`「本地主线 muse2api 切换纯协议引擎（CESH-64）」。提交本地 `dev` 与任务分支，随后由 CESH-68 推送 `origin/main`。

- [x] 本地 `dev` 对齐 `origin/main`（旧历史保留为 `dev-legacy-backup`）
- [x] 备份运行时 `.env` / `accounts.json` 并替换 `muse2api/` 为 Hades 纯协议版（含 `.venv` 与 Rust worker 构建）
- [x] 同步 `start.sh` / `docker-compose.yml` / `muse2api/Dockerfile` / README / QUICKSTART / `.env.example`
- [x] 自动配置纯协议 `.env`，迁移 2 个 Muse 账号并完成纯 HTTP 健康验证
- [x] 管理端 `mail` / `auth` 设置加密写入并发布（含 `/mail/test` 路由顺序修复）
- [x] 全套服务以用户级 `TMPDIR` 重启，Rust/Python 核心测试与端到端对话冒烟通过
- [x] 推送 `origin/main`（由 CESH-68 完成）

## 整合 PR #3 日志系统与纯协议适配并推送 origin/main（CESH-68）

规格见 `spec.md`「整合 PR #3 日志系统到纯协议主线并推送 origin/main（CESH-68）」。

- [x] 本地 `dev` 合入 CESH-67 纯协议 `muse2api/` 请求 ID 适配与 PR #3（保留纯协议结构）
- [x] 修复合并后测试文件类型错误，全量 Rust/Python/三端类型检查与构建通过
- [x] 全套本机服务以用户级 `TMPDIR` 重启，完成双 Key 隔离与 `X-Request-Id` 全链路冒烟
- [x] 敏感信息扫描通过，推送 `origin/main` 并同步本地 `main`
- [x] 核实 `origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless` 未被覆盖

## 删除更新日志入口、放开支付硬限制并完整展示定价页（CESH-72）

规格见 `spec.md`「删除更新日志入口、放开支付硬限制并完整展示定价页（CESH-72）」。

- [x] 删除用户端更新日志入口、`portal/changelog/` 目录及相关引用、样式与单测
- [x] 移除 `ZPAY_CONTROLLED_ACCEPTANCE` 硬阻塞，保留未配置商户号/密钥时的下单防误扣提示
- [x] 定价页在支付未开通时仍完整展示在售套餐卡片、支付方式并禁用购买按钮
- [x] 本机库补齐 3 档示例套餐并解除停收状态
- [x] 合入本地 `dev` 并完成实机截图验收
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 画布 AI 对话 provider 错误、代理兜底与全对话入口排查（CESH-73）

规格见 `spec.md`「画布 AI 对话 provider 错误、代理兜底与全对话入口排查（CESH-73）」。

- [x] `muse2api` 代理兜底（账号 → 环境变量 → 系统代理）、脱敏代理日志与 Rust worker 错误日志
- [x] 区分池内无启用账号与账号均在冷却/繁忙；`/v1/chat/completions` 首 token 前失败返回 HTTP 错误而非空 200 流
- [x] Hono Harness 工具请求启用 `X-Muse2api-Tool-Protocol`，修复 `delivery_verification_missing`
- [x] agents-bridge / hono-api / web 失败文案中文化与脱敏请求 ID；清理失败终态运行中占位残留
- [x] 修复个人团队 sentinel 误请求团队素材接口导致的 403
- [x] 合入本地 `dev` 并完成全部对话入口实机验收
- [ ] 处理 `e4cc5224e572` 上游解除关联账号（重新关联或停用）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 用户主动停止对话的退积分规则（CESH-75）

规格见 `spec.md`「用户主动停止对话的退积分规则（CESH-75）」。按负责人拍板方案 1 收口中断结算。

- [x] 后端：`hasAssistantOutputStarted` 识别首 token / 有效结果，流式与同步非流式路径按 `shouldSettleChatTurn` 结算，系统失败 / 超时 / 判定失败与系统恢复中断继续全额解冻
- [x] 前端：首页停止 / 删除运行中对话透传 `cancellationScope: "logical_task"`，与画布停止按钮口径一致
- [x] 单测：覆盖首 token 前/后停止、上游失败回退、重复中断与重复 settle / release 账务幂等
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 首页 AI 对话 Markdown 渲染与深色富文本排版（CESH-79）

规格见 `spec.md`「首页 AI 对话 Markdown 渲染与深色富文本排版（CESH-79）」。

- [x] 首页小 T 回复接入 `react-markdown` + `remark-gfm`（流式与完成态），用户消息保持纯文本、整条复制保留原文
- [x] 围栏代码块语言标签与一键复制、行内代码暗色胶囊、外链新窗口安全打开
- [x] `NeoHomePage.css` 深色曜石紫黑 × 暖金排版：GFM 表格横向滚动/表头/边框/hover，标题、引用、列表、任务列表、分割线、图片
- [x] 顺带巡检：公开分享页 `PublicConversationPanel` 与画布 `DataCardViews` 对齐 Markdown 表格与卡片排版
- [x] 合入本地 `dev` 并完成 `http://localhost:5175/home` Playwright 1440×900 截图验收
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 清理画布遗留的「发布作品到 TcTv」入口与 PublishModal 死代码（CESH-87）

规格见 `spec.md`「清理画布遗留的「发布作品到 TcTv」入口与 PublishModal 死代码（CESH-87）」。

- [x] 移除画布分享菜单、章节画布顶栏与作品广场的发布入口及状态
- [x] 删除 `PublishModal`、发布选源链路、专属样式、单测与仅被调用的 API 包装
- [x] 合入本地 `dev` 并验证 `:5175` 画布顶栏无发布入口、控制台无报错
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 章节画布流水线加载、双 500 与工作流卡死修复（CESH-88）

规格见 `spec.md`「章节画布流水线加载、双 500 与工作流卡死修复（CESH-88）」。

- [x] 定位端口耗尽主因：worker 继承共享 `WORKFLOW_RUNTIME_REMOTE_BASE_URL` 自代理递归；显式 `localExecutionDo` 固定本地 `ExecutionDO`
- [x] 补齐工作流代理本机检索工具白名单（`skill_candidates_page`、`retrieval_rank`、`knowledge_candidates_page`）
- [x] 交付校验支持 unresolved 阻塞契约的 response 交付自检，修复 `delivery_verification_missing` 误报
- [x] 前端状态同步退避轮询、连续失败去重提示；清理 AI 执行台 8798 过时文案与无效外链
- [x] 合入本地 `dev` 并完成 Playwright 1440×900 章节画布实机验收
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 画布右侧 AI 对话面板视觉与错误提示重构（CESH-89）

规格见 `spec.md`「画布右侧「AI 对话」面板曜石紫黑 × 暖金视觉与错误提示重构（CESH-89）」。

- [x] 曜石紫黑 × 暖金面板容器 / 顶栏 / 用户深紫胶囊 / 小 T 开放排版，对齐 `HomeMarkdown` 标题、表格、引用、行内代码与可复制代码块
- [x] 执行过程与工具调用重绘为紧凑折叠胶囊 / 时间线（呼吸灯、耗时、展开详情与统计）
- [x] 底部输入区圆角微发光聚焦态、模型与技能胶囊、暖金发送 / 停止强调，去除冗余提示小字
- [x] 合并同步失败报错为面板内单一柔和告警条（技术详情 / 脱敏请求 ID 复制、一键重试、手动关闭），保留 CESH-88 的退避降噪
- [x] 回合失败卡片：清晰中文原因、脱敏请求 ID 折叠 / 复制、醒目「重新生成」
- [x] 合入本地 `dev` 并完成 Playwright 1440×900 截图验收
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 章节画布一键成片受限工具策略失配与画布验收（CESH-78）

规格见 `spec.md`「章节画布一键成片受限工具策略失配与画布验收（CESH-78）」。

- [x] 章节画布一键成片按作用域选择 `book_chapter_get` / `project_chapter_get`，修复手动章节 `agents_execution_tool_policy_unknown_tool`
- [x] `project_chapter_get` 支持请求信封 `chapterId` 回退；实时目录兼容 Muse 对象 `resolutionOptions` 并投影 `imageSize`
- [x] 工作流运行时 worker 固定本地 `ExecutionDO`；受限策略白名单补齐 workflow 代理本机检索工具
- [x] 合入本地 `dev` 并完成 Playwright 章节画布一键成片与自由对话实测
- [ ] 整章 onlyVideoNodes 本地 `muse-spark` 超长上下文 / `muse-image` 轮询超时环境问题
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 专属定价页 /pricing 与首页右上角会员入口（CESH-81）

规格见 `spec.md`「Somnia Studio 专属定价页 /pricing 与首页右上角会员入口（CESH-81）」。

- [x] 新增 `PricingEntry` 三态主入口放在首页签到与头像之间，登录意图续接、菜单互斥导航收敛与对话顶栏避让
- [x] 接入独立懒加载 `/pricing` 路由、来源记录/返回、画布保存保护与 `/billing/return` 回跳保留
- [x] 落地曜石紫黑 × 暖金 `PricingPage` / `ProductCard` / `CheckoutDialog` / `useCheckout`：CESH-80 3D 图标、分类切换、单价锚点、骨架与订单分离加载、响应式与触区
- [x] 收银台双态：未开启零写入禁用提示；已开启幂等建单、二维码/跳转链接、2s→2.5s→5s 核实、PAID/FULFILLED 区分回执、当前会员查看权益
- [x] 账户中心收敛为「我的订单」并移除选购网格；账单充值、订单空态与「去充值」统一跳转 `/pricing`
- [x] 本机下架测试商品 `5000`（SKU/ID 核对），在售仅剩 pack_basic / pack_pro / member_monthly
- [x] 合入本地 `dev` 并完成 Playwright 桌面/移动端实机验收
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## Multica 本地托管环境配置与用户端持久预览（CESH-90）

规格见 `spec.md`「Multica 本地托管环境配置与用户端持久预览（CESH-90）」。

- [x] 新增仓库根目录 `.multica/environments.toml`（`app` 用户端全栈 / `admin` 商业化管理端，TTL 24h）
- [x] 新增 `scripts/multica-env.sh`：按 `MULTICA_PORT` 派生端口，同进程组前台保活，不调用 `spawn_detached` / `setsid` / `nohup`
- [x] `workflow-runtime-worker` 保持本地 `localExecutionDo`，复用本机 PostgreSQL / Redis / muse2api，不停止共享服务
- [x] worktree 缺少 `node_modules` / `.env` / `dist` 时回退主检出依赖，缺失时按需安装构建，日志不打印密钥
- [x] `admin-web` Vite 代理支持 `VITE_API_PROXY_TARGET` 环境变量覆盖
- [x] 补齐 `stack` 全套托管环境（用户端 / API / Bridge / 3 个 workers / 管理端 / 托管 muse2api + Rust Noise worker）与独立 `muse` 环境
- [x] 管理端 `/api` 代理自动指向同组 API 端口，API 号池地址自动指向同组托管号池；托管号池使用独立数据目录与只读账号快照
- [x] 补充 PG/Redis 连通性自检、hono 本地密钥默认值补齐、admin-web `.env` 兜底与 muse2api 前置检查
- [x] `multica env start stack` 全栈实测就绪并保持在线
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 全站文档、根目录配置、muse2api 死文件与本机历史垃圾 P0 清理（CESH-93）

- [x] A1/A2：删除 `tapcanvas/docs/tapcanvas-high-level-architecture.html`、`.visual-check.json` 与 `tapcanvas/scripts/guards/` 两个守卫脚本
- [x] A7：删除 `muse2api/.github/`、`muse2api/tools/verify_engine_selectors.py`、`muse2api/deploy/muse2api.service` 与 `nginx.example.conf`
- [x] A8：`docs/v1-acceptance-report.md` 移入 `docs/history/`；清理 `docs/docker-deploy.md` 悬空引用与过时品牌/CDP 措辞；移除 `docker-compose.yml` 的 `codex-remote-builder` 服务与 `victoria_logs_data` 卷；清理 `.gitignore` 失效规则与 `.env.example` 零引用变量；`spec.md` 更新纯协议描述、旧 CDP 章节归档至 `docs/history/muse2api-cdp-spec.md` 并清理悬空文档链接与已移除开关
- [x] A9：主仓未跟踪历史垃圾（CDP 日志/备份与旧 `.env` 备份）已按要求删除，未触碰在用 `.env`、账号、数据库与运行态目录
- [x] 合入本地 `dev`
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 恢复 Docker 统一栈、重写 tapcanvas/AGENTS.md 与清理上游过时文档/备份分支（CESH-94）

- [x] B2：按现行架构恢复 `hono-api/Dockerfile`、`Dockerfile.agents-bridge`、`docker/agents-bridge-lb.haproxy.cfg`、`scripts/prepare-container-start.mjs`、`web/Dockerfile` + `nginx.conf`、两份 `.dockerignore`
- [x] B2：compose 移除 `media-worker` 服务与依赖（`MEDIA_WORKER_GRPC_ADDR` 显式置空）、移除 CDP 残留 env、`postgres` 镜像 `pg16→pg15`、删除 `muse2api/docker-compose.yml`（服务 13 → 11）
- [x] B2：`.env.example` 补 `SETTINGS_ENCRYPTION_KEY`；`docker-deploy.sh init` 自动生成；`docs/docker-deploy.md` 整篇重写；`README.md` / `spec.md` 定案 7 同步为双路线并存
- [x] B2：`docker compose config --quiet` 通过；5 个 Dockerfile 的 context / `COPY` 源与 80 个构建路径 100% 存在
- [x] B1：重写 `tapcanvas/AGENTS.md`（433 → 67 行，零上游残留）
- [x] B1：删除 6 份上游文档（90 KB）；`security-and-cleanup-report.md` / `spec-home.md` / `spec-admin-web.md` 归档至 `docs/history/` 并修正引用；`tapcanvas/.tapcanvas/` 解除跟踪并加入 `.gitignore`
- [x] B11：删除主仓 `data/backups/`（20 MB），保留 `data/pgdata`、`data/redis`、`data/dsh-home`、`.pnpm-store/` 与 `rust-worker/target/`
- [x] B12：三层判据干跑后删除 6 个零歧义已合入且未被 worktree 占用的 `agent/*` 分支（67 → 61）；保护分支、Tag 与 13 个 worktree 全部未动
- [ ] 实际 `docker compose build` / `up` 验证（本机 Docker daemon 未运行，待有 Docker 环境时执行）
- [ ] 7 个 cherry 全等但 `merge-tree` 冲突的分支与 35 个独立根历史旧分支，待负责人拍板后清理
- [x] 合入本地 `dev`（`2213a03`，备份标签 `backup/pre-cesh94-merge-b798ae4`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## muse2api 在线升级止血与上游遗留清理（CESH-95）

- [x] B9：删除 `/admin/update/check|upgrade`、`/admin/repo/*` 路由与 GitHub 拉取覆盖逻辑，后台保活不再外连 GitHub；`/admin/status` 改为只读 `version` 字段
- [x] B9：删除 web 端 `UpdateDialog`、Tauri 桌面壳 `desktop/`、`tools/release.py`、`build_updater_manifest.py` 与升级 / 隧道 / CLI 文案键
- [x] B10：删除 `tunnel.py`、`cli_setup.py` 及 `/admin/tunnel*`、`/admin/cli-tools*` 路由、隧道访问守卫与 cloudflared 配置字段
- [x] 合入本地 `dev`（`f01612c`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 实测并适配 seedance-* 16 个技能包为 Somnia Studio 可用（CESH-96）

- [x] 用 dsh `FileSystemSkillProvider` 真实发现与加载（非 mock）逐包体检 16 个 `seedance-*` 技能包并修复：`seedance-2-video-gen` 改为可调用并对齐 `muse-video-2.0` 参数，`seedance-20` 补「Somnia Studio 执行面与资源寻址」段
- [x] 清理各包内 doubao 硬编码模型键、悬空引用与多语言上游文档
- [x] 合入本地 `dev`（`0b2f1bd`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 号池 muse2api 文档与模板中文化、修正品牌链接与清理上游死测试（CESH-101）

- [x] C4：`muse2api/README.md` 重写为 Somnia Studio 纯协议号池中文说明（保留 MIT 声明与上游署名）；`.env.example` 改为中文注释并去除 CDP 段
- [x] C4：删除上游元数据与旧 CESH-53 双轨灰度脚本 `deploy/somnia/`；`pyproject.toml` 链接指向 somnia-studio；web 品牌回退链接改为 Somnia 仓库
- [x] C4：删除根垫片 `app.py` 与 4 个上游死测试，修复 pytest 收集阶段崩溃，修剪指向已删文件的死断言
- [x] 合入本地 `dev`（`9415a2f`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 核心文档瘦身纠偏、补全商业化契约、start.sh 大日志轮转与 .env 权限加固（CESH-102）

规格见 `spec.md`「核心文档瘦身纠偏、补全商业化契约、start.sh 大日志轮转与 .env 权限加固（CESH-102）」。

- [x] C1：`spec.md` 14 段过程性验收日志归档至 `docs/history/acceptance-logs.md`，顶部功能清单重写为纯现状清单（138.9 KB → 约 115 KB）
- [x] C1：`roadmap.md` 对照 `dev` / `origin/main` 事实纠偏，精简各段重复的单测 / 构建 / 重启套话，补 CESH-95 / 96 / 101 条目
- [x] C1：`docs/admin-api-contract.md` 补录商业化 Phase A/B 108 条路由与 3 条零散遗漏
- [x] C1：`README.md` 回退命令改指 `dev-legacy-backup`、补全 `docs/` 索引、声明 `tapcanvas/` 为开源 fork（MIT）
- [x] C1：`tapcanvas/README.md`、`PROJECT_INDEX.zh-CN.md`、`PublicAPI.zh-CN.md`、`spec-scheme-a-workspace-ia.md`、`hono-api/README.md`、`hono-api/.gitignore` 与 `app.ts` 过时内容纠偏
- [x] C5：`start.sh` `spawn_detached` 启动前日志超过 20 MB 自动轮转为 `.log.prev`
- [x] C5：主仓 `tapcanvas/apps/web/.env`、`admin-web/.env` 权限 644 → 600，`scripts/multica-env.sh` 生成 `.env` 时同步 `chmod 600`
- [x] 合入本地 `dev`
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 清理 media-worker、hono-api 一次性脚本/孤儿子包与 admin-web 3 个 Phase A 孤儿页（CESH-98）

规格见 `spec.md`「清理 media-worker、hono-api 一次性脚本/孤儿子包与 admin-web 3 个 Phase A 孤儿页（CESH-98）」。依据 CESH-85 / CESH-86 审计 P1 条目与负责人拍板，与 CESH-92 并行执行。

- [x] B3：删除 `apps/media-worker/`（Go 19 文件 5,134 行）、`hono-api` gRPC client + 测试（640 行）、`@grpc/grpc-js` / `@grpc/proto-loader` 依赖与 lockfile（−95 行）
- [x] B3：15 个调用点收敛——有本地 ffmpeg 回退的保留纯本地路径；纯探测路径替换为 `null`（与 compose 置空 `MEDIA_WORKER_GRPC_ADDR` 后的生产行为等价）；`node-executors` 两处从未进入的 readiness 门控死块删除；`ProbeMediaResult` 迁入 `execution.media-probe.ts`；视频理解预处理无本地替代，收敛为显式失败保留 `video_analysis_proxy_failed`
- [x] B4：删除 `hono-api/scripts/` 20 个一次性 / 失效脚本（3,462 行）及 4 条 `package.json` scripts；`y-websocket` 仍被集成测试引用，保留
- [x] B4：删除 `packages/schemas/script-structure-protocol/`（201 行，0 导入）及 4 处别名（审计列 3 处，另发现 `web/tsconfig.json` 1 处）
- [x] B8：删除 `DashboardView` / `CommerceTeamsView` / `ContentOpsView` 及独占 API 模块（5 文件 1,490 行）；`commerce.ts` 精简至 `ProductDto` + `listProducts`（删 21 个死导出）；删 3 条死重定向，`/dashboard→/overview` 留给 CESH-99
- [x] 验证：`hono-api` tsc 0 新增 / build 放行 / 21 测试文件 331 用例通过；`admin-web` vue-tsc + vite build 0 错误；`web` tsc 0 错误
- [x] 文档同步：`tapcanvas/AGENTS.md`、`hono-api/README.md`
- [x] 合入本地 `dev`
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

### 瘦身治理补记（CESH-91 / 92 / 97 / 99 / 100）

以下各单执行时按「仅改动单一目录、严禁触碰根目录文档」的红线交付，收口项当时未写入本文件，随 CESH-111 补记；详见 `CHANGELOG.md`「全项目 P0 + P1 + P2 瘦身治理」。

## 清理用户端 web 全部 P0 死代码、死样式与废弃脚本（CESH-91）

- [x] A4：Agent 诊断面板整簇死代码 30 文件 / 9,713 行，唯一被引用的 `AgentTraceContextSelection` 迁入 `AgentProjectContextContent`，保留在用的 `runtimeKnowledgeEvidence`
- [x] A5：`server.ts` 六组死符号 776 行与孤立测试、`promptLibrary` / `homeGenerationStore` / `homeConversation` / `i18n` 零引用导出、`styles.css` 死样式 4,531 行
- [x] A2：废弃脚本 `scripts/upload-to-r2.mjs` 与悬空入口 `_harness/index.html`
- [x] 合入本地 `dev`（`ce90a9f`，合并提交 `e0c4fc3`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 清理 hono-api 与 admin-web 全部 P0 死代码与废弃产物（CESH-92）

- [x] A3：`hono-api/results/` 7 个生成产物 JSON（2,543 行 / 138 KB）、孤儿脚本 `export-system-one-click-workflow.ts`、运行时不可达的 `video-orchestrator.source-units.ts`（在用测试的夹具构造器迁入 `test-fixtures/source-coverage-selection.ts`）
- [x] A6：admin-web 孤儿页 `SystemOpsView.vue` 与 10 处零引用死导出 / 重复接口
- [x] 合入本地 `dev`（`ebeb997`，合并提交 `7bbe81f`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 清理用户端 web 上游外链、promo 无效请求、/work 死路由与性能面板懒加载（CESH-97）

- [x] B6：移除 `oiioiiSkillCatalog` 38 条 `file.beqlee.icu` 演示视频外链与案例播放器；清理 8 个文件 38 处 `hostedAssetUrl` 上游对象存储硬编码，情绪预览、故事板向导、空画布卡片、素材面板、导演宠物、灯光预设、相机滚筒均改为站内降级
- [x] B7：删除 `src/promo/` 整目录与 `App.tsx` 挂点（消除每次进画布的无效请求，`AccountRewardsView` 不受影响）
- [x] B7：删除 `/work/*` 死路由、Tapshow 面板 / 详情 / 作者页与 `server.ts` 仅供其服务的 16 个死符号
- [x] B7：`CanvasPerformanceHarness` 改为 DEV 门控 `React.lazy`，首包 JS −66.9 KB、CSS −23.2 KB
- [x] B7：核实无创建入口后删除 `IONode` 与 7 处防御判断；删除 4 个上游一次性脚本、`_harness` 残留与脱节的 `apps/web/pnpm-lock.yaml`
- [x] 合入本地 `dev`（`504ef42`，合并提交 `f0037ba`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 管理端 admin-web 文档重写、代理配置对齐与 2 处小缺陷修复（CESH-99）

- [x] 重写 `admin-web/README.md`：按 Phase B 5 组 18 入口导航与 `/admin/*` 接口口径，补目录结构与 Docker / `.multica/environments.toml` 启动说明
- [x] `vite.config.ts` 补齐 `/assets/local` 与 `/assets/muse` 开发代理（保持 `VITE_API_PROXY_TARGET` 兼容）；`nginx.conf` 补齐 `/assets/muse` 反代与基础安全头
- [x] `tsconfig.json` 清理 3 处无效项；`package.json` 补齐 `packageManager` 与 `dev --strictPort`；修正 `.env.example` 注释
- [x] 默认跳转改 `/overview`、兜底标题改「经营总览」；删除重复的 `MuseApiKeyRotateResult` 等零引用声明；`commercial.ts` 的 `listModerationCases` 重命名为 `listContentModerationCases`
- [x] 修复经营总览对账入口整页刷新，以及 `QueueMonitorView` / `ModelsPricingView` / `MusePoolView` 的 `ElMessageBox.confirm` 取消时报未处理拒绝
- [x] 合入本地 `dev`（`5ed9821`，随 `487e3cf` 进入主线）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 用户端 web 死样式瘦身、移除未用依赖 mp4-muxer 与压缩过大封面图（CESH-100）

- [x] 清理 15 个样式表 966 条零引用死规则与 8 条孤儿注释（约 5,000 行），动态状态类、`dark.css`、`WorkflowNodeSkeleton.css`、`billing/` 均未动
- [x] 移除唯一未用依赖 `mp4-muxer` 与冗余的 `mammoth` 类型声明；smoke 脚本默认 `WEB_BASE` 5173 → 5175；清理 `.gitignore` 不存在的 `public/connect.tgz`
- [x] 11 张技能封面图最长边压到 900px、WebP 质量 82，4.23 MB → 1.0 MB，文件名与引用不变
- [x] 合入本地 `dev`（`487e3cf`）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 管理端浏览器扩展一键导出/导入 Muse Cookie（CESH-110）

规格见 `spec.md`「管理端浏览器扩展一键导出/导入 Muse Cookie（CESH-110）」。

- [x] A：Chrome MV3 扩展源码落到 `hono-api/assets/muse-cookie-extension/`（manifest / popup.html / popup.js / 安装说明.txt），「一键复制 Cookie」+「一键导入到 Somnia 管理端」，零第三方上报、无上游链接残留；`Dockerfile` 补 `COPY assets`。
- [x] B：`GET /admin/muse-pool/extension.zip`（Node 内置 zlib 实时打包）、`POST /extension/token`（15 分钟 HMAC 短时令牌 + `somnia-ext:` 连接码）、`POST /extension/import`（专用 CORS、Bearer 验签、查库确认管理员、转发 `/admin/accounts`，`MUSE2API_ADMIN_KEY` 不出 hono-api）；独立 `museExtensionImportRouter` 先于 `/admin` 通配鉴权挂载，`app.ts` 对该路径跳过全局 Origin 守卫与 CORS。
- [x] C：`admin-web` 新增 `createMuseExtensionToken` / `getMuseExtensionDownloadUrl` / `downloadMuseExtensionZip`，`MusePoolView` 工具栏「扩展导入」弹窗（下载 ZIP + 3 行指引 / 生成连接码 + 复制 + 倒计时）。
- [x] 文档：`docs/admin-api-contract.md` 补录 3 条接口与 4 个错误码；`spec.md` / `roadmap.md` 同步。
- [x] 单测与构建：`hono-api` 扩展相关单测 57 项通过（ZIP 结构 + CRC、令牌签发/过期/篡改/非管理员拒绝、CORS 预检与 POST 转发、日志脱敏、扩展纯逻辑）；`pnpm --filter @tapcanvas/api build` 门禁放行（存量类型错误 131 不变）；`admin-web` `vue-tsc --noEmit` 0 错误 + `vite build` 通过；成品 ZIP 经 `unzip -t` / `ditto` / Python `zipfile` 三重校验并作为 Issue 附件交付。
- [x] 合入本地 `dev`（`39bddd0`，先以 `214d47e` 拉齐 dev 的 CESH-97/98/99）
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 章节画布素材重试与五步验收（CESH-103）

- [x] 对账原图与新版本终态，支持同卡独立重生成、回执失配后的安全降级和中文提示。
- [x] 修复预排视频缺少模型能力记录、旧参考图干扰和并行实例的章节锁等待。
- [x] 在指定章节检查正文、6 张已有参考图、15 秒 Clip 1 的 8 个镜头，并实测上游失效时的失败收敛与再试。
- [x] 复用已恢复的共享号池，哥布林卡新版本成功，Clip 1 引用新图并经 `/assets/muse/*` 播放。
- [x] 修复预排任务重复轮询、跨端口合成取流和本地上传。通过最终成片页合成并保存，重开章节后完整播放，五步实机截图见 CESH-103。
- [x] 收尾核验：`web` 受影响单测 17 个文件 172 项、`hono-api` 19 个文件 362 项通过；`web` `tsc --noEmit` 0 错误（修正 1 处新增测试文件的类型错误）、`vite build --mode production` 与 `hono-api` `pnpm build` 通过（存量类型诊断 131 条不变）。
- [x] 实机复核：五步均已产出，哥布林卡卡片与预览均为新版本；Clip 1 经 `/assets/muse/*` 播放，最终成片经 `/assets/local/*` 播放，刷新重开后再次播放；合入本地 `dev`。
- [x] 发布到公开仓库（随 CESH-111 推送 `origin/main`）

## 文档与 CHANGELOG 收口、合入并推送 origin/main（CESH-111）

负责人确认 GitHub 无开放 PR 后授权的大版本收口发布；画布默认画风保持现状。托管全栈重启与健康检查的实测记录见 CESH-111 评论，不在此重复。

- [x] 新增根目录 `CHANGELOG.md`：按号池、章节画布、对话计费、瘦身治理、部署归类 `origin/main`（`ebfa01a`）至今的 111 个提交，并补录此前已发布的商业化 Phase A / B 与纯协议主线批次。
- [x] 补记 CESH-91 / 92 / 97 / 99 / 100 因目录红线未写入的收口项；勾选 CESH-72 起各单的「发布到公开仓库」。
- [x] 核对并同步 `spec.md` / `README.md`：浏览器扩展导入、章节画布五步闭环、瘦身治理结论、CHANGELOG 入口与公开仓库推送约定。
- [x] 推前核查：开放 PR 为 0；`origin/main..dev` 全量 diff 无 `.env` / 密钥 / Cookie / 数据库 / 截图 / 构建产物；主仓 `git status --short` 干净；`origin/backup/muse2api-cdp` 与 `v1.0-cdp-headless` 未触碰。
- [x] 本地打保护标签 `backup/pre-main-release-ebfa01a`（不推送）；`dev` 以 `--no-ff` 合并到 `main`，仅执行 `git push origin main`；回切 `dev` 并与 `main` 拉齐。

---

## 角色与世界工作台与 worldinfo 注入预览（CESH-129）

规格见 `spec.md`「角色与世界工作台与 worldinfo 注入预览（CESH-129）」。

- [x] 后端 `/world-info` 路由：workspace（条目 + 风格库上下文 + Look Bible 摘要 + 注入开关）、条目新建/保存/删除、同源注入预览；`resolveWorldInfo` 输出 `hits` 与 `isWorldInfoInjectEnabled`。
- [x] 前端 `/world` 门户页「角色与世界」：项目选择、类型筛选与搜索、条目编辑（参考图绑定、触发词、正负向提示词、常驻注入、尾部重述、优先级）、实时注入预览、删除二次确认、新建条目、从 AI 角色库导入、风格库与 Look Bible 只读上下文；侧栏与导航入口。
- [x] 受影响前后端单测、`web` `tsc --noEmit`、`vite build` 与 `hono-api` `pnpm build` 通过；中性科技灰视觉与 640px 响应式。
- [x] 合入本地 `dev` 并附 Playwright 实机截图，未 `git push`。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 视频节点首尾帧输入端口与参考帧链路打通（CESH-125）

规格见 `spec.md`「视频节点首尾帧输入端口与参考帧链路打通（CESH-125）」。

- [x] 视频节点新增 `in-first-frame` / `in-last-frame` 图像输入端口、端口级连接校验与已连参考图缩略图。
- [x] 首尾帧连线写入节点引用并随复制粘贴重映射；移除连线或删除节点时清理残留引用。
- [x] Runner 优先按端口连线解析 `firstFrameUrl` / `lastFrameUrl`，经 Sora 预处理或任务 extras 透传；不支持首尾帧的模型展示中文提示。
- [x] 受影响单测 9 文件 46 项通过；`web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；合入本地 `dev` 并附 Playwright 实机截图，未 `git push`。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 音色库浏览试听/克隆选择、创作记忆页面化与 3D 导演台 web-native 深化（CESH-131）

规格见 `spec.md`「音色库浏览试听/克隆选择、创作记忆页面化与 3D 导演台 web-native 深化（CESH-131）」。打包收口 P2 三项增强（CESH-114 T33 / T34 / T35），属 CESH-115 Stage 4。其中 P2-D 音色库已随 CESH-161 整体下线，下条仅作历史记录。

- [x] P2-D 音色库：`voiceCatalogModel`（性别 / 风格推导、场景去重、交集筛选、画布请求模板）+ `VoiceCatalogBrowser`（筛选芯片 / 搜索 / 共享试听 / 选用回填 / 去画布配音）+ `CustomVoiceClonePicker`（选文件 / 时长校验 / 预览 / 上传）；`attachVoiceCloneReference` 把参考音频落成音频节点并连到 `in-audio` 走声音复刻；`DoubaoVoicePicker` 增「浏览音色库」「克隆我的声音」；门户 `/voices` 页面与侧栏「创作工具」分组。
- [x] P2-E 创作记忆：后端 `PATCH` / `DELETE /memory/entries/:id`（归属校验、空 body 400、级联清理）；门户 `/memory` 浏览 / 搜索 / 范围与类型筛选 / 编辑 / 归档恢复 / 删除 / 一键引用到新对话或画布；`CreativeMemoryLens` 增「管理全部」与单条复制。
- [x] P2-F 导演台：镜像上游 14 运镜 + 6 光影预设（单测对着源码防漂移）；宿主 `runTool` / `applyCameraPreset` / `applyLightingPreset`（read revision → `director_apply`）；顶部「运镜」「灯光」快捷菜单；上传进度经 `onProgress` 透传 + `kind:'notice'` 推给 iframe，桥接脚本右下角状态条，`describeExportError` 翻译底层报错；`VENDORING.md` 补差异。
- [x] 单测：`web` 新增 35 项 + 既有路由 / 侧栏 / 记忆镜头测试通过；`hono-api` memory 模块 61 项通过。
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；Playwright 1440×900 门户截图 11 张（登录态与样例记忆为 route 注入，不写库）。
- [ ] 画布内音频节点音色弹层与导演台顶部菜单实机截图：导演台顶部「运镜 / 灯光」菜单已由 CESH-132 实拍；音频节点音色弹层因本机号池无豆包音频模型目录未出现。
- [x] 和平合入本地 `dev`（未 `git push`），提交 `in_review`。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 技能页焕新与资产库一键存为角色 / 风格（CESH-123）

规格见 `spec.md`「技能页焕新与资产库一键存为角色 / 风格（CESH-123）」。整合 CESH-112 P0-3/P1-3/P1-4 与 CESH-114 T11/T25/T27，属 CESH-115 Stage 2。

- [x] 技能封面兜底：`skillCoverFallback` 按 key / 分类映射中性科技灰主题封面与本地案例封面，`SkillLogo` 在无图或加载失败时回退到兜底封面与渐变首字；卡片高度与文字排版对齐。
- [x] 内置方法论 SOP 技能包：8 个 agents-cli 方法论技能补齐中文简介、适用场景、封面与案例并置顶展示，新增「内置 SOP」分类与同 key 去重。
- [x] 案例播放器：`SkillCasePlayer` 展示案例图 / 本地视频、工艺说明与缩略图切换，支持「带入新对话」与「收藏」，接入技能详情弹窗。
- [x] 资产库「存为角色」「存为风格」：图片卡片与预览层调用既有角色库 `/assets/character-library` 与风格库 `/materials/assets`，视频不显示；失败 toast 提示。
- [x] 已锁定资产摘要：Look Bible chip 与章节创意设置浮层展示锁定风格与已锁定角色卡，角色卡采用 `materialAssetPresentation` 中文标签。
- [x] 受影响单测 14 文件 51 项通过；`web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；Playwright 实机截图并实测保存写入与清理。
- [x] 和平合入本地 `dev`（未 `git push`），提交 `in_review`。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 项目级积分明细、消费分类汇总与门户 640px 移动端适配（CESH-127）

规格见 `spec.md`「项目级积分明细、消费分类汇总与门户 640px 移动端适配（CESH-127）」。打包收口 CESH-114 T28 与 T29 移动端，属 CESH-115 Stage 3。

- [x] 后端新增 `GET /account/projects/:projectId/credits`（按项目归属团队只读聚合 `team_credit_ledger`，经 `public_chat_turn_runs` / `task_results` / `task_statuses` 的 `generationContext` 关联 `projectId`，返回冻结 / 实扣 / 解冻汇总、结算状态与失败任务重试锚点）与 `GET /account/credits/summary`（按对话 / 生图 / 生视频 / 合成 / 其他五类汇总 deduct）。
- [x] 前端 `ProjectCreditsDetailModal` 接入画布顶栏积分区、项目配置菜单与画布卡片菜单；`AccountCreditsView` 增加五类消费汇总条。
- [x] 门户与画布 / 流水线 640px 移动端：侧栏抽屉、顶栏动作折叠、卡片单列、40px 触控区、`safe-area-inset-*`；画布 / 流水线可浏览、查看进度、停止 / 重试且无横向溢出。
- [x] `hono-api` account 模块 36 项单测通过（含新增 16 项）；`web` 受影响单测 13 项通过；`web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；`hono-api` `pnpm build` 通过。
- [x] Playwright 实测（`localhost:5175` 真实后端）：1440×900 积分弹窗、390×844 积分弹窗 / 门户七页 / 画布 / 流水线 / 抽屉，页面 `scrollWidth === innerWidth`；项目积分弹窗显示 6 个失败任务重试入口与失败提示。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status --short` 干净；附截图。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 游客轻量官网首屏（LandingPage，中性科技灰电影级落地页）（CESH-128）

规格见 `spec.md`「游客轻量官网首屏（LandingPage，中性科技灰电影级落地页）（CESH-128）」。补齐未登录游客第一眼转化门户（CESH-114 T30 & CESH-112 P2-1），属 CESH-115 Stage 4（S4-1 · P2-A）。

- [x] P2-A 官网页面：新增 `portal/LandingPage.tsx` + `LandingPage.css`——吸顶极简导航（核心能力 / 精选成片 / 计费方式 + 登录 / 免费开始）、电影感 Hero（64px 无衬线主张 + 亮白胶囊「立即在线创作」+ 交互式四能力演示窗，悬停暂停、点击切换）、核心能力区、精选成片放映室（主卡 + 关键帧条，点击页内试看）、核心优势与透明计费（复用 `/site/plans` 积分示例与起步价，直达 `/pricing`）、收尾 CTA 与页脚；登录 / 注册复用 `PortalLoginRuntime` 浮层；全部使用 Somnia Studio 品牌与本地 / 自有素材。
- [x] P2-A 路由：`RouteEntrypoint` 未登录访问 `/` 渲染官网，已登录访问 `/` 渲染门户首页并把地址栏落到 `/home`；`/home`、`/login` 等既有门户路径行为不变。
- [x] P2-A 数据：`portal/landingPageModel.ts` 精选成片三级来源（门面官方精选 `GET /site/showcase?slot=home-showcase` → 已发布公开作品 `GET /assets/published?surface=homepage` → 本地演示片 `brand/auth-stage/tide-loop.mp4` 五帧），无封面时用视频首帧兜底；计费起步价取最低价积分包与会员。
- [x] 单测：新增 21 项（模型 8 / 页面交互 8 / 路由分流 5）+ 既有 `RouteEntrypoint` / `PortalRouter.*` 14 项通过。
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过（官网拆为独立 chunk）；Playwright 1440×900 实机截图 10 张：游客首屏 / 完整长图 / 演示切换 / 精选成片 / 试看浮层 / 透明计费 / 收尾页脚 / 注册浮层 / 登录态 `/` 直达 `/home` / 390×844 移动端首屏（登录态为 route 注入，不写库）。
- [x] 和平合入本地 `dev`（未 `git push`）；发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 视觉定妆板与视觉方向工作室（CESH-130）

规格见 `spec.md`「视觉定妆板与视觉方向工作室（CESH-130）」。落地 CESH-114 T32（P2-C），属 CESH-115 Stage 4。

- [x] 定妆板：项目角色资产按 `identity_anchor` / `state_variant` / `pose` / `ensemble` / `voice` 聚合成角色定妆板，默认 / 变装 / 神态·姿态 / 群像 / 声音锚分组切换，身份锚主图旁读出四视图定妆合同（镜像后端 `identity_board_four_view`）、身份锚点、禁止漂移与审批状态；一键应用到画布。
- [x] 视觉方向对比：候选 = 画布已有出图 / 项目风格素材 / 风格预设 / 已生成对比图（同图去重），最多 4 个方案并排（方向参考 + 定妆预览）；「生成对比图」复用既有 `imageEdit` 节点合同（与角色裂变同构）发起受控对比生成，不新增生成协议。
- [x] 一键锁定（不触碰系统默认画风与提示词）：项目风格（`setLockedStyle`）/ 本章风格（`updateChapter.styleProfileOverride`）/ 项目视觉圣经（原文节点 + 受限工具策略交小T 编译新版本）。
- [x] 单测：`web` 新增 15 项 + 既有 `FloatingNav` / `CanvasCharacterLibraryPanel` 通过；`tsc --noEmit` 0 错误、`vite build --mode production` 通过；Playwright 1440×900 实机截图 10 张（登录态与样例数据为 route 注入，不写库）。
- [ ] 真实模型下的受控对比生成出图与视觉圣经编译实跑（CESH-132 已在真实项目数据上实机验证视觉方向工作室界面；受控对比生成出图与视觉圣经编译未实跑）。
- [x] 和平合入本地 `dev`（未 `git push`），提交 `in_review`。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 五步流水线看板化、分镜 Clip 缩略图、锁定/引用徽标与空画布起步体验（CESH-122）

规格见 `spec.md`「五步流水线看板化、分镜 Clip 缩略图、锁定/引用徽标与空画布起步体验（CESH-122）」。整合 CESH-112 P0-4 / P1-1 / P1-3 与 CESH-114 T15–T17，属 CESH-115 Stage 2。

- [x] T15 看板化：内容区顶部横向 5 阶段进度条（阶段名 + 状态点 + 已产出 / 待生成 / 生成中 / 异常计数，连线随阶段完成填实，与左轨同源切步）；`grid` 260 / `reading` 1040 铺满；`CanvasViewSwitcher` 改「画布｜流水线」文字分段控件；章节画布顶栏全部带文字标签并分四组。
- [x] T16 卡片元数据：`WorkbenchItem` 增 `productionLayer / locked / library / frameInputIds`；`assetBadges` 按 `upstreamIds` 与 `sceneRefs` 统计镜头引用，角色 / 场景 / 道具卡显示「已锁定」「被 N 镜头引用」「来自角色库 / 资产库」。
- [x] T16 分镜缩略图：`ShotDesign` 增 `keyframes`（首尾帧端口 + 绑定分镜图）与 `references`；`ShotDesignCard` 显示「镜头 N · 时长 · N 张关键帧」与 16:9 关键帧条，无图提供「生成关键帧」（新建 `keyframe` 图片节点，接入同一组参考卡并连到 `in-first-frame` 后生成）。
- [x] T17 空态主动作：五步各有唯一主动作（导入小说 / 生成角色卡 / 生成分镜 / 生成视频 / 合成），缺输入时改为指路并切步；意图类动作复用 `IntentConfigModal` + `dispatchIntent`。
- [x] T17 空画布与引导：起步卡接入 `theme-assets` 封面；Dock 常用 4 项文字标签 + 「更多」收纳其余（含 CESH-130 的「视觉方向」工作室入口）；`FeatureTour` 改 SVG spotlight 全层点击穿透、卡片避让 Dock、Esc 关闭；首进 `fitView` 退档 0.32→0.72 并等 fitView 落位再退档，实测章节首进占视口 51%×60%（原 23%×27%）。
- [x] 单测：`web` 受影响 113 项通过（新增 / 扩充 `CanvasWorkbench`、`FeatureTour`、`assetBadges`、`StageEmptyAction`、`shotDesign`、`pipelineStages`、`FloatingNav`）。
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；Playwright 1440×900 实机截图 15 张（真实管理员会话 + `page.route` 注入样例画布，不写库）。
- [x] 和平合入本地 `dev`（未 `git push`），提交 `in_review`。
- [ ] `App.tsx` 引导第 1 步文案仍写「悬停展开」，待顺手修订（文件边界外）。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）


---

## 登录态首页工作台化：状态总览、最近画布、精选横滑、启航进度与一键成片/文学入口（CESH-121）

规格见 `spec.md`「登录态首页工作台化：状态总览、最近画布、精选横滑、启航进度与一键成片/文学入口（CESH-121）」。整合 CESH-112 P0-2 与 CESH-114 T04–T07、T29（首页文学入口），属 CESH-115 Stage 2。

- [x] T04 状态总览 + 最近画布：`HomeStatusHeader` 三数（失败显示 `—`）；`HomeRecentCanvasBand` 最近 4 画布 + 新建卡 + 全部 / 个人 / 协作 + 搜索，无项目仅新建卡；不影响「+ 新建对话」与双轨分轨。
- [x] T05 精选与模板横滑：`HomeShowcaseBand` 消费 `GET /site/showcase?slot=home-showcase` / 首页精选成片 / 轮播，6–8 张，无数据隐藏不占位。
- [x] T06 侧栏分区 + 启航进度：创作 / 社区 / 灵感分组；最近对话保留；「启航进度 0/4」本地持久化（`somnia.onboarding.v1`）、可折叠可关闭。
- [x] T07 入口卡重排 + 一键成片来源入口：「自由画布工作流」「影游互动·文学创作」+「一键成片」四来源（一句话 / 小说按章 / 画布剧本 / 当前章节）复用画布一键成片工作台。
- [x] T29 首页文学入口：「影游互动·文学创作」入口卡与快捷芯片走现有进画布模式与小说导入 / 故事板向导（门户 640px 适配归 CESH-127）。
- [x] `web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；Playwright 1440×900 登录态 `/home` 截图 12 张（真实账号登录只读；精选样例态为 route 注入）。
- [ ] 一句话成片的新建画布 + 自动发起链路待 Stage 5 全链路实测实点（单测已覆盖；CESH-132 已实测一键成片治理 / 分段预览与 Hub，整片自动派发未在本地实跑）。
- [x] 和平合入本地 `dev`（未 `git push`），提交 `in_review`。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 全面升级 Stage 1–4 补充记录（CESH-116 / 117 / 118 / 119 / 120 / 124 / 126）

补充 Stage 1–4 合入后未单独写入路线图的子单验收摘要（代码均已合入本地 `dev`，并随 CESH-137 推送公开仓库）：

- [x] CESH-116 中性科技灰视觉系统 2.0：全站 Token 切换为 `#0a0a0b / #0f0f11 / #151517` + 1px 细边框 + 亮白主 CTA + 琥珀金积分强调，门户 / 画布 / 账户 / 管理端统一。
- [x] CESH-117 新主题视觉素材：图标、氛围背景、起步卡与技能封面落地 `public/theme-assets/` 并以 manifest 映射。
- [x] CESH-118 游客可见定价：`GET /site/plans` 匿名返回在售积分包 / 会员与消费示例；注册表单捕获 `?ref=` 邀请码并随 `x-tapcanvas-ref-code` 提交绑定。
- [x] CESH-119 内容与门面运营闭环：管理端技能管理页、提示词库 CRUD 与 28 条内置种子、`/admin/showcase` 首页装修与 `home-showcase` 展示位。
- [x] CESH-120 顶栏 / 门户微缺陷清扫、路由 404 容错与交互反馈统一。
- [x] CESH-124 一键成片治理层：`filmMode`（快速 / 精品）、`shotDurationStrategy`（默认 / 均匀 / 快切 / 慢叙 / 自定义）、分段预览与 409 确认门禁、64 镜单次上限与分段计划冻结、成片追踪面板与技能装配。
- [x] CESH-126 字幕样式扩至 17 字段（字体 / 字号比例 / 颜色 / 粗体 / 描边色宽 / 背景色与不透明度 / 位置 / 垂直边距 / 对齐 / 自动描边 / 阴影色、模糊、偏移 / 双语第二轨 / 平台安全区）与合成器时间轴、时间轨、绘制安全区升级。

---

## 全链路功能实测与全站截图采集（CESH-132）

规格见 `spec.md`「核心 AI 创作真链路与全站实测（CESH-132）」。Stage 5 在全栈托管环境（本地 `dev`，端口 41010-41016）完成真实 API / 真实数据库 / 真实号池验收与 Playwright 截图采集。

- [x] 重建与校验：`hono-api`（存量类型诊断 134 条不拦截）、`agents-cli`、`web` `tsc --noEmit` 0 错误 + `vite build`、`admin-web` `vue-tsc` 0 错误 + `vite build` 全部通过；补同步 `spec.md` / `roadmap.md` / `CHANGELOG.md` / `README.md`。
- [x] 全链路真实 API 实测（含耗时与积分核对）：游客与转化接口、登录态门户 / 资产 / 角色与世界 / 创作记忆 / 积分明细、首页 SSE 对话 12.74s、Agent Harness 对话 24.25s、真实生图 22.89s（图片 200 加载并落库）、真实图生视频 70.55s（`/assets/muse/*` Range 206 与缩略图 200）、超限分段确认取消零扣费、字幕 17 字段契约与真实合成导出落盘 `/assets/local/*`（4.9 MB、206）、管理端技能 / 提示词 / 首页装修 / 号池 / 扩展导入接口与页面。完整时间表见 CESH-132 评论。
- [x] 现场修复 3 处缺陷：
  - 创作记忆检索参数错位：`searchMemoryEntries` 的 SELECT 排名占位符位于 WHERE 之前却把绑定追加在末尾，导致任意关键词（含中文）查询恒为空；改为按 SQL 文本顺序绑定并补标题 / 摘要 / 内容子串匹配，新增 `memory.repo.search.test.ts`（记忆模块 14 文件 62 项通过）。
  - 首页移动端状态总览标签在 390px 折行（「画布项 / 目」）：640px 下收紧间距并保持单行。
  - Multica 托管 `stack` 未给管理端传入 `VITE_PORTAL_BASE_URL`，门面「实时预览」iframe 指向未运行的 5175；`scripts/multica-env.sh` 改为传当前用户端端口。
- [x] 全站高清截图：1440×900 桌面 39 张 + 390×844 移动端 5 张（官网首屏、登录、首页工作台、我的画布、资产库、作品广场、提示词、技能、游客 / 登录定价、空画布起步卡、非空画布与视频节点首尾帧端口、五步流水线 2–5 步、成片工作台 / 追踪 / 规格与超限确认、字幕合成器、积分明细、角色与世界、视觉方向、音色库、创作记忆搜索、导演台、管理端技能 / 提示词 / 门面 / 号池 + 移动端首页抽屉 / 画布 / 定价 / 作品广场），移动端实测无横向溢出。
- [ ] 未覆盖项（环境限制）：豆包音频模型目录为空，画布音频节点音色弹层未出现（`/voices` 门户静态目录 440 条正常）；一句话成片整片自动派发与真实模型受控对比生成 / 视觉圣经编译未在本地实跑（避免长时间与额外额度消耗）。
- [x] 修复已合入本地 `dev`（未 `git push`）；截图包与验收时间表见 CESH-132 评论附件。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

## Stage 6 · 视觉与布局终审（CESH-133）

- [x] 按 CESH-132 的 39 张桌面与 5 张移动截图逐张复核，补拍故事剧本、移动端账户菜单及游客官网。完整截图与逐页巡检表随 CESH-133 交付。
- [x] 修正门户导航被挤压、提示词标题孤字、作品搜索与浮动助手重叠、资产库跨端口重复与占位图、音色卡操作错位、窄屏画布签到图标及触控区。
- [x] 移除画布重复重框，修正小地图紫调、节点工具栏越界、成片面板和弹窗按钮裁切、定妆预览无图与四视图裁切。原项目节点坐标保持不变。
- [x] 管理端经营指标整行排列，技能首字支持 Unicode 码点，技能弹窗与号池操作列完整展示。修正预览构建时媒体代理误拦脚本，验证作品广场跨端口草稿同步。Stage 5 的未覆盖生成链路仍单独跟踪。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 画布小T交付校验、对话身份与并发稳定性修复（CESH-135）

规格见 `spec.md`「画布小T交付校验、对话身份与并发稳定性修复（CESH-135）」。

- [x] 问题一：非媒体 `state_change` 交付校验放行、`get_delivery_evidence` 暴露画布变更证据、失败重试保留已接受报告；关闭本地 bash/fs 搜索工具并补齐音频节点技能文档；审计门户新建画布入口。
- [x] 问题二：首页直连与 Harness 注入平台用户昵称及防上游记忆约束；首页 / LLM 代理透传会话键与 `ThreadCache` 显式会话隔离；Rust / Python / 首页最终文本三层重复回复去重。
- [x] 问题三：Bridge SSE 心跳保活；Harness 默认初始化超时提升至 60s 且失败可重试；同会话新回合接管时中止旧回合；并发会话隔离单测与首页多会话流式隔离单测。
- [x] `agents-cli` build + 测试（既有 1 条 skill-preload 基线失败）、`hono-api` build + 新增/相关测试、`muse2api` pytest + Rust `cargo test --release`、`web` `tsc` + `vite build` + 相关测试通过。
- [x] 真实 E2E（本地 `dev` 托管栈 41010）：首页身份注入单份回复 14.8s（无上游账号名/章节串台）；音色库画布建节点 50.3s、6 次结构化工具调用、无源码探测、`logical_succeeded` / `tool_delivery_verified`。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 多入口建画布、用户称呼隔离、小T多轮与多任务并发压力验收（CESH-136）

规格见 `spec.md`「多入口建画布、用户称呼隔离、小T多轮与多任务并发压力验收（CESH-136）」。

- [x] 基于最新 `dev` 重建并重启唯一在线托管全栈 `41000–41006`（`multica env start stack`，保留健康账号 `ce3cebdd52d7`），Web / Admin / API / Bridge / 号池就绪。
- [x] 全入口新建画布 11/11 入口实测通过（音色库「配音 · 甜美桃子」建好先不运行重点复测）。
- [x] 用户称呼隔离 23 轮（跨 5 个构建，最终构建 6 轮）0 泄露 / 0 重复 / 0 串台。
- [x] 画布小T 5 轮 + 最终构建真实生图复测 1 轮，全部 `satisfied`，无源码探测。
- [x] 并发压力 2 组 × 3 会话，最终构建 6/6 会话零失败、零串台。
- [x] 实测残留就地修复 10 个提交合入本地 `dev`（前任 5 个 + 收尾 5 个：schema 前缀两端归一、`report_delivery` 证据 ID 互认与回写、「先不运行」不再被前端自动运行）。
- [x] `hono-api` / `agents-cli` / `web` 相关单测通过，新增用例去修复即失败。
- [x] 文档同步：`spec.md` / `roadmap.md` / `README.md` / `CHANGELOG.md`。
- [ ] 入口自动发送路径对话卡片停「任务处理中」（刷新即恢复）与首页偶发自称「Muse」：另开单跟进。
- [x] 发布到公开仓库（随 CESH-137 推送 `origin/main`）

---

## 大版本收口发布：安全体检、CHANGELOG 与文档收口、合入并推送 origin/main（CESH-137）

负责人授权的大版本收口发布：把已验收的本地 `dev`（`9206a87`，领先 `origin/main@354fd80` 92 个提交，覆盖 CESH-116 ～ 133 / 135 / 136）收口后推送公开仓库 `main`；在线托管全栈 `41000–41006` 全程不重启。推送后的 `origin/main` SHA 与核验输出见 CESH-137 评论，不在此重复。

- [x] 复核远端与 PR：开放 PR 为 0；`origin/main` 仍为 `354fd80`，`dev..origin/main` 为空（无远端冲突提交）；远端无 `dev` / `agent/*` 分支；主仓 `git status --short` 干净。
- [x] 安全体检：`origin/main..dev` 全部 595 个新 blob（含只在中间提交出现的文件）做敏感信息模式扫描，私钥 / OpenAI·Anthropic·GitHub·Google·AWS·Slack·Stripe·Resend·ZPAY Key / JWT / Cloudflare 与 Muse Cookie / Bearer·Basic / URL 内嵌凭证均 0 命中；13 个二进制均为 `public/theme-assets/` webp 主题素材；树内仅 5 个 `.env.example` 模板，无数据库 / 实机截图 / 临时产物；低危命中均为测试占位值与文档描述，无需清理。
- [x] `CHANGELOG.md`：顶部「本地 dev 待发布」条目改写为正式发布条目并按视觉门户 / 内容运营 / 画布链路 / 全链路实测分节，补录 CESH-120 / 133，CESH-135 / 136 条目从文末归位。
- [x] 勾选 CESH-116 ～ 136 各单「发布到公开仓库」；`README.md` / `spec.md` 去除「本地 dev 待发布」「未推送」描述。
- [x] 本地打保护标签 `backup/pre-main-release-354fd80`（不推送）；`dev` 以 `--no-ff` 合并到 `main`，仅执行 `git push origin main`（未强推、未推 `dev` / `agent/*` 与标签）；推送后 `dev` 与 `main` 拉齐到最新已推送 SHA，主仓工作区干净；`origin/backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）未变动。

---

## 批量生图（generate_advanced + reconcile）交付校验假失败修复（CESH-140）

规格见 `spec.md`「批量生图（generate_advanced + reconcile）交付校验假失败修复（CESH-140）」。

- [x] 复核真实 Trace：批量 `generate_advanced` 返回 `batch: true + results[]` 未被 `asyncMediaSubmissionEvidence` 识别，`reconcile` / `material_assets_sync` 成功回执仅作为 `state_change_output` 不能满足媒体交付。
- [x] 扩展 `asyncMediaSubmissionEvidences` / `deliveryEvidenceCatalog` 批量多节点回执拆分、`evidenceExecutionIndex` 批量 ID 解析与 `verifiedAsyncMediaSubmissionDelivery` 兜底。
- [x] 媒体终态接受 reconcile 成功明细、素材同步真实 `assetId` 回执、终态生成成功回执与持久本地 `/assets/...` / HTTP(S) 定位符；继续拦截未真实生成、假成功与媒体类型错配。
- [x] 核对 Hono `public-chat-delivery-verifier.ts` 传输合同并补批量回执 + reconcile 信封回归单测（生产代码无需放宽）。
- [x] 验证：`agents-cli` 构建 + 相关 35 条单测 + 全量 96/97（既有 `skill-preload` 基线失败）；`hono-api` 传输校验 13 条通过。
- [x] 同步 `spec.md` / `roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-149 推送 `origin/main`）


---

## 五步流水线生成参数联动与小T对话 UI 修复（CESH-138）

规格见 `spec.md`「五步流水线生成参数联动与小T对话 UI 修复（CESH-138）」。

- [x] 五步流水线「生成参数」弹窗按 `/muse-models` 所选模型能力动态生成分辨率 / 比例（号池图片模型仅 `1K`，不再硬编码 `2K` / `4K`），默认选中模型真实支持规格；模型名 / 规格 / 比例与实际提交给小T的 `generationConfig` 一致。
- [x] 右侧 AI 对话面板标题解析 `{"mode":"reply","text":"…"}` 等结构化 JSON 包装，过滤 / 回退原始 JSON，读取与展示旧存储标题同样净化，确保显示可读中文标题。
- [x] 「生成参数」弹窗主按钮改为中性科技灰主题亮白主 CTA，并统一下拉框、边框、取消按钮、复选框、开关与分段控件视觉。
- [x] 三栏同屏展开时顶部 5 步横向进度条改容器查询横向平滑滚动，阶段名称与计数保持完整可读，不再出现单字省略。
- [x] 验证：`web` `tsc --noEmit` 0 错误、`vite build --mode production` 通过；新增 / 相关单测 28 文件 198 项通过（新增 `IntentConfigModal.test.tsx` 4、`intentImageOptions.test.ts` 5、`chatSessionTitle` 5，更新 `IntentActionGroup.test.tsx`）。
- [x] 同步 `spec.md` / `roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-149 推送 `origin/main`）


---

## 管理端 admin-web 20 页收敛为 3 组 8 页（CESH-142）

规格见 `spec.md`「管理端 admin-web 20 页收敛为 3 组 8 页（CESH-142）」。仅改动 `admin-web/` 与文档，后端接口 100% 保留，已随 CESH-149 推送 `origin/main`。

- [x] 导航收敛：3 组 8 页（经营与用户 / 内容与算力 / 系统与排障）与全部多 Tab 合并页（用户与增长、商品与订单、内容与门面、号池管理、日志与排障）。
- [x] 多 Tab 合并页支持 `?tab=` URL 同步与首次切换懒加载，复用现有视图组件，移除嵌套重复页头并压缩内层页签留白。
- [x] 下线作品审核 / 对账与差异 / 服务接入 / Key 管理一级入口，配置 16 条旧路由兼容重定向；`RequestLogsView.vue` 保持独立供 CESH-141 升级。
- [x] 系统设置保留会话有效期、最大活跃设备数、开放会员购买字段与既有统一设置保存生效链路；签到与邀请裂变面板保留原能力。
- [x] 验证：`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过；Playwright 59/59 项实测通过（侧边栏、全部页签、URL 同步、懒加载、旧路由重定向、门面实时预览快照、RequestLogsView、G02/G04 字段），0 控制台错误，附关键截图。
- [x] 同步 `admin-web/README.md`、`spec.md`、`roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-149 推送 `origin/main`）

---

## 全链路追踪后端核心（CESH-143）

规格见 `spec.md`「全链路唯一 ID 追踪后端核心（CESH-143）」。

- [x] 入库策略：`api_request_logs` 落库条件扩展为中止 / 慢 / 4xx / 5xx / 关键业务写（登录注册、下单支付退款、生图生视频成片、小T对话），普通 200 读不落库。
- [x] 异常根因快照：`error.ts` 把脱敏后的 errorCode / errorMessage / 精简栈片段写入 trace 快照（`trace_json.error` + `request:error` 事件）。
- [x] `AsyncLocalStorage` 请求上下文贯通 DB 层（`db:slow` / `db:error`，慢阈值默认 500ms 可配）与出站调用（agents-bridge / muse2api / ZPAY / Resend 透传 `X-Request-Id`，记录 `outbound:call` / `outbound:error` 与下游 taskId / turnId）。
- [x] 管理端多维聚合 API `GET /admin/request-logs/lookup`（requestId / public-chat-turn:* / taskId → request + executionTraces + tasks + matchedBy），保留旧 `GET /admin/request-logs/:requestId` 兼容。
- [x] 新增 4 个单测文件；`hono-api` 类型检查无新增、构建通过、新增与相关单测通过。
- [x] 和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-149 推送 `origin/main`）


---

## 全链路追踪前端 / 管理端对接与联合验收（CESH-141）

规格见 `spec.md`「全链路追踪前端 / 管理端对接与联合验收（CESH-141）」。仅改动 `tapcanvas/apps/web`、`admin-web`、`hono-api` 少量响应补齐与根文档，已随 CESH-149 推送 `origin/main`。

- [x] 用户端追踪码统一：`utils/traceCode.ts` + fetch 拦截器记录 `X-Trace-ID`；认证 / 账户 / 计费 / `throwApiError` 统一附加完整追踪码；`toast()` 自动遮蔽展示 + 复制按钮 + 「追踪码已复制」；登录/注册/找回密码与支付弹窗改用 `TraceErrorText`。
- [x] 画布小T「本轮执行失败」卡片底部常显追踪码与回合 ID（复制完整 ID）；`AiChatDialog` / `homeGenerationStore` 落完整 `trace.requestId` / `turnId`；首页失败气泡展示追踪码并可复制。
- [x] 管理端 `RequestLogsView.vue` 对接 `GET /admin/request-logs/lookup`：请求概况与异常、阶段 / SQL / 外调时间线、小T 工具调用与判决详情、关联生成任务状态四块展示；移除旧 grep 提示。
- [x] `hono-api` 500 响应体补顶层 `requestId`；相关单测（`error.test.ts`、`request-logs.*`、`traceCode`、`TraceErrorText`、`chatFailureModel`、`authForm`、计费与首页对话）通过；三端类型检查与构建通过。
- [x] 重启唯一托管全栈（`multica env start stack`，端口 41000-41009，保留账号 `ce3cebdd52d7`）并完成 CESH-138 / 140 / 142 / 143+141 真实联合验收：生成参数弹窗仅 1K 与亮白 CTA、三栏五步条可读；真实批量生图 3 张成功且回合 `tool_delivery_verified`；管理端 3 组 8 页与旧路由重定向、3 Tab 正常；401 表单追踪码一键复制 + AppError 400 异常快照 + 真实小T回合（外调/判决/任务）管理端全景还原，附实机截图。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-149 推送 `origin/main`）

---

## 增量发布：安全体检、CHANGELOG 与文档收口、合入并推送 origin/main（CESH-149）

负责人授权的增量发布：把已联合验收的本地 `dev`（`25d4585`，领先 `origin/main@023c03a` 7 个提交，覆盖 CESH-138 / 140 / 142 / 143 / 141）收口后推送公开仓库 `main`；在线托管全栈 `41000–41006` 全程不重启。推送后的 `origin/main` SHA 与核验输出见 CESH-149 评论，不在此重复。

- [x] 复核远端与 PR：开放 PR 为 0；`origin/main` 仍为 `023c03a` 且为 `dev` 祖先（无远端冲突提交）；远端无 `dev` / `agent/*` 分支；主仓 `git status --short` 干净。
- [x] 安全体检：`origin/main..dev` 全部 103 个新 blob（含只在中间提交出现的文件）做敏感信息模式扫描，私钥 / 常见厂商 API Key / JWT / Cookie·会话 ID / Bearer·Basic / URL 内嵌凭证 / 高熵随机串 / 邮箱·手机号均 0 命中，无二进制、无 `.env` / 密钥 / 数据库 / 实机截图 / 临时产物；低危命中均为设置项标签文案、存储键名、模型名与测试占位值，无需清理。
- [x] `CHANGELOG.md`：新增 2027-01-01 发布条目并按画布创作链路 / 管理端 / 全链路追踪 / 文档分节。
- [x] 勾选 CESH-138 / 140 / 142 / 143 / 141 各单「发布到公开仓库」；`spec.md` 新增 CESH-149 发布规格；`README.md` 补记本批次已随 CESH-149 发布。
- [x] 本地打保护标签 `backup/pre-main-release-023c03a`（不推送）；`dev` 以 `--no-ff` 合并到 `main`，仅执行 `git push origin main`（未强推、未推 `dev` / `agent/*` 与标签）；推送后 `dev` 与 `main` 拉齐到最新已推送 SHA，主仓工作区干净；`origin/backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）未变动。

---

## 通用 S3/MinIO/OSS 适配与管理端 G06 存储设置真实接线（CESH-155）

规格见 `spec.md`「通用 S3/MinIO/OSS 适配与管理端 G06 存储设置真实接线（CESH-155）」。仅改动 `rustfs.client.ts`、`settings-schema.ts`、`settings-runtime.ts`、`settings.routes.ts` 存储测试分支、`node-env.ts`、`types.ts`、`admin-web/src` 与根文档。

- [x] `rustfs.client.ts`：新增通用 `s3`（MinIO / RustFS / 阿里云 OSS / 任意 S3），移除 TOS/R2 域名白名单，`s3` 允许内网 http，`OBJECT_STORAGE_FORCE_PATH_STYLE` 可配（默认 s3 路径风格并实际透传 `S3Client`），`local` 显式关闭并忽略残留变量。
- [x] `settings-schema.ts`：storage 收敛为 `local/tos/r2/s3`，新增 provider `forcePathStyle` 与 http(s) 地址校验，移除 `oss` 与死上限字段并兼容旧草稿归一。
- [x] `settings-runtime.ts` + `node-env.ts`：管理端发布的存储配置完整同步到运行时环境，切 local 硬屏蔽残留 `TOS_*`/`R2_*`/`S3_*`，补齐 `S3_*` 投影。
- [x] 存储「测试连接」真实探测：本地目录读写、TOS/R2/S3 真实 `HeadBucket` 与分区结果；管理端 G06 放开配置表单。
- [x] `admin-web` 门户预览基址统一读取 `VITE_PORTAL_BASE_URL`，公网未配置回退当前站点 origin 并提示。
- [x] 验证：`hono-api` 相关单测通过（`rustfs.client` 25 项、`settings-runtime` 11 项、商业模块 66 项）、构建通过；`admin-web` `vue-tsc --noEmit` 0 错误、`vite build` 通过。
- [x] 同步 `spec.md` / `roadmap.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）
---

## 公网生产配置与安全基线加固（CESH-158）

规格见 `spec.md`「公网生产配置与安全基线加固（CESH-158）」。覆盖盲审 C-01 配置半 / B-05 / B-06 / B-08 / B-10~B-17 / B-22~B-27 / B-32 / B-33 / B24，仅改动部署配置、鉴权安全中间件、启动脚本与文档。

- [x] `docker-compose.yml` / `.env.example`：去掉 `LOCAL_ASSET_PUBLIC_BASE_URL` 的 5175 写死与前端上游存储域名默认值（`VITE_OBJECT_STORAGE_PROVIDER=local`），显式透传 `LOCAL_ASSET_PUBLIC_BASE_URL` / `VITE_PORTAL_BASE_URL` / `VITE_ADMIN_PREVIEW_ORIGIN`，移除 `AUTH_PHONE_OTP_TRACE` / `CONSULT_AGENTS_DOCS_ROOT`。
- [x] 全服务 `logging` json-file 轮转（50m × 5）；生产默认 `NODE_ENV=production`、`DEBUG_HTTP_LOG=0`、`AGENTS_BRIDGE_DEBUG_LOG=0`、`WORKFLOW_LOCAL_JAVASCRIPT_ENABLED=false`；Redis 支持 `REDIS_PASSWORD` 鉴权。
- [x] `web/nginx.conf`：补 `/canvas-presence/`、`/yjs/` WebSocket 反代；`$host` 改 `$http_host`；`server_tokens off` 与安全头；`/assets/local/` 共享卷静态直出 + API 回退。
- [x] 弱口令收口：`start.sh` 自动生成随机强管理员口令并仅首次打印读取指引；`bootstrap-admin.ts` 生产环境拒绝空值/`123456`/`change-me-*`/短口令；同步 `docs/QUICKSTART.md`、`docs/docker-deploy.md`。
- [x] `logRedaction.ts` 脱敏 `code` / `otp` / `verificationCode` / `inviteCode`；`app.ts` HSTS 仅 `X-Forwarded-Proto=https` 且无 `includeSubDomains`，生产默认关闭无鉴权文档入口（可 `PUBLIC_API_DOCS_ENABLED=1` 开启）；`httpDebugLog.ts` 生产默认关闭。
- [x] `http-security.ts` / `auth.cookies.ts` 收紧可信反代头与本地判定边界，阻止伪造 `Host: localhost` 绕过；`prepare-container-start.mjs` 迁移前真实执行 `pg_dump` 备份并保留 `PG_BACKUP_KEEP_LATEST` 份。
- [x] `workflow-runtime-ownership.ts` 续约瞬断连续 3 次重试后再失主；`recipes.json` 14 条外部图床链接改内联占位；`docs/docker-deploy.md` 补公网 TLS 反代 + 登录限流模板。
- [x] 验证：`bash -n start.sh`、`docker compose config -q`、`hono-api` 相关单测与 `pnpm build` 通过；同步 `spec.md` / `roadmap.md`，和平合入本地 `dev`（未 `git push`）。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）

---

## 双模型盲审修复 Stage 1 · 本地/云端资产双模与成片链路打通（CESH-154）

规格见 `spec.md`「双模型盲审修复 Stage 1 · 本地/云端资产双模与成片链路打通（CESH-154）」。仅改动 `hono-api` 资产 / 成片链路相关文件与根文档。

- [x] 新增 `asset/asset.io.ts`：`resolveAssetIo`、`resolveReadableAssetUrl` / `resolveReadableAssetFilePath`、`resolveOwnAssetFetchUrl`、`resolveLocalAssetKey`。
- [x] `image-reference-hosting.ts` 与 `video-reference-transport.ts` 无对象存储降级：`/assets/local/*` 读盘、`/assets/muse/*` 代理读取、外部图下载校验后落盘 `assets/public`，统一内联 `data:` URI；参考图收集器接受本地路径与 `data:image/*`。
- [x] `video-concat.ts` 解除 `allowLocalMediaProcessing` 死闸门，`concatVideosFromUrls` / `muxAudioOntoVideo` 支持本地磁盘读取与本地 / S3 双模输出；`agents-tool-bridge.video-concat.ts` 与 `apiKey.routes.ts` 显式启用。
- [x] `video-orchestrator.finishing-verification.ts` 本地 `ffprobe` 默认探测；`video-orchestrator.orchestrate.ts` 探测失败降级非阻塞告警，不再永久 `running`。
- [x] `asset.hosting.ts` 本地模式把 `/assets/muse/*` 转存至 `assets/public`（落 `/assets/local/*`），失败保留代理 URL 并告警。
- [x] `GET /public/asset-download` 放行自家本地资产流式下载；`POST /assets/upload` 流式写盘、默认 200MB（`ASSET_UPLOAD_MAX_BYTES` 可配）并先校验 `content-length`。
- [x] 验证：`hono-api` 类型检查无新增错误；新增 / 相关单测 17 个文件 104 项通过，资产与相关模块回归 46 个文件 231 项通过。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）

## 双模型盲审毛刺根治与能力门禁（CESH-157）

规格见 `spec.md`「双模型盲审毛刺根治与能力门禁（CESH-157）」。仅改动聊天/门户/节点面板、`hono-api` 身份与音频模块、`muse2api` 线程缓存增量路径及相关单测与根文档。

- [x] 根治 `openCanvas` 首轮卡「任务处理中」：`result` 仅终态收尾、`physical_suspended` 不 abort 流并持续对账；`finally` 始终解除 `sending`；`effectiveChatSessionKey` 与 `resolveLiveChatSessionScope` 统一真源；首页挂起 prompt 按 `projectId` 消费、清理定时器并回写 pending；`enqueueUntilFlow` 去重；移除 `localhost` / `127.0.0.1` 占位域误判。
- [x] 根治首页与 Harness 自称「我是 Muse」：自称拦截正则与身份问句扩展、每轮强化平台身份、品牌文案改 Somnia Studio、Harness 出口挂清洗、`muse2api` 增量更新保留首条 system 约束。
- [x] 音色库与死入口能力门禁：`/public/audio/doubao-voices` 返回 `capability.ttsEnabled`，无 speech 模型合成返回 `503 tts_unavailable`，豆包语音单价修正为 2 积分/秒；音色库提示并禁用配音按钮，`AddNodePanel` 隐藏音频/视频分析死入口，`VideoComposeEditorModal` 隐藏无模型智能字幕入口。
- [x] 验证：`web` `tsc --noEmit` 0 错误、`vite build` 通过及相关单测通过；`hono-api` 身份/音频单测通过、类型检查无新增；`muse2api` 线程缓存与 Anthropic 单测通过。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）

---

## 前端 P0 踩空修复：图片编辑模型硬编码、上传回退与构建去上游域名（CESH-156）

规格见 `spec.md`「前端 P0 踩空修复：图片编辑模型硬编码、上传回退与构建去上游域名（CESH-156）」。仅改动 `TaskNode.tsx`、`hostedUploadUrl.ts`、`reliableClipFetch.ts`、`VideoComposeContent.tsx`、`api/server.ts` 上传段、`config/objectStorageAssets.ts`、`config/generationPrefs.ts`、`vite.config.ts`、`imageUrlTransform.ts`、`homeComposerModel.ts`、`serialization.ts`、`videoPosterUrl.ts`、`hono-api` `generation-prefs.ts`、`web/.env.example` 与根文档。

- [x] `TaskNode.tsx` 9 处 `gpt-image-2` 硬编码改为无参 `resolveImageEditModelForAction()`，按节点当前模型 / 动态目录取可用图片模型。
- [x] 新账号默认偏好两端改为 `muse-image` / `muse-video` / `720p`。
- [x] `api/server.ts`：local 构建跳过 presign；presign 非 2xx 自动回退 `/assets/upload`（multipart / 原始流式），不再直接抛 500。
- [x] 成片持久化失败节点内常驻「未持久化 + 重试」，重试成功后清除。
- [x] `reliableClipFetch.ts`：local 跳过 storage-stream 代理，`/assets/(storage|local|muse)/` 直读，代理 400 / 500 立即切换原始地址。
- [x] `hostedUploadUrl.ts` 识别 `/assets/(storage|local|muse)/` 与当前站点 origin；`homeComposerModel.ts` / `serialization.ts` / `videoPosterUrl.ts` 兼容站内根路径。
- [x] `VITE_OBJECT_STORAGE_PROVIDER` 新增 `local`，local 零域名可构建且不注册对象存储 SW 缓存规则；`web/.env.example` 默认 `local`。
- [x] 验证：`web` `tsc --noEmit` 0 错误；27 个相关测试文件 147 项通过；`hono-api` `generation-prefs` 13 项通过；local 零域名生产构建通过、tos 回归构建通过。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`）。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）

---

## 产品瘦身：彻底下线用户端音色库与豆包选音/克隆 UI（CESH-161）

规格见 `spec.md`「产品瘦身：彻底下线用户端音色库与豆包选音/克隆 UI（CESH-161）」。仅改动 `tapcanvas/apps/web` 与根文档，不触碰 `hono-api`。

- [x] 门户：移除侧栏「音色库」导航、`/voices` 路由与 `VoiceLibraryPage`；`/voices` 登记为已下线路径，历史书签回退门户首页并把地址栏落到 `/home`。
- [x] 画布：删除 `ui/voice-catalog/`、`DoubaoVoicePicker`、`seedAudioVoiceService`、`doubaoSeedAudioVoices`、`voiceCloneReference`；`TaskNode` 音频节点移除豆包音色 / 语速 / 音调 / 响度整组芯片，`audioControlOptions.ts` 与 `ControlChips` 的 `render` 逃生口一并删除。
- [x] 兼容：`doubaoVoiceId` / `speechRate` 等历史字段由 `audioRunner` 继续读取，画布 JSON 反序列化与打开不受影响。
- [x] 清理：`api/server.ts` 删除豆包音色目录 API 封装，`canvasMutation.ts` 注释与 `cesh131-ui-screenshots.mjs` 去音色库残留。
- [x] 验证：`web` `tsc --noEmit` 0 错误；相关单测 183 个文件 960 项通过（含新增 3 项单测）；`VITE_OBJECT_STORAGE_PROVIDER=local` `vite build --mode production` 通过，源码与产物无音色库入口。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`）。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）
## 媒体工具本地降级、资产 GC、号池临期告警与追踪补盲（CESH-159）

规格见 `spec.md`「媒体工具本地降级、资产 GC、号池临期告警与追踪补盲（CESH-159）」。双模型盲审修复 Stage 2（S2-1），仅改动 `hono-api` 媒体工具、资产存储 / GC、号池监控、追踪中间件、计费释放与根文档。

- [x] 新增 `asset/asset.store.ts`（`requireAssetIo` / `putAssetBytes` / `putAssetFile`）；`streamDownloadToFile` 允许 `storage` / `s3` 为 `null` 并对裸磁盘路径直接 `copyFile`。
- [x] `annotate-shot` / `blocking-diagram` / `decompose-video` / `extract-frames-at` / `extract-last-frame` / `fetch-video-from-url` / `video-split-io` / `referral.service` / `video-canvas-poster` 全部切换双模写入器，无对象存储时落本地盘并返回 `/assets/local` 可读 URL；`fetch-video-from-url` 改流式上传；`decompose-video` / `fetch-video-from-url` 临时目录统一走 `createTaskWorkspace`。
- [x] `agents-video-understand.transport.ts` 移除恒抛 stub，本机 ffmpeg 代理片 + ffprobe 时长；`analyze-video.ts` 本地模式读盘抽 ≤16 帧交视觉模型；`image-understanding-content.ts` 本机图片读盘内联。
- [x] `execution.video-runner.ts` `hasWorkflowVoiceCardTtsModel`：无 TTS 跳过配音卡，manifest 带 `skippedReason: "tts_unavailable"`，`video.production.handoff` 降级为 `optional`，成片不中断。
- [x] 新增 `asset/asset.gc.ts`：`DELETE /assets/:id` 同步删 `gen/` 后端文件（无共享引用才删）；`main.ts` 注册每小时孤儿 GC（默认 24h 宽限，`gen/reference-transport/`、`staging-*`、无引用本地文件）与启动清扫 >1h 残留临时目录。
- [x] 新增 `commercial/pool-health.monitor.ts`：`main.ts` 按 `muse.probeIntervalSeconds` 定时 CONNECTION 探活，汇总 `OPEN` / `ISOLATED` 事件、号池不可达与 Cookie 剩余 <12h 账号，按 `quietWindowSeconds` 防抖，`alertChannels` 含 `email` 且配置 `ADMIN_ALERT_EMAIL` 时经 `sendAuthEmail` 发信，始终输出 `pool_alert` 结构化日志。
- [x] `requestTrace.ts` 白名单补 `/assets/upload*`、`/public/video/concat`、`/public/video/mux-audio`、`/admin/*` 写操作；`stream-download` / `pool-health` OUTPUT 探活 / `annotate-shot` / `video-split-io` HEAD 收口 `tracedFetch`（新增 `asset-storage` 服务）。
- [x] `task.service.ts` 预占释放 / 绑定失败输出结构化告警；`findDanglingChatReservations` 支持 `taskKinds: null`，`main.ts` sweep 增加「全部 reserve 类型、>6h」一轮。
- [x] 根 `README.md` 与 `hono-api/README.md` 的 `admin / 123456` 旧口令描述改为随机强口令指引。
- [x] 验证：`hono-api` `pnpm build` 通过（存量类型错误 142 ≤ 基线 143）；新增 / 相关单测与回归 2143 项通过，11 项失败为主仓基线存量且与本单无关。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）

## 联合验收：重建重启唯一在线全栈与端到端真实联合验收（CESH-160）

规格见 `spec.md`「联合验收：重建重启唯一在线全栈与端到端真实联合验收（CESH-160）」。双模型盲审修复 Stage 3（S3-1），依赖 Stage 1（CESH-154~158）与 Stage 2（CESH-159 / 161）全部合入本地 `dev` 后执行；仅改动 `hono-api` 日志脱敏、HTTP 调试日志与根文档，其余为真实 E2E 验收。

- [x] 重建前修复 `logRedaction` 误脱敏错误码：裸 `code` 移出全局凭据字段集，补 `smsCode` / `emailCode` / `authCode`；`httpDebugLog` 仅对入站请求体遮盖 `code`（邮箱验证码 / OAuth 授权码），上游响应与 trace 事件保留错误码明文。
- [x] `hono-api` / `agents-cli` / `web`（`VITE_OBJECT_STORAGE_PROVIDER=local`）/ `admin-web` 全部构建通过，0 新增类型错误。
- [x] 优雅停掉旧托管栈，等待 ≥30s 释放 `workflow-runtime-worker` 租约后 `multica env start stack`，全机仅 1 套在线托管全栈，健康号池账号在线。
- [x] 验证 1：本地模式带 3 张锚点参考图真实生成分镜设计板，不再报「图片参考资产传输需要对象存储配置」，生图成功落盘并展示在画布。
- [x] 验证 2：服务端多段视频拼接 `video-concat` 不再抛 `media_worker_video_concat_unavailable`，落盘 `/assets/local/*` 且 Range `206` 可播。
- [x] 验证 3：真实上传视频 / 音频，presign 回退 `/assets/upload` 流式落盘成功。
- [x] 验证 4：首页多轮对话 0 泄露 `Regina`、0 自称「我是 Muse」；`openCanvas` 首轮卡片收敛至完成态；音色库已随 CESH-161 下线（无入口，不再需要 TTS 提示）、死入口按能力位收敛、图片节点编辑动作用 `muse-image`。
- [x] 验证 5：管理端 G06 本地模式真实读写探活通过；`/assets/upload` 与 `/admin/*` 写操作可按追踪码在「日志与排障 → 请求追踪」一键还原。
- [x] 补充验收：门户左侧导航无「音色库」入口，`/voices` 自动回退 `/home` 且无 404；触发 4xx 请求后请求追踪错误 `code` 明文可见（非 `***`）。
- [x] 验证：`logRedaction` / `requestTrace` / `httpDebugLog` / `trace` 单测 4 文件 30 项通过；`hono-api` `pnpm build` 存量类型错误 142 = 基线；旧栈 02:08:49 优雅停止、租约释放后等待 ≥30s 再 `multica env start stack`，唯一全栈落 `41000–41006`、号池 `ready`；验证 1（API `task_be390a68…` 21s `succeeded` 落盘 `gen/images`，UI 进画布附 3 图由小T 工具桥出「四格分镜设计板」）、验证 2（3 段拼接 `200` 0.7s，`gen/videos` 6.08s，Range `206`）、验证 3（presign 500 → `/assets/upload` 200，视频节点直接播放本地资产）、验证 4（三轮对话助手回复 Regina 0 / 自称 Muse 0，`openCanvas` 66s 收敛，`/voices` → `/home` 0×404，添加面板无死入口，图片编辑 `modelKey=muse-image-2.0`）、验证 5（G06 `CONNECTED · local_directory`，上传 / 拼接 / 管理端写 / 4xx 均可按 requestId 还原且错误码明文）全部通过，栈日志 0 次存储未配置错误。
- [x] 同步 `spec.md` / `roadmap.md` / `README.md`；和平合入本地 `dev`（未 `git push`），主仓 `git status` 干净。
- [x] 发布到公开仓库（随 CESH-162 推送 `origin/main`）

---

## 收口与发布：/studio 深链水合修复、本机 web/.env 对齐、安全体检与推送 origin/main（CESH-162）

负责人授权的收口发布：完成 CESH-160 留下的 2 处备选修复，并把已联合验收的本地 `dev`（`61a833e`，领先 `origin/main@5f0a203` 18 个提交，覆盖 CESH-153 双模型盲审修复 Stage 1–3：CESH-154 ～ 161）收口后推送公开仓库 `main`；在线托管全栈 `41000–41006` 全程不重启。推送后的 `origin/main` SHA 与核验输出见 CESH-162 评论，不在此重复。

- [x] `/studio?projectId=…` 深链水合修复：新增 `auth/WorkspaceSessionGate.tsx`，`App` 的公共路由保持在前，需要登录的工作台路由移入 `WorkspaceRoutes` 并由闸门包裹——Cookie 会话仍在但 `localStorage.tap_user` 缺失时先完成一次会话水合，水合通过直接进入目标画布，确认未登录才回首页；已缓存身份不增加请求。
- [x] 单测 `WorkspaceSessionGate.test.tsx` 4 项：Cookie 有效 + `tap_user` 清空留在 `/studio?projectId=` 画布；无 Cookie 与 Cookie 失效两种真实未登录回首页；已缓存身份不额外水合。
- [x] 验证：`web` `tsc --noEmit` 0 错误；auth 11 文件 47 项、路由相关 13 文件 59 项通过；`VITE_OBJECT_STORAGE_PROVIDER=local` `vite build --mode production` 通过。
- [x] 本机 `tapcanvas/apps/web/.env` 的 `VITE_OBJECT_STORAGE_PROVIDER` 由 `tos` 改为 `local`（该文件被 `tapcanvas/.gitignore` 的 `apps/**/.env` 忽略，未进暂存区与提交）。
- [x] 在线前端生效：`41000` 托管栈的用户端是从主仓 `tapcanvas/apps/web` 启动的 Vite dev server，合入主仓 `dev` 后源码即时拾取，`.env` 变更触发 Vite 自动重载（同一 pid），全程未重启托管栈、无需等待 Redis 租约。
- [x] 实测（真实 Chromium + 真实管理员会话，修复前 / 后对照）：① `http://localhost:41000` 与 `/api/health/version` 均 200；② 清空 `localStorage.tap_user` 保留 Cookie 直访 `/studio?projectId=…`——修复前立刻跳 `/` 落 `/home`、画布未出现，修复后停留在 `/studio?projectId=…&ownerType=project&ownerId=…` 画布且 `tap_user` 由水合回填；游客直访仍回 `/`；③ `local` 模式下画布拖入 mp4——修复前先 `POST /api/assets/upload/presign` 500 再回退 `/assets/upload` 200，修复后 presign 0 次、`/assets/upload` 直接 200 并落视频节点。临时项目与资产已清理。
- [x] 复核远端与 PR：开放 PR 为 0；`origin/main` 仍为 `5f0a203` 且为 `dev` 祖先；远端无 `dev` / `agent/*` 分支；主仓 `git status --short` 干净。
- [x] 安全体检：`origin/main..dev` 全部 209 个新 blob（含只在中间提交出现的文件）扫描，私钥 / 常见厂商与 muse2api API Key / JWT / Cookie / Bearer·Basic / URL 内嵌凭证 0 真实命中，无二进制，树内仅 5 个 `.env.example` 模板；模式命中均为 compose 变量插值、文档示例连接串、模板占位与测试夹具。
- [x] `CHANGELOG.md` 新增 2027-01-02 发布条目；勾选 CESH-154 ～ 161 各单「发布到公开仓库」；`spec.md` 新增 CESH-162 规格；`README.md` 补记本批次已随 CESH-162 发布。
- [x] 本地打保护标签 `backup/pre-main-release-5f0a203`（不推送）；`dev` 以 `--no-ff` 合并到 `main`，仅执行 `git push origin main`（未强推、未推 `dev` / `agent/*` 与标签）；推送后 `dev` 与 `main` 拉齐到最新已推送 SHA，主仓工作区干净；`origin/backup/muse2api-cdp`（`3a0969c`）与 `v1.0-cdp-headless`（`e367648`）未变动。
