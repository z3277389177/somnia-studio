# Somnia Studio 安全后门审计与来源/品牌信息清理报告

本文记录 CESH-7 审计时的状态。V1.0 集成阶段的修复与复测见 [V1.0 联调验收报告](history/v1-acceptance-report.md)。

> 后续变更（CESH-13，2026-12-23）：本文审计的 `tapcanvas/apps/new-api` 网关已整体移除，hono-api 直连 Muse 号池，仓库不再包含 AGPL-3.0 组件。下文涉及该网关及其补丁、控制台的条目均为历史记录，引用的网关路径已不存在；3.2 节的许可评估对网关部分不再适用。

| 项 | 内容 |
| --- | --- |
| 审计日期 | 2026-12-23 |
| 审计基线 | 分支 `agent/glm/cesh-7`，起点 `c9141b8`（`main` 为 `ccfe7c5`） |
| 范围 | `03-somnia-studio/` 全部 git 跟踪文件（6057 个）：`tapcanvas/`（web、hono-api、new-api、agents-cli、director-desk、media-worker、packages/schemas、docs、脚本）、`muse2api/`、根目录脚本与 SQL |
| 方式 | 静态审计（全量 URL/域名提取、网络与执行 sink 检索、凭据模式检索、鉴权链路人工精读）+ 清理后局部构建/测试验证。未读取任何 `.env`，未运行任何服务，未执行 `git push` |
| 行号约定 | 未改动的文件，行号对应基线 `c9141b8`；已清理的文件以函数名/锚点定位 |

## 0. 结论摘要

1. **未发现恶意后门**：没有发现静默回传用户数据/Key/Cookie 到第三方、隐藏的远程命令执行通道、默认开启的遥测埋点，或写死的私有凭据。两处依赖自带的遥测均被代码显式关闭（`DSH_TELEMETRY_DISABLED=1`、`HYPERFRAMES_DISABLE_TELEMETRY=1`）。
2. **但存在一批“上游导向”的高风险设计**，对一个独立品牌的产品来说必须处理：
   - 上游作者控制的服务器被写死为默认出口：Gemini/Codex 流量默认走 `*.beqlee.icu` Worker，且**即使把 Gemini 渠道配成 Google 官方域名也会被代码静默改写**到该 Worker（S-06）；
   - new-api 首次部署会内置一把**公开分发的上游商业 API 共享 Key**（`tt-api.lluban.com`），并在每次启动时向上游同步模型目录（S-08）；
   - muse2api 管理台自带**一键从上游仓库拉代码覆盖本地并重启**、以及向上游仓库 push 的功能（S-07）；
   - hono-api 存在 **Host 头伪造即可提权/绕过计费**的本地开发放行逻辑（S-01），以及一个**完全无鉴权的付费 Agent 入口** `/public/consult`（S-04）；
   - 根目录 `start.sh` 启动的 Agents Bridge **没有鉴权 Token**（S-05）；
   - 三处默认弱口令/弱密钥：`admin/123456`（hono-api、new-api）与 `JWT_SECRET=dev-secret`（S-02、S-03）。
3. **许可合规**：除两个 MIT `LICENSE` 外，`tapcanvas/apps/new-api` 是 **AGPL-3.0**（对商业“中转平台”的网络服务模式有明确的源码开放义务），另有 Apache-2.0 与 CC0 组件。全部许可证文件均**未改动**，见第 3.2 节。
4. **本次已修改 21 个文件、删除 14 个文件**（推广/联系方式/上游外链/徽章/示例端点等，均不影响功能），清理后 web 类型检查与相关测试全部通过。因影响功能或与并行任务（CESH-8 门面改造、CESH-9 hono-api 改造）交叉而**暂留**的内容逐项列在第 3 节。

---

## 1. 安全与后门审计结论

### 1.1 高风险

| 编号 | 位置 | 问题 | 利用条件与影响 | 处置建议 | 本次处理 |
| --- | --- | --- | --- | --- | --- |
| S-01 | `tapcanvas/apps/hono-api/src/platform/node/hono-express-adapter.ts:34-36`；`src/modules/stats/stats.routes.ts:114-132`；`src/modules/team/team.service.ts:56-69, 737, 763`；`src/main.ts:73` | `c.req.url` 的 hostname 直接取自客户端 `Host` 头；`isAdmin()` 对 `localhost/127.0.0.1/0.0.0.0/::1` 直接返回 `true`；`requireSufficientTeamCredits` 对“本地请求”跳过 `team_required` 校验并返回 `null`（= 不冻结、不结算积分） | API 监听 `0.0.0.0:8788`。任何已登录用户（含游客会话）只要请求带 `Host: localhost`：① 在 `/stats/*` 获得管理员权限（含 `PUT /stats/rankings/*` 写操作）；② 绕过积分校验免费调用付费生成。若后端端口可被直连（局域网/公网）或反向代理原样透传 Host，即可利用 | 用真实 socket 对端地址替代 Host 判定（适配器注入不可伪造的内部头）；或显式 env 开关（如 `TAPCANVAS_LOCAL_DEV_ADMIN=1`）且默认关闭；反向代理不要透传客户端 Host；后端端口不对外暴露 | 未改动（涉及鉴权逻辑，需联调） |
| S-02 | `tapcanvas/apps/hono-api/src/config.ts:19`、`src/platform/node/node-env.ts:126`、`src/modules/asr/asr-realtime-ws.ts:35`、`src/modules/realtime/presence-ws.ts:14`、`src/modules/realtime/yjs-realtime.ts:55`、`scripts/async-image-worker.ts:31`；模板 `.env.example:62` | `JWT_SECRET` 缺省回退 `"dev-secret"`，模板也直接给出该值 | 未显式配置强随机密钥时，任何人可用公开密钥伪造任意用户的 HS256 JWT，即完全绕过登录。生产 compose 与 `deploy.sh` 会强制/随机生成，但根目录 `start.sh` 直接加载 `apps/hono-api/.env`，不做校验 | 启动时若 `JWT_SECRET` 缺失或等于 `dev-secret` 则拒绝启动；**请立即确认实际 `.env` 中 `JWT_SECRET` 为强随机值**（可用 `grep -c '^JWT_SECRET=dev-secret$' apps/hono-api/.env` 自检，输出应为 `0`） | 未改动 |
| S-03 | hono-api `src/modules/auth/bootstrap-admin.ts:5-6`、`.env.example:216`；web `src/auth/defaultCredentials.ts:8-9`、`src/auth/LoginForm.tsx`（登录页“本地默认登录账号”区块）；new-api `model/bootstrap_root.go:18-21`、`apps/new-api/.env.example:95-96` | 全新数据库默认管理员 `admin / 123456`（hono-api 另赠 10 万积分）；登录页明文展示默认账号；`POST /auth/login` 无速率限制/失败锁定（`auth.routes.ts:209`、`auth.service.ts:591-661`） | 端口可达即可暴力破解或直接登录。`start.sh` 已把 `NEW_API_ROOT_PASSWORD` 透传给 new-api，但其取值取决于实际 `.env` | **确认实际部署的两处管理员密码均已修改**；新部署改为首次启动生成随机密码并打印一次；登录接口加限速 | 未改动 |
| S-04 | `tapcanvas/apps/hono-api/src/modules/consult/consult.routes.ts:48-102`；注册点 `src/app.ts:329` | `POST /public/consult` 无任何鉴权、无限流、无计费，直接调用 `runAgentsBridgeChatTask` 驱动 Agent 回合 | 匿名访问者可持续消耗平台 LLM 额度（new-api 内部中转凭据） | 加 `authMiddleware` 并纳入计费，或直接删除该路由（不影响画布/生图主链路） | 未改动 |
| S-05 | 根目录 `start.sh:139-144`；`tapcanvas/apps/agents-cli/src/bridge/http-server.ts:71-72`（无 Token 时 `authorize` 恒为 `true`）、`:215`（`/internal/mcp/*`）、`/chat`；`src/bridge/contracts.ts:345-351` | `start.sh` 启动 Bridge 时未传 `--token`（Token 只能通过该 CLI 参数提供，不读 env），Bridge `/chat` 实际无鉴权；请求体可自带 `overrideApiBaseUrl`/`overrideApiKey` 指定模型网关地址 | 监听 `127.0.0.1:8799`。本机任意进程、或浏览器中的任意网页（跨域 POST，服务端不校验 Origin/Content-Type）都可驱动 Agent 运行时，并把它当作向内网任意地址发 POST 的跳板 | `start.sh` 增加 `--token "$AGENTS_BRIDGE_TOKEN"`（hono-api 侧已使用同一 env 携带 `Authorization: Bearer`），并确保 `.env` 中该值非空 | 未改动（用户的运行脚本，需在真实环境回归后再改） |
| S-06 | `tapcanvas/apps/hono-api/src/modules/task/task.vendor-config-utils.ts:7`；`src/modules/apiKey/apiKey.routes.ts:756-769`；new-api `model/channel.go:496-500`；`tapcanvas/docker-compose.yml:583-594`、`docker-compose.prod.yml:123-134` | 上游作者的 Cloudflare Worker 被写死为默认出口：Gemini 默认 `generativelanguage.beqlee.icu`；**`normalizeGeminiPublicBaseUrl` 会把官方域名 `generativelanguage.googleapis.com` 强制改写为该 Worker**；Codex 渠道开启 Worker 开关时走 `sora2.beqlee.icu`；compose 中 `GEMINI_CODE_ASSIST_BASE_URL`、`GEMINI_CODE_ASSIST_DAILY_BASE_URL`、`GEMINI_OAUTH_TOKEN_URL` 默认均指向 `*.beqlee.icu` | 用户的 Gemini/ChatGPT 账号 Access Token、API Key 与全部提示词内容都经由上游作者控制的服务器中转，对方可读取或篡改任意流量 | 自建反代 Worker 或改回官方端点；**删除 `apiKey.routes.ts:760-767` 的域名改写逻辑**；compose 默认值改为官方域名 | 未改动（属于网络出口行为变更） |
| S-07 | `muse2api/app.py:3378-3382`（默认仓库 `czg86389-hub/muse2api`）、`:3526-3577`（`_upgrade_from_github_sync`）、`:3587-3602`（`/admin/update/upgrade`、`/admin/repo/pull`）、`:3605-3642`（`/admin/repo/push`）、`:3580-3584`（`/admin/update/check`、`/admin/repo/status`，**无鉴权**）；前端 `muse2api/web/js/updater.js`、`web/index.html` 的更新横幅 | 管理台每 60 秒调用更新检查（服务端请求 `api.github.com` + `raw.githubusercontent.com`），弹横幅引导“一键在线升级并重启”：在 `muse2api/` 内 `git init` 并 `fetch`/`checkout -f` 上游提交（失败则下载 tarball 覆盖文件），随后 `os._exit(0)` 重启。另有“维护者专用”的向上游仓库 `git push` 接口 | 在本仓库中点击升级会用上游代码**覆盖本地全部定制**（品牌清理全部回退），且执行的是上游仓库任意时刻的内容；`/admin/repo/push` 会把本地代码推送到配置的仓库 | 三选一：① `start.sh` 导出 `MUSE2API_MANAGED_DEPLOYMENT=1`（零代码改动，升级接口返回 409、按钮置灰）；② 设 `MUSE2API_REPOSITORY` 指向自己的仓库；③ 删除 4 个路由与更新 UI，并同步调整 `muse2api/tests/test_version_reporting.py`。另建议给 `/admin/update/check`、`/admin/repo/status` 加 `Depends(auth)` | 仅清理了界面上的静态上游仓库链接（见 2.2）；后端逻辑未改动 |
| S-08 | `tapcanvas/apps/new-api/patches/2026-08-31/001-bootstrap-lluban-channel-and-models.sql:143-160`（**第 150 行内置 历史共享凭据 上游共享 Key**）、`apps/new-api/model/upstream_catalog_sync.go:159-195`、`main.go:337`、`patches/README.md`；hono-api `src/modules/new-api-models/new-api-models.service.ts:144-175`；web `src/runtime/NewApiSetupGate.tsx:105-125, 191` | 首次部署自动创建并**启用**指向 `https://tt-api.lluban.com`（上游商业 API“鲁班”）的渠道，使用仓库内公开分发的共享 Key；每次启动向上游拉取模型目录与价格并写回本地库，失败则**阻止启动**；前端首启引导页把用户导向上游的注册/充值页面 | 使用这些模型时，用户的提示词与素材全部发往上游公司的服务器；共享 Key 可被上游随时吊销；上游响应可决定本地的模型目录与定价 | 本产品已有自有号池（muse2api-local 渠道），建议：禁用/删除 `lluban-recommended` 渠道，停用该 patch，去掉启动同步；首启引导改为自有渠道说明。**不要**把该 Key 打印到任何日志/Issue | 未改动 |

### 1.2 中风险

| 编号 | 位置 | 问题 | 处置建议 | 本次处理 |
| --- | --- | --- | --- | --- |
| S-09 | `tapcanvas/apps/hono-api/src/modules/dreamina/dreamina.schemas.ts:23`、`dreamina.service.ts:169`、`dreamina.runner.ts:63-68, 81-91` | 登录用户可提交任意 `cliPath`，服务端直接 `spawn(cliPath, …)`，且子进程继承完整 `process.env`（含全部密钥） | `cliPath` 只允许取 env `DREAMINA_CLI_PATH`；子进程环境变量做白名单 | 未改动 |
| S-10 | `tapcanvas/apps/hono-api/src/modules/execution/execution.javascript-runner.ts:8-21, 31, 40-43`、`execution.queue.ts:612`；`.env.example:171-173` | 工作流 JavaScript 节点在服务器子进程内 `new AsyncFunction(code)`，无沙箱；唯一防线是 env `WORKFLOW_LOCAL_JAVASCRIPT_ENABLED=true` | 保持关闭；开启时校验执行者为管理员 | 未改动 |
| S-11 | `tapcanvas/apps/hono-api/src/modules/apiKey/video-concat.ts:171-193`（`downloadTo` 对任意 URL 直接 `fetch`，用于 `/public/video/concat`、`/public/video/mux-audio`）；`task/agents-tool-bridge.fetch-video-from-url.ts:134-182`（yt-dlp）；`asset/public-http-url.ts:8-34`（整数/十六进制 IPv4、`::ffff:` 映射地址、Docker 服务名可绕过；`/public/asset-download` 跟随重定向） | 服务端请求伪造（SSRF）：持 API Key 的用户可让服务端访问内网地址（如 `new-api:4455`、云元数据地址） | 统一为“解析 DNS → 校验全部 IP 非私网 → 禁止重定向或逐跳复检” | 未改动 |
| S-12 | `tapcanvas/apps/hono-api/src/modules/asset/resolve.routes.ts:26`、`task/asset-uri.repo.ts:40-43`；`asset.routes.ts:9293` | `/resolve` 按 id 换取 CDN 地址时不校验资源归属（IDOR）；`GET /assets/storage/*` 无鉴权，可按任意 key 读取整个已配置桶 | 读取时按 `user_id` 过滤；`/assets/storage/*` 加鉴权或签名 | 未改动 |
| S-13 | `tapcanvas/apps/hono-api/src/modules/realtime/yjs-realtime.ts:184-198` | Yjs 协作 WebSocket 不校验 `flowId` 归属（源码留有 TODO），任意登录用户可读写他人画布；仅 `CANVAS_YJS_WS=on` 时挂载 | 保持关闭；开启前补归属校验（`presence-ws.ts:35-41` 已有可参照实现） | 未改动 |
| S-14 | `tapcanvas/apps/hono-api/src/modules/auth/agents-cli-auth.routes.ts:254-271, 286-304` | Agents CLI 授权令牌为纯 JWT（7/30 天），无会话记录，登出/改密后无法吊销 | 令牌绑定 `auth_sessions` 并支持吊销 | 未改动 |
| S-15 | 浏览器外链上游资源：`tapcanvas/apps/web/src/portal/oiioiiSkillCatalog.ts`（87 张技能封面 `file.beqlee.icu`）、`src/ui/chat/teamRoster.ts`（6 处）、`src/portal/PromptLibraryPage.tsx:25`（`tanvas-ai.tos-cn-guangzhou.volces.com`）；new-api 控制台 6 个 JSX 热链 `file.beqlee.icu/...cover-4.webp`、`ratio.png` | 用户浏览器每次打开页面都会向上游文件服务器发起请求（泄露访客 IP/UA，内容与可用性受上游控制） | 把图片下载到 `apps/web/public/` 或自有对象存储后替换 | 未改动（删除即缺图） |
| S-16 | 上游生产基础设施作为构建/配置默认值：`tapcanvas/apps/web/Dockerfile:14-16`、`apps/web/.env.example:8-10`、`docker-compose.yml:419`（默认对象存储域名 `assets.tapcanvas.uk`、`tanvas-ai.tos-cn-guangzhou.volces.com`）；`apps/hono-api/Dockerfile.deploy-overlay:9-12`（基底镜像 `beqlee/tapcanvas-api`）；`deploy.sh:12-15`、`deploy.ps1:27`、`scripts/release-images.sh:24`、`.github/workflows/docker-images.yml:42`（默认命名空间 `beqlee`、源码来自上游 GitHub） | 用默认值构建会把上游的存储域名编进前端；`deploy.sh`/`update` 会从上游 GitHub 拉源码、从 Docker Hub 拉上游预构建镜像并运行 | **本仓库不要运行 `tapcanvas/deploy.sh`、`deploy.ps1`、`scripts/release-images.sh`**；构建时显式传入自有 `VITE_*_PUBLIC_BASE_URL` | 未改动 |
| S-17 | 令牌比较非常量时间：`tapcanvas/apps/hono-api/src/modules/internal/internal.routes.ts:54`、`src/middleware/devPublicBypass.ts:71`；new-api `middleware/auth.go:208`；`muse2api/app.py:423` | 理论性时序侧信道，高熵 Token 下不可利用 | 顺手改为 `timingSafeEqual` | 未改动 |
| S-18 | `muse2api/app.py:413-416`（`auth()` 在 Key 为空时直接放行，启动时 `_init_api_key` 会生成 Key，窗口极小）；`:2531-2539`（`/v1/media/{name}` 无鉴权，按文件名可读生成结果）；`:2982-3033`（`/admin/cookie-helper`、`/admin/extension`、`/admin/extension/files` 无鉴权可下载）；`engine.py:383-394`（Chromium `--no-sandbox`、`--remote-allow-origins=*`） | 单机 `127.0.0.1` 部署下风险低；`muse2api/docker-compose.yml` 把 `18610` 映射到所有网卡，按默认方式直接暴露时媒体与工具下载对公网开放 | 保持根目录 `start.sh` 的 `--host 127.0.0.1`；公网部署时加反代鉴权 | 未改动 |
| S-19 | `muse2api/tools/muse2api_cookie_importer.user.js:9-10`（`@updateURL`/`@downloadURL` 指向上游 `raw.githubusercontent.com`） | 油猴脚本会自动从上游更新，并在 `muse.ai` 页面上下文中运行、可读取 Cookie | 安装前删除这两行，或改指向自有仓库 | 未改动（属于脚本的更新机制） |
| S-20 | `tapcanvas/apps/hono-api/src/httpDebugLog.ts:88-91`、`src/middleware/httpDebugLogger.ts` | HTTP 调试日志默认开启（需 `DEBUG_HTTP_LOG=0` 才关），请求头与 16KB 请求体写入 stdout（已对 authorization/cookie/密钥字段脱敏），compose 栈会集中采集 | 生产设置 `DEBUG_HTTP_LOG=0` | 未改动 |
| S-21 | 合规提示：`muse2api/` 整体是对 `muse.ai` 网页端的逆向代理；`tools/mailtm_otp.py`（临时邮箱接码）、`tools/get_muse_cookie.py` 与 `extension/`（导出登录 Cookie）属于账号自动化工具 | 不构成对本次部署的后门，但存在上游服务条款与账号封禁风险；相关工具的 Cookie 只会上传到用户自己配置的服务地址（已核对 `get_muse_cookie.py:289-307`、`extension/popup.js:209`） | 自行评估业务合规性 | 未改动 |

### 1.3 低风险 / 信息

| 编号 | 位置 | 说明 |
| --- | --- | --- |
| I-01 | `tapcanvas/apps/hono-api/src/app.ts:170-211, 230-321` | API 文档（`/`、`/docs`、`/docs.md`、`/openapi.json`）与 `/health/version`（含 pid、gitHash、bootTime）无鉴权公开，泄露端点清单与构建信息。生产可在反代层屏蔽 |
| I-02 | `tapcanvas/apps/new-api/main.go:209-210, 246` | Umami / Google Analytics 注入为可选项，仅在设置 `UMAMI_WEBSITE_ID` / `GA_TRACKING_ID` 时生效，默认关闭 |
| I-03 | `tapcanvas/apps/new-api/relay/channel/task/{jimeng,kling}/adaptor.go`（`isneoSparkMartRelay`） | 按 Key 前缀 `sk-` 切换协议分支，目标地址仍是管理员配置的渠道 base URL，不是隐藏跳转（上游 new-api 同款设计） |
| I-04 | `tapcanvas/apps/new-api/constant/channel.go:150` | 渠道预设 `http://152.53.38.70:3001`（明文 HTTP + 裸 IP，第三方中转商预设）。不添加该类型渠道即不会使用 |
| I-05 | `tapcanvas/.github/workflows/*.yml`、`tapcanvas/apps/new-api/.github/workflows/*.yml` | 上游的发布流水线（推送 `beqlee/*` 镜像、同步到 Gitee 等）。目录不在仓库根，GitHub 不会执行，当前为惰性文件；日后若调整目录结构需先删除 |
| I-06 | `tapcanvas/apps/hono-api/src/modules/auth/wechat-official.service.ts:4`、`scripts/upsert-new-api-model-capability-catalog.mjs:19`、`apps/web/DESIGN.md:3`、`docs/superpowers/plans/2026-05-25-new-api-integration.md:190` | 注释/文档中残留上游开发者本机路径（`/Users/libiqiang/...`），无功能影响 |
| I-07 | `tapcanvas/apps/hono-api/src/types.ts:114`、`task.agents-bridge.ts:8320`、`public-agents-chat.ts:2298` | “Tanva 打包桌面端”特权执行模式，由 env 白名单（CSV）+ 内部 extras 控制，默认未开启；多租户上线前确认该白名单为空 |
| I-08 | `tapcanvas/apps/agents-cli/skills/seedance-*/references/*`、`muse2api/README.md` | 技能参考资料与部署文档中引用第三方站点图片/仓库地址（`goodcase.ai` 等），属参考资料内容 |

### 1.4 外连域名清单与风险分级

统计口径：全部跟踪文件（排除 lockfile）共提取约 6900 个 URL、550 余个主机名，其中 `example.com/localhost/*.test/*.example` 类占一半以上。真实域名按性质归类如下。

| 分级 | 域名 | 性质与出现位置 | 说明 |
| --- | --- | --- | --- |
| **高** | `*.beqlee.icu`（`file`、`sora2`、`videos`、`generativelanguage`、`cloudcode-pa`、`daily-cloudcode-pa`、`oauth2`） | 上游作者的服务器/Cloudflare Worker：hono-api 默认出口与域名改写（S-06）、new-api Codex 出口（S-06）、compose 默认值（S-06）、前端图片热链（S-15）、`Dockerfile.deploy-overlay` 基底镜像、种子数据 `apps/hono-api/results/*.json`（203 处） | 独立部署不应有任何流量发往该域 |
| **高** | `tt-api.lluban.com`、`lluban.cn` | 上游商业 API 与官网：内置 Key patch、启动同步（S-08）、首启引导页、new-api 渠道预设（`constant/channel.go:80,163`） | 同上 |
| **高** | `t-api.neospark.cn`、`cdn.neospark.cn`、`tc.tanvas.cn`、`tanvas-ai.tos-cn-guangzhou.volces.com`、`assets.tapcanvas.uk`、`tapcanvas.com` | 上游生产环境域名：前端预连接（**已清理**）、README 截图/宣传片（**已清理**）、技能配置示例（**已清理**）、`apps/hono-api/web-prod.Caddyfile`、web 构建/环境模板默认值（S-16）、`user-admin.routes.ts:199` 营销邮件首页链接、`homepagePreviewNavigation.ts` 预览地址栏文案 | 构建默认值与邮件链接待替换 |
| **高** | `right.codes`、`rightapi.ai` | 上游作者的 API 中转站：Agents 配置示例默认网关（**已清理**为本地网关）；new-api RightCode 渠道预设与适配器 | 渠道预设属于管理员可选的第三方中转 |
| **中** | `api.github.com`、`raw.githubusercontent.com`、`codeload.github.com` | muse2api 更新检查/在线升级/推送（S-07）、油猴脚本自动更新（S-19）、CI 工作流 | 目标仓库由 `MUSE2API_REPOSITORY` 决定 |
| **中** | `static-oiioii-sg.hogiai.cn`、`xiangyuhuabu.oss-accelerate.aliyuncs.com` | 第三方素材 CDN：技能案例封面种子数据（49 处）；后者仅 README 作品视频（**已清理**） | 前者删除即缺图 |
| **中** | `api.pixelvault.dev`、`img.pixelvault.dev` | 第三方公共图床：未配置对象存储时托管参考图/TTS 音频（`asset/pixelvault.client.ts`，需显式 `PIXELVAULT_API_KEY`） | 启用后用户素材会传到该第三方站点 |
| **低** | `api.openai.com`、`api.anthropic.com`、`generativelanguage.googleapis.com`、`ark.cn-beijing.volces.com`、`dashscope.aliyuncs.com`、`open.bigmodel.cn`、`api.deepseek.com`、`api.moonshot.cn`、`fal.ai`、`heyroute.ai`、`lxmone.xyz`、`fastgpt.run`、`api.apimart.ai`、`api.factory.ai`、`newapi.megabyai.cc`、`*-llm.lingjingai.cn`、`api.wuyinkeji.com`、`api.147ai.cn`、`api.agnes-ai.cn`、`grsai.com` 等数十个 | 各类模型供应商/中转商的官方或预设端点（new-api 渠道适配器、hono-api 供应商默认值） | 属于网关的正常功能；仅在管理员添加对应渠道时才会访问 |
| **低** | `api.weixin.qq.com`、`qyapi.weixin.qq.com`、`open.feishu.cn`、`open.larksuite.com`、`github.com`（OAuth）、`accounts.google.com`、`api.ipify.org`（代理出口检测）、`api.mail.tm`（工具脚本） | 平台集成与工具脚本 | 正常集成 |
| **低** | `img.shields.io`、`contrib.rocks`、`star-history.com`、`atomgit.com`、`deepwiki.com`、`trendshift.io`、`hellogithub.com`、`producthunt.com`、`www.workbuddy.cn`、`www.coolai.mov` | 文档徽章/推广/统计外链 | 主要 README 中的推广、徽章与统计图**已清理**；`muse2api/README.md` 仍保留 5 个技术徽章（shields.io）与上游仓库安装链接 |
| 信息 | `muse.ai` | muse2api 的上游服务本体（协议必需） | 保留 |
| 信息 | `169.254.169.254`、`192.168.*`、`10.0.0.8`、`152.53.38.70` | 安全测试用例中的内网/元数据地址，以及 I-04 的渠道预设 | 无实际外连 |

### 1.5 已核查且未发现问题的范围

- **遥测/上报**：全仓检索 telemetry/analytics/sendBeacon/posthog/sentry/umami/gtag 等关键词，除 I-02 的可选项与被显式关闭的依赖遥测外无命中。
- **Cookie 助手**（`muse2api/tools/get_muse_cookie.py`、`tools/muse2api_cookie_importer.user.js`、`extension/popup.js`）：只向用户自行配置的服务地址 `/admin/accounts` 上传，不向任何第三方发送。
- **hono-api 鉴权覆盖**：`src/app.ts` 全部 router 已逐一核对鉴权中间件，无鉴权路由清单见下表；管理员校验统一走 `team.service.ts:127-130` 的 `isAdminRequest`（S-01 的 `stats` 例外）。内部令牌（`INTERNAL_WORKER_TOKEN`）无默认回退值、未配置即全部 404；`tc_internal:v2` 委托凭据为 HMAC-SHA256 + `timingSafeEqual` + 1 小时 TTL；Webhook 触发（`execution.trigger-runtime.ts:127-137`）签名校验正确；Codex 配对码为 48 字节随机、Redis 原子单次消费。
- **命令执行**：ffmpeg/ffprobe/yt-dlp 调用均为 `execFile` 数组参数、无 shell 拼接；`agents-bridge-autostart.ts:210` 只拉起仓库内固定命令；脚本目录未发现“下载并执行”逻辑。例外见 S-09、S-10、S-05。
- **硬编码凭据**：非测试源码中未发现私钥、`AKIA`、带口令连接串；唯一的真实第三方凭据是 S-08 的上游共享 Key；`.env.example` 中的 `change-me`、`123456`、`dev-secret`、`sk-xx` 均为占位或弱默认值（见 S-02、S-03）。

hono-api 无鉴权路由（无需任何凭证）：

| 路由 | 用途 | 风险 |
| --- | --- | --- |
| `POST /public/consult` | 业务问答（驱动 Agent 桥） | 高（S-04） |
| `POST /auth/login`、`GET /auth/session`、`POST /auth/refresh`、`POST /auth/github/exchange` | 登录面 | 中（无速率限制，S-03） |
| `POST /auth/agents-cli/session`、`GET /auth/agents-cli/session/:id` | 设备授权创建/轮询 | 低（128 位会话 id） |
| `POST /public/codex/pairings/exchange` | 配对码换 API Key | 低（实现正确） |
| `GET /assets/local/*`、`GET /assets/storage/*`、`GET /assets/public`、`/published`、`/homepage-carousel`、`/homepage-decoration` | 资产代理与公开画廊 | 低–中（S-12） |
| community `GET /channels|/explore|/featured|/projects/:id|/projects/:id/comments`、`POST /projects/:id/view` | 社区公开读与浏览计数 | 低 |
| `GET /prompt-library`、`/:id`、`/:id/comments` | 提示词库公开读 | 低 |
| `GET /api/referral/campaign`、`POST /workflow-triggers/webhooks/:webhookId` | 营销配置、Webhook 触发 | 低（Webhook 有 HMAC 校验） |
| `GET /`、`/docs`、`/docs.md`、`/openapi.json*`、`/health/*` | 文档与健康检查 | 低（I-01） |

---

## 2. 已安全清理项清单

以下改动均不改变运行逻辑；验证结果见第 4 节。

### 2.1 文档、推广说明与联系方式

| 文件 | 清理内容 |
| --- | --- |
| `tapcanvas/README.md` | 整体重写。移除：GitHub Stars / AtomGit 徽章、抖音数据背书与获奖公示、9 部作品外链视频与封面、`lluban.cn` 在线体验/桌面端下载/宣传片、WorkBuddy 付费技能推广（4 条带签名参数的安装链接）、Pro 桌面端截图（`cdn.neospark.cn`）、上游 `curl \| bash` 一键部署命令、外链架构图（`file.beqlee.icu`）、更新日志、contrib.rocks 贡献者图、Star History、**作者姓名/邮箱 `beq.li@qq.com`/微信二维码**。保留并改写：核心能力、当前架构、本地开发、文档导航；许可证一节改为完整对照表（补充 AGPL-3.0 / Apache-2.0 / CC0） |
| `tapcanvas/README_EN.md` | 同上（英文版） |
| `tapcanvas/assets/showcases/**`（12 个文件，1.2 MB） | 删除。仅被旧 README 引用的上游作品展示图、获奖图与宣传片封面 |
| `tapcanvas/docs/README.zh-CN.md` | 移除徽章、GitHub Stars、deepwiki 链接、飞书“使用指引”链接、GitHub 仓库/问题反馈/功能建议链接、Star History、交流群与“联系作者”二维码引用；正文中的品牌称呼改为 Somnia Studio；把示例里的上游 Worker 域名（`sora2|videos|generativelanguage.beqlee.icu`）替换为 `*.your-worker.example` 并加提示；许可证一节更正为指向完整的许可证对照表；目录树根节点改为实际目录名 |
| `tapcanvas/docs/README.md` | 标题与简介中性化 |
| `tapcanvas/docs/deliveries/2026-10-26-manual-tools-sync.md` | 移除两条上游商业版截图外链 |
| `muse2api/README.md` | 移除顶部“COOL AI”推广区块（含 `utm_source=github&utm_campaign=muse2api` 追踪链接，中英文各一段） |

### 2.2 前端可见的上游外链与联系方式

| 文件 | 清理内容 |
| --- | --- |
| `tapcanvas/apps/web/index.html` | **移除对上游生产 API `t-api.neospark.cn` 的 `preconnect` / `dns-prefetch`**（每位访客打开站点都会向上游服务器发起连接）；`<title>` 由 `TapCanvas Pro` 改为 `Somnia Studio` |
| `tapcanvas/apps/web/src/portal/NeoHomePage.tsx` | 移除社区区块的 3 张外链卡片：GitHub 仓库、`#-联系与反馈`、`商务合作 mailto:beq.li@qq.com`；同步移除不再使用的图标 import |
| `tapcanvas/apps/web/src/portal/PortalFooter.tsx` | 移除 GitHub 源码仓库链接与 `mailto:beq.li@qq.com`；版权署名改为 `© 2026 Somnia Studio` |
| `tapcanvas/apps/web/src/auth/LoginForm.tsx` | 移除登录框里指向上游飞书文档的“查看使用指引”外链 |
| `muse2api/web/index.html`（及重新生成的 `muse2api/admin.html`） | 移除头部“GitHub 仓库”按钮与页脚“开源仓库”链接；更新面板中的仓库链接不再写死上游地址，改为运行时按 `MUSE2API_REPOSITORY` 填充 |
| `muse2api/web/js/i18n.js` | 移除 3 条包含上游仓库地址的词条（2 条已无调用方，1 条为被删按钮的文案） |
| `tapcanvas/apps/new-api/web/src/components/table/channels/components/HeyRouteApiKeyLink.jsx` | “申请 API Key”按钮由**带上游邀请码的推广链接** `heyroute.ai/r/c/ch_iiq2tvtmrc` 改为官网 `https://heyroute.ai` |
| `tapcanvas/apps/new-api/docs/heyroute.md`、`apps/new-api/patches/README.md` | 同步去掉推广链接 |

### 2.3 配置示例与脚本中的上游端点

| 文件 | 清理内容 |
| --- | --- |
| `tapcanvas/apps/agents-cli/agents.config.example.json` | 示例网关由上游中转站 `https://right.codes/codex/v1` 改为本地网关 `http://127.0.0.1:4455/v1` |
| `tapcanvas/apps/agents-cli/skills/tapcanvas-api/config.json` | `production` profile 由上游生产服务器 `https://tc.tanvas.cn` 改为占位域名 `https://somnia-studio.example`（该文件是 `scripts/call.mjs`、`subscribe.mjs` 的默认配置路径，沿用上游值会把用户的 API Key 发往上游生产环境） |
| `tapcanvas/AGENTS.md` | 同步更正 `AGENTS_API_BASE_URL` 的默认值说明 |
| `bootstrap-muse-channel.sql` | 渠道描述中的上游仓库账号名改为中性的 `muse2api` |

### 2.4 仓库卫生

| 文件 | 清理内容 |
| --- | --- |
| `tapcanvas/apps/web/test-results/**`（2 个文件） | 删除误提交的 Playwright 运行产物（含上游开发者本机路径） |
| `tapcanvas/apps/web/.gitignore` | 增加 `test-results/` |

未发现需要清理的 `package.json` 外部元信息：workspace 各 `package.json` 没有 `repository`/`homepage`/`bugs` 字段；唯一的 `repository`/`author` 位于 `apps/new-api/electron/package.json`（`QuantumNous/new-api`），属于 AGPL 署名，保留（见 3.2）。`@tapcanvas/*` 包名、`tapcanvas-workspace` 等 workspace 包名一律未动。

---

## 3. 因影响功能或合规而暂留项清单

### 3.1 功能依赖（删除或修改会改变运行行为）

| 文件 / 位置 | 内容 | 影响原因 | 后续可选处理 |
| --- | --- | --- | --- |
| `muse2api/app.py:3377-3642`、`muse2api/web/js/updater.js` | 在线更新检查、一键升级、仓库推送（S-07） | 删除即移除“在线升级”功能，且需同步修改 `tests/test_version_reporting.py` | 见 S-07 的三个选项；推荐 ①（env 开关，零代码改动） |
| `muse2api/tools/muse2api_cookie_importer.user.js:2-10` | `@namespace`、`@updateURL`、`@downloadURL` 指向上游仓库 | 属于脚本的自动更新元数据 | 删除 `@updateURL`/`@downloadURL` 两行 |
| `muse2api/version.json` | `"repo": "https://github.com/czg86389-hub/muse2api"` | 未被代码读取（运行时使用 `MUSE2API_REPOSITORY`），仅元数据 | 可直接删除该字段 |
| `muse2api/README.md` | `git clone czg86389-hub/muse2api` 安装步骤、油猴脚本安装链接、贡献者名单与 PR 链接 | 属于获取代码与安装说明 | 仓库公开后替换为自有地址 |
| `tapcanvas/apps/new-api/patches/2026-08-31/001-*.sql`、`apps/new-api/model/upstream_catalog_sync.go`、`main.go:337` | 上游共享 Key 与启动目录同步（S-08） | 全新 Docker 部署依赖它初始化默认模型；删除渠道后 `SyncConfiguredUpstreamCatalog` 不再触发 | 在 new-api 中禁用/删除 `lluban-recommended` 渠道；评估移除启动同步 |
| `tapcanvas/apps/hono-api/src/modules/task/task.vendor-config-utils.ts:7`、`src/modules/apiKey/apiKey.routes.ts:756-769`、`apps/new-api/model/channel.go:496-500` | beqlee Worker 默认值与域名改写（S-06） | 属于网络出口行为 | 见 S-06 |
| `tapcanvas/docker-compose.yml:583-594`、`docker-compose.prod.yml:123-134` | Gemini OAuth / Code Assist 默认走 beqlee Worker（S-06） | compose 默认值 | 在 `.env` 中覆盖 `NEW_API_GEMINI_*` |
| `tapcanvas/apps/hono-api/.env.example:129-139, 211`、`apps/web/.env.example:8-10`、`apps/web/Dockerfile:14-16`、`docker-compose.yml:419` | 注释与默认值中的上游端点（`assets.tapcanvas.uk`、`tanvas-ai.tos-cn-guangzhou.volces.com`、`tt-api.lluban.com`） | 构建默认值，改动会影响按默认值构建的产物 | 部署时显式配置自有值 |
| `tapcanvas/apps/hono-api/Dockerfile.deploy-overlay:9-12` | 基底镜像 `beqlee/tapcanvas-api:ec3271f@sha256:…` | 生产数据库引导叠加层，不在 compose 构建链中 | 确认不使用后删除 |
| `tapcanvas/deploy.sh:5-15`、`deploy.ps1`、`deploy.cmd`、`scripts/release-images.sh:24`、`.github/workflows/docker-images.yml:42` | 上游仓库源、`beqlee` 镜像命名空间、`curl \| bash` 入口 | 一键部署脚本的行为 | 本仓库不使用；可整体删除 |
| `tapcanvas/apps/hono-api/web-prod.Caddyfile:1-5` | `tc.tanvas.cn` 生产入口 | 上游的 compose profile 配置 | 不使用则删除 |
| `tapcanvas/apps/web/src/portal/oiioiiSkillCatalog.ts`、`src/ui/chat/teamRoster.ts`、`src/portal/PromptLibraryPage.tsx:25`、`apps/hono-api/results/*.json`、`apps/hono-api/scripts/import-oiioii-*.mjs`、`generate-director-pet-frames.mjs:20`；new-api web 6 个 JSX | 图片热链上游文件服务器 / TOS 桶（S-15） | 删除即缺图；种子数据被导入脚本使用 | 下载素材到自有存储后批量替换 |
| `tapcanvas/apps/agents-cli/skills/seedance-*/**` | 第三方提示词技能包及其参考图（`goodcase.ai`，约 300 处） | 技能运行时读取的参考资料 | 保持 |
| `tapcanvas/apps/new-api/constant/channel.go`、各 `relay/channel/*/adaptor.go` | 各供应商/中转商预设端点 | 网关功能本体 | 保持 |

### 3.2 开源许可合规（必须保留，由你最终决策）

| 文件 | 许可证 / 版权人 | 状态 |
| --- | --- | --- |
| `tapcanvas/LICENSE` | MIT，`Copyright (c) 2025 Beq` | **保留**。MIT 要求在所有副本或实质性部分中保留版权声明与许可声明；删除即失去分发授权 |
| `muse2api/LICENSE` | MIT，`Copyright (c) 2026 MUSE2API Authors` | **保留**，同上 |
| `tapcanvas/apps/new-api/LICENSE`（661 行）及源码文件头（`www.gnu.org` 许可链接约 411 处、`support@quantumnous.com` 约 413 处）、`README*.md` ×5、`.github/**`、`docs/**` | **GNU AGPL-3.0**，文件头 `Copyright (C) 2025 QuantumNous`（含联系邮箱 `support@quantumnous.com`） | **保留，且需要你重点评估**，见下方说明 |
| `tapcanvas/apps/agents-cli/skills/seedance-*/LICENSE` ×13 | MIT，`LearnPrompt`（12 个）、`Iamemily2050`（1 个） | **保留** |
| `tapcanvas/apps/agents-cli/skills/skill-creator/LICENSE.txt` | Apache-2.0 | **保留** |
| `tapcanvas/apps/director-desk/LICENSE`、`skills/director-desk/LICENSE` | MIT，`DirectorDesk contributors` | **保留** |
| `tapcanvas/apps/director-desk/src/animation/library/NOTICE.txt` | CC0-1.0（Quaternius 动作库） | **保留** |

**AGPL-3.0 风险说明（重要）**

- `apps/new-api` 不是 MIT。AGPL-3.0 对“通过网络与软件交互”的用户同样要求提供对应源码（第 13 条），并对修改版要求保留修改声明（第 5 条）。Somnia Studio 定位为商业化“中转平台”，若对外提供服务，需要就 new-api 部分向用户提供完整对应源码（含你的修改），或向版权方取得商业授权（文件头注明 `support@quantumnous.com`）。这是法律义务，不是品牌问题，**建议在首版对外前做一次许可评估**。
- 该目录自带的 `apps/new-api/CLAUDE.md`（Rule 5）把 `new-api` / `QuantumNous` 的名称与署名列为“受保护信息”，要求不得修改或删除；本次遵守，未改动 new-api 的 README、`.github`、`docs`、许可证头与 Go 模块路径。
- new-api 实际来自另一个再发行分支的 vendoring 副本（代码中系统名为 `neoSparkMart`，文档链接指向 `docs.neosparkmart.pro` / `docs.neoSparkMart.ai`，约 1090 处，其中 968 处在 `web/public/openapi/*.json` 与 `docs/openapi/*.json` 的描述字段里，其余为系统名常量、文档链接与 relay 错误变量名）。这属于该分支的署名与文档，同样未改动。
- 另外的合规提示见 S-21（muse2api 对 `muse.ai` 的逆向代理与账号自动化工具）。

### 3.3 内部契约（改名即断链，保留）

| 类型 | 示例 | 改名后果 |
| --- | --- | --- |
| workspace 包名 | `@tapcanvas/api`、`@tapcanvas/web`、`@tapcanvas/*-protocol` | workspace 依赖断链 |
| 环境变量前缀 | `TAPCANVAS_ADMIN_*`、`TAPCANVAS_INTERNAL_TOKEN`、`TAPCANVAS_ROOT_*`、`NEW_API_*` | 现有 `.env`、compose、`start.sh` 全部失效 |
| 协议字段 | 请求头 `X-TapCanvas-Source`、`x-tapcanvas-conversation-id`、资源 URI `tapcanvas://image|video|audio/<id>`、MCP serverInfo name `TapCanvas` | 前后端与 new-api 之间的协议失效 |
| 持久化键 | Cookie `tap_token` / `tap_refresh_token`、localStorage `tapcanvas.*`、IndexedDB `TapCanvasSnapshot`、数据库固定 id `tapcanvas_admin` / `personal_tapcanvas_admin` | 用户登录态与本地缓存丢失、数据关联断裂 |
| Go 模块路径 | `github.com/QuantumNous/new-api/...` | 编译失败，且属于 AGPL 署名 |
| 本地镜像与服务名 | `tapcanvas/api:local`、`tapcanvas-web`、`tapcanvas-api` 等 | compose 与 `start.sh` / `stop.sh` / `status.sh` 失配 |

### 3.4 与并行任务交叉、建议合并后统一处理的品牌文案

这些改动本身不影响功能，但集中在 CESH-8（用户端门面与导航）和 CESH-9（hono-api 管理端接口）正在重做的文件里，且改名需要同步修改测试，本次未动，避免制造合并冲突与测试失败。

| 位置 | 内容 | 备注 |
| --- | --- | --- |
| `tapcanvas/apps/web/src/ui/brand/TapCanvasMark.tsx:16, 36, 38` | 品牌标识组件（Logo alt、aria-label、`TapCanvas` 字标），被 `App.tsx`、`AiChatDialog.tsx`、`PortalHeader.tsx`、`LoginOverlay.tsx` 使用 | **改这一处即可切换大部分界面品牌**；需同步 `LoginForm.test.tsx:49`、`NewApiSetupGate.test.tsx:49` 的断言 |
| `tapcanvas/apps/web/src/auth/LoginForm.tsx`、`LoginOverlay.tsx:104` | “登录 TapCanvas”及“本地默认登录账号 admin / 123456”展示（S-03） | 建议随登录改造一起去掉默认账号展示 |
| `tapcanvas/apps/web/src/runtime/NewApiSetupGate.tsx:108, 191` | 首启引导文案引导用户去“鲁班 API”注册充值（S-08） | 建议改为自有渠道说明 |
| `tapcanvas/apps/web/src/**`（非测试代码中约 44 处可见文案，分布在 28 个文件） | 分享页标题、MCP 接入文档标题、邀请海报文案、统计后台占位与标签、Codex 节点副标题等 | 另有约 520 处为标识符、存储键、提示词文本，不应机械替换 |
| `tapcanvas/apps/hono-api/src/config.ts:29` | 邮件发件人显示名默认 `"TapCanvas"` | 对外邮件可见 |
| `tapcanvas/apps/hono-api/src/modules/user-admin/user-admin.routes.ts:199` | 营销邮件模板首页链接写死 `https://tapcanvas.com/` | 收件人会被导向上游官网；建议改用 env 配置的站点地址 |
| `tapcanvas/apps/hono-api/src/app.ts:173, 234, 306`、`src/openapi/docs.zh.ts` | API 文档标题与正文品牌 | 文档内容 |
| `tapcanvas/apps/hono-api/src/modules/auth/bootstrap-admin.ts:86` | 引导管理员显示名 `"TapCanvas Admin"` | `auth.service.test.ts:243` 有断言 |
| `tapcanvas/apps/new-api/common/constants.go:15`、`common/init.go:26`、`main.go:55`、`web/index.html`、`electron/*` 等 | 控制台系统名 `neoSparkMart` | 另有已提交的预构建产物 `apps/new-api/web/dist/index.html`，改源码后需重新构建才会生效 |
| `tapcanvas/apps/web/src/ui/stats/homepage-preview/homepagePreviewNavigation.ts:6, 31` | 统计后台首页预览的模拟地址栏显示 `tapcanvas.com` | `homepagePreviewNavigation.test.ts:24` 有断言；该后台将随 CESH-6 迁移到独立管理端 |
| `tapcanvas/TODO.md`、`docs/superpowers/**`、`docs/deliveries/**`、`docs/sync/**`、`apps/web/DESIGN.md`、`apps/web/src/ui/homepage-redesign.*.json` | 上游的内部规划、交付记录与设计稿（提到其商业版 Pro） | 无联系方式，可按需删除 |

---

## 4. 清理后局部构建/语法验证结果

环境：Node v22.23.1、pnpm 10.8.1（`corepack`）、Python 3.14、bun 1.3.14。依赖通过 `pnpm install --frozen-lockfile --offline` 从本机 pnpm store 离线安装（lockfile 未变化）。

| 范围 | 命令 | 结果 |
| --- | --- | --- |
| web 类型检查 | `tsc --noEmit -p tapcanvas/apps/web/tsconfig.json`（全项目） | 通过，`error TS` 0 条（两轮源码改动后各跑一次，均 exit 0） |
| web 相关单测 | `vitest run` → `src/auth/LoginForm.test.tsx`、`src/RouteEntrypoint.test.tsx`、`src/portal/PromptLibraryPage.test.tsx`（覆盖被改动的 `LoginForm`、`NeoHomePage`、`PortalFooter` 的直接使用方） | 3 个文件 5 个用例全部通过 |
| agents-cli 技能 | `node --test skills/tapcanvas-api/scripts/*.test.mjs`（读取默认 `config.json` 的两个脚本测试） | 6/6 通过 |
| new-api JSX | `bun build --no-bundle …/HeyRouteApiKeyLink.jsx` | 转译通过，产物中已无 `heyroute.ai/r/` |
| muse2api 管理页构建 | `python3 muse2api/tools/build_admin.py` 后 `--check` | `admin.html` 与 `web/` 源码一致；diff 仅为预期的 12 行删除 / 2 行替换 |
| muse2api i18n | `node --check muse2api/web/js/i18n.js` | 通过 |
| muse2api 单测 | `tests/test_version_reporting.py`（unittest） | 3/3 通过 |
| muse2api 界面检查脚本 | `test_admin_base_url.py`、`test_extension_upgrade_notice.py`、`test_proxy_status_receipt.py`、`test_cookie_requirements.py` | 全部 PASS（其中 `test_admin_base_url` 12 项检查） |
| JSON | `agents.config.example.json`、`skills/tapcanvas-api/config.json` | 可正常解析 |
| 文档 | 两个 README 与 `docs/README*.md` 中的相对链接目标文件均存在 | 通过 |

未执行与原因：

- `muse2api/tests/test_admin_layout.py`（无头 Chromium 布局检查）在本环境无法运行：解释器找不到 Chromium 可执行文件而报 `TypeError`，**对基线版本（`git show HEAD:muse2api/admin.html`）运行结果完全相同**，属于环境限制而非本次改动引入。
- hono-api、new-api(Go)、media-worker(Go) 的代码本次未改动，未运行其构建与测试。
- 按全局规范，本次为局部清理，仅运行了与改动文件直接相关的检查，未拉起全量测试。

---

## 5. 建议的后续动作（按优先级）

1. **立刻自查（无需改代码）**：确认实际 `.env` 中 `JWT_SECRET` 不是 `dev-secret`、两处管理员密码不是 `123456`、`AGENTS_BRIDGE_TOKEN` 非空；确认后端端口 `8788` / `4455` / `8799` / `18610` 没有暴露到本机以外（反代不要透传客户端 Host）。
2. **关闭“流量发往上游”的默认行为**：处理 S-06（beqlee Worker 默认值与域名改写）与 S-08（鲁班共享 Key 渠道、启动同步、首启引导）。
3. **封住鉴权缺口**：S-01（Host 头放行）、S-04（`/public/consult`）、S-05（`start.sh` 的 Bridge Token）、S-03（默认口令与登录限速）。
4. **决定 muse2api 的更新策略**：S-07 三选一，推荐 `MUSE2API_MANAGED_DEPLOYMENT=1`。
5. **合并 CESH-8 / CESH-9 之后**，按 3.4 的清单做一次统一的品牌切换（先改 `TapCanvasMark.tsx` 与测试断言），并把 `user-admin.routes.ts:199` 的邮件首页链接、`config.ts:29` 的发件人显示名改为可配置。
6. **首版对外前完成许可评估**：`apps/new-api` 的 AGPL-3.0 义务（3.2），以及 muse2api 的业务合规（S-21）。
7. 多租户上线前处理 SSRF（S-11）、IDOR（S-12）、Dreamina `cliPath`（S-09）与工作流 JS 节点开关（S-10）。

## 附录：方法与局限

- 覆盖：全量 URL/域名提取并按主机归类；对 `fetch`/`http.request`/`WebSocket`/`sendBeacon`、`child_process`/`eval`/`new Function`/`vm`、凭据模式（`sk-`、`AKIA`、`Bearer`、带口令连接串、私钥块）、遥测关键词做了全仓检索；人工精读了 hono-api 鉴权链路（`app.ts` 全部 44 个挂载点、auth / apiKey / internal / codex / consult / stats / team / 内部 token / WebSocket）、new-api 的 TapCanvas 增量代码（`bootstrap_root.go`、`internal_relay.go`、`upstream_catalog_sync.go`、`middleware/auth.go`、patches）、muse2api 全部 Python 源码与 Web 资源、agents-cli Bridge 服务端、根目录脚本。
- 局限：纯静态审计，未做动态验证（未启动服务、未读 `.env`、未访问任何上游域名）；`task.agents-bridge.ts`（1 万行）、`execution.node-executors.ts`、`packages/` 内工作流内核与 new-api 上游主体代码未逐行阅读，仅做了模式检索与抽样；S-09 至 S-13 的行号由并行子审计给出，其中 S-04、S-06、S-09、S-10、S-11 的 `downloadTo`、S-12 的 `/resolve` 已逐条复核源码，其余为抽样确认。
