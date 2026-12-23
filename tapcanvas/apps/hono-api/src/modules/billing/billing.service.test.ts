import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext, WorkerEnv } from "../../types";

const { getModelCreditCost, getMusePricingSnapshot } = vi.hoisted(() => ({
	getModelCreditCost: vi.fn(),
	getMusePricingSnapshot: vi.fn(),
}));

vi.mock("./billing.repo", async (importOriginal) => ({
	...(await importOriginal<typeof import("./billing.repo")>()),
	getModelCreditCost,
}));
vi.mock("./muse-pricing", () => ({ getMusePricingSnapshot }));

import { resolveTeamCreditsCostForTask } from "./billing.service";

const env = { DB: {}, JWT_SECRET: "test-secret" } as unknown as WorkerEnv;
const context = { env } as unknown as AppContext;

function pricingSnapshot(input?: {
	credits?: Array<[string, number]>;
	specCredits?: Array<[string, number]>;
}) {
	return {
		creditsByModelKey: new Map(input?.credits ?? []),
		specCreditsByModelSpecKey: new Map(input?.specCredits ?? []),
		disabledModelKeys: new Set<string>(),
	};
}

function configuredRow(modelKey: string, specKey: string, cost: number, enabled: 0 | 1 = 1) {
	return {
		model_key: modelKey,
		spec_key: specKey,
		cost,
		enabled,
		created_at: "2026-07-22T00:00:00.000Z",
		updated_at: "2026-07-22T00:00:00.000Z",
	};
}

describe("billing.service task pricing", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getModelCreditCost.mockResolvedValue(null);
		getMusePricingSnapshot.mockResolvedValue(pricingSnapshot());
	});

	it("prefers an enabled exact system-managed spec price", async () => {
		getModelCreditCost.mockResolvedValue(configuredRow("muse-video", "video:720p:10s", 171));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_video",
			modelKey: "muse-video",
			specKey: "video:720p:10s",
		})).resolves.toBe(171);
		expect(getMusePricingSnapshot).not.toHaveBeenCalled();
	});

	it("fails explicitly when the exact system-managed spec price is disabled", async () => {
		getModelCreditCost.mockResolvedValue(configuredRow("muse-video", "video:720p:10s", 171, 0));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_video",
			modelKey: "muse-video",
			specKey: "video:720p:10s",
		})).rejects.toMatchObject({ status: 503, code: "model_spec_pricing_disabled" });
		expect(getMusePricingSnapshot).not.toHaveBeenCalled();
	});

	it("falls back to the spec price published by the pricing snapshot", async () => {
		getMusePricingSnapshot.mockResolvedValue(pricingSnapshot({
			credits: [["muse-video", 5]],
			specCredits: [["muse-video:video:720p:30s", 40]],
		}));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_video",
			modelKey: "muse-video",
			specKey: "video:720p:30s",
		})).resolves.toBe(40);
	});

	it("charges a spec without its own row at the model base price", async () => {
		getModelCreditCost.mockResolvedValue(configuredRow("muse-image", "", 30));
		getMusePricingSnapshot.mockResolvedValue(pricingSnapshot({ specCredits: [["muse-image:image:1k", 45]] }));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_image",
			modelKey: "muse-image",
			specKey: "image:1k:high",
		})).resolves.toBe(30);
	});

	it("charges reference-video input and output durations at the same per-second rate", async () => {
		getMusePricingSnapshot.mockResolvedValue(pricingSnapshot({
			specCredits: [["muse-video:video:720p:10s", 1710]],
		}));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "image_to_video",
			modelKey: "muse-video",
			specKey: "video:720p:10s",
			outputDurationSeconds: 10,
			referenceVideoDurationSeconds: 6,
		})).resolves.toBe(2736);
	});

	it("rejects reference-video pricing without a valid input duration", async () => {
		getMusePricingSnapshot.mockResolvedValue(pricingSnapshot({
			specCredits: [["muse-video:video:720p:10s", 1710]],
		}));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "image_to_video",
			modelKey: "muse-video",
			specKey: "video:720p:10s",
			outputDurationSeconds: 10,
			referenceVideoDurationSeconds: 0,
		})).rejects.toMatchObject({ code: "reference_video_duration_required_for_pricing" });
	});

	it("uses the base price a pool model receives when it has no configured row", async () => {
		getMusePricingSnapshot.mockResolvedValue(pricingSnapshot({ credits: [["muse-spark", 1]] }));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "chat",
			modelKey: "muse-spark",
		})).resolves.toBe(1);
		expect(getModelCreditCost).toHaveBeenCalledWith(env.DB, "muse-spark", undefined);
		expect(getMusePricingSnapshot).toHaveBeenCalledTimes(1);
		expect(getMusePricingSnapshot).toHaveBeenCalledWith(env);
	});

	it("reports a missing spec price when neither configured nor snapshot pricing exists", async () => {
		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_video",
			modelKey: "muse-video",
			specKey: "video:1080p:5s",
		})).rejects.toMatchObject({ status: 503, code: "model_spec_pricing_unavailable" });
	});

	it("reports a missing model price instead of using a task-kind default", async () => {
		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_image",
			modelKey: "unpriced-model",
		})).rejects.toMatchObject({
			status: 503,
			code: "model_pricing_unavailable",
			details: { modelKey: "unpriced-model" },
		});
		expect(getMusePricingSnapshot).toHaveBeenCalledTimes(1);
	});

	it("fails explicitly when the model's configured base price is disabled", async () => {
		getModelCreditCost.mockResolvedValue(configuredRow("muse-image", "", 30, 0));

		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_image",
			modelKey: "muse-image",
		})).rejects.toMatchObject({ status: 503, code: "model_pricing_disabled" });
		expect(getMusePricingSnapshot).not.toHaveBeenCalled();
	});

	it("requires a model key for every priced task", async () => {
		await expect(resolveTeamCreditsCostForTask(context, {
			taskKind: "text_to_image",
			modelKey: null,
		})).rejects.toMatchObject({ status: 400, code: "model_key_required_for_pricing" });
		expect(getMusePricingSnapshot).not.toHaveBeenCalled();
	});
});
