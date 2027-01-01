import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import http from "node:http";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AppEnv, WorkerEnv } from "../../types";
import { resolveObjectStorageConfig } from "../asset/rustfs.client";
import { schemas } from "./settings-schema";

const state = vi.hoisted(() => ({
	settings: {} as Record<string, { version: number; values: Record<string, unknown>; refs: Record<string, string> }>,
	effectiveMany: vi.fn(),
	secret: vi.fn(async (..._args: unknown[]) => "published-secret"),
}));

vi.mock("./settings.service", async (importOriginal) => {
	const actual = await importOriginal<typeof import("./settings.service")>();
	return { ...actual, effectiveMany: state.effectiveMany, secret: state.secret };
});

vi.mock("../auth/auth.service", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../auth/auth.service")>();
	return {
		...actual,
		loginWithCredentials: vi.fn(async () => new Response(JSON.stringify({ authenticated: true }), { status: 200, headers: { "content-type": "application/json" } })),
	};
});

import { authRouter } from "../auth/auth.routes";
import { applyRuntimeSettings, createWorkerSettingsRefresher, probeStorageChannel, resolveRuntimeSettingsEnv } from "./settings-runtime";

function defaultSettings() {
	const scopes = ["auth", "billing", "muse", "mail", "rewards", "site", "storage", "content", "runtime"] as const;
	return Object.fromEntries(scopes.map(scope => [scope, { version: 0, values: {}, refs: {} }]));
}

function baseEnv(overrides: Record<string, unknown> = {}): WorkerEnv {
	return {
		DB: {} as WorkerEnv["DB"],
		JWT_SECRET: "test-jwt-secret",
		SETTINGS_ENCRYPTION_KEY: "01".repeat(32),
		RESEND_API_KEY: "env-resend-key",
		RESEND_FROM: "Env <env@example.com>",
		SMTP_HOST: "smtp.env.example.com",
		AUTH_EMAIL_CODE_COOLDOWN_SECONDS: "99",
		...overrides,
	} as WorkerEnv;
}

describe("运行期设置快照", () => {
	beforeEach(() => {
		state.settings = defaultSettings();
		state.effectiveMany.mockReset();
		state.effectiveMany.mockImplementation(async () => state.settings);
		state.secret.mockReset();
		state.secret.mockResolvedValue("published-secret");
	});

	it("发布后的 mail 配置立即覆盖 .env 的邮件通道与密钥", async () => {
		state.settings.mail = {
			version: 2,
			values: {
				priority: ["resend", "aliyun", "smtp"],
				resend: { enabled: true, from: "pub@example.com", alias: "Pub", host: "", user: "" },
				aliyun: { enabled: false },
				smtp: { enabled: false, host: "", user: "" },
			},
			refs: { "resend.apiKey": "secret-ref-resend" },
		};
		const env = await resolveRuntimeSettingsEnv(baseEnv());
		expect(state.secret).toHaveBeenCalledWith(env.DB, expect.anything(), "secret-ref-resend", "mail", "resend.apiKey");
		expect(env.RESEND_API_KEY).toBe("published-secret");
		expect(env.RESEND_FROM).toBe("Pub <pub@example.com>");
		expect(env.SMTP_HOST).toBe("");
	});

	it("发布后的 auth 验证码冷却与登录开关立即覆盖 .env，未发布 mail 时不拦截 /auth/login", async () => {
		state.settings.auth = {
			version: 3,
			values: {
				registrationEnabled: true,
				passwordRegistrationEnabled: true,
				passwordLoginEnabled: true,
				emailLoginEnabled: true,
				passwordResetEnabled: false,
				emailCodeTtlSeconds: 900,
				emailCodeCooldownSeconds: 15,
			},
			refs: {},
		};
		const env = baseEnv();
		const resolved = await resolveRuntimeSettingsEnv(env);
		expect(resolved.AUTH_EMAIL_CODE_COOLDOWN_SECONDS).toBe("15");
		expect(resolved.AUTH_EMAIL_CODE_TTL_SECONDS).toBe("900");
		expect(resolved.AUTH_PASSWORD_LOGIN_ENABLED).toBe("1");
		expect(resolved.AUTH_EMAIL_LOGIN_ENABLED).toBe("1");
		expect(resolved.AUTH_PASSWORD_RESET_ENABLED).toBe("0");
		expect(resolved.AUTH_PASSWORD_REGISTRATION_ENABLED).toBe("1");
		// 未发布 mail：保留 .env 的发信配置，不能因为开启注册而抛错。
		expect(resolved.RESEND_API_KEY).toBe("env-resend-key");
		expect(resolved.RESEND_FROM).toBe("Env <env@example.com>");
		expect(resolved.SMTP_HOST).toBe("smtp.env.example.com");

		const app = new Hono<AppEnv>();
		app.use("*", async (c, next) => { await applyRuntimeSettings(c); return next(); });
		app.route("/auth", authRouter);
		const response = await app.request(
			"http://localhost/auth/login",
			{ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "admin", password: "123456" }) },
			env,
		);
		expect(response.status).toBe(200);
	});

	it("billing 能力启用与逐能力计费开关写入运行环境", async () => {
		state.settings.billing = {
			version: 1,
			values: {
				chatEnabled: false,
				imageEnabled: false,
				videoEnabled: false,
				visionEnabled: false,
				workflowEnabled: false,
				chatBilling: false,
				imageBilling: false,
				videoBilling: false,
				visionBilling: false,
				workflowBilling: false,
			},
			refs: {},
		};
		const env = await resolveRuntimeSettingsEnv(baseEnv());
		expect(env.TAP_CHAT_ENABLED).toBe("0");
		expect(env.TAP_IMAGE_ENABLED).toBe("0");
		expect(env.TAP_VIDEO_ENABLED).toBe("0");
		expect(env.TAP_VISION_ENABLED).toBe("0");
		expect(env.TAP_WORKFLOW_ENABLED).toBe("0");
		expect(env.TAP_CHAT_BILLING_ENABLED).toBe("false");
		expect(env.TAP_IMAGE_BILLING_ENABLED).toBe("false");
		expect(env.TAP_VIDEO_BILLING_ENABLED).toBe("false");
		expect(env.TAP_VISION_BILLING_ENABLED).toBe("false");
		expect(env.TAP_WORKFLOW_BILLING_ENABLED).toBe("false");
	});

	it("发布后的 storage 通用 s3 配置完整注入运行时环境并清掉其他 provider 残留", async () => {
		state.secret.mockImplementation(async (...args: unknown[]) => `secret:${String(args[4] ?? "")}`);
		state.settings.storage = {
			version: 2,
			values: {
				provider: "s3",
				localPublicBaseUrl: "",
				s3: {
					endpoint: "http://127.0.0.1:9000",
					region: "",
					bucket: "somnia-assets",
					publicBaseUrl: "",
					forcePathStyle: true,
				},
			},
			refs: { "s3.accessKeyId": "ref-ak", "s3.secretAccessKey": "ref-sk" },
		};
		const resolved = await resolveRuntimeSettingsEnv(baseEnv({
			TOS_ACCESS_KEY_ID: "stale-tos-ak",
			TOS_SECRET_ACCESS_KEY: "stale-tos-sk",
			TOS_ENDPOINT_URL: "https://stale.example.com",
			TOS_REGION: "stale",
			TOS_BUCKET: "stale",
			TOS_PUBLIC_BASE_URL: "https://stale.example.com",
			LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local",
		}));

		expect(resolved.OBJECT_STORAGE_PROVIDER).toBe("s3");
		expect(resolved.S3_ACCESS_KEY_ID).toBe("secret:s3.accessKeyId");
		expect(resolved.S3_SECRET_ACCESS_KEY).toBe("secret:s3.secretAccessKey");
		expect(resolved.S3_ENDPOINT_URL).toBe("http://127.0.0.1:9000");
		expect(resolved.S3_BUCKET).toBe("somnia-assets");
		expect(resolved.OBJECT_STORAGE_FORCE_PATH_STYLE).toBe("true");
		expect(resolved.TOS_ACCESS_KEY_ID).toBe("");
		expect(resolved.TOS_ENDPOINT_URL).toBe("");
		expect(resolved.LOCAL_ASSET_PUBLIC_BASE_URL).toBe("");
		const config = resolveObjectStorageConfig(resolved);
		expect(config).toMatchObject({
			provider: "s3",
			accessKeyId: "secret:s3.accessKeyId",
			endpoint: "http://127.0.0.1:9000",
			region: "us-east-1",
			bucket: "somnia-assets",
			publicBase: "http://127.0.0.1:9000/somnia-assets",
			forcePathStyle: true,
		});
	});

	it("发布后的 storage local 配置屏蔽残留 TOS/R2 变量，不再抛 OBJECT_STORAGE_PROVIDER is required", async () => {
		state.settings.storage = {
			version: 3,
			values: { provider: "local", localPublicBaseUrl: "http://127.0.0.1:8788/assets/local" },
			refs: {},
		};
		const resolved = await resolveRuntimeSettingsEnv(baseEnv({
			OBJECT_STORAGE_PROVIDER: "tos",
			TOS_ACCESS_KEY_ID: "stale-tos-ak",
			TOS_SECRET_ACCESS_KEY: "stale-tos-sk",
			TOS_ENDPOINT_URL: "https://stale.example.com",
			TOS_REGION: "stale",
			TOS_BUCKET: "stale",
			TOS_PUBLIC_BASE_URL: "https://stale.example.com",
			R2_ACCESS_KEY_ID: "stale-r2-ak",
		}));

		expect(resolved.OBJECT_STORAGE_PROVIDER).toBe("local");
		expect(resolved.TOS_ACCESS_KEY_ID).toBe("");
		expect(resolved.TOS_ENDPOINT_URL).toBe("");
		expect(resolved.R2_ACCESS_KEY_ID).toBe("");
		expect(resolved.LOCAL_ASSET_PUBLIC_BASE_URL).toBe("http://127.0.0.1:8788/assets/local");
		expect(() => resolveObjectStorageConfig(resolved)).not.toThrow();
		expect(resolveObjectStorageConfig(resolved)).toBeNull();
	});

	it("发布后的 storage tos 配置同步区域、前缀与路径风格", async () => {
		state.settings.storage = {
			version: 1,
			values: {
				provider: "tos",
				tos: {
					endpoint: "https://s3-compatible.internal.example.com",
					region: "cn-guangzhou",
					bucket: "tanvas-ai",
					publicBaseUrl: "https://file.internal.example.com",
					forcePathStyle: false,
				},
			},
			refs: { "tos.accessKeyId": "ref-ak", "tos.secretAccessKey": "ref-sk" },
		};
		const resolved = await resolveRuntimeSettingsEnv(baseEnv());
		expect(resolved.OBJECT_STORAGE_PROVIDER).toBe("tos");
		expect(resolved.TOS_REGION).toBe("cn-guangzhou");
		expect(resolved.TOS_PUBLIC_BASE_URL).toBe("https://file.internal.example.com");
		expect(resolved.OBJECT_STORAGE_FORCE_PATH_STYLE).toBe("false");
		expect(resolveObjectStorageConfig(resolved)).toMatchObject({
			provider: "tos",
			endpoint: "https://s3-compatible.internal.example.com",
			forcePathStyle: false,
		});
	});

	it("worker 设置刷新在 TTL 内复用快照，过期后原地更新", async () => {
		const env = baseEnv();
		const refresh = createWorkerSettingsRefresher(env, { ttlMs: 30 });
		await refresh();
		state.settings.auth = { version: 4, values: { emailCodeCooldownSeconds: 20 }, refs: {} };
		await refresh();
		expect(state.effectiveMany).toHaveBeenCalledTimes(1);
		expect(env.AUTH_EMAIL_CODE_COOLDOWN_SECONDS).toBe("99");
		await new Promise(resolve => setTimeout(resolve, 40));
		await refresh();
		expect(state.effectiveMany).toHaveBeenCalledTimes(2);
		expect(env.AUTH_EMAIL_CODE_COOLDOWN_SECONDS).toBe("20");	});
});

describe("存储通道真实探测", () => {
	it("本地模式真实写入并读回探测文件后清理", async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), "somnia-storage-probe-"));
		try {
			const values = schemas.storage.parse({ provider: "local", localPublicBaseUrl: "http://127.0.0.1:8788/assets/local" });
			const result = await probeStorageChannel({
				env: baseEnv(),
				values,
				refs: {},
				readSecret: async () => "",
				localRootDirectory: root,
			});
			expect(result.outcome).toBe("CONNECTED");
			expect(result.stage).toBe("local_directory");
			expect(await readdir(root)).toEqual([]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it("本地目录不可写时返回 UNREACHABLE", async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), "somnia-storage-probe-bad-"));
		try {
			const blockingFile = path.join(root, "not-a-directory");
			await writeFile(blockingFile, "x");
			const values = schemas.storage.parse({ provider: "local" });
			const result = await probeStorageChannel({
				env: baseEnv(),
				values,
				refs: {},
				readSecret: async () => "",
				localRootDirectory: path.join(blockingFile, "child"),
			});
			expect(result.outcome).toBe("UNREACHABLE");
			expect(result.stage).toBe("local_directory");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it("通用 s3 对真实 HTTP 端点发 HeadBucket 并按状态分区结果", async () => {
		const requests: Array<{ method?: string; url?: string }> = [];
		const server = http.createServer((req, res) => {
			requests.push({ method: req.method, url: req.url });
			if (req.url?.startsWith("/missing-bucket")) {
				res.statusCode = 404;
				res.setHeader("content-type", "application/xml");
				res.end("<Error><Code>NoSuchBucket</Code><Message>missing</Message></Error>");
				return;
			}
			res.statusCode = 200;
			res.end();
		});
		await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
		const address = server.address();
		const port = typeof address === "object" && address ? address.port : 0;
		try {
			const okValues = schemas.storage.parse({
				provider: "s3",
				s3: { endpoint: `http://127.0.0.1:${port}`, bucket: "ok-bucket", publicBaseUrl: "", forcePathStyle: true },
			});
			const okResult = await probeStorageChannel({
				env: baseEnv(),
				values: okValues,
				refs: { "s3.accessKeyId": "ak-ref", "s3.secretAccessKey": "sk-ref" },
				readSecret: async field => (field.endsWith("accessKeyId") ? "probe-ak" : "probe-sk"),
			});
			expect(okResult.outcome).toBe("CONNECTED");
			expect(okResult.stage).toBe("head_bucket");
			expect(requests.some(r => r.method === "HEAD" && r.url?.startsWith("/ok-bucket"))).toBe(true);

			const missingValues = schemas.storage.parse({
				provider: "s3",
				s3: { endpoint: `http://127.0.0.1:${port}`, bucket: "missing-bucket", publicBaseUrl: "", forcePathStyle: true },
			});
			const missingResult = await probeStorageChannel({
				env: baseEnv(),
				values: missingValues,
				refs: { "s3.accessKeyId": "ak-ref", "s3.secretAccessKey": "sk-ref" },
				readSecret: async () => "probe-secret",
			});
			expect(missingResult.outcome).toBe("UNREACHABLE");
			expect(missingResult.stage).toBe("bucket_not_found");
			expect(missingResult.httpStatus).toBe(404);
		} finally {
			await new Promise<void>(resolve => server.close(() => resolve()));
		}
	});

	it("凭据缺失时不发起网络探测并返回 CONFIG_INVALID", async () => {
		const values = schemas.storage.parse({
			provider: "s3",
			s3: { endpoint: "http://127.0.0.1:1", bucket: "assets", publicBaseUrl: "", forcePathStyle: true },
		});
		const result = await probeStorageChannel({
			env: baseEnv(),
			values,
			refs: {},
			readSecret: async () => "",
		});
		expect(result.outcome).toBe("CONFIG_INVALID");
		expect(result.stage).toBe("credentials");
	});
});
