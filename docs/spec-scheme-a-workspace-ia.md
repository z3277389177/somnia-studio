# Somnia Studio 方案 A：双轨分轨工作区信息架构规格说明

任务编号 `CESH-20`。本文件是方案 A 的落地规格，进度勾选在仓库根目录 `roadmap.md`。

> **历史落地规格**：本文件是 CESH-20 落地时（2026-12）的方案 A 规格快照，已全部交付并合入。其中「更新日志」入口（底部停靠区与 4.5 节 `ChangelogLauncher`）已随 CESH-72 整体删除，「账户」入口已随 CESH-26 收归右上角账户菜单；其余导航、会话持久化与资产库设计仍是现行实现。现行功能清单以 `spec.md` 顶部为准。

## 1. 背景与决策

用户端此前有三处歧义：对话历史藏在首页右上角的抽屉里；`/canvas` 叫「项目管理」，与轻量对话创作混淆；上传的参考图与生成的图片、视频散落在「生成记录」和画布里，没有一个统一的入口。

负责人已拍板采用 **方案 A（双轨清晰分轨 + Codex 式左侧栏常驻对话线程 + 独立资产库）**：

| 轨道 | 入口 | 职责 |
| --- | --- | --- |
| 轻量创作 | 「创作对话」`/home` | 对话、生图、生视频，一条消息流说完一件事 |
| 深度编排 | 「我的画布」`/canvas` | 节点式无限画布、画布目录与画布模板 |
| 素材沉淀 | 「我的资产库」`/assets` | 当前用户全部上传参考图与生成结果 |

三条轨道之间用两个动作打通：资产库 / 对话 →「转入画布」，资产库 →「带进新对话」。

## 2. 本期边界

### 本期交付

1. 左侧栏常驻「最近对话」：新建、切换、重命名、删除。
2. 对话内富媒体完整持久化：用户参考图、对话正文、生图 / 生视频结果，刷新后原位恢复。
3. `/canvas` 正名为「我的画布」。
4. 新增独立页面「我的资产库」（`/assets`）。
5. 对话态顶栏与生成媒体卡提供「转入画布」。

### 本期不做

- 不实现方案 B 的「项目大容器工作空间」（单项目挂多条对话、独立项目资产与角色 / 世界观设定），只写入 `roadmap.md` 作为桌面端后备特性。
- 不改动 `admin-web/` 与 `muse2api/`。
- 不改造画布大文件预签名直传（`/assets/upload/presign`、`/commit`）。
- 不新增数据表或消息表字段：富媒体复用 `public_chat_messages.assets_json`，只在 `public_chat_sessions` 上补一列可空的 `title`。

## 3. 后端接口与数据（`tapcanvas/apps/hono-api`）

全部挂在 `memoryRouter` 下，需登录，并按 `userId` + 首页会话键 `^(home:)?<uuid v4>$` 隔离；不满足首页键形态的会话键一律按不存在处理（`404`）。响应带 `Cache-Control: private, no-store`。

| 方法与路径 | 用途 | 入参 | 响应 |
| --- | --- | --- | --- |
| `GET /memory/home-sessions` | 最近对话列表 | — | `{ items: [{ sessionId, sessionKey, updatedAt, firstUserMessage, title }] }`，最多 30 条，`updated_at DESC` |
| `GET /memory/home-sessions/:sessionKey` | 会话详情 | — | `{ sessionId, sessionKey, updatedAt, messages }`，每条 `message` 带 `assets`；生成回合的两条消息额外带 `generationKind: image \| video` 与 `clientTurnId` |
| `PATCH /memory/home-sessions/:sessionKey` | 重命名 | `{ title }`，trim 后 1–120 字符 | 更新后的会话摘要；`400` 标题非法，`404` 不存在 |
| `DELETE /memory/home-sessions/:sessionKey` | 删除 | — | `204`；`404` 不存在 |
| `POST /memory/home-sessions/:sessionKey/turns` | 写入一次生图 / 生视频的结果 | 见下 | `{ sessionId, sessionKey, updatedAt, userMessageId, assistantMessageId }` |

### 3.1 会话标题

`ensurePublicChatSessionSchema` 幂等执行 `ALTER TABLE public_chat_sessions ADD COLUMN IF NOT EXISTS title TEXT`。`title` 为空表示用户没有改过名，前端回退到 `firstUserMessage`。

### 3.2 删除

在一个事务里依次删除该用户该会话的 `public_chat_turn_runs`、`public_chat_messages`、`public_chat_sessions` 三张表的关联行，条件都带 `user_id` 与 `session_id`。会话作用域的记忆摘要与执行轨迹不在本期清理范围内。

### 3.3 生成回合落库

`POST /memory/home-sessions/:sessionKey/turns` 的请求体：

| 字段 | 约束 | 说明 |
| --- | --- | --- |
| `clientTurnId` | 1–120 字符，必填 | 幂等键。同一键重复提交只保留最后一次结果，所以「重试」会用新结果替换旧的失败记录 |
| `kind` | `image \| video`，必填 | 创作模式 |
| `prompt` | 1–4000 字符，必填 | 用户提示词 |
| `status` | `succeeded \| failed`，必填 | 任务的终态 |
| `referenceImages` | http(s) 地址，最多 12 个 | 用户本轮提交的参考图 |
| `modelKey` / `taskId` | 可选 | 模型与任务标识，写进结果资产 |
| `assets` | `succeeded` 时至少 1 项，最多 24 项 | `{ type, url, thumbnailUrl?, title? }` |
| `message` | `failed` 时必填，最多 2000 字符 | 失败原因 |

处理方式：

- 会话不存在时创建（前端在发起生成时就会生成 `home:<uuid>` 并同步到地址栏，此时服务端还没有这行会话）。
- 一个事务内写入一对消息：`user`（提示词 + 参考图 `assets_json`）与 `assistant`（结果摘要 + 结果资产 `assets_json`，含 `type` / `url` / `thumbnailUrl` / `title` / `modelKey` / `taskId`）。
- 消息 id 约定为 `home-turn:<kind>:<sha256(userId, sessionKey, clientTurnId)>:<clientTurnId>:{user|assistant}`：摘要保证跨用户、跨会话唯一，保留下来的 `clientTurnId`（限定字母、数字、`_`、`-`，最长 64）让历史恢复后还能认出原来那一轮。写入前先删掉同 id 的旧消息；重试时沿用旧 `user` 消息的 `created_at`，回合在对话里的位置不变。
- 刷新会话的 `updated_at`。

`generationKind` 与 `clientTurnId` 由服务端按上述 id 约定解析后随消息返回。前端把生成回合的回合 id 还原成 `clientTurnId`，于是刷新后的重试仍然走生图 / 生视频，并替换掉原来那条记录，而不是当成对话发送或在对话里多出一条。

### 3.4 对话回合携带参考图

`persistConversationTurn` 新增可选的 `userAssets`，写入 `user` 消息的 `assets_json`。`persistAgentsChatConversationTurn` 只在会话键属于首页会话时，把本轮请求里合法的 `referenceImages`（http(s) 地址）转成资产传入；画布 / 项目会话保持原样，因为公开的「制作过程」面板会把每条消息的 `assets` 渲染成产物。

### 3.5 资产库数据源

直接复用两个现有接口，不在后端加筛选参数，聚合与去重放在前端：

- `GET /assets?limit=<n>&cursor=<n>`：当前用户的资产行，`data.kind` 为 `upload`（上传）或 `generation`（托管的结果）。
- `GET /tasks/inbox?limit=<n>&cursor=<n>`：当前用户的生成任务及其结果资产。

两者都只返回当前用户的数据。前端按 `url` 去重：同一张图既在任务结果里又在资产行里时合并成一条，来源记为「生成」。

## 4. 前端信息架构与交互（`tapcanvas/apps/web`）

延续深色商业版视觉。语义靠图标、布局和交互表达，不在按钮旁堆解释性小字。

### 4.1 左侧导航栏（`PortalSidebar.tsx`）

从上到下：

1. 品牌区与折叠按钮。
2. 顶置主操作 **「+ 新建对话」**：回到 `/home` 的空态创作台。原来这里的「新建画布」入口移除，新建画布统一在「我的画布」页内完成。
3. 主导航：**创作对话**（`/home`）、**我的画布**（`/canvas`）、**我的资产库**（`/assets`）、**作品广场**（`/neo-tv`）。
4. 灵感区：提示词灵感（`/prompts`）、技能与模板（`/skills`）。
5. **最近对话**：登录后常驻，占满导航与底部账户区之间的剩余高度并独立滚动；未登录或侧栏折叠时不渲染。
6. 底部：账户、更新日志。

「最近对话」的每一行显示会话标题（自定义标题优先，否则取首条用户消息，都没有时显示「新对话」）。悬停或键盘聚焦时在行尾出现重命名与删除两个图标：

- **重命名**：行内变成输入框，回车或失焦保存（`PATCH`），Esc 取消，清空则放弃修改。
- **删除**：行内变成「删除这段对话？」加「删除」「取消」两个按钮，确认后才调用 `DELETE`。删掉的是当前打开的对话时，首页回到空态。

当前打开的 `/home?conversation=<sessionKey>` 高亮。有回合正在进行时，列表项与「新建对话」都不可点，避免轮询中的生成结果丢失。

侧栏与首页通过 `homeSessionsStore` 同步：

- 列表、当前会话键、是否忙碌放在同一个 store，侧栏与首页都从这里读。
- 首页每完成一次会落库的回合就递增 `revision`，侧栏据此重新拉取列表。
- 侧栏发出的「打开会话」「新建对话」「删除了会话」通过 `homeSessionBridge` 交给已挂载的首页处理；首页未挂载时退化为地址跳转（`/home?conversation=<key>` 或 `/home`）。

### 4.2 首页对话态（`NeoHomePage.tsx` / `HomeThread.tsx` / `useHomeComposer.ts`）

- 移除右上角「历史记录」抽屉与 `/home?activity=generations` 直达参数。空态不再显示顶栏；对话态顶栏左侧是会话标题，右侧是 **「转入画布」**。
- 生图 / 生视频在提交时就绑定会话键：没有会话键时生成 `home:<uuid>` 并同步到地址栏。
- 生成任务到达终态（成功或失败）后调用 `POST …/turns` 落库并刷新侧栏列表，请求里的 `clientTurnId` 就是该回合的回合 id。任务被直接拒绝（如积分不足的 `402`）、查询失败或轮询超时未结束时不写入历史，与对话回合被拒绝时的行为一致。
- 刷新或从侧栏切回后，`turnsFromSessionMessages` 还原：用户文字、用户消息上的参考图缩略图、小 T 回复、生成的图片 / 视频媒体卡；生成回合带模型与任务 ID 的技术详情。
- **转入画布**：
  - 顶栏按钮把整段对话交给画布：新建以会话标题命名的画布，自动发送一段包含各轮提示词、小 T 回复摘录、生成结果地址与参考图的请求。
  - 媒体卡上的按钮只带这一轮：以该轮提示词新建画布，图片作为参考图，视频以地址写入请求。图片与视频回合都提供这个按钮。
  - 新画布以给定名称或提示词的首行命名，最长 36 个字符。
- 从左侧栏新建对话或删除当前会话而回到空态时，光标自动落回输入框。

### 4.3 我的资产库（`AssetLibraryPage.tsx`，路由 `/assets`）

- 顶部筛选条：分类（全部 / 图片 / 视频 / 上传参考图）、关键词搜索（匹配名称与提示词）、刷新。
- 响应式网格卡片：缩略图（视频悬停即播）、类型标签、创建时间、提示词摘要。
- 卡片操作：预览（灯箱，图片大图或视频播放器）、下载、**带进新对话**、**转入画布**。
  - 「带进新对话」：图片作为参考图放进空态输入框，视频把提示词与视频地址填进输入框；带进来的提示词优先于首页原有的草稿。
  - 「转入画布」：以素材的名称或提示词新建画布，图片作为参考图自动发送。
- 未登录显示引导登录卡片；没有数据显示空状态与「去创作对话」。任务收件箱按 `nextCursor` 判断是否还有下一页；资产接口只要返回了行就会附带游标，所以取不满一页即视为到底，两个数据源都到底后不再显示「加载更多」。
- 预览灯箱挂载在 `body` 上，遮罩盖住整屏（含左侧栏），Esc 或点击遮罩关闭。

### 4.4 路由与入口收敛

- `PortalPageRoute`、`PortalRoute`、`portalRouteModules.ts` 加入 `assets`；`/assets` 与其他非首页路由一样经 `PortalRuntime` 包裹。
- 门户路由统一设置文档标题：「我的画布 · Somnia Studio」「我的资产库 · Somnia Studio」，其余门户路由保持「Somnia Studio」。
- `CanvasHubPage.tsx`：页头标题「我的画布」，加载提示改为「正在加载画布分组」，面包屑根节点即画布分组根，空状态沿用「当前分组还没有画布」。
- 账户中心「作品」页签的「查看生成记录」改为跳转 `/assets`。

### 4.5 首页更新日志报错

`RouteEntrypoint` 对 `home` 路由不包 `MantineRuntimeProvider`，首屏因此不必加载 Mantine；首页上其余用到 Mantine 的岛屿（登录层、账户中心）都自行包裹 provider。更新日志弹窗改成同样的做法：`ChangelogLauncher` 在懒加载的弹窗外包一层 `MantineRuntimeProvider`。这样不动路由级的包裹，`/home` 的首屏体积不变，`/assets` 经 `PortalRuntime` 已有 provider。

## 5. 文件边界

- 后端：`src/modules/memory/`（`memory.repo.ts`、`memory.routes.ts`、`memory.schemas.ts`、`memory.service.ts` 及测试）、`src/modules/apiKey/public-chat-session.repo.ts`、`src/modules/apiKey/public-agents-chat-response.ts` 及测试。
- 前端：`src/portal/`（侧栏、路由、首页、会话模型、资产库及其样式与测试）、`src/RouteEntrypoint.tsx`、`src/api/server.ts`。
- 文档：本文件、`spec.md`、`roadmap.md`、`README.md`。

## 6. 验收标准

- [x] 后端：会话重命名、删除、生成回合落库及跨用户隔离有单测覆盖；`pnpm --filter @tapcanvas/api build` 通过。
- [x] 前端：侧栏对话列表、`/assets` 资产库、会话富媒体恢复有单测覆盖；`tsc --noEmit` 0 错误；`vite build --mode production` 通过。
- [x] 图 1：首页与左侧栏常驻「最近对话」列表及新导航结构。
- [x] 图 2：沉浸式对话态含参考图或生成媒体卡与「转入画布」，刷新后原位恢复。
- [x] 图 3：侧栏会话重命名与删除交互。
- [x] 图 4：「我的资产库」页面与筛选、预览、联动入口。
- [x] 干净提交已合入本地 `dev`，`muse2api/` 的未提交文件保持不动，未执行 `git push`。
- [x] 本机 `tapcanvas-api`（8788）与 `tapcanvas-web`（5175）已按精确 PID 重启，`./status.sh` 全套健康。

验收用的是零积分的临时账号：参考图上传、回合落库、列表、重命名、删除、刷新恢复与资产库都走真实接口，只有上游生成这一环（`/api/public/tasks`）由验收脚本在浏览器里给出结果。带积分的真实对话与生图、生视频链路仍需负责人用自己的账号点一遍。
