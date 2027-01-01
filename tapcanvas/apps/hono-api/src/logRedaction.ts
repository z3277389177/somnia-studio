const credentialFields = new Set([
	"apikey", "xapikey", "key", "token", "accesstoken", "refreshtoken", "secrettoken",
	"xinternaltoken", "xagenttoken", "xauthtoken", "xaccesstoken", "xrefreshtoken",
	"secret", "password", "clientsecret", "authorization", "proxyauthorization",
	"cookie", "cookies", "cookieheader", "setcookie", "connectcode", "pairingcode",
	// 一次性验证码 / 邀请码字段。裸 `code` 不在此列：它同时是 AppError / 上游响应的错误码，
	// 脱敏后管理端「请求追踪」会只剩 `***`；仅邮箱验证码等入站请求体由 httpDebugLog 单独遮盖。
	"otp", "verificationcode", "invitecode", "smscode", "emailcode", "authcode",
]);

// HTTP 调试日志和持久化追踪共用同一套规则，兼容 camelCase、下划线和连字符。
export function isCredentialField(key: string): boolean {
	return credentialFields.has(key.toLowerCase().replace(/[-_]/g, "")) ||
		/^(?:__host-)?hatch_/i.test(key);
}
