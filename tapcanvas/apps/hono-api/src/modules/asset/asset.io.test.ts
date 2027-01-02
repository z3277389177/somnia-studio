import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
}));

vi.mock("./project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

import {
	resolveAssetIo,
	resolveInternalAssetUrl,
	resolveLocalAssetKey,
	resolveReadableAssetFilePath,
	resolveReadableAssetUrl,
} from "./asset.io";

const LOCAL_ENV = {
	LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local",
};

describe("asset.io dual-mode asset storage", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-asset-io-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
	});

	afterEach(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("selects local storage when object storage is not configured", () => {
		const io = resolveAssetIo({
			env: LOCAL_ENV,
			req: { url: "http://127.0.0.1:8788/tasks/run", header: () => undefined },
		} as never);
		expect(io?.kind).toBe("local");
		if (io?.kind === "local") {
			expect(io.config.rootDirectory).toBe(path.join(repoRoot, "assets", "public"));
			expect(io.publicBase).toBe("http://127.0.0.1:8788/assets/local");
		}
	});

	it("selects object storage when configured", () => {
		const io = resolveAssetIo({
			env: {
				OBJECT_STORAGE_PROVIDER: "tos",
				TOS_ACCESS_KEY_ID: "key",
				TOS_SECRET_ACCESS_KEY: "secret",
				TOS_ENDPOINT_URL: "https://tos-s3-cn-guangzhou.volces.com",
				TOS_REGION: "cn-guangzhou",
				TOS_BUCKET: "bucket",
				TOS_PUBLIC_BASE_URL: "https://cdn.example.test/",
			},
		} as never);
		expect(io).toMatchObject({
			kind: "object",
			publicBase: "https://cdn.example.test",
		});
	});

	it("maps configured local base and /assets/local prefixes to the local key", () => {
		const c = { env: LOCAL_ENV } as never;
		expect(
			resolveLocalAssetKey(c, "http://127.0.0.1:8788/assets/local/gen/images/a.png?x=1"),
		).toBe("gen/images/a.png");
		expect(
			resolveLocalAssetKey(c, "http://localhost:5175/assets/local/gen/images/b%20c.png"),
		).toBe("gen/images/b c.png");
		expect(resolveLocalAssetKey(c, "/assets/local/gen/videos/v.mp4")).toBe(
			"gen/videos/v.mp4",
		);
		expect(resolveLocalAssetKey(c, "https://cdn.example.test/gen/images/a.png")).toBeNull();
	});

	it("resolves readable local URLs to real file paths instead of web-port loopback", async () => {
		const c = { env: LOCAL_ENV } as never;
		const key = "gen/images/readable.png";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, new Uint8Array([1, 2, 3]));

		expect(
			resolveReadableAssetUrl(c, "http://127.0.0.1:5175/assets/local/gen/images/readable.png"),
		).toBe(filePath);
		expect(
			resolveReadableAssetFilePath(c, "http://127.0.0.1:5175/assets/local/gen/images/readable.png"),
		).toBe(filePath);
		expect(resolveReadableAssetUrl(c, "https://provider.example/video.mp4")).toBe(
			"https://provider.example/video.mp4",
		);
	});

	it("turns relative same-origin asset paths into internal absolute URLs", () => {
		expect(
			resolveInternalAssetUrl(
				{
					env: { TAPCANVAS_API_INTERNAL_BASE: "http://127.0.0.1:8788" },
				} as never,
				"/assets/muse/clip.mp4",
			),
		).toBe("http://127.0.0.1:8788/assets/muse/clip.mp4");
		expect(
			resolveInternalAssetUrl(
				{
					env: LOCAL_ENV,
					req: { url: "http://127.0.0.1:8788/tasks/run", header: () => undefined },
				} as never,
				"/assets/muse/clip.mp4",
			),
		).toBe("http://127.0.0.1:8788/assets/muse/clip.mp4");
	});
});
