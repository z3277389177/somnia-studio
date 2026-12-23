import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTapCanvasApp } from "../../app";
import { signJwtHS256 } from "../../jwt";
import type { PrismaClient, WorkerEnv } from "../../types";

const db = vi.hoisted(() => ({
	users: { findUnique: vi.fn() },
	auth_sessions: { findUnique: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("../../platform/node/prisma", async (importOriginal) => ({
	...await importOriginal<typeof import("../../platform/node/prisma")>(),
	getPrismaClient: () => db,
}));

const { listMuseModels, getMusePoolReadiness, updateMuseModelStatus } = vi.hoisted(() => ({
	listMuseModels: vi.fn(),
	getMusePoolReadiness: vi.fn(),
	updateMuseModelStatus: vi.fn(),
}));
vi.mock("./muse-models.service", async (importOriginal) => ({
	...await importOriginal<typeof import("./muse-models.service")>(),
	isSelectableMuseModel: (model: { enabled: boolean }) => model.enabled,
	isNonSelectableCatalogModel: (modelName: string) => modelName === "volc-enhance-video",
	listMuseModels,
	getMusePoolReadiness,
	updateMuseModelStatus,
}));

const env: WorkerEnv = {
	JWT_SECRET: "fixture-session-signing-secret",
	DB: db as unknown as PrismaClient,
};

const videoRow = {
	modelName: "muse-video", requestModelKey: "muse-video", routingAliases: [], displayLabel: "muse-video",
	description: null, tags: ["muse"], endpoints: ["openai-video"], runtimeEndpoints: ["openai-video"],
	kind: "video", enabled: true, meta: null, pricing: { cost: 1, enabled: true, specCosts: [] },
};
const disabledRow = { ...videoRow, modelName: "muse-video-off", requestModelKey: "muse-video-off", enabled: false, runtimeEndpoints: [] };
const actionRow = { ...videoRow, modelName: "volc-enhance-video", requestModelKey: "volc-enhance-video" };

let app: Awaited<ReturnType<typeof createTapCanvasApp>>;
let adminToken: string;
let memberToken: string;
beforeAll(async () => {
	app = await createTapCanvasApp();
	const claims = { sub: "operator", sid: "session", login: "operator", tokenUse: "access", role: "admin" };
	adminToken = await signJwtHS256(claims, env.JWT_SECRET, 300);
	memberToken = await signJwtHS256({ ...claims, role: "member" }, env.JWT_SECRET, 300);
});

beforeEach(() => {
	vi.clearAllMocks();
	db.users.findUnique.mockResolvedValue({ role: "admin", disabled: 0, deleted_at: null });
	db.auth_sessions.findUnique.mockResolvedValue({
		id: "session", user_id: "operator", revoked_at: null,
		expires_at: new Date(Date.now() + 60_000).toISOString(),
		last_seen_at: new Date().toISOString(),
	});
	listMuseModels.mockResolvedValue([videoRow, disabledRow, actionRow]);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

function call(path: string, token = adminToken, init: RequestInit = {}) {
	const headers = new Headers(init.headers);
	headers.set("Authorization", `Bearer ${token}`);
	return app.request(`/muse-models${path}`, { ...init, headers }, env);
}

describe("Muse 号池模型目录接口", () => {
	it("返回号池目录，默认隐藏动作型模型", async () => {
		const response = await call("");
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.map((row: { modelName: string }) => row.modelName)).toEqual(["muse-video", "muse-video-off"]);
		expect(listMuseModels).toHaveBeenCalledWith(env, { enabled: undefined, kind: undefined, fresh: false });
	});

	it("把目录查询参数如实传给号池目录", async () => {
		const response = await call("?kind=video&enabled=true&refresh=true&selectable=true&include_action_models=true");

		expect(response.status).toBe(200);
		expect(listMuseModels).toHaveBeenCalledWith(env, { enabled: true, kind: "video", fresh: true });
		const body = await response.json();
		expect(body.map((row: { modelName: string }) => row.modelName)).toEqual(["muse-video", "volc-enhance-video"]);
	});

	it("就绪状态对所有登录用户开放，并原样返回号池状态", async () => {
		getMusePoolReadiness.mockResolvedValue({
			ready: false, reasons: ["no_account"], accountCount: 0, modelCount: 5, enabledModelCount: 5, executableModelCount: 5,
		});

		const response = await call("/readiness", memberToken);

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ ready: false, reasons: ["no_account"] });
		expect(getMusePoolReadiness).toHaveBeenCalledWith(env);
	});

	it("模型启停只接受管理员，并按 modelKey 提交", async () => {
		updateMuseModelStatus.mockResolvedValue({ ...videoRow, enabled: false });

		const response = await call("/status", adminToken, {
			method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modelKey: "muse-video", enabled: false }),
		});

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ modelName: "muse-video", enabled: false });
		expect(updateMuseModelStatus).toHaveBeenCalledWith(env, { modelKey: "muse-video", enabled: false });
		// 角色取自数据库中的用户行，而不是令牌里的声明。
		db.users.findUnique.mockResolvedValue({ role: "member", disabled: 0, deleted_at: null });
		expect((await call("/status", memberToken, {
			method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modelKey: "muse-video", enabled: false }),
		})).status).toBe(403);
		expect(updateMuseModelStatus).toHaveBeenCalledTimes(1);
	});

	it("拒绝旧网关时期的数字 id 请求体", async () => {
		const response = await call("/status", adminToken, {
			method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: 1, enabled: false }),
		});

		expect(response.status).toBe(400);
		expect(updateMuseModelStatus).not.toHaveBeenCalled();
	});

	it("需要登录", async () => {
		expect((await app.request("/muse-models", {}, env)).status).toBe(401);
		expect((await app.request("/muse-models/readiness", {}, env)).status).toBe(401);
	});
});
