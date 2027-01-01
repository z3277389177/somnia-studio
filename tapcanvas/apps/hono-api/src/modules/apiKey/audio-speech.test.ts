import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";
import type { MuseModelDto } from "../muse-pool/muse-models.service";

const { listMuseModels } = vi.hoisted(() => ({
	listMuseModels: vi.fn(),
}));

vi.mock("../muse-pool/muse-models.service", () => ({
	listMuseModels,
	isSelectableMuseModel: (model: MuseModelDto) =>
		model.enabled && Boolean(model.pricing?.enabled) && Number(model.pricing?.cost) > 0,
}));

import {
	computeDoubaoSpeechCredits,
	doubaoSpeechReserveCeiling,
	resolveDoubaoSpeechCapability,
	synthesizeDoubaoSpeechToStorage,
} from "./audio-speech";

const context = { env: {} } as unknown as AppContext;

function audioModel(input: {
	tags: string[];
	enabled?: boolean;
	cost?: number;
	pricingEnabled?: boolean;
}): MuseModelDto {
	return {
		modelName: "doubao-seed-audio-1-0",
		requestModelKey: "doubao-seed-audio-1-0",
		routingAliases: [],
		displayLabel: "豆包语音",
		description: null,
		tags: input.tags,
		endpoints: ["openai"],
		runtimeEndpoints: ["openai"],
		kind: "audio",
		enabled: input.enabled ?? true,
		meta: null,
		pricing: {
			cost: input.cost ?? 1,
			enabled: input.pricingEnabled ?? true,
			specCosts: [],
		},
	};
}

describe("doubao speech capability", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("enables TTS only when an executable doubao speech model exists", async () => {
		listMuseModels.mockResolvedValueOnce([
			audioModel({ tags: ["tapcanvas:audio-type=speech", "tapcanvas:audio-engine=doubao"] }),
		]);
		await expect(resolveDoubaoSpeechCapability(context)).resolves.toEqual({ ttsEnabled: true });

		listMuseModels.mockResolvedValueOnce([
			audioModel({ tags: ["tapcanvas:audio-type=music", "tapcanvas:audio-engine=doubao"] }),
		]);
		await expect(resolveDoubaoSpeechCapability(context)).resolves.toEqual({ ttsEnabled: false });

		listMuseModels.mockResolvedValueOnce([
			audioModel({
				tags: ["tapcanvas:audio-type=speech", "tapcanvas:audio-engine=doubao"],
				enabled: false,
			}),
			audioModel({
				tags: ["tapcanvas:audio-type=speech", "tapcanvas:audio-engine=doubao"],
				cost: 0,
			}),
			audioModel({
				tags: ["tapcanvas:audio-type=speech", "tapcanvas:audio-engine=other"],
			}),
		]);
		await expect(resolveDoubaoSpeechCapability(context)).resolves.toEqual({ ttsEnabled: false });
	});

	it("falls back to disabled when the model catalog cannot be read", async () => {
		listMuseModels.mockRejectedValueOnce(new Error("pool down"));
		await expect(resolveDoubaoSpeechCapability(context)).resolves.toEqual({ ttsEnabled: false });
	});

	it("returns a clear 503 tts_unavailable when synthesis has no speech engine", async () => {
		listMuseModels.mockResolvedValueOnce([]);
		await expect(synthesizeDoubaoSpeechToStorage(context, "user-1", { text: "你好" }))
			.rejects.toMatchObject({
				status: 503,
				code: "tts_unavailable",
				message: "当前环境未接入语音合成引擎",
			});
	});

	it("bills 1.2 CNY per minute as 2 credits per second", () => {
		expect(computeDoubaoSpeechCredits(0)).toBe(1);
		expect(computeDoubaoSpeechCredits(1)).toBe(2);
		expect(computeDoubaoSpeechCredits(60)).toBe(120);
		expect(computeDoubaoSpeechCredits(120)).toBe(240);
		expect(computeDoubaoSpeechCredits(121)).toBe(240);
		expect(doubaoSpeechReserveCeiling()).toBe(240);
	});
});
