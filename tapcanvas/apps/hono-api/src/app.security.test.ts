import { describe, expect, it } from "vitest";
import { createTapCanvasApp } from "./app";
import type { WorkerEnv } from "./types";

async function request(
	path: string,
	env: Record<string, unknown>,
	init?: RequestInit,
): Promise<Response> {
	const app = await createTapCanvasApp();
	return app.request(path, init, env as unknown as WorkerEnv);
}

describe("API production hardening", () => {
	it("关闭生产环境无鉴权文档入口", async () => {
		for (const path of [
			"/",
			"/docs",
			"/docs.md",
			"/openapi.json",
			"/openapi.public.json",
		]) {
			const response = await request(path, {
				NODE_ENV: "production",
				PUBLIC_API_DOCS_ENABLED: undefined,
			});
			expect(response.status).toBe(404);
		}
	});

	it("非生产环境保留文档入口，生产可通过环境变量显式开启", async () => {
		const development = await request("/docs.md", { NODE_ENV: "development" });
		expect(development.status).toBe(200);
		const enabled = await request("/docs.md", {
			NODE_ENV: "production",
			PUBLIC_API_DOCS_ENABLED: "1",
		});
		expect(enabled.status).toBe(200);
	});

	it("仅在 X-Forwarded-Proto=https 时下发 HSTS 且不带 includeSubDomains", async () => {
		const plain = await request("/health/version", { NODE_ENV: "production" });
		expect(plain.headers.get("strict-transport-security")).toBeNull();

		const https = await request(
			"/health/version",
			{ NODE_ENV: "production" },
			{ headers: { "x-forwarded-proto": "https" } },
		);
		expect(https.headers.get("strict-transport-security")).toBe("max-age=31536000");
	});
});
