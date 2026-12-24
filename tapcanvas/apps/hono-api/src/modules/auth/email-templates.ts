import type { EmailCodePurpose } from "./auth.email-code";

const BRAND = "Somnia Studio · 织梦工坊";
const COPYRIGHT = `© 2026 ${BRAND}`;
const NO_REPLY = "此邮件由系统自动发送，请勿直接回复";
const FONT = "-apple-system,BlinkMacSystemFont,'Helvetica Neue','PingFang SC','Microsoft YaHei',Arial,sans-serif";

const COPY: Record<EmailCodePurpose, { label: string; title: string; instruction: string; notice: string }> = {
	register: {
		label: "注册验证码",
		title: "欢迎加入 Somnia Studio",
		instruction: "请在注册页面输入下方验证码。",
		notice: "如非本人注册，请忽略此邮件。",
	},
	login: {
		label: "登录验证码",
		title: "登录安全验证",
		instruction: "请输入下方验证码，完成登录。",
		notice: "如非本人操作，请忽略此邮件。",
	},
	reset_password: {
		label: "重置密码验证码",
		title: "重置账户密码",
		instruction: "请在重置密码页面输入下方验证码。",
		notice: "如非本人操作，请立即检查账户安全。",
	},
};

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => ({
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		'"': "&quot;",
		"'": "&#39;",
	})[char] ?? char);
}

export function plainTextToHtml(text: string): string {
	return escapeHtml(text).replace(/\r\n?|\n/g, "<br />");
}

export function renderAuthCodeEmail(input: {
	purpose: EmailCodePurpose;
	code: string;
	expiresInMinutes: number;
	welcomeCredits?: number;
}): { subject: string; text: string; html: string } {
	const { purpose, code, expiresInMinutes, welcomeCredits = 0 } = input;
	const { label, title, instruction, notice } = COPY[purpose];
	const subject = `Somnia Studio · ${label}`;
	const validity = `${expiresInMinutes} 分钟内有效`;
	const gift = purpose === "register" && welcomeCredits > 0 ? `完成注册即赠 ${welcomeCredits} 积分` : "";
	const warning = purpose === "reset_password" ? "切勿将验证码转发给他人。" : "请勿向他人透露验证码。";
	const text = [
		title,
		instruction,
		gift,
		`${label}：${code}（${validity}）`,
		`${warning}\n${notice}`,
		`${COPYRIGHT}\n${NO_REPLY}`,
	].filter(Boolean).join("\n\n");

	// Outlook 桌面版用条件表格限定宽度。渐变和圆角被过滤时仍保留纯色背景和描边。
	const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
</head>
<body bgcolor="#0E0C15" style="margin:0;padding:0;background-color:#0E0C15;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;mso-hide:all;">${escapeHtml(`${label}：${code}，${validity}。`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0E0C15" style="background-color:#0E0C15;">
<tr><td align="center" style="padding:36px 14px 30px;">
	<!--[if mso]><table role="presentation" width="560" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
	<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" bgcolor="#171324"
		style="max-width:560px;background-color:#171324;border:1px solid #352D43;border-radius:16px;border-collapse:separate;overflow:hidden;">
		<tr><td height="3" bgcolor="#6D5EF5" style="height:3px;background-color:#6D5EF5;background-image:linear-gradient(90deg,#6D5EF5,#E6B86A);font-size:0;line-height:3px;mso-line-height-rule:exactly;">&nbsp;</td></tr>
		<tr><td align="center" style="padding:30px 6% 32px;font-family:${FONT};color:#F7F4FF;">
			<table role="presentation" aria-hidden="true" align="center" cellpadding="0" cellspacing="0" border="0">
				<tr>
					<td width="64" style="font-size:0;line-height:0;"><div style="height:1px;background-color:#493D58;background-image:linear-gradient(90deg,#171324,#826A58);"></div></td>
					<td style="padding:0 12px;font-size:12px;line-height:36px;color:#C2B5FB;">✦</td>
					<td style="font-size:36px;line-height:36px;color:#E6B86A;">✦</td>
					<td style="padding:0 12px;font-size:12px;line-height:36px;color:#C2B5FB;">✦</td>
					<td width="64" style="font-size:0;line-height:0;"><div style="height:1px;background-color:#493D58;background-image:linear-gradient(90deg,#826A58,#171324);"></div></td>
				</tr>
			</table>
			<p style="margin:8px 0 0;color:#EAD8B9;font-family:Georgia,'Songti SC',serif;font-size:17px;line-height:26px;letter-spacing:0.6px;">${escapeHtml(BRAND)}</p>
			<h1 style="margin:26px 0 8px;color:#F7F4FF;font-size:23px;line-height:34px;font-weight:600;letter-spacing:-0.4px;">${escapeHtml(title)}</h1>
			<p style="margin:0;color:#D1CBDD;font-size:15px;line-height:24px;">${escapeHtml(instruction)}</p>
			${gift ? `<p style="margin:4px 0 0;color:#E6C58F;font-size:15px;line-height:24px;">${escapeHtml(gift)}</p>` : ""}
			<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
				<tr><td style="padding:24px 0;">
					<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#110E1B"
						style="background-color:#110E1B;border:1px solid #3E3552;border-radius:12px;border-collapse:separate;">
						<tr><td align="center" style="padding:20px 0 6px;font-family:${FONT};color:#C9BFF2;font-size:14px;line-height:22px;letter-spacing:2px;">${escapeHtml(label)}</td></tr>
						<tr><td align="center" dir="ltr" style="padding-left:10px;color:#E6B86A;font-family:Menlo,Consolas,'Courier New',monospace;font-size:36px;line-height:48px;font-weight:700;letter-spacing:10px;white-space:nowrap;user-select:all;">${escapeHtml(code)}</td></tr>
						<tr><td align="center" style="padding:6px 0 20px;font-family:${FONT};color:#C7BFD6;font-size:14px;line-height:22px;">${escapeHtml(validity)}</td></tr>
					</table>
				</td></tr>
			</table>
			<p style="margin:0;color:${purpose === "reset_password" ? "#E6B86A" : "#C7BFD6"};font-size:14px;line-height:23px;">${escapeHtml(warning)}</p>
			<p style="margin:0;color:#C7BFD6;font-size:14px;line-height:23px;">${escapeHtml(notice)}</p>
		</td></tr>
	</table>
	<!--[if mso]></td></tr></table><![endif]-->
	<p style="margin:22px 0 0;font-family:${FONT};color:#B7AEC9;font-size:13px;line-height:22px;">${escapeHtml(COPYRIGHT)}</p>
	<p style="margin:2px 0 0;font-family:${FONT};color:#A89FB9;font-size:12px;line-height:20px;">${escapeHtml(NO_REPLY)}</p>
</td></tr>
</table>
</body>
</html>`;
	return { subject, text, html };
}
