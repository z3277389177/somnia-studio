# Somnia Studio 管理端 API 契约

## 连接与鉴权

路径按 Hono 直连地址编写，开发环境默认使用 `http://localhost:8788`。沿用 Web 部署的同源反代时，由网关将浏览器侧的 `/api/*` 去掉前缀后转给 Hono。号池只挂载在 `/admin/muse-pool/*`，Hono 直连别名 `/api/admin/muse-pool/*` 已删除。前端在添加统一前缀时，号池相对路径使用 `/admin/muse-pool/*`，避免重复拼接 `/api`。

- 浏览器向 `POST /auth/login` 提交 JSON，并使用 `fetch(..., { credentials: "include" })` 登录和访问后台。服务端设置 HttpOnly 的 `tap_token` 和 `tap_refresh_token`，以及供界面识别会话的 `tap_session_present`。登录响应和会话响应返回用户资料，令牌由 Cookie 承载。
- 已持有有效访问令牌的客户端也可发送 `Authorization: Bearer <access_token>`。号池要求有效的站内登录会话，按数据库当前角色确认 `admin`。未认证或会话过期为 401，已认证但无管理员权限为 403。
- 独立管理端直连时，在 Hono 的本地 `.env` 配置逗号分隔的准确 Origin，例如 `CORS_ALLOWED_ORIGINS=http://localhost:5176`。以 `127.0.0.1` 启动前端时配置对应 Origin，并让 API 地址也使用 `127.0.0.1`。生产使用同站点 HTTPS 或同源反代，符合现有 `SameSite=Lax` Cookie 设置。携带会话 Cookie 的写请求需要有效 `Origin`，浏览器会自动提供。
- 表中的 `?` 表示可省略，`null` 表示显式空值，`204` 表示空响应体。现有 API 错误以 `error` 为主，部分含 `code`、`message`、`issues` 或 `details`。日期通常为 ISO 字符串，Muse 号池时间戳为 Unix 秒。

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `POST /auth/login` | `{username, password}`，账号 1–64 字符，密码 6–128 字符 | `{authenticated:true,user:AuthUser}` |
| `GET /auth/session` | 管理端直接读取 JSON 时省略 `redirect` 和 `redirect_uri` | `{authenticated:true,user:AuthUser}`。无会话时 401，可附 `loginUrl` |
| `POST /auth/refresh` | 浏览器携带刷新 Cookie | `{authenticated:true,user:AuthUser}` 并刷新 Cookie |
| `POST /account/logout` | 当前登录会话 | `{revoked:boolean}` 并清除 Cookie |
| `POST /auth/github/exchange` | `{code}`，使用 GitHub 登录时调用 | `{authenticated:true,user:AuthUser}` 并设置 Cookie |

`AuthUser` 含 `sub, login, guest, hasPassword`，可含 `name, role, avatarUrl, email, phone`。管理端入口可用 `role === "admin"` 做界面分流，服务端独立校验实际操作权限。

## Muse 号池

管理端基址在浏览器侧为 `/api/admin/muse-pool`，由反代去掉 `/api` 后转给 Hono 的 `/admin/muse-pool`。Hono 根据 `MUSE2API_BASE_URL` 选取服务端节点，默认 `http://127.0.0.1:18610`。生产环境须单独配置 `MUSE2API_ADMIN_KEY`，仅由后端通过 `X-API-Key` 发送给管理接口。生成接口使用独立的 `MUSE2API_API_KEY`。旧部署未配置管理 Key 时会回退到生成 Key 并告警。号池响应带 `Cache-Control: no-store`。

即使开启 `DEBUG_HTTP_LOG_UNSAFE`，Hono 也会跳过号池管理路径及其子路径的完整 HTTP 调试日志。反代误留 `/api` 前缀时，未匹配路由的请求仍返回 404，调试日志同样跳过该请求。请求追踪保留请求 ID、路径、状态码和耗时，结构化事件中的 Cookie、令牌和连接码字段显示为 `***`。

浏览器扩展导入（`/extension/*`）不走登录态：管理端用管理员会话签发 15 分钟短时令牌并封装成 `somnia-ext:` 一键连接码，扩展拿连接码里的 `importUrl` + `token` 直接 `POST /extension/import`，Hono 校验令牌（HMAC-SHA256，`timingSafeEqual`，与登录 JWT 结构互不兼容）并查库确认签发管理员仍有效后，沿用 `importAccounts` 校验转发 `POST /admin/accounts`；`MUSE2API_ADMIN_KEY` 始终留在 Hono。该路径是全站唯一跳过全局 Origin 守卫与全局 CORS 的入口，由自身 CORS 仅放行 `chrome-extension://` 与 loopback Origin。

| 方法与相对路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /status` | 无 | `{accounts:MuseAccount[],stats:PoolStats,generation_queue:QueueSettings,tasks:MuseTask[],media_count,browser_running,essential_cookies,base_url,config}`。最多含最近 20 条任务 |
| `GET /keepalive/status` | 无 | `{running,last_run,last_result,next_run}`，时间和结果可为 `null`，结果结构见批量保活 |
| `GET /generation-queue` | 无 | `QueueSettings` |
| `PUT /generation-queue` | `{queue_timeout?:number}`，整数 0–86400 秒，省略时用节点默认 3600 | `QueueSettings` |
| `GET /accounts` | 无 | `{accounts:MuseAccount[],stats:PoolStats}`，筛选与分页由界面完成 |
| `POST /accounts` | `{label?, cookies?, cookie_header?, expires?, batch?, proxy?}`。至少一种导入方式。批量每行 `标签 \| Cookie 字符串`，标签可省略 | `{added:[{id,label,cookie_count,expires_at}],count,essential_missing:string[],warning}` |
| `PATCH /accounts/:aid` | `{label?:string,enabled?:boolean,proxy?:ProxyInput\|null}`，至少一项。显式 `null` 清除代理，省略则保留 | `MuseAccount` 基础字段。列表派生字段用 `GET /accounts` 更新 |
| `DELETE /accounts/:aid` | 无 | `{deleted:true,id}` |
| `POST /accounts/:aid/cookies` | `{cookies?,cookie_header?,expires?}`，至少提供 Cookie 字典或字符串 | `{ok:true,id,cookie_count,expires_at}` |
| `POST /accounts/:aid/test` | 无 | `{ok,message,synced?,quota?,quota_error?}`，`ok:false` 也可返回 200 |
| `POST /accounts/:aid/proxy/test` | 空请求体或 `null` 检测已保存代理，`{proxy:ProxyInput}` 检测待保存代理 | `{ok,proxy_configured,proxy_reachable,exit_ip,session_ok,workspace_status,message,tested_saved_proxy}` |
| `POST /accounts/:aid/quota` | 无 | `MuseQuota`，节点更新该账号的额度缓存 |
| `POST /quota` | 无，由节点选一个可用账号 | `MuseQuota` |
| `POST /accounts/:aid/clear-cooldown` | 无 | `{ok:true}` |
| `POST /accounts/keepalive` | Query `force=true\|false`，默认 `true` | `KeepaliveRun` 或 `{status:"busy",message}` |
| `POST /accounts/:aid/keepalive` | 无 | `KeepaliveResult` |
| `POST /accounts/:aid/relogin` | 无，使用账号已保存的会话验证并同步 | 与该账号 `/test` 同形 |
| `GET /tasks` | Query `limit=1..500`，默认 50，按创建时间倒序 | `{tasks:MuseTask[]}` |
| `DELETE /tasks/:tid` | 无 | `{deleted:true}` |
| `POST /tasks/clear` | 空请求体或 `{keep?:number}`，保留最新条数，默认 0，非负整数 | `{removed:number}` |
| `GET /apikey` | 无，需管理员 | 接入 Key 掩码（前 4 + `****` + 后 4）与接入地址，原始 Key 不出 muse2api |
| `POST /apikey/rotate` | 无，需管理员 | 轮换后的掩码凭证；env 管理形态下上游固定 409 `muse_pool_rotate_env_managed` 并附 `.env` 与容器重建步骤 |
| `GET /extension.zip` | 无，需管理员。`application/zip`，`Content-Disposition: attachment; filename="somnia-muse-cookie-extension.zip"`，`Cache-Control: no-store` | 浏览器扩展安装包。由 `hono-api/assets/muse-cookie-extension/`（manifest.json / popup.html / popup.js / 安装说明.txt）用 Node 内置 zlib 实时打包，零外部依赖 |
| `POST /extension/token` | 空请求体或 `{origin?:string}`，需管理员。`origin` 为管理端访问源（仅 http/https），省略时取请求来源（兼容 `X-Forwarded-Host` / `X-Forwarded-Proto`） | `{token,expiresAt,importUrl,connectCode}`。令牌 15 分钟有效、仅限 `POST /extension/import`；`importUrl = {origin}/api/admin/muse-pool/extension/import`；`connectCode = somnia-ext:<base64url(JSON{importUrl,token,expiresAt})>` |
| `POST /extension/import` | `Authorization: Bearer <token>`（上述短时令牌，不依赖登录态；登录 JWT 不被接受）。请求体同 `POST /accounts`。CORS 仅放行 `chrome-extension://<32 位 a-p>` 与 loopback Origin，预检 `Allow-Methods: POST, OPTIONS`、`Allow-Headers: Authorization, Content-Type` | 同 `POST /accounts`。使用时仍查库确认签发管理员为未禁用、未删除的 `admin`，否则 403 |

- `QueueSettings = {queue_timeout:number}`。`PoolStats = {total,enabled,disabled,healthy,error,expiring,expired}`，字段均为计数。水位卡的已验证可用数用 `healthy`，异常用 `error`，视频冷却数由账号列表中 `video_cooldown_left > 0` 统计。若需显示“可用且未过期”，按 `enabled && ok === true && (expires_at == null || expires_at > now)` 筛选。
- `MuseAccount` 含 `id,label,enabled,ok:boolean | null,note,created_at,last_used,last_keepalive,use_count,synced_at,expires_at,cookie_count,proxy`，其中 `proxy` 为 `{server,username,has_password}` 或 `null`。列表还含 `essential_ok,expires_estimated,one_tap_ready,one_tap_due,vml_expires_at,sess_expires_at,onetap_expires_at,device_expires_at,video_24h_count,video_next_slot_at,video_cooldown_until,video_cooldown_left,video_cooldown_reason`，有检测记录时可附 `quota,proxy_status`。会话未检查时 `ok:null`。原始 Cookie 字典、Cookie 过期字典、代理密码及节点 Key 已过滤。
- `cookies` 是 `Record<string,string>`，`expires` 是 Cookie 名到整数 Unix 秒的映射。`ProxyInput = {server:string,username?:string,password?:string | null}`。节点接受显式端口的 `http://`、`socks5://`、`socks5h://` 代理，以及含认证信息的代理 URL。同一代理地址和用户名下，密码省略或为 `null` 时由节点保留原值。
- `MuseQuota` 可含 `found,plan,weekly_reset,weekly_used_pct,extra_left,extra_used_pct,extra_expires,checked_at`，读取不到额度时旧缓存由节点保留。`KeepaliveRun = {checked_at,refreshed_count,refreshed:KeepaliveResult[],skipped_count,skipped:[{id,label,reason}]}`。`KeepaliveResult` 至少含 `id,ok`，可含 `label,vm_id,vm_state,wake_ok,one_tap_renewed,expires_at,sess_expires_at,onetap_expires_at,quota,busy,error,cookies_rotated`。
- `MuseTask` 基础字段为 `id,object,kind,prompt,status,created_at,updated_at,result,error`，运行时可附 `progress,account,attempt,started_at,last_error,queue_elapsed,elapsed,total_elapsed`。结果可能包含媒体文件名与 URL。任务排查以状态、耗时和节点端详细日志为依据。
- 上游自由文本诊断（例如 `note,message,error,last_error,warning`）有内容时替换为统一提示，结构化状态字段用于界面判断。普通请求超时为 30 秒，单账号浏览器操作及额度查询为 180 秒，批量保活为 900 秒。代理超时后先读取状态，避免重复提交写操作。

| HTTP | 错误码 | 含义 |
| --- | --- | --- |
| 400 | `muse_pool_invalid_body`、`muse_pool_invalid_query`、`muse_pool_invalid_path` | 入口参数无效 |
| 400 / 422 | `muse_pool_upstream_invalid_request`、`muse_pool_upstream_validation` | 节点拒绝操作或参数校验失败 |
| 401 / 403 | `unauthorized`、`session_*`、`forbidden` | 登录会话缺失、失效或权限不足 |
| 400 / 401 / 403 | `muse_pool_extension_origin_invalid`、`muse_pool_extension_token_invalid`、`muse_pool_extension_admin_invalid` | 扩展导入：`origin` 无效、短时令牌缺失/过期/篡改、签发管理员已失效 |
| 403 | `origin_not_allowed`、`origin_required` | Origin 校验失败 |
| 404 / 409 / 429 | `muse_pool_upstream_not_found`、`muse_pool_upstream_conflict`、`muse_pool_upstream_rate_limited` | 节点资源不存在、正忙或限频 |
| 502 | `muse_pool_upstream_auth`、`muse_pool_upstream_error` | 节点鉴权、会话校验或其他操作失败，可读取 `details.upstreamStatus` |
| 502 | `muse_pool_upstream_response`、`muse_pool_upstream_unavailable` | 节点返回无效响应或连接不可用 |
| 503 | `muse_pool_not_configured`、`muse_pool_invalid_node` | Hono 节点配置缺失或地址无效 |
| 503 | `muse_pool_extension_assets_missing` | `assets/muse-cookie-extension/` 目录缺失或为空，无法打包扩展 |
| 504 | `muse_pool_upstream_timeout` | 节点响应超时 |

## 用户、积分与任务日志

以下 `/admin/users` 接口需要站内管理员权限。

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /admin/users` | Query `q?,page?,pageSize?,includeDeleted?`，页从 1 起，`pageSize` 最大 500 | `{items:AdminUser[],total,page,pageSize}` |
| `PATCH /admin/users/:userId` | `{role?:"admin"\|null,disabled?:boolean}` | `AdminUser` |
| `DELETE /admin/users/:userId` | 无，软删除 | 204 |
| `POST /admin/users/:userId/credits` | `{delta:number,note?:string}`，正数发放，负数扣减，绝对值最大 10000000 | `AdminUser` |
| `GET /admin/users/credit-grants` | Query `q?,grantType?:monthly\|daily,from?,to?,page=1,pageSize=20`，日期为含偏移的 ISO，最大每页 100 | `{items:CreditGrant[],total,page,pageSize}` |
| `PUT /admin/users/:userId/membership` | `{productId:string\|null,skuId?,endAt?}`，选择套餐时必传含偏移的 ISO `endAt`，传 `productId:null` 取消 | `AdminUser` |
| `GET /admin/users/:userId/credits` | 无 | `{userId,teamId,totals:{deductTotal,deductMonth,deductToday,frozenNow,countTotal},byTaskKind:[{taskKind,count,amount}]}` |
| `GET /admin/users/:userId/credits/ledger` | Query `entryTypes?`（逗号分隔）、`taskIdLike?,since?,until?,cursor?,cursorAt?,limit?`（1–100） | `{items:[{id,entryType,amount,taskId,taskKind,actorUserId,note,createdAt}],nextCursor:{id,createdAt}\|null}` |
| `GET /admin/users/:userId/tasks/:taskId/log` | 无 | `{taskId,userId,result,credits,statuses,vendorCalls}`，见下方 |

- `AdminUser` 包含 `id,login,name,avatarUrl,email,phone,role,guest,disabled,deletedAt,lastSeenAt,createdAt,updatedAt,accountId,accountName,credits,creditsFrozen,creditsAvailable,membership`。`membership` 可为 `null`，有值时包含 `subscriptionId,planCode,startAt,endAt,billingCycle,monthlyCredits,dailyGiftCredits,concurrencyLimit,capacityLabel,timezone`。
- `CreditGrant` 包含 `id,subscriptionId,ownerId,teamId,userLogin,userName,userEmail,planCode,subscriptionStatus,grantType,grantKey,amount,grantedAt,expiresAt,expiredAmount,processedAt`。手动发放也可在用户的积分流水里追溯。
- 任务详情的 `result` 为 `null` 或 `{vendor,kind,status,completedAt,updatedAt,raw}`，`credits` 为 `{reserved,deducted,released,pending}`。`statuses[]` 含 `id,provider,status,data,createdAt,completedAt`。`vendorCalls[]` 含 `rowId,vendor,status,startedAt,finishedAt,durationMs,errorMessage,requestJson,responseJson`。先从账单流水取得 `taskId` 再打开任意用户的任务详情。

`GET /tasks/logs` 提供全站任务调用日志。参数为 `page?,pageSize?,userId?,vendor?,status?,taskKind?,taskId?,createdFrom?,createdTo?`。返回 `{items,page,pageSize,total,totalPages}`，每项含 `vendor,taskId,userId,userLogin,userName,taskKind,status,startedAt,finishedAt,durationMs,errorMessage,requestPayload,upstreamResponse,createdAt,updatedAt`。普通登录用户只能查自身，且每页最多 20 条。管理员可用此列表进入上面的单任务详情。

## 账户设置、通知和登录设备

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /admin/account/settings` | 无 | `{configured,settings:AccountSettings\|null,effectiveSessionTtlDays,effectiveMaxActiveSessions}` |
| `PUT /admin/account/settings` | 完整的 `AccountSettings` | 同上 |
| `GET /admin/account/notifications` | Query `cursor?,limit=20`，1–50 | `{items:[{id,userId,userName,type,title,body,readAt,createdAt}],nextCursor}` |
| `POST /admin/account/notifications` | `{audience:"all"\|"users",userIds?,type,title,body,actionUrl?,metadata?}`，定向必填 `userIds`，最多 500 个，链接用 HTTPS 或站内相对路径 | `{createdCount,createdAt}` |
| `GET /admin/account/sessions` | Query `cursor?,limit=50,userId?,activeOnly=true`，`limit` 1–100，`activeOnly` 传 `true` 或 `false` | `{items:[{id,userId,userName,deviceLabel,createdAt,lastSeenAt,expiresAt,revokedAt,revokedReason}],nextCursor}` |
| `DELETE /admin/account/sessions/:id` | 无 | `{id,revokedAt}` |
| `GET /account/check-in` | 当前会员会话 | `{configured,enabled,rewardCredits,today,checkedInToday,cumulativeDays,missedDays,balance}` |
| `POST /account/check-in` | 当前会员会话 | 同上并附 `awarded:boolean` |

`AccountSettings` 包含 `checkInEnabled:boolean,checkInRewardCredits:1..1000000,membershipEnabled:boolean,sessionTtlDays:1..90,maxActiveSessions:1..50`。保存前部署需设置 `COMMERCE_PLATFORM_OWNER_ID`。当前后台的签到管理通过设置接口完成，`/account/check-in` 反映当前登录用户的签到状态。

## 邀请运营

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /admin/referral/config` | 无 | `ReferralConfig\|null` |
| `PUT /admin/referral/config` | 可更新 `enabled,title,body,cta_text,invitee_welcome_credits,anti_self_check,anti_self_window_days` | `ReferralConfig\|null` |
| `GET /admin/referral/overview` | Query `search?,limit=100` | `{items:ReferralOverview[]}` |
| `GET /admin/referral/bindings` | Query `referrerUserId?,limit=200` | `{items:ReferralBinding[]}` |
| `GET /admin/referral/grants` | Query `referrerUserId?,limit=200` | `{items:ReferralGrant[]}` |
| `POST /admin/referral/image:regenerate` | 无 | 更新后的 `ReferralConfig\|null` |
| `GET /api/referral/campaign` | 公开访问，路径按 Hono 直连 | `{enabled,title,body,ctaText,imageUrl,inviteeWelcomeCredits}` |
| `GET /api/referral/me` | 当前用户 | `{inviteCode,inviteUrl}` |
| `GET /api/referral/stats` | 当前用户 | `{inviteeCount,totalGrantedCredits}` |

- `ReferralConfig` 含 `id,enabled,title,body,cta_text,image_url,anti_self_check,anti_self_window_days,invitee_welcome_credits,updated_at`。其中 `enabled` 和 `anti_self_check` 使用数字标记。封面 `image_url` 由服务生成，运营配置页通过重新生成接口更新。
- `ReferralOverview` 含 `referrer_user_id,referrer_login,referrer_phone,referrer_invite_code,invitee_count,total_granted_credits,last_grant_at`。`ReferralBinding` 含 `invitee_user_id,invitee_login,invitee_phone,referrer_user_id,referrer_login,referrer_phone,referrer_bound_at,invitee_grant_total`。
- `ReferralGrant` 含 `id,source_topup_ledger_id,referrer_user_id,invitee_user_id,kind,granted_credits,ledger_entry_id,created_at,referrer_login,invitee_login`，当前 `kind` 为 `welcome_bonus`。

## 商品、会员和商业字典

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /products` | Query `keyword?,status?:draft\|active\|inactive,scope?:all\|billing,entitlementType?,page=1,size=20`，`size` 1–100 | `{items:Product[],total,page,size}` |
| `GET /products/:id` | 商品 ID | `Product` |
| `POST /products` | `ProductInput` | `Product` |
| `PUT /products/:id` | `ProductInput`，路径 ID 生效 | `Product` |
| `PATCH /products/:id/status` | `{status:"draft"\|"active"\|"inactive"}` | `Product` |
| `DELETE /products/:id` | 商品 ID | 204 |
| `GET /commerce/dictionaries` | Query `dictType?` | `DictionaryItem[]`，管理员可读取平台范围 |
| `POST /commerce/dictionaries` | `{id?,dictType,code,name,valueJson?,enabled?,sortOrder?}` | `DictionaryItem` |
| `DELETE /commerce/dictionaries/:id` | 字典 ID，按服务端所有者权限校验 | 204 |
| `POST /commerce/products/:productId/entitlement` | `{entitlementType:"none"\|"membership"\|"team_plan"\|"skill_license",config}` | `{productId,entitlementType,configJson,createdAt,updatedAt}` |
| `GET /commerce/subscriptions/active` | 当前用户 | `Subscription[]` |
| `GET /commerce/subscriptions/:id/quotas` | 订阅 ID，当前用户 | `SubscriptionDailyQuota[]` |
| `POST /commerce/subscriptions/:id/consume` | `{amount:number,idempotencyKey:string,reason?:string}`，`amount` 为正整数 | `SubscriptionDailyQuota` |

- `ProductInput` 需要 `title,priceCents,stock`，可传 `id,subtitle,description,currency,status,coverImageUrl,images,skus`，`currency` 默认 `CNY`。`skus[]` 的输入含 `name,priceCents,stock`，可传 `id,spec,status,isDefault`。金额和库存用非负整数。返回的 `Product` 另含 `entitlementType,entitlementConfigJson,createdAt,updatedAt`，SKU 另含 `productId,createdAt,updatedAt`。
- 会员权益 `config` 需要 `billingCycle:"monthly" | "annual",durationDays,monthlyCredits,dailyGiftCredits,concurrencyLimit,capacityLabel,timezone`，可传按 SKU ID 索引的 `skuConfigs` 与展示设置 `presentation`。SKU 配置使用同一组基础字段并可带 `compareAtPriceCents`。
- `DictionaryItem` 含 `id,ownerId,dictType,code,name,valueJson,enabled,sortOrder,createdAt,updatedAt`。`valueJson` 和 `configJson` 为 JSON 字符串或 `null`。
- `Subscription` 含 `id,ownerId,planCode,status,startAt,endAt,billingCycle,durationDays,monthlyCredits,dailyGiftCredits,concurrencyLimit,capacityLabel,creditGrantCount,creditGrantsIssued,nextCreditGrantAt,timezone,createdAt,updatedAt,canceledAt`。`SubscriptionDailyQuota` 含 `id,subscriptionId,ownerId,quotaDate,dailyLimit,usedCount,remaining,createdAt,updatedAt`。
- 权益和字典的完整字段验证见 `commerce/commerce.schemas.ts`，商品见 `product/product.schemas.ts`。

## 团队、席位及并发套餐

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /teams` | 无 | `Team[]` |
| `POST /teams` | `{name,ownerUserId?,ownerLogin?}`，管理员可指定所有者 | `{id}` |
| `GET /teams/me` | Query `teamId?` 或 Header `X-Team-Id` | `{team:Team,role}\|{team:null}` |
| `PATCH /teams/:teamId` | `{name}` | 204 |
| `DELETE /teams/:teamId` | 团队 ID | 204 |
| `GET /teams/:teamId/members` | 团队 ID | `TeamMember[]` |
| `POST /teams/:teamId/members` | `{userId?,login?,role?}`，通过用户 ID 或登录名选择成员 | 204 |
| `DELETE /teams/:teamId/members/:memberId` | 成员用户 ID | 204 |
| `GET /teams/:teamId/invites` | 团队 ID | `TeamInvite[]` |
| `POST /teams/:teamId/invites` | `{email?,phone?,login?,expiresInDays?}` | `TeamInvite` |
| `POST /teams/invites/accept` | `{code}` | `{teamId}` |
| `POST /teams/:teamId/topup` | `{amount:number,note?}`，整数 1–10000000 | `Team` |
| `GET /teams/:teamId/ledger`、`GET /teams/me/ledger` | Query `limit=20,before?,beforeId?`，`limit` 1–50 | `{items,hasMore,nextBefore,nextBeforeId}` |
| `POST /teams/projects/:projectId/share` | `{teamId,shared:boolean}` | `{projectId,teamId,access:"edit",createdAt,updatedAt}` 或 204 |
| `GET /teams/subscription-plans`、`GET /teams/subscription-plans/admin/all` | 无，后者需管理员且可见停用套餐 | `TeamPlan[]` |
| `POST /teams/subscription-plans/admin`、`PUT /teams/subscription-plans/admin/:planId` | `{id?,name,tier,minSeats,maxSeats,features,sortWeight?,enabled?}` | `TeamPlan` |
| `GET /teams/:teamId/subscription` | 团队 ID | `TeamSubscription\|null` |
| `GET /teams/:teamId/subscriptions` | 团队 ID | `TeamSubscription[]` |
| `POST /teams/:teamId/subscription` | `{planId,billingCycle?:"annual",seatCount?,issueCreditsNow?}` | `TeamSubscription` |
| `DELETE /teams/:teamId/subscription`、`DELETE /teams/:teamId/subscriptions/:subId` | 路径中的团队和订阅 ID | 204 |

- `Team` 含 `id,name,credits,creditsFrozen,creditsAvailable,maxMembers,memberCount,personal,createdAt,updatedAt`。`TeamMember` 含 `userId,login,name,avatarUrl,email,phone,role,createdAt,updatedAt`，角色为 `owner | admin | member`。`TeamInvite` 含 `id,teamId,code,email,phone,login,status,expiresAt,createdAt,updatedAt`。
- 团队账单行含 `id,teamId,teamName,entryType,amount,taskId,taskKind,actorUserId,note,createdAt`。游标将返回的 `nextBefore` 和 `nextBeforeId` 一并带回。
- `TeamPlan` 在创建字段之外含 `createdAt,updatedAt`。并发字段是 `features.concurrent_tasks_per_seat` 与 `features.unlimited_concurrent_tasks`，套餐还要求 `features.creditGrants.annual.includedCreditsPerSeat` 和 `features.presentation.variantOrder`。其余功能和展示字段见 `team/team-subscription.schemas.ts`。
- `TeamSubscription` 含 `id,teamId,planId,plan?,billingCycle,seatCount,status,currentPeriodStart,currentPeriodEnd,nextCreditRenewalAt,lastRenewedAt,creditsPerRenewal,cancelledAt,createdAt,updatedAt`。团队普通操作受成员、团队角色或资源归属约束，套餐管理和订阅激活使用管理员会话。

## 模型、定价及供应商

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /muse-models/readiness` | 无 | `{ready,reasons,accountCount,modelCount,enabledModelCount,executableModelCount}`，不抛错 |
| `GET /muse-models` | Query `enabled?:true\|false,kind?:text\|image\|video\|audio,refresh?,selectable?,include_action_models?`，后三个开关传 `true` 生效 | `MuseModel[]` |
| `PUT /muse-models/status` | `{modelKey:string,enabled:boolean}`，需管理员；`modelKey` 须为号池已发布模型，否则 404 `muse_model_not_found` | `MuseModel` |
| `GET /billing/models` | 无 | `[{modelKey,labelZh,kind,vendor?}]` |
| `GET /billing/model-costs` | 无 | `ModelCost[]` |
| `POST /billing/model-costs` | `{modelKey,specKey?,cost:number,enabled?}` | `ModelCost` |
| `DELETE /billing/model-costs/:modelKey` | Query `specKey?` | 204 |

- 生成模型由 Muse 号池发布（`muse2api` 的 `/v1/models`），类型、协议与规格由 hono-api 的号池模型注册表维护；`/muse-models` 的列表与就绪状态使用通用登录鉴权。
- `MuseModel` 含 `modelName,requestModelKey,routingAliases,displayLabel,description,tags,endpoints,runtimeEndpoints,kind,enabled,meta`，可含 `pricing:{cost,enabled,specCosts:[{specKey,cost,enabled}]}` 及 `videoAnalysisPricing`。启停写入 hono 自有的定价行（与 `/billing/model-costs` 同源），未定价模型按默认 1 积分/次建行。
- `MusePoolReadiness.reasons` 取 `pool_unconfigured | pool_unreachable | pool_auth_failed | no_account | no_enabled_models | no_executable_models`；`accountCount` 在号池未配置或不可达时为 `null`。
- `ModelCost = {modelKey,specKey?,cost,enabled,createdAt,updatedAt}`。定价单位为积分，`specKey` 最长 120 字符，允许字母、数字、冒号、下划线与短横线。

## 统计与运营配置

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /stats` | 无 | `{onlineUsers,totalUsers,newUsersToday,circulatingCredits,consumedCredits}` |
| `POST /stats/ping` | 已登录用户 | `{ok:true}` |
| `GET /stats/dau` | Query `days=30`，1–365 | `{days,series:[{day,activeUsers}]}`，日期按 UTC |
| `GET /stats/vendors` | Query `days=7,points=60`，上限分别为 365 和 180 | `{days,points,vendors:[{vendor,total,success,avgDurationMs,successRate,lastStatus,lastAt,lastDurationMs,history:[{status,finishedAt}]}]}` |
| `GET /stats/requests` | Query `days=7,limit=200,pathPrefix?`，前两项上限 90 和 500 | `{days,limit,sinceIso,items:[{id,userId,apiKeyId,method,path,status,stage,aborted,startedAt,finishedAt,durationMs,trace}]}` |
| `GET /stats/rankings/skills` | 无 | `{configured,config,creditBalance,canListSkills,items}` |
| `PUT /stats/rankings/skills` | `{purchaseWeight,freshnessWeight,freshnessHalfLifeDays,items}` | 同上 |
| `GET /stats/rankings/homepage-videos` | 无 | `{configured,config}` |
| `PUT /stats/rankings/homepage-videos` | `{engagementWeight,freshnessWeight,freshnessHalfLifeDays,items}` | `{configured:true,config}` |
| `GET /stats/rankings/homepage-video-moderation` | 无 | `{configured,config}` |
| `PUT /stats/rankings/homepage-video-moderation` | `{kind:"homepageVideoModeration",version:1,blockedAssetIds:string[]}` | `{configured:true,config}` |
| `POST /stats/prompt-evolution/run` | `{sinceHours?,minSamples?,dryRun?}` | `{ok,runId,job,sinceHours,sinceIso,dryRun,guardrail:{minSamples,hasEnoughSamples},metrics,action}` |
| `GET /stats/prompt-evolution/runs` | Query `limit=20`，1–200 | `{items:[{id,actorUserId,sinceHours,minSamples,dryRun,action,metrics,createdAt}]}` |
| `GET /stats/prompt-evolution/runtime` | 无 | `{activeRunId,canaryPercent,status,lastAction,note,updatedAt,updatedBy}` |
| `POST /stats/prompt-evolution/publish` | `{runId,canaryPercent}`，比例 1–100 | `{ok,activeRunId,canaryPercent,status,updatedAt}` |
| `POST /stats/prompt-evolution/rollback` | `{toRunId?,reason?}` | `{ok,activeRunId,status,updatedAt}` |

`/stats` 定义的是平台用户和积分总览。号池中的任务运行状态可从 `/status` 或 `/tasks` 查看，按 `queued` 与 `processing` 统计时，范围是本次返回的任务列表。

## 请求追踪

管理端「系统 → 请求追踪」按请求 ID 回读落库的请求日志，需要管理员会话。

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /admin/request-logs/:requestId` | 路径为 `X-Request-Id` / `X-Trace-ID`，trim 后 1–128 字符 | 该请求的落库行；仅慢请求与中止请求落库，无记录时 404 `{error:"not_found"}` |

## 项目、提示词、知识库与技能

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /admin/projects` | Query `q?,ownerId?,isPublic?,limit?`，`limit` 1–1000 | `AdminProject[]` |
| `PATCH /admin/projects/:projectId` | `{name?,isPublic?,templateTitle?,templateDescription?,templateCoverUrl?,sortWeight?}` | `AdminProject` |
| `DELETE /admin/projects/:projectId` | 项目 ID | 204 |
| `GET /admin/ai/node-presets` | Query `type?` | `NodePreset[]` |
| `POST /admin/ai/node-presets` | `{id?,title,type,prompt,description?,referenceImageUrl?,styleReference?,enabled?,sortOrder?}` | `NodePreset` |
| `DELETE /admin/ai/node-presets/:id` | 预设 ID | 204 |

| `GET /admin/agents/skills` | 无 | `AgentSkill[]` |
| `POST /admin/agents/skills` | `{id?,key?,name?,description?,content?,logoUrl?,category?,enabled?,visible?,sortOrder?}` | `AgentSkill` |
| `DELETE /admin/agents/skills/:id` | 技能 ID | 204 |
| `GET /admin/agents/built-ins` | 无 | `AdminBuiltInCapability[]` |
| `PUT /admin/agents/built-ins/:capabilityKey` | `{enabled:boolean}` | `AdminBuiltInCapability` |

- `AdminProject` 含 `id,name,isPublic,ownerId,owner,ownerName,cloneCount,sortWeight,flowCount,createdAt,updatedAt,templateTitle,templateDescription,templateCoverUrl`。
- `NodePreset` 在编辑字段外含 `scope,createdAt,updatedAt`。类型和引用图约束见 `ai/ai.schemas.ts`。
- `AgentSkill` 含 `id,key,name,description,content,logoUrl,category,enabled,visible,sortOrder,createdAt,updatedAt`。创建与更新使用同一路由，编辑时传现有技能 ID。`AdminBuiltInCapability` 含 `id,key,name,description,requiredTools,sideEffects,replaceable,enabled,updatedAt,updatedByUserId`。

### Agent 诊断和上下文

下列路径统一以 `/admin/agents` 为基址。诊断对象和请求约束定义在 `agents/agents.schemas.ts` 和对应路由的导入文件中。

| 方法与相对路径 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /diagnostics` | `AgentDiagnosticsQuerySchema`，支持 trace ID、状态、类型、时间范围、游标和条数 | `AgentDiagnosticsResponseSchema` |
| `GET /diagnostics/workflows/:runId/nodes/:nodeId/events` | Query `beforeSeq?,limit?` | 工作流节点事件页 |
| `GET /diagnostics/video-runs/:runId/atomic-nodes/:nodeId/history` | 视频执行 ID 和原子节点 ID | 原子节点历史 |
| `GET /diagnostics/executions/:traceId/events` | Query `afterSeq?,beforeSeq?,limit?` | `AgentExecutionEventPageSchema` |
| `GET /diagnostics/executions/:traceId/export` | Trace ID | 执行诊断 JSON 包 |
| `POST /diagnostics/feedback` | `CreateAgentHumanFeedbackRequestSchema` | 201，`AgentHumanFeedbackSchema` |
| `POST /diagnostics/regression-examples` | `CreateAgentRegressionExampleRequestSchema` | 201，`AgentRegressionExampleSchema` |
| `GET /project-context` | Query `projectId,bookId?,chapter?,refresh?` | `ProjectWorkspaceContextSchema` |
| `PUT /global-context/file` | `{fileName:"GLOBAL_RULES.md",content:string}`，正文最长 200000 字符 | 更新后的文件结果 |
| `GET /global-context/version` | Query `fileName,versionId` | `ProjectWorkspaceContextFileVersionContentSchema` |
| `PUT /global-context/rollback` | `{fileName:"GLOBAL_RULES.md",versionId}` | 回滚后的文件结果 |

## 商业化 Phase A/B（`modules/commercial`）

单管理员商业化模块，规格见 `spec.md`「商业化 Phase A」「商业化 Phase B」。管理端接口统一挂在 `/admin` 下，经登录中间件与唯一管理员校验，响应带 `Cache-Control: no-store`。

- 标注「写」的接口要求请求头 `Idempotency-Key`（8–128 个可见字符）；带 Cookie 的浏览器请求还须通过同源 `Origin` 校验并携带 `X-CSRF-Token`，令牌由 `GET /admin/security/csrf`（管理端）或 `GET /billing/csrf`（用户侧）下发。
- 标注「写+确认」的高危接口须先调 `POST /admin/action-previews` 取得 `previewId`（5 分钟内有效、绑定会话 / 动作 / 对象 / 修订号 / 入参摘要），再随请求回传 `{previewId,expectedRevision,reason}`。
- 成功状态码非 200 的在用途列注明；错误体为 `{code,message}`，常见 `409` 为预览失效、状态冲突或修订号过期。

### 单管理员底座、审计与号池告警（`admin.routes.ts`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/security/csrf` | 管理端 CSRF 令牌 `{token}` |
| `GET /admin/audit-logs` | Query `action?,objectId?,cursor?,limit?`（≤100），管理员操作审计 `{items,nextCursor}` |
| `POST /admin/action-previews` | 写。`{action,objectId,input}` 生成高危操作预览，`action` 取值：`settings.publish`、`payment.suspend`、`billing.adjust`、`task.compensate`、`refund.create / resolve / reject`、`reconciliation.settlement`、`case.action`、`content.takedown`、`fulfillment.retry`、`product.publish / offline`、`price.publish`、`announcement.publish / offline`、`notification.send / stop / recall / retry`、`showcase.publish`、`moderation.decision`、`subscription.change`、`incident.action` |
| `GET /admin/metrics/overview` | 经营总览 |
| `GET /admin/metrics/task-costs` | Query `from?,to?,modelKey?,taskKind?`，按模型 / 能力的任务数、成功率、重试成本、P95、未归因成本与覆盖率 |
| `GET /admin/pool/health` | 号池健康分层：连接、账号（排除隔离）、真实输出与最近成功 |
| `POST /admin/pool/probes` | 写。记录一次真实输出探测，受 G07 日预算约束、不扣用户积分，202 |
| `GET /admin/incidents` | Query `state?`，号池告警列表 `{items,nextCursor:null}` |
| `POST /admin/incidents/:id/actions` | 写+确认。`{action:ISOLATE\|RETEST\|MUTE\|RESTORE,until?,version}`，202 |

### 系统设置（`settings.routes.ts`，挂 `/admin/settings`）

十组配置以 `scope` 区分：`site / auth / mail / rewards / billing / storage / muse / payment-zpay / content / runtime`。草稿入参统一为 `{baseRevision,patch,secretOps?}`，`secretOps` 按字段声明 `keep / replace / clear`，密钥只写不读。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/settings` | 十组配置当前值 `{items}` |
| `GET /admin/settings/:scope` | 单组配置（草稿、生效值、版本与密钥掩码） |
| `GET /admin/settings/:scope/history` | 最近 100 个版本 `{items}` |
| `GET /admin/settings/:scope/runtime` | 该组运行时实际生效的环境投影 |
| `POST /admin/settings/:scope/validate` | 写。只校验草稿，返回 `{valid,changedFields,secretChanges}` |
| `POST /admin/settings/:scope/versions` | 写。保存草稿新版本，201 |
| `POST /admin/settings/:scope/publish` | 写+确认。发布版本，运行时立即生效 |
| `POST /admin/settings/:scope/rollback` | 写。`{baseRevision,sourceVersion}` 回滚，201 |
| `POST /admin/settings/:scope/reset-defaults` | 写。`{baseRevision}` 恢复默认，201 |
| `POST /admin/settings/:scope/test` | 写。`{version,kind?,targetRef?}` 通道测试，仅 `storage`（隔离前缀配置检查）与 `muse`（连接 / 目录）支持，每分钟 3 次 |
| `POST /admin/settings/mail/test` | 写。`{version,channelId:aliyun\|smtp\|resend,verifiedRecipientId}` 仅向管理员已验证邮箱试发，返回 `{status:ACCEPTED\|FAILED,...}` |
| `GET /admin/settings/payment-channels` | 收款总开关、阻断原因与全局 / 渠道版本号 |
| `POST /admin/settings/payment-suspension` | 写+确认。`{suspended,reason,...}` 全局停收 / 恢复（独立保留 scope） |
| `POST /admin/settings/payment-channels/zpay/suspend` | 写+确认。`{reason,...}` ZPAY 渠道停收 |
| `POST /admin/settings/payment-channels/zpay/resume` | 写+确认。`{reason,...}` ZPAY 渠道恢复，需受控联验 |
| `POST /admin/settings/payment-channels/zpay/test` | 写。`{version,knownOrderId?}` ZPAY 连通性只读探活（`act=order`），返回 `{status,stage,latencyMs,...}` |

### 商品、定价版本与锁价（`catalog.routes.ts`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/billing/products` | 最多 100 个商品版本（含草稿与下架） |
| `POST /admin/billing/products` | 写。创建商品版本（积分包 `PACK` / 周期会员 `MEMBER`，含 SKU、锁价与会员权益），201 |
| `POST /admin/billing/products/:id/publish` | 写+确认。发布商品版本 |
| `POST /admin/billing/products/:id/offline` | 写+确认。下架商品版本 |
| `GET /admin/pricing/versions` | Query `modelKey?,state?`，定价版本历史（≤200） |
| `POST /admin/pricing/versions` | 写。`{modelKey,specKey?,credits,enabled}` 建定价草稿，`modelKey` 须为号池已登记模型，201 |
| `POST /admin/pricing/versions/:id/publish` | 写+确认。发布定价版本，归档同键旧版并写入积分定价表 |

### 订单、积分总账、退款与对账（`billing-admin.routes.ts`，挂 `/admin/billing`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/billing/orders` | Query `userId?,orderNo?,payState?,refundState?,latePaid?,outTradeNo?,tradeNo?,cursor?,limit?`（≤100） |
| `GET /admin/billing/orders/:id` | 订单全貌：支付尝试、收款、履约、积分来源、退款、对账案件与合并时间线 |
| `POST /admin/billing/orders/:id/verify` | 写。`{attemptId?}` 入队主动查单，202 |
| `POST /admin/billing/orders/:id/retry-fulfillment` | 写+确认。仅履约 `ERROR` 且已支付、非退款中的订单可重试，202 |
| `GET /admin/billing/ledger` | 积分总账 |
| `GET /admin/billing/tasks/:id/trace` | 任务计费链路追踪 |
| `POST /admin/billing/adjustments` | 写+确认。`{beneficiaryId,direction:CREDIT\|DEBIT,credits,caseId}` 手工调账，201 |
| `POST /admin/billing/tasks/:id/compensations` | 写+确认。`{taskId,deductLedgerId,caseId}` 按原扣减流水补偿，201 |
| `GET /admin/billing/refunds` | 退款列表 |
| `GET /admin/billing/refunds/:id` | 退款详情（含可退额度、缺口与冻结） |
| `POST /admin/billing/refunds` | 写+确认。管理员发起整单全额原路退款，201 |
| `POST /admin/billing/refunds/:id/preview` | 写。退款预览 |
| `POST /admin/billing/refunds/:id/submit` | 写。提交退款，202 |
| `POST /admin/billing/refunds/:id/reject` | 写+确认。仅 `REQUESTED` 可拒绝，202 |
| `POST /admin/billing/refunds/:id/resolve` | 写+确认。仅 `REFUND_UNKNOWN` 可人工核实终态 `{decision,evidenceRef,checkedAt,verifiedAmountFen?}`，202 |
| `POST /admin/billing/reconciliation-imports/preview` | 写。`multipart/form-data` 上传 CSV（字段 `file` 或 `csv`，附 `merchantRef,businessDate,timezone?,encoding?,mappingVersion?,columnMap?`）预览，坏行 / 重复行 / 跨商户在预览阶段拦截，201 |
| `POST /admin/billing/reconciliation-runs` | 写。创建对账任务，202 |
| `GET /admin/billing/reconciliation-runs` | 对账任务列表 |
| `GET /admin/billing/reconciliation-runs/:id` | 对账任务详情（含差异） |
| `POST /admin/billing/reconciliation-runs/:id/settlements` | 写+确认。`{batchRef,creditedAt,netFen,evidenceRef}` 登记结算凭据并比对净额，201 |
| `GET /admin/billing/cases` | 差异案件列表 |
| `GET /admin/billing/cases/:id` | 差异案件详情 |
| `POST /admin/billing/cases/:id/actions` | 写+确认。`{action,evidenceRef}` 案件动作（可重开已结案差异），202 |

### 周期会员订阅（`subscriptions.routes.ts`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/billing/subscriptions` | Query `ownerId?,status?`，订阅列表（≤100），含锚点、期次与 `grantPaused` |
| `GET /admin/billing/subscriptions/:id/grants` | 订阅各期发放记录 `{subscription,items}` |
| `POST /admin/billing/subscriptions/:id/changes` | 写+确认。`{action:REPAIR_SCHEDULE\|STOP_FUTURE,caseId,reason?}` 纠错：重算下期发放时间或停止后续期次 |

### 全站公告（`announcements.routes.ts`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/announcements` | 公告列表（同一 ID 仅一个当前发布版） |
| `POST /admin/announcements` | 写。新建公告草稿（Markdown / 富文本，服务端白名单清洗），201 |
| `PATCH /admin/announcements/:id` | 写。更新草稿，201 |
| `POST /admin/announcements/:id/preview` | `{version?,at?,authenticated?}` 按时间点与受众预览 |
| `POST /admin/announcements/:id/publish` | 写+确认。`{version,startAt?,endAt?,renotify?}` 排期或立即发布，202 |
| `POST /admin/announcements/:id/offline` | 写+确认。`{version}` 下线，202 |

### 分群站内通知（`notifications.routes.ts`，挂 `/admin` 根）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/notification-templates` | 通知模板列表 |
| `POST /admin/notification-templates` | 写。新建模板，201 |
| `POST /admin/notification-templates/:id/preview` | 模板渲染预览 |
| `POST /admin/notification-campaigns/preview` | 写。按受众规则生成收件人快照（`PREVIEW` 批次，15 分钟过期），201 |
| `POST /admin/notification-campaigns` | 写+确认。`{snapshotId,...}` 确认发送（`SCHEDULED` / `SENDING`），202 |
| `POST /admin/notification-campaigns/process` | 写。手动驱动一批投递（每次 5 个批次 × 200 人） |
| `GET /admin/notification-campaigns` | Query `status?`，发送批次列表 |
| `GET /admin/notification-campaigns/:id` | 批次详情与触达统计（送达 / 撤回 / 有效已读率） |
| `GET /admin/notification-campaigns/:id/recipients` | Query `state?,cursor?,limit=50`，收件人分页 |
| `POST /admin/notification-campaigns/:id/stop` | 写+确认。`{executionVersion}` 停发，202 |
| `POST /admin/notification-campaigns/:id/recall-unread` | 写+确认。仅撤回未读，202 |
| `POST /admin/notification-campaigns/:id/retry-failed` | 写+确认。重试失败收件人，202 |
| `POST /admin/notification-campaigns/legacy-send` | 写。旧版全员 / 定向单条通知，`createdCount` 为实际入箱数，超 1 万人 413，201 |

### 门面装修、作品审核与申诉（`showcase.routes.ts`、`content-admin.routes.ts`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /admin/showcase/versions` | Query `slot?`，门面展示位版本（`login-video / home-ambient / hub-carousel / public-templates`） |
| `POST /admin/showcase/versions` | 写。新建门面草稿版本，201 |
| `POST /admin/showcase/:id/publish` | 写+确认。发布为 LIVE（同展示位唯一），202 |
| `POST /admin/showcase/:id/rollback` | 写。回滚到历史版本（重新过滤下架 / 驳回对象），201 |
| `GET /admin/moderation/cases` | Query `objectType?,state?`，审核队列（`PENDING_REVIEW / APPROVED / REJECT / TAKEDOWN / RESTORED / APPEALED`） |
| `POST /admin/moderation/cases` | 写。`{objectType:project\|asset,objectId,objectVersion?,reason?,evidenceRef?}` 建立审核案件，返回 `availableActions`，201 |
| `POST /admin/moderation/cases/:id/decisions` | 写+确认。`{decision:APPROVE\|REJECT\|TAKEDOWN\|RESTORE\|KEEP,version,publicReason?}` 同步项目公开状态并向作者单次通知，202 |
| `GET /admin/moderation/appeals` | 申诉列表 |
| `POST /admin/moderation/appeals/:id/decisions` | 写。恢复或维持，202 |
| `GET /admin/content/moderation-cases` | Query `limit?`（≤100），最近审核案件 |
| `POST /admin/content/emergency-takedown` | 写+确认。`{objectType:"project",objectId,reason}` 作品紧急下架并通知作者，201 |

### 用户侧收银台与订单（`catalog.routes.ts`、`orders.routes.ts`，挂 `/billing`）

需登录，响应带 `Cache-Control: no-store`。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /billing/csrf` | 用户侧 CSRF 令牌 `{token}` |
| `GET /billing/products` | 在售商品（`LIVE`）+ 可用支付方式 + 收款开关状态与首个阻断原因 |
| `POST /billing/quotes` | 写。`{capability,modelKey,specKey?,units,inputClass?}` 按模型 / 规格锁价报价，201 |
| `GET /billing/orders` | Query `cursor?`，本人订单（每页 20） |
| `POST /billing/orders` | 写。`{productId,version,type:alipay\|wxpay}` 建单（锁价、未配置商户号时返回清晰提示），201 |
| `GET /billing/orders/:id` | 本人订单详情 |
| `GET /billing/orders/:id/checkout` | 收银台参数（mapi 二维码 / submit 表单 / 倒计时） |
| `POST /billing/orders/:id/payment-attempts` | 写。`{mode?:mapi\|submit}` 创建唯一支付尝试，201 |
| `POST /billing/orders/:id/verify` | 写。主动核实支付，202 |
| `POST /billing/orders/:id/refund-requests` | 写。申请整单原路退款，202 |
| `GET /billing/subscriptions` | 本人周期会员订阅（≤50） |

### 用户侧公告、通知偏好与申诉（定义在 `account.routes.ts`）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /account/notification-preferences` | 站内通知偏好（「接收活动通知」开关） |
| `PUT /account/notification-preferences` | 更新偏好 |
| `POST /account/announcements/:id/dismiss` | `{noticeVersion}` 登录用户关闭公告，跨设备同步 |
| `POST /account/works/:id/appeals` | 作者对本人被下架作品提交申诉，201 |

### 公开接口（无登录）

| 方法与路径 | 用途 |
| --- | --- |
| `GET /site/config` | 公开白名单品牌 / 维护字段（名称、Logo、备案、客服、维护提示等），`Cache-Control: no-store` |
| `GET /site/showcase` | Query `slot?`，LIVE 门面版本，被下架项即时隐藏 |
| `GET /site/announcements` | Query `position?`，当前生效公告（受众区分含游客 / 仅登录） |
| `POST /site/announcements/:id/events` | `{version,kind:view\|click,eventId}` 按公告版本去重的曝光 / 点击统计，202 |
| `GET /payments/zpay/notify` | ZPAY 异步通知（GET 签名参数），响应纯文本 `success` / `fail`，不回 JSON 与错误原文，非 GET 返回 405 |
