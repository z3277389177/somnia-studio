import net from "node:net";
import { describe, expect, it } from "vitest";
import { renderAuthCodeEmail } from "./email-templates";
import { buildSmtpMessage, parseMailbox, sendSmtpMail, type SmtpSendMailInput } from "./smtp-email";

const USER_B64 = Buffer.from("user@qq.com").toString("base64");
const PASSWORD_B64 = Buffer.from("auth-code").toString("base64");
const PLAIN_B64 = Buffer.from("\u0000user@qq.com\u0000auth-code").toString("base64");

type FakeServerOptions = {
	auth?: "login" | "plain";
	rejectRcpt?: boolean;
	dropAfterGreeting?: boolean;
};

/** 用 net.Socket 做测试替身：截获客户端写入的每条命令，按脚本同步推回应答。 */
function createFakeServer(options: FakeServerOptions = {}) {
	const commands: string[] = [];
	const socket = new net.Socket();
	const extensions = options.auth === "plain"
		? ["AUTH PLAIN LOGIN", "8BITMIME"]
		: options.auth === "login"
			? ["AUTH LOGIN", "8BITMIME"]
			: ["8BITMIME"];
	const respond = (command: string): string => {
		if (command.startsWith("EHLO")) {
			return ["250-smtp.example.com", ...extensions.map((ext, index) =>
				`${index === extensions.length - 1 ? "250 " : "250-"}${ext}`)].join("\r\n");
		}
		if (command === "AUTH LOGIN") return "334 VXNlcm5hbWU6";
		if (command === USER_B64) return "334 UGFzc3dvcmQ6";
		if (command === PASSWORD_B64 || command === `AUTH PLAIN ${PLAIN_B64}`) return "235 Authentication successful";
		if (command.startsWith("MAIL FROM")) return "250 OK";
		if (command.startsWith("RCPT TO")) return options.rejectRcpt ? "550 Mailbox unavailable" : "250 OK";
		if (command === "DATA") return "354 End data with <CR><LF>.<CR><LF>";
		if (command.endsWith("\r\n.")) return "250 Queued";
		if (command === "QUIT") return "221 Bye";
		return "500 unknown command";
	};
	// 测试替身：未连接的 net.Socket 不能真正写出，改为截获命令并同步应答。
	socket.write = ((chunk: string): boolean => {
		const command = String(chunk).replace(/\r\n$/, "");
		commands.push(command);
		socket.push(`${respond(command)}\r\n`);
		return true;
	}) as typeof socket.write;
	return {
		socket,
		commands,
		connect: async (): Promise<net.Socket> => {
			setImmediate(() => {
				socket.push("220 smtp.example.com ESMTP ready\r\n");
				if (options.dropAfterGreeting) socket.destroy();
			});
			return socket;
		},
	};
}

const input: SmtpSendMailInput = {
	host: "smtp.qq.com",
	port: 465,
	secure: true,
	user: "user@qq.com",
	pass: "auth-code",
	from: { name: "Somnia Studio", address: "noreply@qq.com" },
	to: "creator@example.com",
	subject: "Somnia Studio 注册验证码",
	text: "你的 Somnia Studio 注册验证码：123456\n\n10 分钟内有效。",
};

describe("SMTP sender", () => {
	it("sends over an SSL connection with AUTH LOGIN", async () => {
		const server = createFakeServer({ auth: "login" });

		await sendSmtpMail(input, server.connect);

		expect(server.commands.slice(0, 7)).toEqual([
			"EHLO somnia-studio",
			"AUTH LOGIN",
			USER_B64,
			PASSWORD_B64,
			"MAIL FROM:<noreply@qq.com>",
			"RCPT TO:<creator@example.com>",
			"DATA",
		]);
		expect(server.commands).toHaveLength(9);
		expect(server.commands[7].startsWith('From: "Somnia Studio" <noreply@qq.com>\r\nTo: <creator@example.com>')).toBe(true);
		expect(server.commands[7].endsWith("\r\n.")).toBe(true);
		expect(server.commands[8]).toBe("QUIT");
	});

	it("prefers AUTH PLAIN when the server advertises it", async () => {
		const server = createFakeServer({ auth: "plain" });

		await sendSmtpMail(input, server.connect);

		expect(server.commands.slice(0, 2)).toEqual(["EHLO somnia-studio", `AUTH PLAIN ${PLAIN_B64}`]);
		expect(server.commands.at(-1)).toBe("QUIT");
	});

	it("skips authentication when no credentials are configured", async () => {
		const server = createFakeServer();

		await sendSmtpMail({ ...input, secure: false, user: null, pass: null }, server.connect);

		expect(server.commands.some((command) => command.startsWith("AUTH"))).toBe(false);
		expect(server.commands.at(-1)).toBe("QUIT");
	});

	it("refuses to send credentials over an unencrypted connection", async () => {
		const server = createFakeServer();

		await expect(sendSmtpMail({ ...input, secure: false }, server.connect)).rejects.toThrow("SMTP 连接未加密");
		expect(server.commands).toEqual(["EHLO somnia-studio"]);
	});

	it("surfaces the server rejection for a recipient", async () => {
		const server = createFakeServer({ auth: "login", rejectRcpt: true });

		await expect(sendSmtpMail(input, server.connect)).rejects.toThrow("550");
		expect(server.commands.some((command) => command === "DATA")).toBe(false);
	});

	it("fails when the server closes the connection", async () => {
		const server = createFakeServer({ dropAfterGreeting: true });

		await expect(sendSmtpMail(input, server.connect)).rejects.toThrow("SMTP 连接已关闭");
	});
});

describe("SMTP message", () => {
	it("sends UTF-8 plain text followed by HTML in a single multipart/alternative message", async () => {
		const server = createFakeServer({ auth: "plain" });
		const mail = renderAuthCodeEmail({ purpose: "reset_password", code: "012345", expiresInMinutes: 10 });
		await sendSmtpMail({ ...input, ...mail }, server.connect);

		const data = server.commands[server.commands.indexOf("DATA") + 1];
		const boundary = /Content-Type: multipart\/alternative; boundary="([^"]+)"/.exec(data)?.[1];
		expect(boundary).toBeTruthy();
		expect(data).not.toMatch(/[^\r]\n/);
		const sections = data.split(`\r\n--${boundary}`);
		expect(sections).toHaveLength(4);
		expect(sections[0]).toContain(`Subject: =?UTF-8?B?${Buffer.from(mail.subject).toString("base64")}?=`);
		expect(sections[0]).toContain("MIME-Version: 1.0");
		expect(sections[0].endsWith("\r\n")).toBe(true);
		expect(sections[3]).toBe("--\r\n.");
		for (const [part, type, content] of [
			[sections[1], "text/plain", mail.text],
			[sections[2], "text/html", mail.html],
		]) {
			const [headers, encoded] = part.split("\r\n\r\n");
			expect(headers).toBe(`\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64`);
			expect(encoded.split("\r\n").every((line) => line.length <= 76)).toBe(true);
			expect(Buffer.from(encoded, "base64").toString("utf8")).toBe(content);
		}
	});

	it("parses mailbox addresses with and without a display name", () => {
		expect(parseMailbox("Somnia Studio <noreply@example.com>")).toEqual({
			name: "Somnia Studio",
			address: "noreply@example.com",
		});
		expect(parseMailbox('"织梦工坊" <noreply@example.com>')).toEqual({
			name: "织梦工坊",
			address: "noreply@example.com",
		});
		expect(parseMailbox("  noreply@example.com ")).toEqual({ name: null, address: "noreply@example.com" });
	});

	it("encodes the Chinese subject and carries the text as base64", () => {
		const message = buildSmtpMessage(input);
		const separator = message.indexOf("\r\n\r\n");
		const headerBlock = message.slice(0, separator);

		expect(headerBlock).toContain('From: "Somnia Studio" <noreply@qq.com>');
		expect(headerBlock).toContain("To: <creator@example.com>");
		expect(headerBlock).toContain("MIME-Version: 1.0");
		expect(headerBlock).toContain("Content-Type: text/plain; charset=UTF-8");
		expect(headerBlock).toContain(
			`Subject: =?UTF-8?B?${Buffer.from("Somnia Studio 注册验证码").toString("base64")}?=`,
		);
		expect(Buffer.from(message.slice(separator + 4), "base64").toString("utf8")).toBe(input.text);
	});
});
