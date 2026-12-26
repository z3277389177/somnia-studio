import { describe, expect, it, vi } from "vitest";
import { IMAGE_UNDERSTANDING_MODEL_KEY } from "../task/media-understanding-model";

const {
	ensureModelCatalogSchema,
	isAgentsBridgeEnabled,
	listCatalogModelsByModelAlias,
	listCatalogModelsByModelKey,
	prisma,
	registerPublicFlowRoutes,
	runAgentsBridgeChatTask,
} = vi.hoisted(() => ({
	ensureModelCatalogSchema: vi.fn(async () => undefined),
	isAgentsBridgeEnabled: vi.fn(() => false),
	listCatalogModelsByModelAlias: vi.fn(async () => []),
	listCatalogModelsByModelKey: vi.fn(async () => []),
	prisma: {
		model_catalog_vendors: {
			findMany: vi.fn(async () => []),
		},
		model_catalog_vendor_api_keys: {
			findMany: vi.fn(async () => []),
		},
		proxy_providers: {
			findMany: vi.fn(async () => []),
		},
		model_tokens: {
			findMany: vi.fn(async () => []),
		},
	},
	registerPublicFlowRoutes: vi.fn(),
	runAgentsBridgeChatTask: vi.fn(),
}));

vi.mock("../../platform/node/prisma", () => ({ getPrismaClient: () => prisma }));
vi.mock("../flow/flow.public.routes", () => ({ registerPublicFlowRoutes }));
vi.mock("../task/task.agents-bridge", () => ({
	isAgentsBridgeEnabled,
	runAgentsBridgeChatTask,
}));
vi.mock("../model-catalog/model-catalog.repo", () => ({
	ensureModelCatalogSchema,
	listCatalogModelsByModelAlias,
	listCatalogModelsByModelKey,
}));

import { buildPublicVisionTaskRequest } from "./apiKey.routes";

describe("buildPublicVisionTaskRequest", () => {
	it("ignores a caller model override and always uses the fixed image-understanding model", () => {
		const request = buildPublicVisionTaskRequest(
			{
				imageUrl: "https://example.com/reference.png",
				modelKey: "gemini-3.1-flash-image-preview",
			},
			{
				imageUrl: "https://example.com/reference.png",
				imageData: null,
				prompt: "analyze this image",
			},
		);

		expect(request).toEqual({
			kind: "image_to_prompt",
			prompt: "analyze this image",
			extras: {
				imageUrl: "https://example.com/reference.png",
				modelKey: IMAGE_UNDERSTANDING_MODEL_KEY,
			},
		});
	});

	it("accepts an http URL and uses the deployment image-understanding model when no model fields are present", () => {
		const request = buildPublicVisionTaskRequest(
			{
				imageUrl: "https://example.com/reference.png",
			},
			{
				imageUrl: "https://example.com/reference.png",
				imageData: null,
				prompt: "analyze this image",
			},
		);

		expect(request.extras.modelKey).toBe(IMAGE_UNDERSTANDING_MODEL_KEY);
		expect(request.extras.modelAlias).toBeUndefined();
	});
});
