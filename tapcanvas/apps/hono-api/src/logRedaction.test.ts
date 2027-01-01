import { describe, expect, it } from "vitest";
import { isCredentialField } from "./logRedaction";

describe("isCredentialField", () => {
	it("脱敏验证码、邀请码与通用 code 字段", () => {
		for (const key of [
			"code",
			"otp",
			"verificationCode",
			"verification_code",
			"inviteCode",
			"invite_code",
			"OTP",
		]) {
			expect(isCredentialField(key)).toBe(true);
		}
	});

	it("保留普通诊断字段", () => {
		for (const key of ["status", "message", "page", "cookie_count"]) {
			expect(isCredentialField(key)).toBe(false);
		}
	});
});
