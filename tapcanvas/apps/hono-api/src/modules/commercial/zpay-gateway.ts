import https from "node:https";
import { lookup } from "node:dns/promises";
import { randomBytes } from "node:crypto";
import type { Fields } from "./zpay-protocol";
import { currentTraceRequestId } from "../../trace-context";
import { recordOutboundResult } from "../../outbound-trace";

export type GatewayResult = { outcome: "RESPONSE"; data: Record<string, unknown> } | { outcome: "UNKNOWN"; safeCode: "NETWORK" | "INVALID_RESPONSE" | "HTTP_ERROR" };
export interface PaymentGateway { mapi(fields: Fields): Promise<GatewayResult>; query(pid: string, key: string, id: { out_trade_no?: string; trade_no?: string }): Promise<GatewayResult>; refund(pid: string, key: string, tradeNo: string, money: string): Promise<GatewayResult>; }
export function publicV4(address: string): boolean {
	const [a, b] = address.split(".").map(Number);
	return /^\d+\.\d+\.\d+\.\d+$/.test(address) && ![0, 10, 127, 169, 192].includes(a) && !(a === 172 && b >= 16 && b <= 31) && !(a === 100 && b >= 64 && b <= 127) && !(a === 198 && [18, 19].includes(b)) && a < 224;
}
/** 专用客户端不进入 HTTP debug、APM 属性装配或通用异常包装器；部署侧仍须关闭出口 query 采集。 */
export class ZpayGateway implements PaymentGateway {
	private async request(path: string, method: "GET" | "POST", body?: string, contentType?: string): Promise<GatewayResult> {
		const startedAt = Date.now();
		const tracePath = path.split("?")[0] || "/";
		const requestId = currentTraceRequestId();
		let recorded = false;
		const finish = (status: number | null, error?: string) => {
			if (recorded) return;
			recorded = true;
			recordOutboundResult({
				service: "zpay",
				method,
				path: tracePath,
				status,
				durationMs: Date.now() - startedAt,
				error: error ?? null,
			});
		};
		const done = (result: GatewayResult, status: number | null, error?: string): GatewayResult => {
			finish(status, error);
			return result;
		};
		try {
			const addresses = await lookup("zpayz.cn", { family: 4, all: true });
			if (!addresses.length || addresses.some(a => !publicV4(a.address))) return done({ outcome: "UNKNOWN", safeCode: "NETWORK" }, null, "dns_blocked");
			return await new Promise<GatewayResult>(resolve => {
				const req = https.request({ hostname: addresses[0].address, servername: "zpayz.cn", port: 443, method, path, agent: false, headers: { Host: "zpayz.cn", "User-Agent": "SomniaStudio/1.0", Accept: "application/json", ...(requestId ? { "X-Request-ID": requestId } : {}), ...(body ? { "Content-Type": contentType!, "Content-Length": Buffer.byteLength(body) } : {}) } }, res => {
					if (res.statusCode !== 200) { res.resume(); resolve(done({ outcome: "UNKNOWN", safeCode: "HTTP_ERROR" }, res.statusCode ?? null, `HTTP_${res.statusCode}`)); return; }
					let text = "";
					res.setEncoding("utf8");
					res.on("data", (chunk: string) => { text += chunk; if (text.length > 65536) req.destroy(); });
					res.on("error", () => resolve(done({ outcome: "UNKNOWN", safeCode: "NETWORK" }, null, "network")));
					res.on("end", () => {
						try {
							const data: unknown = JSON.parse(text);
							if (data && typeof data === "object" && !Array.isArray(data)) resolve(done({ outcome: "RESPONSE", data: data as Record<string, unknown> }, 200));
							else resolve(done({ outcome: "UNKNOWN", safeCode: "INVALID_RESPONSE" }, 200, "invalid_response"));
						} catch { resolve(done({ outcome: "UNKNOWN", safeCode: "INVALID_RESPONSE" }, 200, "invalid_response")); }
					});
				});
				const deadline = setTimeout(() => req.destroy(), 5000);
				req.on("close", () => clearTimeout(deadline));
				req.on("error", () => resolve(done({ outcome: "UNKNOWN", safeCode: "NETWORK" }, null, "network")));
				req.end(body);
			});
		} catch { return done({ outcome: "UNKNOWN", safeCode: "NETWORK" }, null, "network"); }
	}
	mapi(fields: Fields) {
		const boundary = `somnia${randomBytes(16).toString("hex")}`;
		const body = Object.entries(fields).map(([key, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`).join("") + `--${boundary}--\r\n`;
		return this.request("/mapi.php", "POST", body, `multipart/form-data; boundary=${boundary}`);
	}
	query(pid: string, key: string, id: { out_trade_no?: string; trade_no?: string }) {
		return this.request(`/api.php?${new URLSearchParams({ act: "order", pid, key, ...id })}`, "GET");
	}
	refund(pid: string, key: string, tradeNo: string, money: string) {
		return this.request("/api.php?act=refund", "POST", new URLSearchParams({ pid, key, trade_no: tradeNo, money }).toString(), "application/x-www-form-urlencoded");
	}
}
