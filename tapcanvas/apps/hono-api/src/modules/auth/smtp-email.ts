// 标准 SMTP 发信（RFC 5321 子集）：EHLO → 可选 STARTTLS → AUTH → MAIL / RCPT / DATA。
// 只依赖 Node 原生 net / tls，覆盖 QQ 邮箱、163 邮箱、Resend 的 465 SSL 与 587 STARTTLS。
import net from "node:net";
import tls from "node:tls";
import crypto from "node:crypto";

export type SmtpMailbox = { name: string | null; address: string };

export type SmtpSendMailInput = {
	host: string;
	port: number;
	secure: boolean;
	user: string | null;
	pass: string | null;
	from: SmtpMailbox;
	to: string;
	subject: string;
	text: string;
	html?: string;
};

export type SmtpSocketFactory = (input: { host: string; port: number; secure: boolean }) => Promise<net.Socket>;

const EHLO_NAME = "somnia-studio";
const SOCKET_TIMEOUT_MS = 15_000;

type SmtpReply = { code: number; lines: string[] };

/** 逐行读取 SMTP 应答；连接出错、超时或关闭时让等待中的读取立即失败。 */
class SmtpConnection {
	private buffer = "";
	private queued: string[] = [];
	private waiter: { resolve: (line: string) => void; reject: (error: Error) => void } | null = null;
	private failure: Error | null = null;

	constructor(private readonly socket: net.Socket) {
		socket.setEncoding("utf8");
		socket.setTimeout(SOCKET_TIMEOUT_MS);
		socket.on("data", this.handleData);
		socket.on("error", this.handleError);
		socket.on("close", this.handleClose);
		socket.on("timeout", this.handleTimeout);
	}

	private handleData = (chunk: string): void => {
		this.buffer += chunk;
		for (;;) {
			const index = this.buffer.indexOf("\r\n");
			if (index < 0) return;
			const line = this.buffer.slice(0, index);
			this.buffer = this.buffer.slice(index + 2);
			if (this.waiter) {
				const waiter = this.waiter;
				this.waiter = null;
				waiter.resolve(line);
			} else {
				this.queued.push(line);
			}
		}
	};

	private handleError = (error: Error): void => this.fail(error);

	private handleClose = (): void => this.fail(new Error("SMTP 连接已关闭"));

	private handleTimeout = (): void => {
		this.fail(new Error("SMTP 连接超时"));
		this.socket.destroy();
	};

	private fail(error: Error): void {
		this.failure = error;
		if (!this.waiter) return;
		const waiter = this.waiter;
		this.waiter = null;
		waiter.reject(error);
	}

	dispose(): void {
		this.socket.off("data", this.handleData);
		this.socket.off("error", this.handleError);
		this.socket.off("close", this.handleClose);
		this.socket.off("timeout", this.handleTimeout);
	}

	private readLine(): Promise<string> {
		const next = this.queued.shift();
		if (next !== undefined) return Promise.resolve(next);
		if (this.failure) return Promise.reject(this.failure);
		return new Promise((resolve, reject) => {
			this.waiter = { resolve, reject };
		});
	}

	/** 读取一条完整应答（多行以 `NNN-` 续行），并校验状态码。 */
	async expect(...codes: number[]): Promise<SmtpReply> {
		const lines: string[] = [];
		for (;;) {
			const line = await this.readLine();
			lines.push(line);
			if (line.length < 4 || line[3] !== "-") break;
		}
		const last = lines[lines.length - 1] ?? "";
		const code = Number(last.slice(0, 3));
		if (!codes.includes(code)) {
			throw new Error(`SMTP ${last.slice(4).trim() || "应答异常"}（状态码 ${last.slice(0, 3)}）`);
		}
		return { code, lines };
	}

	async command(command: string, ...codes: number[]): Promise<SmtpReply> {
		this.socket.write(`${command}\r\n`);
		return this.expect(...codes);
	}
}

const connectSocket: SmtpSocketFactory = ({ host, port, secure }) => new Promise((resolve, reject) => {
	const socket = secure
		? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host })
		: net.connect({ host, port });
	const settle = (error?: Error): void => {
		socket.off("secureConnect", onReady);
		socket.off("connect", onReady);
		socket.off("error", onError);
		socket.off("timeout", onTimeout);
		if (error) {
			socket.destroy();
			reject(error);
		} else {
			resolve(socket);
		}
	};
	const onReady = (): void => settle();
	const onError = (error: Error): void => settle(error);
	const onTimeout = (): void => settle(new Error("SMTP 连接超时"));
	socket.setTimeout(SOCKET_TIMEOUT_MS);
	socket.once(secure ? "secureConnect" : "connect", onReady);
	socket.once("error", onError);
	socket.once("timeout", onTimeout);
});

/** 非 ASCII 的头部文本按 RFC 2047 拆成多个编码字（每个不超过 75 字符，且不截断多字节字符）。 */
function encodeWords(value: string): string {
	const bytes = Buffer.from(value, "utf8");
	const words: string[] = [];
	for (let start = 0; start < bytes.length;) {
		let end = Math.min(start + 45, bytes.length);
		while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
		words.push(`=?UTF-8?B?${bytes.subarray(start, end).toString("base64")}?=`);
		start = end;
	}
	return words.join("\r\n ");
}

function encodeHeaderName(value: string): string {
	if (/^[\x20-\x7e]*$/.test(value)) return `"${value.replace(/"/g, "'")}"`;
	return encodeWords(value);
}

function encodeSubject(value: string): string {
	return /^[\x20-\x7e]*$/.test(value) ? value : encodeWords(value);
}

/** `名称 <地址>` 或裸地址 → 信封地址与显示名。 */
export function parseMailbox(raw: string): SmtpMailbox {
	const value = raw.trim();
	const match = /^(.*)<([^<>]+)>\s*$/.exec(value);
	if (match) return { name: match[1].trim().replace(/^"|"$/g, "") || null, address: match[2].trim() };
	return { name: null, address: value };
}

function buildMimePart(type: "text/plain" | "text/html", content: string): string {
	const base64 = Buffer.from(content, "utf8").toString("base64");
	return [
		`Content-Type: ${type}; charset=UTF-8`,
		"Content-Transfer-Encoding: base64",
		"",
		base64.replace(/.{76}(?=.)/g, "$&\r\n"),
	].join("\r\n");
}

export function buildSmtpMessage(input: SmtpSendMailInput): string {
	const from = input.from.name ? `${encodeHeaderName(input.from.name)} <${input.from.address}>` : `<${input.from.address}>`;
	const domain = input.from.address.split("@")[1] || EHLO_NAME;
	const headers = [
		`From: ${from}`,
		`To: <${input.to}>`,
		`Subject: ${encodeSubject(input.subject)}`,
		"Date: " + new Date().toUTCString(),
		`Message-ID: <${crypto.randomUUID()}@${domain}>`,
		"MIME-Version: 1.0",
	];
	const plain = buildMimePart("text/plain", input.text);
	if (input.html === undefined) return [...headers, plain].join("\r\n");

	// multipart/alternative 按保真度递增排列，优先展示客户端支持的最后一段。
	const boundary = `somnia-${crypto.randomUUID()}`;
	return [
		...headers,
		`Content-Type: multipart/alternative; boundary="${boundary}"`,
		"",
		`--${boundary}`,
		plain,
		`--${boundary}`,
		buildMimePart("text/html", input.html),
		`--${boundary}--`,
	].join("\r\n");
}

export async function sendSmtpMail(input: SmtpSendMailInput, connect: SmtpSocketFactory = connectSocket): Promise<void> {
	let socket = await connect(input);
	let session = new SmtpConnection(socket);
	try {
		await session.expect(220);
		let ehlo = await session.command(`EHLO ${EHLO_NAME}`, 250);
		let encrypted = input.secure;
		if (!encrypted && ehlo.lines.some((line) => /^250[ -]STARTTLS\b/i.test(line))) {
			await session.command("STARTTLS", 220);
			const plain = socket;
			session.dispose();
			socket = tls.connect({ socket: plain, servername: net.isIP(input.host) ? undefined : input.host });
			session = new SmtpConnection(socket);
			ehlo = await session.command(`EHLO ${EHLO_NAME}`, 250);
			encrypted = true;
		}
		if (input.user && input.pass) {
			if (!encrypted) {
				throw new Error("SMTP 连接未加密，已拒绝发送认证信息；请改用 465 端口并设置 SMTP_SECURE=1");
			}
			const mechanisms = ehlo.lines.flatMap((line) => /^250[ -]AUTH\s+(.+)$/i.exec(line)?.[1].split(/\s+/) ?? []);
			if (mechanisms.some((name) => name.toUpperCase() === "PLAIN")) {
				const credential = Buffer.from(`\u0000${input.user}\u0000${input.pass}`).toString("base64");
				await session.command(`AUTH PLAIN ${credential}`, 235);
			} else {
				await session.command("AUTH LOGIN", 334);
				await session.command(Buffer.from(input.user).toString("base64"), 334);
				await session.command(Buffer.from(input.pass).toString("base64"), 235);
			}
		}
		await session.command(`MAIL FROM:<${input.from.address}>`, 250);
		await session.command(`RCPT TO:<${input.to}>`, 250, 251);
		await session.command("DATA", 354);
		await session.command(`${buildSmtpMessage(input)}\r\n.`, 250);
		socket.write("QUIT\r\n");
	} finally {
		socket.destroy();
	}
}
