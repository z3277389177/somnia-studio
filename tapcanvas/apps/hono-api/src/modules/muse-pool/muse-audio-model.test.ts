import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";
import type { MuseModelDto } from "./muse-models.service";

const { listMuseModels } = vi.hoisted(() => ({
	listMuseModels: vi.fn(),
}));

vi.mock("./muse-models.service", () => ({
	listMuseModels,
	isSelectableMuseModel: (model: MuseModelDto) =>
		model.enabled &&
		model.runtimeEndpoints.length > 0 &&
		Boolean(model.pricing?.enabled) &&
		Number(model.pricing?.cost) > 0,
}));

import { requireSelectableAudioModel } from "./muse-audio-model";

const context = { env: {} } as unknown as AppContext;

function audioModel(input: {
	modelName: string;
	requestModelKey?: string;
	audioType: "speech" | "music";
}): MuseModelDto {
	return {
		modelName: input.modelName,
		requestModelKey: input.requestModelKey ?? input.modelName,
		routingAliases: [],
		displayLabel: input.modelName,
		description: null,
		tags: [`tapcanvas:kind=audio`, `tapcanvas:audio-type=${input.audioType}`],
		endpoints: ["openai"],
		runtimeEndpoints: ["openai"],
		kind: "audio",
		enabled: true,
		meta: null,
		pricing: { cost: 30, enabled: true, specCosts: [] },
	};
}

describe("requireSelectableAudioModel", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("rejects a missing model without selecting a local default", async () => {
		await expect(requireSelectableAudioModel(context, "", "speech"))
			.rejects.toMatchObject({ code: "audio_model_required", status: 400 });
		expect(listMuseModels).not.toHaveBeenCalled();
	});

	it("resolves the exact catalog alias to its request model key", async () => {
		listMuseModels.mockResolvedValueOnce([
			audioModel({
				modelName: "speech-display-alias",
				requestModelKey: "speech-upstream-key",
				audioType: "speech",
			}),
		]);

		await expect(requireSelectableAudioModel(context, "speech-display-alias", "speech"))
			.resolves.toMatchObject({ requestModelKey: "speech-upstream-key" });
	});

	it("rejects a music model for a speech task", async () => {
		listMuseModels.mockResolvedValueOnce([
			audioModel({ modelName: "music-2.5+", audioType: "music" }),
		]);

		await expect(requireSelectableAudioModel(context, "music-2.5+", "speech"))
			.rejects.toMatchObject({ code: "audio_model_type_mismatch", status: 400 });
	});

	it("refreshes once then rejects an unavailable model without substitution", async () => {
		listMuseModels.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

		await expect(requireSelectableAudioModel(context, "disabled-speech", "speech"))
			.rejects.toMatchObject({ code: "audio_model_unavailable", status: 400 });
		expect(listMuseModels).toHaveBeenNthCalledWith(2, context.env, {
			enabled: true,
			kind: "audio",
			fresh: true,
		});
	});
});
