# Somnia Studio 路线图

按阶段拆解，进度随任务完成勾选。任务编号对应 Multica 中的 issue。

## Phase 0 · 基础落地

- [x] 拉取并在本地跑通 TapCanvas 与 muse2api（CESH-4）
- [x] 整理三目录架构，初始化运行环境、Git Worktree 与 GitHub 空仓（CESH-5）

## Phase 1 · 并行建设

- [x] 全项目安全后门审计与开源/来源/品牌/联系方式清理，产出保留清单（CESH-7，报告见 `docs/security-and-cleanup-report.md`）
  - [ ] 自查并替换默认口令与 `JWT_SECRET`，确认后端端口未对外暴露
  - [ ] 处理“流量默认发往上游”：beqlee Worker 默认值与域名改写（鲁班共享 Key 渠道与启动同步已随网关于 CESH-13 移除）
  - [ ] 修复鉴权缺口：Host 头放行、`/public/consult`、Agents Bridge Token、登录限速
  - [ ] 确定 muse2api 更新策略（`MUSE2API_MANAGED_DEPLOYMENT=1` / 自有仓库 / 移除）
- [x] 仿商业版首页改造用户端门面与导航（CESH-8）
- [x] 用户端核心体验修复与 Somnia Studio 原创 UI 改版（CESH-12）：粘贴参考图、发送后清空、最近会话与生成记录恢复、受控账号密码注册、全站品牌清理（同批交付的暖白/深靛蓝视觉统一已于 CESH-17 回退）
  - [x] 用户端品牌组件、登录/注册页、侧栏、账户中心、技能页、更新日志与作品广场可见品牌统一切换
  - [ ] 后端 API 文档与邮件模板品牌切换
- [x] 用户端视觉回退为原深色商业版 UI，保留 CESH-12 全部 5 项功能与 `/muse-models` 号池直连（CESH-17）
- [ ] 剥离 Web 管理端并新建独立管理端 `admin-web`，对接号池与全量后台接口（CESH-6）
- [ ] hono-api 管理端接口梳理与新增 Muse 号池对接模块（CESH-9）
- [x] 全项目清理网关依赖，hono-api 直连 Muse 号池（CESH-13）
  - [ ] 清理 hono-api 中面向其他厂商的请求体分支与历史模型键
  - [x] 确认并清理本地旧网关的数据目录、二进制、日志与数据库（CESH-15）

## Phase 2 · 首版验收与发布

- [ ] 核心链路端到端验收并输出验收报告
- [ ] 许可证评估：muse2api 业务合规（AGPL-3.0 网关已于 CESH-13 移除）
- [ ] 清理上游部署脚本与 CI 残留
- [x] 推送公开仓库首个版本：干净首发单提交，不含旧网关历史（CESH-15）
