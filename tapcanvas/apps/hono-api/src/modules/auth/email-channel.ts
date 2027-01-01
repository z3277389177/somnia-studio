// 验证码邮件的唯一出口：按「阿里云 DirectMail → 标准 SMTP → Resend HTTP」取第一个配置完整的通道。
import type { AppContext } from "../../types";
import { getConfig, type AppConfig } from "../../config";
import { fetchWithHttpDebugLog } from "../../httpDebugLog";
import { tracedFetch } from "../../outbound-trace";
import { isAliyunEmailConfigured, sendAliyunEmail } from "./aliyun-email";
import { plainTextToHtml } from "./email-templates";
import { parseMailbox, sendSmtpMail } from "./smtp-email";

export type EmailChannel = "aliyun" | "smtp" | "resend";

export function resolveEmailChannel(config: AppConfig): EmailChannel | null {
	if (isAliyunEmailConfigured(config)) return "aliyun";
	if (config.smtpHost && config.smtpFrom) return "smtp";
	if (config.resendApiKey && config.resendFrom) return "resend";
	return null;
}

export async function sendAuthEmail(
	c: AppContext,
	input: { to: string; subject: string; text: string; html?: string },
): Promise<void> {
	const config = getConfig(c.env);
	const channel = resolveEmailChannel(config);
	const html = input.html ?? plainTextToHtml(input.text);
	if (channel === "aliyun") {
		const result = await sendAliyunEmail({
			config: {
				accessKeyId: config.aliyunEmailAccessKeyId!,
				accessKeySecret: config.aliyunEmailAccessKeySecret!,
				accountName: config.aliyunEmailFrom!,
				// 全局配置已填充品牌默认值，认证邮件只沿用显式设置的别名。
				fromAlias: c.env.ALIYUN_EMAIL_FROM_ALIAS?.trim() || "Somnia Studio",
			},
			to: input.to,
			subject: input.subject,
			textBody: input.text,
			htmlBody: html,
		});
		if (!result.ok) throw new Error("邮件提供方未受理");
		return;
	}
	if (channel === "smtp") {
		await sendSmtpMail({
			host: config.smtpHost!,
			port: config.smtpPort ?? (config.smtpSecure ? 465 : 587),
			secure: config.smtpSecure,
			user: config.smtpUser,
			pass: config.smtpPass,
			from: parseMailbox(config.smtpFrom!),
			to: input.to,
			subject: input.subject,
			text: input.text,
			html,
		});
		return;
	}
	if (channel === "resend") {
		const response = await tracedFetch(
			"resend",
			"https://api.resend.com/emails",
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${config.resendApiKey}`,
					"Content-Type": "application/json",
					// Resend 对无 User-Agent 的直连请求会返回 403（错误码 1010）。
					"User-Agent": "SomniaStudio/1.0",
				},
				body: JSON.stringify({
					from: config.resendFrom,
					to: [input.to],
					subject: input.subject,
					text: input.text,
					html,
				}),
			},
			{ fetchImpl: (target, requestInit) => fetchWithHttpDebugLog(c, target, requestInit, { tag: "resend:email" }) },
		);
		if (!response.ok) throw new Error(`Resend 邮件发送失败（HTTP ${response.status}）`);
		return;
	}
	throw new Error("邮件服务未配置");
}
