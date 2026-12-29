import DmClient from "@alicloud/dm20151123";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";
import { getConfig } from "../../config";

const { sendSmtpMail, fetchWithHttpDebugLog } = vi.hoisted(() => ({
	sendSmtpMail: vi.fn(),
	fetchWithHttpDebugLog: vi.fn(),
}));

vi.mock("./smtp-email", async (importOriginal) => {
	const original = await importOriginal<typeof import("./smtp-email")>();
	return { ...original, sendSmtpMail };
});
vi.mock("../../httpDebugLog", () => ({ fetchWithHttpDebugLog, getOrCreateRequestId: () => "req-test" }));

import { resolveEmailChannel, sendAuthEmail } from "./email-channel";

const ALIYUN = {
	ALIYUN_EMAIL_ACCESS_KEY_ID: "ak",
	ALIYUN_EMAIL_ACCESS_KEY_SECRET: "sk",
	ALIYUN_EMAIL_FROM: "noreply@dm.example.com",
};
const SMTP = {
	SMTP_HOST: "smtp.qq.com",
	SMTP_USER: "user@qq.com",
	SMTP_PASS: "auth-code",
	SMTP_FROM: "Somnia Studio <user@qq.com>",
};
const RESEND = { RESEND_API_KEY: "re_key", RESEND_FROM: "Somnia Studio <noreply@example.com>" };
const MAIL = { to: "creator@example.com", subject: "验证码", text: "123456", html: "<b>123456</b>" };

function createContext(env: Record<string, string> = {}): AppContext {
	return { env: { DB: {}, ...env }, req: { header: () => undefined } } as unknown as AppContext;
}

describe("email channel selection", () => {
	it("prefers Aliyun, then SMTP, then Resend", () => {
		expect(resolveEmailChannel(getConfig({ ...ALIYUN, ...SMTP, ...RESEND } as never))).toBe("aliyun");
		expect(resolveEmailChannel(getConfig({ ...SMTP, ...RESEND } as never))).toBe("smtp");
		expect(resolveEmailChannel(getConfig(RESEND as never))).toBe("resend");
	});

	it("treats a channel as absent until every required field is set", () => {
		expect(resolveEmailChannel(getConfig({ ...SMTP, SMTP_FROM: "" } as never))).toBeNull();
		expect(resolveEmailChannel(getConfig({ RESEND_API_KEY: "re_key" } as never))).toBeNull();
		expect(resolveEmailChannel(getConfig({ AUTH_EMAIL_DEV_ECHO: "1" } as never))).toBeNull();
	});
});

describe("sendAuthEmail", () => {
	// 在 SDK 序列化之后拦截请求，覆盖真实字段映射，不发起网络连接。
	const callAliyun = vi.spyOn(DmClient.prototype, "callApi");

	beforeEach(() => {
		vi.clearAllMocks();
		callAliyun.mockResolvedValue({ statusCode: 200, body: { RequestId: "req-1" } });
		sendSmtpMail.mockResolvedValue(undefined);
		fetchWithHttpDebugLog.mockResolvedValue(new Response(JSON.stringify({ id: "email-1" }), { status: 200 }));
	});

	it("sends through Aliyun DirectMail when it is configured", async () => {
		await sendAuthEmail(createContext(ALIYUN), MAIL);

		expect(callAliyun.mock.calls[0][1].body).toMatchObject({
			AccountName: ALIYUN.ALIYUN_EMAIL_FROM,
			FromAlias: "Somnia Studio",
			ToAddress: MAIL.to,
			Subject: MAIL.subject,
			TextBody: MAIL.text,
			HtmlBody: MAIL.html,
		});
		expect(sendSmtpMail).not.toHaveBeenCalled();
	});

	it("keeps an explicit Aliyun sender alias", async () => {
		await sendAuthEmail(createContext({ ...ALIYUN, ALIYUN_EMAIL_FROM_ALIAS: "  织梦工坊  " }), MAIL);

		expect(callAliyun.mock.calls[0][1].body).toMatchObject({ FromAlias: "织梦工坊" });
	});

	it("reports an Aliyun rejection instead of swallowing it", async () => {
		callAliyun.mockResolvedValue({ statusCode: 400 });

		await expect(
			sendAuthEmail(createContext(ALIYUN), { to: "creator@example.com", subject: "验证码", text: "123456" }),
		).rejects.toThrow("阿里云邮件发送失败：status 400");
	});

	it("sends through standard SMTP with the 465 default for SSL and a parsed sender", async () => {
		await sendAuthEmail(createContext({ ...SMTP, SMTP_SECURE: "1" }), MAIL);

		expect(sendSmtpMail).toHaveBeenCalledWith({
			host: "smtp.qq.com",
			port: 465,
			secure: true,
			user: "user@qq.com",
			pass: "auth-code",
			from: { name: "Somnia Studio", address: "user@qq.com" },
			...MAIL,
		});
	});

	it("falls back to the 587 STARTTLS default port when SSL is off", async () => {
		await sendAuthEmail(createContext(SMTP), { to: "creator@example.com", subject: "验证码", text: "123456" });

		expect(sendSmtpMail).toHaveBeenCalledWith(expect.objectContaining({ port: 587, secure: false }));
	});

	it("sends through the Resend HTTP API with an API key and a User-Agent", async () => {
		await sendAuthEmail(createContext(RESEND), MAIL);

		expect(fetchWithHttpDebugLog).toHaveBeenCalledWith(
			expect.anything(),
			"https://api.resend.com/emails",
			{
				method: "POST",
				headers: {
					Authorization: "Bearer re_key",
					"Content-Type": "application/json",
					"User-Agent": "SomniaStudio/1.0",
				},
				body: JSON.stringify({
					from: RESEND.RESEND_FROM,
					to: ["creator@example.com"],
					subject: "验证码",
					text: MAIL.text,
					html: MAIL.html,
				}),
			},
			{ tag: "resend:email" },
		);
	});

	it("escapes plain text and preserves line breaks on every channel when HTML is absent", async () => {
		const text = "<验证码>\r\n1 & 2\n\"3\"";
		const html = "&lt;验证码&gt;<br />1 &amp; 2<br />&quot;3&quot;";
		for (const env of [ALIYUN, SMTP, RESEND]) {
			await sendAuthEmail(createContext(env), { to: MAIL.to, subject: MAIL.subject, text });
		}

		expect(callAliyun.mock.calls[0][1].body).toMatchObject({ TextBody: text, HtmlBody: html });
		expect(sendSmtpMail).toHaveBeenCalledWith(expect.objectContaining({ text, html }));
		expect(JSON.parse(fetchWithHttpDebugLog.mock.calls[0][2].body)).toMatchObject({ text, html });
	});

	it("surfaces a Resend HTTP failure", async () => {
		fetchWithHttpDebugLog.mockResolvedValue(new Response("", { status: 422 }));

		await expect(
			sendAuthEmail(createContext(RESEND), { to: "creator@example.com", subject: "验证码", text: "123456" }),
		).rejects.toThrow("Resend 邮件发送失败（HTTP 422）");
	});

	it("fails explicitly when no channel is configured", async () => {
		await expect(
			sendAuthEmail(createContext(), { to: "creator@example.com", subject: "验证码", text: "123456" }),
		).rejects.toThrow("邮件服务未配置");
	});
});
