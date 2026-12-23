# Somnia Studio（织梦工坊）商业版首页与统一左侧导航设计说明

## 1. 背景与目标

基于 `03-somnia-studio` 的 `tapcanvas/apps/web` 用户端门面，参考商业版工作台首页布局与视觉层级，将原有全屏宣传视频首页（`NeoHomePage.tsx`）与顶部横排导航（`PortalHeader.tsx`）改造为 **Somnia Studio（织梦工坊）** 商业创作工作台：

- **统一左侧深色导航栏**：提供稳定、低噪声、可折叠的工作台导航，跨 `/home`、`/canvas`、`/neo-tv`、`/prompts`、`/skills` 路由保持持久状态，无闪烁切换。
- **中央对话式全能创作首页**：以居中的全能创作输入框为核心，围绕环绕氛围卡片、模式切换（对话 / 生图 / 生视频 / 进画布）、参考图上传（严格传递 hosted HTTP(S) URL 避开 Base64 422）、真实模型目录选择、快捷玩法芯片与双主入口卡片构建高效创作起点。
- **Clean UI 克制原则**：摒弃冗余说明书小字、电商/ERP 杂项与普通用户视角的管理后台堆砌入口，保持高对比度暗色工作室质感。

## 2. 视觉与设计规范

### 色彩系统
- 画布主底色：`#0b0c0f`（深曜石黑）
- 左侧导航轨：`#121317`（哑光炭黑，右边界 `1px solid rgba(255, 255, 255, 0.07)`）
- 输入框与卡片表面：`#16181e`（悬浮态 `#1d2028`，细边框 `rgba(255, 255, 255, 0.09)`）
- 主文字 / 次文字：`#f4f5f7` / `#8b909c`
- 高对比主 CTA：`#f5f6f8` 浅底 + `#0d0f12` 深字（用于「+ 新建画布」与发送按钮）
- 克制点缀色：`#e6b86a`（仅用于「领积分 / 签到·邀请」低饱和琥珀徽章）

### 排版与层次
- 主视觉标题：`clamp(30px, 3.1vw, 44px)`，字重 `680`，字距 `-0.03em`
- 导航与控制项：`13px–14px`，图标 `16px–17px` 统一线宽 `1.75`
- 模型标识与计数：`tabular-nums` 等宽数字对齐

### 记忆点（Signature）
- **氛围卡片环绕的全能创作台**：左右两侧各布置两张微倾电影质感氛围卡片（自动取自已发布展示作品封面，兜底使用内置门户视觉），与中央大圆角创作输入台形成工作室景深。

## 3. 功能清单与文件边界

### 3.1 严格文件边界
仅修改：
- `docs/spec-home.md`（本设计文档）
- `tapcanvas/apps/web/src/portal/` 内门户导航、首页与样式/测试文件

**本期不做 / 严禁触碰**：
- 不删除 `tapcanvas/apps/web` 中的旧管理端页面文件（由其他任务负责）
- 不修改 `tapcanvas/apps/hono-api/` 任何后端代码
- 不提交 `.env`、密钥、Cookie 或数据库文件，不执行 `git push`

### 3.2 统一左侧导航栏（`PortalSidebar` + `PortalShellContext`）
- 渲染位置：挂在 `PortalRouter` 壳层内跨门户路由持久复用；当 `NeoHomePageSurface` 脱离 `PortalRouter` 独立渲染（如 `HomepageShellPreview`）时自动回退渲染侧栏以保持兼容。
- 顶部区域：
  - `Somnia Studio` 品牌标识（附精炼 `织梦工坊` 字标）+ 侧栏收起/展开按钮
  - 醒目主按钮 **「+ 新建画布」**（已登录直接新建项目并进入 Studio 画布；未登录呼起登录弹窗）
- 核心导航：
  - `主页`（`/home`）
  - `项目管理`（`/canvas`）
  - `AI 漫剧 / 作品广场`（`/neo-tv`）
  - 分组「灵感」：`提示词`（`/prompts`）、`技能`（`/skills`）
- 底部停靠区：
  - **领积分** 卡片（带 `签到·邀请` 徽章）：已登录可一键签到或打开个人中心 `rewards` 标签；未登录呼起登录弹窗
  - **账户与个人中心区**：复用现有 `PortalAccountMenu` / `AccountCenterDialog`（展示头像、用户名、积分余额与个人中心弹窗，不向普通用户堆砌管理后台入口）
  - **更新日志**：复用 `ChangelogLauncher`
- 移动端适配（`<= 960px`）：侧栏收起为滑出抽屉，顶部显示精简导航栏（菜单按钮 + 品牌 + 登录/账户）。

### 3.3 对话式全能创作首页（`NeoHomePage.tsx` + `useHomeComposer.ts`）
- **居中主视觉**：`你好，今天想要创作什么？` + 单行副标 + 左右四张环绕氛围卡片。
- **核心统一创作输入框**：
  - **参考图上传槽位**：点击 `+` 选图、拖拽或粘贴图片，立即调用现有 `uploadServerAssetFile` 上传并提取服务端 hosted HTTP(S) URL；提交前严格校验仅允许 `http://` / `https://` URL，杜绝将 `data:image/...;base64,...` 传入生图或图生视频导致上游 422 报错。
  - **模式切换**：`对话`（`chat`）/ `生图`（`image`）/ `生视频`（`video`）/ `进画布`（`canvas`）。
  - **模型选择器**：接入真实模型目录 `useModelOptionsState`，按模式自动筛选并优先匹配 `muse-spark`、`muse-image-2.0`、`muse-video-2.0` 等已就绪模型；未登录时展示对应默认模型预览，提交时引导登录。
  - **提交链路**：
    - `对话`：调用 `agentsChat`（携带选中 `modelKey` 与参考图 URL 数组），在输入框下方内联展示回复结果并支持复制 / 一键转入画布。
    - `生图`：调用 `runPublicTaskWithAuth`（有参考图走 `image_edit` + `extras.referenceImages`，无参考图走 `text_to_image`），支持 `fetchPublicTaskResultWithAuth` 异步轮询与内联成图预览。
    - `生视频`：调用 `runPublicTaskWithAuth`（有参考图走 `image_to_video` + `extras.firstFrameUrl` / `referenceImages`，无参考图走 `text_to_video`，支持画幅与时长参数），支持异步轮询与内联视频播放。
    - `进画布`：新建项目、写入 `writeHomePendingPrompt`（含参考图上下文）并跳转至 Studio 画布。
- **快捷玩法芯片**（输入框下方）：
  - `一句话 15s 短片`（切至 `生视频` 并填入短片提示词模板）
  - `文生原图`（切至 `生图` 并填入高质量概念原图模板）
  - `图生视频`（切至 `生视频` 并高亮引导上传参考图）
  - `漫剧分镜`（切至 `进画布` 并填入漫剧分镜创作模板）
- **双主入口卡片**（芯片下方）：
  - **「新建画布创作」**：直接新建画布进入无限画布 Studio（未登录呼起登录，或可从侧栏进入项目管理 `/canvas`）。
  - **「AI 漫剧 / 剧本创作」**：跳转至 `/neo-tv` 完整保留原有 AI 漫剧与作品广场工作流。
- **向后兼容**：保持 `NeoHomePageSurface` 与 `NeoHomePageSurfaceProps` 导出签名不变，兼容 `HomepageShellPreview` 预览页。

## 4. 验收标准

- [x] 已在当前 worktree 落地 `docs/spec-home.md` 设计文档
- [x] 完成统一左侧导航栏与对话式全能创作首页改造，且不破坏 `/canvas`、`/neo-tv`、`/prompts`、`/skills` 及现有画布/漫剧工作流
- [x] 补充纯逻辑单测（参考图 URL 校验与去 Base64 断言、模式与模型匹配、任务提交参数构造），通过 Vitest 局部测试
- [x] 通过 `@tapcanvas/web` TypeScript 类型检查与生产构建（`vite build --mode production`）
- [x] 在真实无头浏览器（Playwright）验证 `/home` 渲染、侧栏导航跳转、模式/模型切换、快捷芯片与创作提交链路，产出验收截图
- [x] 所有改动提交在当前本地分支，未执行 `git push`，无敏感文件泄露
