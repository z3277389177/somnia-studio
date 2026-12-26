import { beforeAll, describe, expect, it, vi } from "vitest";
import { createTapCanvasApp } from "../../app";
import { signJwtHS256 } from "../../jwt";
import type { PrismaClient, WorkerEnv } from "../../types";
import { MUSE_POOL_API_PATH } from "./muse-pool.routes";

// EXP-67 rotate 全流程实测（本地起服，真实 muse2api uvicorn 进程）。
// 默认跳过；由仓库根 verify_exp67_key_admin.sh 以 EXP67_ROTATE_E2E=1 驱动：
//   EXP67_ROTATE_E2E=1  EXP67_M2A_BASE_URL=http://127.0.0.1:<port>
//   EXP67_GEN_KEY=m2a_…  EXP67_ADM_KEY=adm_…  EXP67_MODE=docker|success
// docker 形态：MUSE2API_DOCKER=1 + env 注入 → rotate 固定 409（生产形态复刻）。
// success 形态：非容器 env 模式 → rotate 成功（掩码响应 + 旧 Key 中转 401 演示）。

const db = vi.hoisted(() => ({
	users: { findUnique: vi.fn() },
	auth_sessions: { findUnique: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("../../platform/node/prisma", async (importOriginal) => ({
	...await importOriginal<typeof import("../../platform/node/prisma")>(),
	getPrismaClient: () => db,
}));

const BASE_URL = process.env.EXP67_M2A_BASE_URL ?? "";
const GEN_KEY = process.env.EXP67_GEN_KEY ?? "";
const ADM_KEY = process.env.EXP67_ADM_KEY ?? "";
const MODE = process.env.EXP67_MODE ?? "docker";
const skip = process.env.EXP67_ROTATE_E2E !== "1" || !BASE_URL || !GEN_KEY || !ADM_KEY;

const env: WorkerEnv = {
	JWT_SECRET: "exp67-e2e-session-secret",
	DB: db as unknown as PrismaClient,
	CORS_ALLOWED_ORIGINS: "http://localhost:5176",
	MUSE2API_BASE_URL: BASE_URL,
	MUSE2API_API_KEY: GEN_KEY,
	MUSE2API_ADMIN_KEY: ADM_KEY,
};

let app: Awaited<ReturnType<typeof createTapCanvasApp>>;
let sessionToken: string;
beforeAll(async () => {
	db.users.findUnique.mockResolvedValue({ role: "admin", disabled: 0, deleted_at: null });
	db.auth_sessions.findUnique.mockResolvedValue({
		id: "session", user_id: "operator", revoked_at: null,
		expires_at: new Date(Date.now() + 60_000).toISOString(),
		last_seen_at: new Date().toISOString(),
	});
	app = await createTapCanvasApp();
	const claims = { sub: "operator", sid: "session", login: "operator", tokenUse: "access", role: "admin" };
	sessionToken = await signJwtHS256(claims, env.JWT_SECRET, 300);
});

function call(path: string, init: RequestInit = {}, bindings: WorkerEnv = env) {
	const headers = new Headers(init.headers);
	headers.set("Authorization", `Bearer ${sessionToken}`);
	return app.request(MUSE_POOL_API_PATH + path, { ...init, headers }, bindings);
}

function maskOf(key: string): string {
	return key.length >= 8 ? `${key.slice(0, 4)}****${key.slice(-4)}` : "****";
}

describe.skipIf(skip)(`EXP-67 rotate 全流程实测（真实上游，mode=${MODE}）`, () => {
	it("管理 Key 经 hono 转发可读号池状态（真实上游 200）", async () => {
		const response = await call("/status");
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(typeof data.stats?.total).toBe("number");
	});

	it("GET /apikey 输出掩码 Key，原始 Key 不出转发层", async () => {
		const response = await call("/apikey");
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(data.api_key_masked).toBe(maskOf(GEN_KEY));
		expect(data.api_key).toBeUndefined();
		expect(JSON.stringify(data)).not.toContain(GEN_KEY);
	});

	if (MODE === "docker") {
		it("rotate 在 env 管理模式（Docker 形态）返回 409 + 六容器一次重建口径", async () => {
			const response = await call("/apikey/rotate", { method: "POST" });
			expect(response.status).toBe(409);
			const data = await response.json();
			expect(data.code).toBe("muse_pool_rotate_env_managed");
			expect(data.message).toContain("六容器一次重建");
			expect(String(data.details?.upstreamStatus)).toBe("409");
			expect(String(data.details?.upstreamDetail)).toContain(".env");
			// 轮换未发生：生成 Key 不变。
			expect(JSON.stringify(data)).not.toContain(GEN_KEY);
		});

		it("管理 Key 配错时上游 401 按真实状态码透传（不再折算 502）", async () => {
			const response = await call("/status", {}, { ...env, MUSE2API_ADMIN_KEY: "exp67-wrong-admin-key" });
			expect(response.status).toBe(401);
			const data = await response.json();
			expect(data.code).toBe("muse_pool_upstream_auth");
			expect(String(data.details?.upstreamStatus)).toBe("401");
		});

		it("生成 Key 打管理端点仍是 401（阶段 1 隔离口径不回归）", async () => {
			const response = await call("/status", {}, { ...env, MUSE2API_ADMIN_KEY: GEN_KEY });
			expect(response.status).toBe(401);
		});
	} else {
		it("rotate 成功：新旧 Key 掩码返回，原始 Key 不泄露", async () => {
			const response = await call("/apikey/rotate", { method: "POST" });
			expect(response.status).toBe(200);
			const data = await response.json();
			expect(data.ok).toBe(true);
			expect(data.previous_masked).toBe(maskOf(GEN_KEY));
			expect(String(data.api_key_masked)).toMatch(/^[a-zA-Z0-9_]{4}\*\*\*\*[a-zA-Z0-9_]{4}$/);
			expect(JSON.stringify(data)).not.toContain(GEN_KEY);
			expect(typeof data.notice).toBe("string");
		});

		it("rotate 后上游已生效：/apikey 掩码变化", async () => {
			const before = await (await call("/apikey")).json();
			const response = await call("/apikey/rotate", { method: "POST" });
			expect(response.status).toBe(200);
			const after = await (await call("/apikey")).json();
			expect(after.api_key_masked).not.toBe(before.api_key_masked);
			expect(after.api_key_masked).not.toBe(maskOf(GEN_KEY));
		});

		it("rotate 后 hono 中转仍持旧生成 Key → 上游 401（.env 同步必要性实证）", async () => {
			// 直接用旧生成 Key 打 /v1/models（hono relay 同路径语义）：上游已只认新 Key。
			const response = await fetch(`${BASE_URL.replace(/\/+$/, "")}/v1/models`, {
				headers: { Authorization: `Bearer ${GEN_KEY}` },
			});
			expect(response.status).toBe(401);
		});
	}

	it("路由双前缀挂载：/admin/muse-pool 应急通道同样可达且只出掩码", async () => {
		const response = await app.request(
			"/admin/muse-pool/apikey",
			{ headers: { Cookie: `tap_token=${sessionToken}`, Origin: "http://localhost:5176" } },
			env,
		);
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(String(data.api_key_masked)).toMatch(/^[a-zA-Z0-9_]{4}\*\*\*\*[a-zA-Z0-9_]{4}$/);
		expect(JSON.stringify(data)).not.toContain(GEN_KEY);
	});
});
