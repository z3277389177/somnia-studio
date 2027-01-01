const credentialFields = new Set([
	"apikey", "xapikey", "key", "token", "accesstoken", "refreshtoken", "secrettoken",
	"xinternaltoken", "xagenttoken", "xauthtoken", "xaccesstoken", "xrefreshtoken",
	"secret", "password", "clientsecret", "authorization", "proxyauthorization",
	"cookie", "cookies", "cookieheader", "setcookie", "connectcode", "pairingcode",
	// 一次性验证码 / 邀请码 / 通用 code 字段（均可能承载敏感凭据）
	"code", "otp", "verificationcode", "invitecode",
]);

// HTTP 调试日志和持久化追踪共用同一套规则，兼容 camelCase、下划线和连字符。
export function isCredentialField(key: string): boolean {
	return credentialFields.has(key.toLowerCase().replace(/[-_]/g, "")) ||
		/^(?:__host-)?hatch_/i.test(key);
}
