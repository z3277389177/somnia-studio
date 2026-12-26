# RELEASE — muse2api Somnia fork 发布流程

> 适用对象：`muse2api/` Somnia headless fork（上游基线 v1.6.20）部署于单宿主 Docker Compose 的版本发布。
> 本文替代上游在线升级（`/admin/update/*`，已随 headless 剥离退役，OP-3 判 N/A）。
> 模板来源：EXP-66 / EXP-67 / EXP-68 三次真实部署记录（见附录 A 对照表）；全部命令均为实测执行过的形态。
> 密钥约定：本文档所有 Key 一律前 4 后 4 掩码（例 `m2a_****d3af` / `adm_****8334`）；真实值只存在于部署目录 `.env`（600）。

---

## 0. 适用范围与前提

| 项 | 值 |
|---|---|
| 部署仓（运行事实源） | `somnia-studio-docker`（本机路径 `/Users/apple/services/somnia-studio-docker`），分支 `agent/devops/exp-60` 为部署合入线 |
| 部署形态 | 单宿主 `docker compose`；镜像本地构建（`somnia/muse2api:local`，build context `./muse2api`） |
| 运行容器 | `somnia-studio-muse2api-1`，端口映射 `127.0.0.1:18610:18610`（仅本机绑定） |
| 部署 `.env` | 部署仓根 `.env`，权限 600，**唯一配置事实源**（compose 插值注入，运行时无覆盖层） |
| release 分支命名 | `release/EXP-<NN>-<slug>`（EXP-66 `release/EXP-66-admin-key`、EXP-67 `release/EXP-67-key-admin`；EXP-68 曾用 `agent/backenddev/exp-68`，已补 `release/EXP-68-headless` ref 收口，见附录 C） |
| Key 消费面（重建口径依据） | 生成 Key：6 处（muse2api / hono api / 3 worker / agents-bridge）；管理 Key：2 处（muse2api / hono api）；retention：仅 muse2api |

前提条件（全部满足才开工）：

1. 目标代码已通过 G2 判门并合入 release 分支（指定 commit SHA 逐字确认：`git fetch origin && git rev-parse origin/release/EXP-XX-*`）。
2. 部署仓工作区干净（`git status` 无未提交改动；有部署独有改动先固化 commit，EXP-66 先例 `c473075`）。
3. 号池保号复验 >24h（见 `OPS.md` §7；不足先保活）。
4. 低峰窗口（重建窗口内生成/管理链瞬断，秒级）。

## 1. 发布序列

按序执行，无序列外写操作。每步附实测命令形态（`$` 提示行）与判定标准。

### 步骤 0 · 保号复验（前置）

```
$ curl -s -H "X-API-Key: $ADMIN_KEY" http://127.0.0.1:18610/admin/accounts | python3 -c "…expires_at 与 now 差值…"
```

判定：剩余有效期 > 24h 才进入主序列；不足则先 `POST /admin/accounts/{id}/keepalive`。
（EXP-66 实测：剩余 ≈45.5h 直接过；EXP-68 实测：剩余 ≈44.91h 直接过，部署中 keepalive 后刷新至 ≈48.0h。）

### 步骤 1 · 回滚点先行（先于一切写操作）

```
$ docker tag somnia/muse2api:local somnia/muse2api:rollback-<issue>-<旧镜像短id>
$ docker tag tapcanvas/api:local    tapcanvas/api:rollback-pre-<issue>        # 仅当 api 侧代码变更
$ docker tag somnia/admin-web:local somnia/admin-web:rollback-pre-<issue>     # 仅当 admin-web 侧代码变更
$ cp -p .env .env.bak-<issue> && chmod 600 .env.bak-<issue>
$ shasum -a 256 .env .env.bak-<issue>   # 两文件一致出证
```

命名惯例（真实 tag 存证）：`rollback-exp66-587bfe8e`、`rollback-exp68-5a5d866e`、`rollback-pre-exp67`。
判定：tag 与备份文件存在、哈希一致；回滚 tag 清单见 `OPS.md` §5。

### 步骤 2 · merge 实现分支 + 校验①②

```
$ git fetch origin refs/remotes/fork/release/EXP-XX-<slug>:refs/remotes/origin/release/EXP-XX-<slug>
$ git merge --no-edit origin/release/EXP-XX-<slug>        # 记录 merge commit SHA
```

- **校验①（文件集恰为预期）**：`git diff --name-status <merge前>..<merge后>` 逐文件核对，与 G2 判门报备的变更面一致，零非预期触碰。
  （EXP-66 实测：两段 merge 后 `git diff --name-only origin/main -- muse2api/` 恰 5 文件；EXP-67 实测：13 文件 +1302/−15；EXP-68 实测：59 文件 2A/45D/12M 全在 `muse2api/` 内。）
- **校验②（关键行逐字）**：按变更面选关键行逐字核对。基准先例：
  - `muse2api/Dockerfile` COPY 主行（EXP-68 口径）：`COPY app.py admin_auth.py cdp.py config.py engine.py store.py proxy.py generation_timing.py thumbnails.py version.json ./`；
  - 409 文案融合（EXP-67 口径）：`muse2api/app.py` rotate 409 文案含「密钥由部署环境 .env 统一管理，无法在线轮换…六容器一次重建」，与 hono 侧同字符串；
  - 部署适配 4 项在位：`ARG DOCKERHUB_REGISTRY` / `ARG APT_MIRROR`+`PIP_INDEX_URL` / apt `sed` 镜像 / pip `-i`（合入上游变更后必查）。
- 判定：校验①②全过；有冲突先解决冲突再重跑两校验。

### 步骤 3 · 镜像构建 + 镜像内自检

```
$ docker compose build muse2api          # api / admin-web 同理按变更面构建
镜像内自检（按变更面选做）：
$ docker run --rm --entrypoint grep somnia/muse2api:local -c "六容器一次重建" /app/app.py   # → 1
$ docker run --rm --entrypoint grep somnia/muse2api:local -c "ADMIN_KEY_FROM_ENV" /app/config.py  # → 3
$ docker run --rm somnia/muse2api:local ls /app/admin.html /app/login.html /app/extension /app/web   # → 全部 No such file
```

判定：build 成功；自检命中预期。EXP-68 实测镜像 `5a5d866e8dca`：4 项「No such file」+ `admin_auth.py` 在位 + `app.py` 在位。

### 步骤 4 · 重建口径（三档）+ 离线窗口记录

**按「Key/配置消费面」选择重建档位，禁止单边重启破坏双容器同步（RISK-8 口径）：**

| 档位 | 触发条件 | 命令 | 实测窗口 |
|---|---|---|---|
| 单容器 | 仅 muse2api 代码/配置变（如 retention 调整、muse2api 独有变更） | `docker compose up -d muse2api` | EXP-68：≈85s（16:33:23→16:34:48 healthy） |
| 两容器 | 管理 Key 轮换 / api 镜像同变 | `docker compose up -d muse2api api` | EXP-66：两容器一次重建 healthy |
| 六容器 | 生成 Key 轮换（全部消费面一次重建，契约 §5.3） | `docker compose up -d muse2api api credit-finalizer-worker workflow-runtime-worker async-image-worker agents-bridge` | EXP-67：26s / 24s（正向/回滚） |

- `media-worker` 不在六容器清单（代码不读生成 Key）；其 env_file 透传残留至下次重建（代码不读，无功能影响，登记防 `docker inspect` 误判）。
- 窗口内请求以连接失败 / 502 / 504 表现，属预期；记录窗口起止与时长（离线窗口记录是交付证据）。

### 步骤 5 · 就绪自检

```
$ docker ps --filter name=muse2api          # → healthy
$ curl -s http://127.0.0.1:18610/healthz    # → 200
$ curl -s http://127.0.0.1:18610/readyz     # → 200
$ docker exec somnia-studio-muse2api-1 python -c "…CFG dump（掩码出证）…"   # 关键配置项与 .env 一致
$ docker inspect <容器> --format '{{json .Config.Env}}' | grep -E 'MUSE2API_(API_)?KEY'   # 双 Key 注入核对（掩码出证）
$ ./_verify_admin_key.sh                    # 行为矩阵：严格双 Key 13 项 + 回退语义 3 项（隔离实例，不触生产）
```

判定：healthy + 探针 200 + CFG dump 与 `.env` 一致 + 双 Key 注入面正确（muse2api/api 持双 Key，5 个非消费容器管理 Key 置空）+ 行为矩阵全 PASS。
EXP-68 实测：`_verify_admin_key.sh` = 16/16 PASS；EXP-67 实测：部署后即时双 Key 注入核验通过。

### 步骤 6 · 部署后回归（按变更面裁剪）

| 变更面 | 回归项 | 实测先例 |
|---|---|---|
| muse2api 任何变更 | 号池管理端点经 hono 转发（登录 hono admin → `/api/admin/muse-pool/status` 等） | EXP-66 §8.2：7 类功能含写操作 |
| 生成面代码/Key | 端到端生成 + 媒体转存（`POST /tasks` → succeeded → muse2api 落地文件与 hono 转存字节一致） | EXP-66 §5 / EXP-67 §6.1 |
| headless 剥离类 | 被删端点 404 矩阵（GET 11 + POST 5 × 双凭证态） | EXP-68：32/32 断言全 404 |
| hono/admin-web 侧 | admin-web 部署态 UI 走查 + rotate 409 契约形态 | EXP-67 §5：3 截图 + 逐字段核验 |

写操作回归注意：hono 变更类请求需同源 `Origin` 头（browserOriginGuard）；导入/删除/清冷却/批量操作等破坏性端点**不做**（避免污染真实号池与审计数据）。

### 步骤 7 · 收尾

1. 部署证据上传 Issue 附件 `deploy-summary.md`（固定文件名，同名升版）。
2. **push 溯源（惯例）**：部署分支与 release 分支 push 远端（EXP-66/68 曾遗留「未 push」，EXP-69 已收口为惯例——见本 Issue 台账）。
3. 演练临时文件清理（Key 原文、cookie、凭证中转文件）；`.env.bak-<issue>`（600）保留作回滚参考。

## 2. 测试门禁（逐文件运行口径）

> **登记事实**：部署树全量 `python -m unittest discover` = 35F+15E，根因是测试间 env 污染（`test_admin_key.py` import 时改写全局 `os.environ`），**非代码缺陷**；单文件运行全绿。测试隔离修复不在当前 Issue 范围，已向人类登记。

门禁口径（AC「可执行」的判定标准）：

```
$ cd muse2api
$ for t in tests/test_*.py; do <venv-python> "$t" >/dev/null 2>&1 || echo "FAIL: $t"; done
```

- 逐文件运行，**不以 discover 结果为准**。
- **已知 6 个环境性预存失败**（基线同败，与本副本改动无关，通过即可放行）：`test_composer_send_browser.py` / `test_full_image_viewer.py` / `test_image_inline_budget.py` / `test_media_selection.py` / `test_reference_upload_browser.py`（本机无 Chromium / ffmpeg lavfi 限制）；`test_vm_wait.py`（需 argv 参数，用法型）。Docker 镜像内依赖齐全，这 6 项可在容器内全量覆盖。
- 核心套件（每次发布必跑，EXP-68 实测全绿）：`test_admin_auth.py`（10）、`test_admin_key.py`（20，EXP-67 合流后 24）、`test_media_retention.py`（11）、`test_release_integration.py`（3）、`test_media_thumbnails.py`。
- 抽验实测（2026-12-26，部署树 `6e6966d`）：`test_estimated_usage.py` 7/7、`test_admin_key.py` 24/24。

## 3. 回滚流程

- **镜像级**：`docker tag somnia/muse2api:<rollback-tag> somnia/muse2api:local && docker compose up -d <对应档位容器>`。
- **`.env` 级**：恢复 `.env.bak-<issue>` → 按被回滚 Key 的消费面选档位重建（生成 Key = 六容器、管理 Key = 两容器）。
- **配对警告（EXP-66 N-7 教训）**：回滚镜像必须与 `.env` 形态配对——若回滚到不认识 `MUSE2API_ADMIN_KEY` 的旧镜像（如 1.6.18）而 `.env` 仍含该行，会形成 401 死锁；先删 `.env` 中该行再重建。retention=7 对旧镜像无死锁风险（EXP-68 实测结论）。
- 回滚同样记录离线窗口。

## 附录 A · 真实部署记录对照表

| 发布序列章节 | EXP-66（阶段 1，双 Key） | EXP-67（阶段 2，Key 管理面） | EXP-68（阶段 3，headless 剥离） |
|---|---|---|---|
| 步骤 0 保号 | ≈45.5h 直接过 | 低峰本地验证环境，秒级窗口 | ≈44.91h 直接过，部署中刷新 ≈48.0h |
| 步骤 1 回滚点 | `rollback-1.6.18`（3126efd5）+ `.env.bak-exp66` | `rollback-exp68-5a5d866e` + `rollback-pre-exp67`×2 + `.env.bak-exp67` | `rollback-exp66-587bfe8e`（587bfe8e）+ `.env.bak-exp68` |
| 步骤 2 merge+校验 | 两段 merge（`a1fa277` main / `cc67e04` release）零冲突；校验①恰 5 文件；校验② COPY 行 IDENTICAL | `merge-tree` 预演零冲突 → merge `6e6966d`；校验①恰 13 文件；校验② 409 文案融合 | fetch+merge `90d3e47` → `fd01326` 零冲突；校验①恰 59 文件；校验② COPY 行逐字（§2） |
| 步骤 3 构建+自检 | build 587bfe8e；version 1.6.20 + ADMIN_KEY_FROM_ENV=3 自检 | build ×3（0eb5cf6/eecbb66/9008832）；grep 六容器文案=1、ADMIN_KEY_FROM_ENV=3 | build 5a5d866e；4×「No such file」+ admin_auth 在位 |
| 步骤 4 重建+窗口 | 两容器一次重建（muse2api+api）+ 影子实例下线窗口 69s | 六容器演练 26s / 24s | 单容器 ≈85s |
| 步骤 5 就绪自检 | 双 Key 注入核验（2 持有 + 5 置空） | 部署后即时双 Key 核验 | `_verify_admin_key.sh` 16/16 PASS + CFG dump retention=7 |
| 步骤 6 回归 | 号池 7 类功能 + 生成端到端 ×2 | rotate 409 逐字段 + UI 走查 3 截图 + e2e 脚本 10/10 | 号池 9 项 + 生成转存端到端 + 404 矩阵 32/32 |
| 步骤 7 收尾 | deploy-summary 上传 | deploy-summary + 演练临时文件清理 | deploy-summary + 残留文件归档（.backup-exp68/ 600） |

## 附录 B · 非破坏性抽验清单

发布文档本身的「可执行」以两类证据支撑（不要求为写文档而真部署一次）：

1. **流程命令与真实部署记录逐条对得上**：附录 A 每格的命令形态即 EXP-66/67/68 实测执行过的命令（deploy-summary 全文可查）。
2. **当前部署非破坏性抽验**（本次 EXP-69 执行，输出见 `wrapup-summary.md`）：
   - `docker compose config --quiet`（compose 语法有效）；
   - 回滚 tag 存在性（`docker images | grep rollback-`）；
   - 部署树关键行在位（Dockerfile COPY 行、409 文案、compose 双 Key 注入 7 处）；
   - 测试门禁逐文件抽验（核心套件单文件运行）。

## 附录 C · 分支命名惯例与偏差映射

- **惯例**：实现交付 → `release/EXP-<NN>-<slug>`（fork 远端）；部署合入线 → 部署仓 `agent/devops/exp-60`。
- **已知偏差（已收口）**：EXP-68 交付分支声明为 `release/EXP-68-headless`，实际使用 `agent/backenddev/exp-68` @ `90d3e47`。EXP-69 收口：在主仓补 `release/EXP-68-headless` ref 指向 `90d3e47` 并 push fork 远端，命名序列恢复完整。
- 追溯口径：issue 文档声明分支名 ↔ fork 远端 release 分支 ↔ 部署 merge commit（`git log --merges --oneline agent/devops/exp-60`）三点互查。
