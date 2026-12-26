-- 邮箱验证码区分用途（register / login / reset_password）并记录校验失败次数。
-- 幂等可重放；存量行按登录用途处理。
ALTER TABLE "email_login_codes"
  ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'login',
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
