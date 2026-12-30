import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildMuseExtensionConnectCode, signMuseExtensionToken } from "./muse-extension-token";

// 扩展 popup.js 是浏览器经典脚本：纯逻辑段不依赖 DOM / chrome，并以 CommonJS 导出供此处加载。
type PopupCore = {
	CONNECT_CODE_PREFIX: string;
	ESSENTIAL: string[];
	parseConnectCode(input: string): { importUrl: string; token: string; expiresAt: string | null };
	resolveImportTarget(input: { connectCode?: string; manualUrl?: string; manualToken?: string }): { importUrl: string; token: string };
	toCookieHeader(list: Array<{ name: string; value: string }>): string;
	missingEssential(list: Array<{ name: string; value: string }>, essential?: string[]): string[];
	formatExpires(seconds: unknown): string;
};

const require = createRequire(path.join(process.cwd(), "package.json"));
const core = require(path.resolve(process.cwd(), "assets/muse-cookie-extension/popup.js")) as PopupCore;

function encode(payload: unknown): string {
	return core.CONNECT_CODE_PREFIX + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

describe("扩展 popup.js 纯逻辑", () => {
	it("加载时不触碰 DOM / chrome（无 document 环境可直接 require）", () => {
		expect(core.CONNECT_CODE_PREFIX).toBe("somnia-ext:");
		expect(core.ESSENTIAL).toEqual(["hatch_sess"]);
	});

	it("parseConnectCode 解析管理端连接码，拒绝前缀错误、非法 base64url / JSON 与不完整字段", () => {
		const code = encode({ importUrl: "http://localhost:5176/api/admin/muse-pool/extension/import", token: "t0ken._-", expiresAt: "2026-12-30T10:15:00.000Z" });
		expect(core.parseConnectCode(code)).toEqual({
			importUrl: "http://localhost:5176/api/admin/muse-pool/extension/import", token: "t0ken._-", expiresAt: "2026-12-30T10:15:00.000Z",
		});
		expect(core.parseConnectCode(`  ${code}\n`)).toEqual(core.parseConnectCode(code));
		expect(core.parseConnectCode(encode({ importUrl: "https://admin.example.com/api/admin/muse-pool/extension/import", token: "t" })).expiresAt).toBeNull();

		const failures: Array<[string, RegExp]> = [
			["", /somnia-ext:/],
			["somnia-ext:", /无法解析/],
			["somnia-ext:%%%invalid", /无法解析/],
			["somnia-ext:" + Buffer.from("not json", "utf8").toString("base64url"), /无法解析/],
			["somnia-ext:" + Buffer.from("[1,2]", "utf8").toString("base64url"), /导入地址无效/],
			[encode({ importUrl: "javascript:alert(1)", token: "t" }), /导入地址无效/],
			[encode({ importUrl: "ftp://admin.example.com/x", token: "t" }), /导入地址无效/],
			[encode({ importUrl: "http://localhost:5176/api/admin/muse-pool/extension/import", token: "" }), /缺少令牌/],
			[encode({ importUrl: "http://localhost:5176/api/admin/muse-pool/extension/import" }), /缺少令牌/],
		];
		for (const [input, pattern] of failures) {
			expect(() => core.parseConnectCode(input), input).toThrow(pattern);
		}
	});

	it("与后端 buildMuseExtensionConnectCode 格式互通", () => {
		const { token, expiresAt } = signMuseExtensionToken("operator", "fixture-secret");
		const importUrl = "https://admin.example.com/api/admin/muse-pool/extension/import";
		const parsed = core.parseConnectCode(buildMuseExtensionConnectCode({ importUrl, token, expiresAt }));
		expect(parsed).toEqual({ importUrl, token, expiresAt });
	});

	it("toCookieHeader 拼接 name=value 串，同名保留首条、跳过空名", () => {
		expect(core.toCookieHeader([
			{ name: "hatch_sess", value: "abc" },
			{ name: "hatch_vml", value: "def" },
			{ name: "hatch_sess", value: "later-path-copy" },
			{ name: "empty", value: "" },
			{ name: "", value: "x" },
		])).toBe("hatch_sess=abc; hatch_vml=def; empty=");
		expect(core.toCookieHeader([])).toBe("");
	});

	it("missingEssential 只认 hatch_sess（含 __Host- 前缀），缺值即视为缺失", () => {
		expect(core.missingEssential([{ name: "hatch_sess", value: "abc" }, { name: "hatch_gw", value: "" }])).toEqual([]);
		expect(core.missingEssential([{ name: "__Host-hatch_sess", value: "abc" }])).toEqual([]);
		expect(core.missingEssential([{ name: "hatch_vml", value: "v" }, { name: "hatch_gw", value: "g" }])).toEqual(["hatch_sess"]);
		expect(core.missingEssential([{ name: "hatch_sess", value: "" }])).toEqual(["hatch_sess"]);
		expect(core.missingEssential([])).toEqual(["hatch_sess"]);
	});

	it("resolveImportTarget 连接码优先，其次手填地址与令牌，两者皆无时提示", () => {
		const code = encode({ importUrl: "https://admin.example.com/api/admin/muse-pool/extension/import", token: "from-code" });
		expect(core.resolveImportTarget({ connectCode: code, manualUrl: "http://localhost:5176/x", manualToken: "manual" }))
			.toEqual({ importUrl: "https://admin.example.com/api/admin/muse-pool/extension/import", token: "from-code", expiresAt: null });
		expect(core.resolveImportTarget({ manualUrl: " http://localhost:5176/api/admin/muse-pool/extension/import ", manualToken: " manual " }))
			.toEqual({ importUrl: "http://localhost:5176/api/admin/muse-pool/extension/import", token: "manual", expiresAt: null });
		expect(() => core.resolveImportTarget({})).toThrow(/请粘贴一键连接码/);
		expect(() => core.resolveImportTarget({ manualUrl: "file:///etc/passwd", manualToken: "t" })).toThrow(/导入地址无效/);
		expect(() => core.resolveImportTarget({ manualUrl: "http://localhost:5176/x" })).toThrow(/填写令牌/);
	});

	it("formatExpires 兼容 Unix 秒与缺失值", () => {
		expect(core.formatExpires(1_800_000_000)).toBe(new Date(1_800_000_000_000).toLocaleString());
		expect(core.formatExpires(undefined)).toBe("未知");
	});
});
