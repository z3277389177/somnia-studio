# OPS — muse2api Somnia fork 运维手册

> 适用对象：`muse2api/` Somnia headless fork 的日常运维、应急排障与配置调整。
> 配套文档：发布/升级走 `docs/RELEASE.md`；fork 维护口径见 README「Somnia fork 策略」章节。
> 密钥约定：本文档所有 Key 一律前 4 后 4 掩码（例 `m2a_****d3af` 生成 Key / `adm_****8334` 管理 Key）；真实值只存在于部署目录 `.env`（600）。

## 1. 服务形态与访问地址

| 项 | 值 |
|---|---|
| 部署形态 | 单宿主 `docker compose`（部署仓 `somnia-studio-docker`），镜像 `somnia/muse2api:local` 本地构建 |
| 容器 | `somnia-studio-muse2api-1`（`restart: unless-stopped`） |
| 对外端口 | `127.0.0.1:18610 → 18610`（**仅本机绑定**，内网前提①的一部分；未配置公网暴露） |
| 数据卷 | 宿主 `<部署仓>/data/muse2api → /app/data`（accounts.json / media / downloads / import_audit 等） |
| 上游平台链路 | hono（`tapcanvas/api` 容器）经 Docker 网络服务名 `http://muse2api:18610` 转发管理面 + 中转生成面；admin-web（`:5176`）经 nginx 同源反代 hono |
| 上游基线 | v1.6.20（`version.json`）+ Somnia 增量补丁集（README「Somnia fork 策略」） |

## 2. 应急直连通道（唯一管理 / 应急通道）

> headless 剥离后管理 UI 已删除；hono 不可用期间，header 管理 Key 通道是唯一管理入口（COST-3 缓解，arch-assessment §5）。

### 2.1 直连方式

```
$ curl -H "X-API-Key: $MUSE2API_ADMIN_KEY" http://127.0.0.1:18610/admin/status
# 或等价 Bearer：
$ curl -H "Authorization: Bearer $MUSE2API_ADMIN_KEY" http://127.0.0.1:18610/admin/status
```

- 地址固定 `http://127.0.0.1:18610`（仅本机绑定，**不要**改公网暴露；`/v1/media/*` 无鉴权、管理凭证明文 http，这两点只在同机/内网可接受——内网前提①）。
- 凭证 = 管理 Key（`MUSE2API_ADMIN_KEY`，`adm_` 前缀，恒时比较）。`X-API-Key` 与 `Bearer` 两种 header 形态等价。
- `.env` 取值：`grep '^MUSE2API_ADMIN_KEY=' .env`（值不落终端历史可改用 read 变量）。

### 2.2 双 Key 语义矩阵（EXP-66 起生效）

| 请求面 | 生成 Key（`m2a_****d3af`） | 管理 Key（`adm_****8334`） | 无凭证 |
|---|---|---|---|
| `/admin/*` 管理面 | **401**（隔离不回归） | **200**（全功能） | 401 |
| `/v1/*` 生成面 | **200** | **401**（反向隔离） | 401 |
| `/healthz` / `/readyz` | 200（不鉴权） | 200 | 200 |

**回退语义**（仅 `MUSE2API_ADMIN_KEY` 未配置时生效）：管理面回落校验生成 Key（200）+ 启动/请求期输出一次性 WARN（`MUSE2API_ADMIN_KEY 未配置：/admin/* header 通道回退校验生成 Key`）。生产 `.env` 双 Key 恒配置，回退态仅用于特殊排障。

### 2.3 常用排障端点（全部带管理 Key header）

| 端点 | 用途 |
|---|---|
| `/healthz` / `/readyz` | 探针（不鉴权） |
| `/admin/status` | 总览：账号 stats、browser_running、generation_queue、media_count |
| `/admin/accounts` | 号池列表（expires_at / enabled / ok / 额度快照） |
| `/admin/apikey` | 生成 Key 掩码查询（`api_key_masked`，无原文字段） |
| `/admin/tasks?limit=10` | 队列任务排查 |
| `/admin/generation-queue` | 队列超时配置（GET/PUT） |
| `/admin/keepalive/status` | 自动保活轮转状态（last_run / next_run） |
| `/admin/quota` | 全池额度探测（POST） |

被删端点（`/`、`/admin`、`/login`、`/admin/media*`、`/admin/extension*`、`/admin/cookie-helper`、`/admin/update/*`、`/admin/repo/*`）一律 404——属攻击面收缩预期，不是故障。

## 3. 日志路径

| 对象 | 命令 |
|---|---|
| muse2api | `docker logs somnia-studio-muse2api-1` |
| hono api | `docker logs somnia-studio-api-1` |
| admin-web | `docker logs somnia-studio-admin-web-1` |
| agents-bridge / workers | `docker logs somnia-studio-agents-bridge-1`（及 credit-finalizer / workflow-runtime / async-image / media-worker 同构容器名） |
| 号池浏览器 | 容器内 Chromium（CDP `19210`），异常时先看 `docker logs somnia-studio-muse2api-1` 的浏览器相关行 |
| 服务内文件 | 数据卷 `data/muse2api/`（accounts.json、import_audit.jsonl、media/、downloads/） |

排障过滤：`docker logs somnia-studio-muse2api-1 2>&1 | grep -iE "traceback|401|403|forbidden"`；worker 侧审计 401/403 命中应为 0（EXP-66/67 实测口径）。

## 4. 启停 / 重建口径速查

- 启动/重建：`cd <部署仓> && docker compose up -d <服务…>`；停止：`docker compose stop <服务…>`；服务清单：`docker compose config --services`。
- **重建档位纪律（RISK-8）**：按 Key/配置消费面选档位，**禁止单边重启** muse2api / api（双容器同步语义）——单容器（仅 muse2api 变）/ 两容器（管理 Key）/ 六容器（生成 Key，契约 §5.3）。完整序列见 `docs/RELEASE.md` 步骤 4。
- 重建窗口内请求以连接失败 / 502 / 504 表现，属预期；低峰执行。

## 5. 回滚速查

- 镜像回滚：`docker tag somnia/muse2api:<rollback-tag> somnia/muse2api:local && docker compose up -d <对应档位>`。
- 现存回滚 tag（2026-12-26 实查）：`rollback-exp66-587bfe8e`、`rollback-exp68-5a5d866e`、`rollback-pre-exp67`（api / admin-web 各一）。
- `.env` 回滚：恢复 `.env.bak-<issue>` → 按被回滚 Key 消费面选档位重建。
- **配对警告**：旧镜像（如 1.6.18，不识别 `MUSE2API_ADMIN_KEY`）+ 现行 `.env`（含管理 Key 行）= 401 死锁；回滚前先删该行（EXP-66 N-7）。retention=7 与旧镜像无死锁。
- 详见 `docs/RELEASE.md` §3。

## 6. retention 调整流程（MUSE2API_MEDIA_RETENTION_DAYS）

> 语义：媒体保留天数；`0` = 永久保留（清理禁用）。代码默认 7（EXP-68 起），清理器随 15 分钟保活循环每小时执行。

1. **改 `.env` 显式写值**：编辑部署仓 `.env`，将 `MUSE2API_MEDIA_RETENTION_DAYS=<新值>`（如 7）。
   ⚠️ **删行不可用**：compose 回落表达式为 `${MUSE2API_MEDIA_RETENTION_DAYS:-0}`（`docker-compose.yml:558`），删行会回落 0（永久），**不是**回到代码默认 7。
2. **重建 muse2api 单容器**（唯一消费面）：`docker compose up -d muse2api`（窗口 ≈85s 先例）。
3. **生效核验**：
   ```
   $ docker exec somnia-studio-muse2api-1 printenv MUSE2API_MEDIA_RETENTION_DAYS   # → 新值
   $ docker exec somnia-studio-muse2api-1 python -c "from config import CFG; print(CFG.media_retention_days)"  # → 新值
   ```

## 7. 号池保号复验惯例（>24h 前置）

任何触碰 muse2api 容器的操作（发布/重建/配置调整）之前，复验号池账号剩余有效期 > 24h：

```
$ curl -s -H "X-API-Key: $MUSE2API_ADMIN_KEY" http://127.0.0.1:18610/admin/accounts
# 比对 expires_at 与当前时间；< 24h 先执行 POST /admin/accounts/{id}/keepalive
```

- 自动保活轮转运行中（`/admin/keepalive/status` 可查），正常会把有效期刷到 ≈48h。
- 先例：EXP-66（≈45.5h）/ EXP-68（≈44.91h→48.0h）均直接过；保号不足即操作的先例为零——保持这个纪录。

## 8. `.env` 备份与敏感文件不入库

- `.env`（600）是唯一配置事实源；每次触碰前先 `cp -p .env .env.bak-<issue> && chmod 600 .env.bak-<issue>`。
- `.gitignore` 已覆盖 `**/.env`、`**/.env.*`、`*.key` 等；部署仓本地另有 `.git/info/exclude` 兜底（现含 `/.backup-exp68/`）。
- **push 前复查惯例**（EXP-69 起收口）：`git ls-files` 确认无 `.env*`、key/凭据类文件入库；发现即停。
- 演练/排障临时文件（Key 原文、cookie、凭证中转）用完即删；`.env.bak-*`（600）保留作回滚参考。
- 文档/评论/附件中密钥一律前 4 后 4 掩码；原文零贴出。

## 9. 常见排障场景速查

| 症状 | 判读 | 处置 |
|---|---|---|
| hono 报 `401 muse_pool_upstream_auth` | 转发凭证失效或轮换未同步六容器 | 核对 `.env` 生成/管理 Key 与容器 env 一致性；不一致按消费面档位重建（RELEASE.md 步骤 4） |
| rotate 返回 409 `muse_pool_rotate_env_managed` | env+Docker 形态契约行为（**非故障**），文案含「六容器一次重建」 | 按文案执行 `.env` 改 Key + 六容器重建；前端展示指引不重试（契约 §5.3） |
| 生成 Key 打 `/admin/*` 得 200 | 回退语义生效（`MUSE2API_ADMIN_KEY` 未配置） | 检查 `.env` 管理面段是否被误删；恢复后两容器重建 |
| 号池页空（stats 全 0） | 容器号池确实为空（历史：RISK-6 双实例期）；现行单节点 | `ls data/muse2api/accounts.json` 确认数据卷归属 |
| 被删端点 404 | headless 攻击面收缩预期 | 非故障；管理面清单见 §2.3 |
| `502 muse_request_failed`「图片服务正忙」 | 上游 Muse 引擎瞬态忙 | 重试即成；已穿鉴权被上游受理，非链路问题（EXP-67 实测先例） |
| hono `:8788/v1/*` 404 | 该端口为 web 应用 API；生成面接入走 `:5176/v1`（nginx 反代）或上游 `:18610/v1` | 口径见 EXP-67 deploy-summary §10.3 |

## 10. 工具与脚本

| 脚本 | 用途 | 注意 |
|---|---|---|
| `_verify_admin_key.sh`（部署仓根） | 双 Key 行为矩阵（严格 13 + 回退 3，隔离实例） | 发布就绪自检必跑；依赖 `muse2api/venv-deps`（部署机本地工具链，uv 重建，不入库） |
| `verify_exp67_key_admin.sh`（部署仓根） | EXP-67 双形态验证（场景 A 生产 409 形态 / 场景 B 非 env 形态） | 首跑需 `pnpm --filter @tapcanvas/api prisma:generate`；独立本地实例，不触生产 |
| `tools/get_muse_cookie.py`（仓库内） | 取 Cookie 运维脚本（OP-4 替代口径：端点已删，脚本保留） | 本地运行，产出凭据按 §8 惯例处置 |
