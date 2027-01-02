import { describe, expect, it } from "vitest";
import { isCredentialField } from "./logRedaction";

describe("isCredentialField", () => {
	it("脱敏验证码与邀请码字段", () => {
		for (const key of [
			"otp",
			"verificationCode",
			"verification_code",
			"inviteCode",
			"invite_code",
			"smsCode",
			"emailCode",
			"authCode",
			"OTP",
		]) {
			expect(isCredentialField(key)).toBe(true);
		}
	});

	it("保留普通诊断字段与错误码 code", () => {
		for (const key of ["status", "message", "page", "cookie_count", "code"]) {
			expect(isCredentialField(key)).toBe(false);
		}
	});
});
