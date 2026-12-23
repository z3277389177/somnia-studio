# Somnia Studio（织梦工坊）

AI 无限画布、对话、生图与生视频创作中转平台。本仓库为当前 Git 版本目录，采用 worktree 并发开发模式。

## 目录

| 目录 | 说明 |
| --- | --- |
| `tapcanvas/` | 无限画布用户端（`apps/web`，React + TS + Vite）、主后端（`apps/hono-api`，Hono + Prisma + PostgreSQL，直连 Muse 号池）、Agents Bridge（`apps/agents-cli`）、媒体 Worker 与 3D 导演台 |
| `admin-web/` | 独立管理端（Vue 3 + TS + Element Plus） |
| `muse2api/` | 基于无头浏览器 CDP 的 Muse 号池反代，提供 OpenAI 兼容接口与管理台 |
| `docs/` | 项目级文档（安全审计与清理报告等） |
| `start.sh` / `status.sh` / `stop.sh` | 本地一键启动、状态查看、停止 |

## Docker 部署（统一栈）

仓库根目录提供统一 `docker-compose.yml`，一次启动 PostgreSQL(pgvector)、Redis、muse2api 号池、Agents Bridge(+HAProxy)、hono-api、后台 Workers、media-worker、用户端与管理端：

```bash
cp .env.example .env                 # 填写/生成密钥；或用 scripts/docker-deploy.sh init
scripts/docker-deploy.sh up          # 构建并后台启动
scripts/docker-deploy.sh ps          # 查看服务状态
scripts/docker-deploy.sh down        # 停止（保留数据卷）
```

访问地址：用户端 `http://localhost:5175`、管理端 `http://localhost:5176`、hono-api `http://localhost:8788`、muse2api 管理台 `http://localhost:18610/admin`。详细配置、健康检查、数据卷与待确认项见 [Docker 部署说明](docs/docker-deploy.md)。

## 本地运行（非 Docker）

```bash
./start.sh    # 启动 PostgreSQL、Redis、Muse 号池、Bridge、Hono、Worker 和两个前端
./status.sh   # 查看各服务状态
./stop.sh     # 停止全部服务
```

启动前在 `admin-web/` 执行 `pnpm install --frozen-lockfile`。在本地 `tapcanvas/apps/hono-api/.env` 中配置 `MUSE2API_BASE_URL` 和 `MUSE2API_API_KEY`，密钥使用 Muse 服务端 `MUSE2API_KEY` 的配置值。管理端默认通过 Vite 的同源 `/api` 代理访问 Hono。管理端直连 Hono 时，用 `CORS_ALLOWED_ORIGINS` 列出实际启用的管理端来源。

用户端为 `http://localhost:5175`，独立管理端为 `http://localhost:5176`。muse2api 管理台为 `http://127.0.0.1:18610/admin`。hono-api 的对话、生图、生视频与模型目录均直连号池，模型启停与积分定价在管理端「模型与定价」中维护。

### 用户端界面

用户端沿用原深色商业版界面：首页为居中对话式创作台，支持粘贴或拖入参考图、多轮会话流与「创作记录」（最近会话 / 生成记录）。

### 账号密码注册

Hono 默认关闭自助注册。仅在受控环境验证时，在 Hono 进程环境中设定 `AUTH_PASSWORD_REGISTRATION_ENABLED=1` 并重启。登录层的「创建新账号」会显示当前注册状态。注册创建普通账号，之后使用现有密码登录。个人计费账户在登录时初始化，注册不会自动发放积分。

向公网开放前需为 `POST /auth/register` 与 `POST /auth/login` 配置网关限流，并确定防滥用与找回方式。当前账号注册不收集邮箱，邮件验证码路由仍停用。若产品需要验证邮箱归属或邮件找回，需要先配置邮件服务并确认验证码及账户绑定策略。

## 安全约定

- 严禁提交或泄露任何 `.env`、密钥、Cookie 或数据库文件（已在 `.gitignore` 中忽略）。
- 公开仓库 [z3277389177/somnia-studio](https://github.com/z3277389177/somnia-studio) 只接收经安全复检的干净提交，不推送本地 `dev` 的开发历史。
- 首次启动的管理员账号、`JWT_SECRET` 等默认值必须在使用前替换，详见 [安全审计与清理报告](docs/security-and-cleanup-report.md)。

## 文档

- [规格说明](spec.md) · [路线图](roadmap.md)
- [安全后门审计与来源/品牌信息清理报告](docs/security-and-cleanup-report.md)
- [tapcanvas 说明](tapcanvas/README.md) · [muse2api 说明](muse2api/README.md)

## 许可证

仓库内代码来源多元、许可证并存（MIT、Apache-2.0、CC0-1.0），分发前请逐一核对各目录下的 `LICENSE` / `NOTICE` 文件，对照表见 [tapcanvas/README.md](tapcanvas/README.md#许可证)。
