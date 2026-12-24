import { describe, expect, it } from "vitest";
import { renderAuthCodeEmail } from "./email-templates";

describe("认证验证码邮件", () => {
	it.each([
		["register", "注册验证码", "欢迎加入 Somnia Studio", "如非本人注册，请忽略此邮件"],
		["login", "登录验证码", "登录安全验证", "如非本人操作，请忽略此邮件"],
		["reset_password", "重置密码验证码", "重置账户密码", "如非本人操作，请立即检查账户安全"],
	] as const)("为 %s 生成相同用途的主题、纯文本和 HTML", (purpose, label, title, notice) => {
		const { subject, text, html } = renderAuthCodeEmail({
			purpose, code: "012345", expiresInMinutes: 7, welcomeCredits: 88,
		});

		expect(subject).toBe(`Somnia Studio · ${label}`);
		expect([subject, text, html].join("")).not.toMatch(/tapcanvas/i);
		for (const body of [text, html]) {
			expect(body).toContain(title);
			expect(body).toContain(label);
			expect(body).toContain("012345");
			expect(body).toContain("7 分钟内有效");
			expect(body).toContain(notice);
			expect(body).toContain("© 2026 Somnia Studio · 织梦工坊");
			expect(body).toContain("此邮件由系统自动发送，请勿直接回复");
			if (purpose === "register") expect(body).toContain("完成注册即赠 88 积分");
			else expect(body).not.toContain("积分");
			if (purpose === "reset_password") expect(body).toContain("切勿将验证码转发给他人");
		}
		expect(html).toContain(`${label}：012345，7 分钟内有效。`);
		expect(html).toMatch(/display:none[^>]*>[^<]*012345[^<]*7 分钟内有效/);
		expect(html).toContain(">012345</td>");
		expect(html).toContain("✦");
		expect(html).not.toMatch(/<(?:img|svg|script|style|link)\b|data:image|display:\s*flex|backdrop-filter/i);
	});

	it.each([undefined, 0, -1])("注册赠送积分为 %s 时隐藏赠送文案", (welcomeCredits) => {
		const { text, html } = renderAuthCodeEmail({
			purpose: "register", code: "123456", expiresInMinutes: 10, welcomeCredits,
		});

		expect(text + html).not.toMatch(/积分|即赠/);
	});

	it("对预览摘要和正文中的动态文本转义，保留纯文本原文", () => {
		const code = `<&"'>`;
		const { subject, html, text } = renderAuthCodeEmail({ purpose: "login", code, expiresInMinutes: 10 });

		expect(subject).not.toContain(code);
		expect(text).toContain(code);
		expect(html).not.toContain(code);
		expect(html.match(/&lt;&amp;&quot;&#39;&gt;/g)).toHaveLength(2);
	});
});
