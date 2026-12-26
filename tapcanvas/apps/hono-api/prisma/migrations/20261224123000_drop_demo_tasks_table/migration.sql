-- 上游脚手架示例路由 /api/tasks 对应的 tasks 表随路由一并删除（CESH-30）。
-- 2026-12-24 核对本机库：0 行，没有外键与视图依赖。
DROP TABLE IF EXISTS "tasks" CASCADE;
