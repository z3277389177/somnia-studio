# muse2api · Somnia Studio 纯协议号池

Somnia Studio（织梦工坊）的 Muse 号池反代服务：把 muse.ai 的多模态能力（带推理流的对话、Muse Image 2 生图/改图、Muse Video 2 带原声视频）封装为 **OpenAI / Anthropic / Gemini 兼容 API 网关**。热路径全部经 **Rust Tokio Noise Worker（`muse-noise-worker`）** 以 `Noise_XX_25519_AESGCM_SHA256` 加密协议直连 muse.ai，**不启动 Chromium**；持久化用 SQLite（直写 `DELETE` 日志模式 + `synchronous=FULL`）并带原子镜像备份。

本模块基于开源 MIT 项目改造（上游谱系见文末），**完整保留 [LICENSE](LICENSE) 版权声明**。

## 在 Somnia Studio 中的定位

| 项 | 说明 |
|---|---|
| 服务地址 | `127.0.0.1:18610`（根 `start.sh` 以 `PYTHONPATH=muse2api/src` 直跑 `uvicorn muse2api.app:app`） |
| 内部引擎 | Rust Noise Worker `127.0.0.1:18619`，由应用启动钩子自动拉起；未编译时回退 Python Noise 层 |
| 上游消费方 | `hono-api` 经 `MUSE2API_BASE_URL` 调用 `/v1/*`；管理端「Muse 号池」经 hono-api 转发 `/admin/*` |
| 原生管理台 | `http://127.0.0.1:18610/admin` 仍保留可用（React 单文件 `admin.html`），Somnia 日常管理面走管理端 |
| 传输层 | 固定 `MUSE2API_TRANSPORT=noise`（纯协议主线 `origin/main`；CDP 浏览器版仅存于 `origin/backup/muse2api-cdp` 与 Tag `v1.0-cdp-headless`，严禁覆写） |

## 目录结构

```text
src/muse2api/        # FastAPI 网关：调度、SQLite 存储、代理池、Noise 客户端、内置 MCP Server
│   └── static/      # admin.html（由 web/ 编译出的单文件管理台）与 guided_login.html
rust-worker/         # Rust Tokio Noise Worker sidecar（muse-noise-worker）
web/                 # 管理台源码：React + Vite + Tailwind + shadcn/ui
skills/muse2api/     # Agent Skill（SKILL.md，编译时内嵌进 admin.html，管理台构建依赖）
tools/build_admin.py # 单文件管理台构建脚本
docs/                # 技术说明（生成队列机制）
tests/               # 离线测试（pytest 用例 + 独立脚本）
```

## 本机启动

```bash
# 1. Python 虚拟环境（根 start.sh 约定使用 muse2api/.venv）
python3 -m venv muse2api/.venv
muse2api/.venv/bin/pip install -r muse2api/requirements.txt

# 2. 编译 Rust Noise Worker（未编译会回退 Python Noise 层，并发能力下降）
(cd muse2api/rust-worker && cargo build --release)

# 3. 配置密钥（双 Key 必须不同值，见下节）
cp muse2api/.env.example muse2api/.env && chmod 600 muse2api/.env

# 4. 由仓库根统一拉起（含 PostgreSQL / Redis / muse2api / Bridge / API / 用户端 / 管理端）
./start.sh
```

就绪探针：

```bash
curl -s http://127.0.0.1:18610/readyz
# 纯协议就绪标志：transport: "noise"、rust_worker: true、browser_running: false
```

容器部署走仓库根 `docker-compose.yml` 的 `muse2api` 服务（构建上下文 `./muse2api`，数据卷 `data/muse2api:/app/data`，仅绑定 `127.0.0.1:18610`）。Multica 任务中可用 `multica env start muse` 启动独立托管号池。

## 鉴权：双 Key 严格隔离

| Key | 用途 | 前缀 |
|---|---|---|
| `MUSE2API_KEY` | `/v1/*`、`/v1beta/*`、`/mcp` 生成侧凭证 | `m2a_` |
| `MUSE2API_ADMIN_KEY` | `/admin/*` 管理侧凭证，必须与上者不同值 | `adm_` |

- 生成 Key 调 `/admin/*`、管理 Key 调 `/v1/*` 一律 401；两 Key 同值时 `/admin/*` 整体 fail-closed。
- 未配置 `MUSE2API_ADMIN_KEY` 时回退为共用 `MUSE2API_KEY`（仅开发/回滚形态）。
- 原生管理台可用管理 Key 或 `MUSE2API_ADMIN_PASSWORD` 登录（HttpOnly 会话 `m2a_admin_session`）。
- `MUSE2API_MANAGED_DEPLOYMENT=1`（Somnia 默认）锁定管理台在线轮换 API Key，Key 统一由 `.env` 管理并重启生效。
- hono-api 侧需将 `MUSE2API_API_KEY` / `MUSE2API_ADMIN_KEY` 配置为同值（见根 `README.md`「muse2api 双 Key 管理面」）。

## API 速览

所有端点接受 `Authorization: Bearer <MUSE2API_KEY>` 或 `x-api-key`（Gemini 端点另接受 `x-goog-api-key`）。完整接口规格见 [skills/muse2api/SKILL.md](skills/muse2api/SKILL.md)。

```bash
# OpenAI Chat Completions（SSE 流式）
curl -X POST http://127.0.0.1:18610/v1/chat/completions \
  -H "Authorization: Bearer $MUSE2API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"muse-spark","stream":true,"messages":[{"role":"user","content":"你好"}]}'

# Anthropic Messages
curl -X POST http://127.0.0.1:18610/v1/messages \
  -H "x-api-key: $MUSE2API_KEY" -H "anthropic-version: 2023-06-01" -H "Content-Type: application/json" \
  -d '{"model":"claude-sonnet-4","max_tokens":1024,"messages":[{"role":"user","content":"你好"}]}'

# 生图（推荐异步任务流，避免网关超时）
curl -X POST http://127.0.0.1:18610/v1/images/tasks \
  -H "Authorization: Bearer $MUSE2API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"muse-image-2.0","prompt":"戴宇航员头盔的柴犬","size":"16:9","response_format":"url"}'
# 轮询 GET /v1/images/tasks/<id>，取文件 GET /v1/images/tasks/<id>/content

# 生视频（muse-video-2.0，4–30 秒，带原声，支持 @Image1 / @Video1 / @Audio1 引用与 edit / extend）
curl -X POST http://127.0.0.1:18610/v1/videos \
  -H "Authorization: Bearer $MUSE2API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"muse-video-2.0","prompt":"海边日落慢镜头","duration":10,"size":"16:9"}'
# 轮询 GET /v1/videos/<task_id>，取 MP4：GET /v1/videos/<task_id>/content
```

另支持：OpenAI Responses `/v1/responses`（含 `/compact`、`function_call`）、Anthropic `/v1/messages/count_tokens`、Gemini 原生 `/v1beta/models`（`:generateContent` / `:streamGenerateContent`）、同步生图 `/v1/images/generations`、多图编辑 `/v1/images/edits`、内置 MCP Server `POST /mcp`（`MUSE2API_MCP_ENABLED=1` 时）。

参考素材限制：每次最多 10 个文件，单文件 40 MiB，合计 100 MiB；默认禁止服务器本地路径与 `127.0.0.1` 等私有地址 URL（防 SSRF），本地图片请编码为 Data URL。

## 链路追踪

所有 HTTP 响应（`/v1/*`、`/admin/*`、`/healthz`、`/readyz`）回传 `X-Request-ID`：取自请求头（清洗后），缺省自动生成；日志以 `[request_id]` 贯穿请求与异常，异步生图/视频任务在 task 对象中携带 `request_id`，并经 header + JSON 字段透传到 `rust-worker`。hono-api 侧可用同一 ID 检索「系统 → 请求追踪」。

## 主要环境变量

运维参数大多可在原生管理台「设置」热改并持久化到 `data/runtime-settings.json`。完整注释见 [.env.example](.env.example)。

| 变量 | Somnia 默认 | 说明 |
|---|---|---|
| `MUSE2API_KEY` / `MUSE2API_ADMIN_KEY` | 必填 / 必填 | 生成 Key（`m2a_`）/ 管理 Key（`adm_`），必须不同值 |
| `MUSE2API_TRANSPORT` | `noise` | 固定纯协议，不走 Chromium |
| `MUSE2API_RUST_WORKER` / `..._PORT` | `1` / `18619` | Rust Worker 开关与 loopback 端口 |
| `MUSE2API_CONCURRENCY` | `64` | 最大并发任务数（可热改 `1–1000`） |
| `MUSE2API_IMAGE_TIMEOUT` / `VIDEO` / `CHAT` | `240` / `600` / `300` | 各类任务超时（秒） |
| `MUSE2API_ACCOUNT_BREAKER` | `1` | 账号连续失败熔断 |
| `MUSE2API_TOOL_PROTOCOL` | `0` | 全局启用 Tool Call 协议（或按请求头 `X-Muse2api-Tool-Protocol`） |
| `MUSE2API_STREAM_REASONING` | `1` | 推理流分流为 `reasoning_content` / `thinking` |
| `MUSE2API_THREAD_CACHE` | `1` | 多轮会话侧链 thread 缓存 |
| `MUSE2API_MCP_ENABLED` | `0` | 内置 MCP Server，Somnia 生产关闭 |
| `MUSE2API_MANAGED_DEPLOYMENT` | `1` | 锁定在线轮换 Key |
| `MUSE2API_WG_PORT_START` / `END` | `18801` / `18820` | WireGuard 代理 tunnel loopback 端口区间 |
| `MUSE2API_REF_IMAGE_LOCAL_FILES` / `PRIVATE_FETCH` | `0` / `0` | 参考图安全开关（根 compose 为拉取内网素材置 `PRIVATE_FETCH=1`） |

## 测试与构建

```bash
cd muse2api
python3 tools/build_admin.py --check   # 校验 admin.html 与 web/ 源码同步（改动 web/ 或 SKILL.md 后需重建）

# pytest 用例必须逐文件运行：上游各测试模块在 import 前各自设置隔离的临时 HOME / Key，
# 合并进同一 pytest 进程会因模块缓存互相污染而出现假 401。先列出含用例的模块，再逐个运行。
for f in $(python -m pytest tests --collect-only -q -p no:cacheprovider 2>/dev/null | grep -o '^tests/test_[a-z0-9_]*\.py' | sort -u); do
  python -m pytest "$f" -q -p no:cacheprovider || break
done
# 其余 tests/test_*.py 是独立脚本（无需 pytest，按 `python tests/<file>.py` 单独运行），已在 conftest.py 的 collect_ignore 中列出

node tests/test_admin_api_error_messages.mjs
node tests/test_studio_poll.mjs
(cd rust-worker && cargo test)

# 管理台真机布局回归（需本机 Chrome/Chromium 与 ffmpeg）
python3 tests/test_admin_layout.py
```

开发依赖：`pip install -e ".[dev]"`（`pytest`、`httpx`）。

## 数据与安全

- 需备份的状态全部在 `.env` 与 `data/`（`muse2api.db`、原子镜像 `muse2api.accounts.backup.json`、`proxies.json`、`wireguard/`、`runtime-settings.json`、`admin_auth.json`）；恢复时停服、回拷两处再启动。
- `.gitignore` 已覆盖 `.env`、`data/*.db*`、`data/accounts.json`、`data/proxies.json`、`data/wireguard/`、`data/media/*` 与 `*.key` / `*.pem`，**严禁提交或泄露**。
- 安全加固默认开启：常量时间比对 API Key、`/v1/media/*` 带 `nosniff` 与沙箱 CSP、`.env` 自动 `chmod 600`、防本地文件读取与 SSRF。
- 代理兜底顺序：账号独立代理 → 环境代理 → 系统代理，并透传给 Rust worker。

## 上游来源与许可

本模块以 [MIT License](LICENSE)（Copyright (c) 2026 MUSE2API Authors）发布，与 muse.ai、OpenAI、Anthropic、Google 无关联；按"原样"提供，使用者自行遵守服务条款与当地法规。

代码谱系：[czg86389-hub/muse2api](https://github.com/czg86389-hub/muse2api) → [HadesDev99/muse2api](https://github.com/HadesDev99/muse2api) v2.1.3（Rust Noise Worker、双 Key、SQLite 持久化、原生管理台），Somnia 在此基础上加入双 Key 原生登录会话、`X-Request-Id` 链路追踪与代理兜底。

感谢上游贡献者：

- [@cpt-kenvie](https://github.com/cpt-kenvie)（PR [#2](https://github.com/czg86389-hub/muse2api/pull/2)）：修复 Docker Compose 读取 `.env`
- [@djs-91](https://github.com/djs-91)（PR [#9](https://github.com/czg86389-hub/muse2api/pull/9)）：未配置 `MUSE2API_PUBLIC_BASE` 时的 Base URL 回退
- [@toby-bridges](https://github.com/toby-bridges)（PR [#8](https://github.com/czg86389-hub/muse2api/pull/8)）：中文界面兼容、附件确认与 Stop 检测
- [@LF2023](https://github.com/LF2023)（PR [#18](https://github.com/czg86389-hub/muse2api/pull/18)）：修复静态封面误判为视频
- [@wuliaolaozi](https://github.com/wuliaolaozi)（PR [#27](https://github.com/czg86389-hub/muse2api/pull/27)）：多语言额度解析
- [@CarloCPP](https://github.com/CarloCPP)（PR [#6](https://github.com/czg86389-hub/muse2api/pull/6)、[#26](https://github.com/czg86389-hub/muse2api/pull/26)）：Tampermonkey 脚本与必需 Cookie 精简
- [@gr219](https://github.com/gr219)（PR [#31](https://github.com/czg86389-hub/muse2api/pull/31)）：管理台多语言
- [@Yeadon8888](https://github.com/Yeadon8888)（PR [#32](https://github.com/czg86389-hub/muse2api/pull/32)、[#60](https://github.com/czg86389-hub/muse2api/pull/60)）：有序多参考图与 Cookie 轮换保持
- [@pandalaohe](https://github.com/pandalaohe)（PR [#24](https://github.com/czg86389-hub/muse2api/pull/24)）：本地文件 / 私有 URL 安全策略与 DNS rebinding 防护
- [@QuartzWarrior](https://github.com/QuartzWarrior)（PR [#25](https://github.com/czg86389-hub/muse2api/pull/25)）：账号级 HTTP 代理与隔离测试
- [@Roins-hub](https://github.com/Roins-hub)（PR [#40](https://github.com/czg86389-hub/muse2api/pull/40)）：Muse 新输入框与视频/音频/文档素材兼容
- [@WXJJ0520](https://github.com/WXJJ0520)（PR [#48](https://github.com/czg86389-hub/muse2api/pull/48)）：composer 发送按钮定位与 Chromium 测试
- [@ALight777](https://github.com/ALight777)（PR [#51](https://github.com/czg86389-hub/muse2api/pull/51)、[#55](https://github.com/czg86389-hub/muse2api/pull/55)、[#57](https://github.com/czg86389-hub/muse2api/pull/57)、[#58](https://github.com/czg86389-hub/muse2api/pull/58)）：窗口级 Cookie 隔离、独立队列、版本上报与视频缩略图
- [@Aster110](https://github.com/Aster110)（PR [#66](https://github.com/czg86389-hub/muse2api/pull/66)、[#67](https://github.com/czg86389-hub/muse2api/pull/67)）：小内存 VPS 指南与 usage 估算
- [@hikenshi](https://github.com/hikenshi)（Issue [#68](https://github.com/czg86389-hub/muse2api/issues/68)）：Chromium 僵尸进程 / `chrome_crashpad` 处理
