import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

import { prepareImageReferenceTransport } from "./image-reference-hosting";

const PNG_BYTES = new Uint8Array(
	Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mP4z8CAFTEMLQkAKP8/wc53yE8AAAAASUVORK5CYII=",
		"base64",
	),
);
const PNG_BASE64 = Buffer.from(PNG_BYTES).toString("base64");

const localContext = {
	env: {
		LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local",
	},
} as unknown as AppContext;

describe("prepareImageReferenceTransport without object storage", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-ref-local-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
	});

	afterEach(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("inlines a local /assets/local image as a data URI without network fetch", async () => {
		const key = "gen/images/local.png";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, PNG_BYTES);
		const fetchMock = vi.fn();

		const result = await prepareImageReferenceTransport({
			c: localContext,
			userId: "user-1",
			urls: [`http://127.0.0.1:8788/assets/local/${key}`],
			dependencies: { fetch: fetchMock as unknown as typeof fetch },
		});

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result).toEqual([
			{
				sourceUrl: `http://127.0.0.1:8788/assets/local/${key}`,
				transportUrl: `data:image/png;base64,${PNG_BASE64}`,
				hosted: false,
			},
		]);
	});

	it("fetches a same-origin /assets/muse reference and inlines it", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		const fetchMock = vi.fn(async () =>
			new Response(PNG_BYTES, { status: 200, headers: { "content-type": "image/png" } }),
		);
		try {
			const result = await prepareImageReferenceTransport({
				c: localContext,
				userId: "user-1",
				urls: ["/assets/muse/shot-01.png"],
				dependencies: { fetch: fetchMock as unknown as typeof fetch },
			});

			expect(fetchMock).toHaveBeenCalledWith(
				"http://127.0.0.1:8788/assets/muse/shot-01.png",
				expect.objectContaining({ redirect: "follow" }),
			);
			expect(result).toEqual([
				{
					sourceUrl: "/assets/muse/shot-01.png",
					transportUrl: `data:image/png;base64,${PNG_BASE64}`,
					hosted: false,
				},
			]);
			const logged = JSON.parse(String(info.mock.calls[0]?.[1]));
			expect(logged.host).toBe("local_storage");
			expect(logged.transportUrl).toBe("data:image/png;base64,<inline>");
		} finally {
			info.mockRestore();
		}
	});

	it("downloads an external image, persists it under assets/public and inline-transfers it", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		try {
			const result = await prepareImageReferenceTransport({
				c: localContext,
				userId: "user-1",
				urls: ["https://legacy.test/frame.png"],
				dependencies: {
					fetch: vi.fn(async () =>
						new Response(PNG_BYTES, {
							status: 200,
							headers: { "content-type": "image/png" },
						}),
					) as unknown as typeof fetch,
					randomId: () => "saved-id",
				},
			});

			expect(result).toEqual([
				{
					sourceUrl: "https://legacy.test/frame.png",
					transportUrl: `data:image/png;base64,${PNG_BASE64}`,
					hosted: true,
				},
			]);
			const persistedKey = `gen/reference-transport/user-1/${new Date().toISOString().slice(0, 10).replace(/-/g, "")}/saved-id.png`;
			const stored = await fs.readFile(
				path.join(repoRoot, "assets", "public", ...persistedKey.split("/")),
			);
			expect(new Uint8Array(stored)).toEqual(PNG_BYTES);
		} finally {
			info.mockRestore();
		}
	});

	it("rejects a local non-image reference before submitting upstream", async () => {
		const key = "gen/images/not-image.txt";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, "text");
		await expect(
			prepareImageReferenceTransport({
				c: localContext,
				userId: "user-1",
				urls: [`http://127.0.0.1:8788/assets/local/${key}`],
			}),
		).rejects.toMatchObject({ code: "image_reference_transport_content_type_invalid" });
	});
});
