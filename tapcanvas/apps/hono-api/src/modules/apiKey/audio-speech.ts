import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { PutObjectCommand } from "@aws-sdk/client-s3";
import { muse2apiFetch } from "../../muse2apiRequest"; // EXP-84 P0-3.4

import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import {
	createObjectStorageClientFromConfig,
	resolveObjectStorageConfig,
	type ObjectStorageConfig,
} from "../asset/rustfs.client";
import { requireSelectableAudioModel } from "../muse-pool/muse-audio-model";
import { isSelectableMuseModel, listMuseModels } from "../muse-pool/muse-models.service";
import { readMusePoolRelay } from "../muse-pool/muse-pool.service";

const execFileAsync = promisify(execFile);

const MAX_SPEECH_TEXT_LENGTH = 20000;


function readMusePoolRelayConfig(c: AppContext): { baseUrl: string; token: string } | null {
	return readMusePoolRelay(c.env);
}


async function probeDurationSec(file: string): Promise<number | null> {
	try {
		const { stdout } = await execFileAsync("ffprobe", [
			"-v",
			"error",
			"-show_entries",
			"format=duration",
			"-of",
			"csv=p=0",
			file,
		]);
		const duration = Number(stdout.trim());
		return Number.isFinite(duration) && duration > 0
			? Math.round(duration * 100) / 100
			: null;
	} catch {
		return null;
	}
}

function requirePublicMediaTarget(c: AppContext): ObjectStorageConfig {
	const config = resolveObjectStorageConfig(c.env);
	if (!config) {
		throw new Error("Object storage (OBJECT_STORAGE_PROVIDER) must be configured");
	}
	return config;
}

/** 合成的 mp3 写入对象存储，返回上游模型可直接拉取的公开 URL。 */
export async function storeGeneratedAudio(
	storageConfig: ObjectStorageConfig,
	userId: string,
	audioBuf: Buffer,
): Promise<{ url: string; key: string }> {
	const client = createObjectStorageClientFromConfig(storageConfig);
	const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
	const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, "");
	const key = `gen/audio/${safeUser}/${datePrefix}/${randomUUID()}.mp3`;
	await client.send(
		new PutObjectCommand({
			Bucket: storageConfig.bucket,
			Key: key,
			Body: audioBuf,
			ContentType: "audio/mpeg",
			CacheControl: "public, max-age=31536000, immutable",
		}),
	);
	const publicBase = storageConfig.publicBase.trim().replace(/\/+$/, "");
	return { url: publicBase ? `${publicBase}/${key}` : `/${key}`, key };
}

const DOUBAO_SEED_AUDIO_MAX_SECONDS = 120;
const DOUBAO_SEGMENT_MAX_CHARS = 500;
// 计费：1.2 元/分钟 = 2 积分/秒（1 积分 = 0.01 元；封顶 120s=240 积分/次），最终按实际合成时长结算。
const DOUBAO_CREDITS_PER_SECOND = 2;

export type DoubaoSpeechCapability = { ttsEnabled: boolean };

function readCatalogTags(model: { tags?: unknown }): string[] {
	return Array.isArray(model.tags)
		? model.tags.map((tag) => String(tag ?? "").trim().toLowerCase()).filter(Boolean)
		: [];
}

/**
 * 动态检查号池模型目录里是否存在可执行的豆包 speech 模型。
 * 与 /public/audio/speech 的模型准入（enabled + 已定价 + speech + doubao 引擎）同口径。
 */
export async function resolveDoubaoSpeechCapability(
	c: AppContext,
): Promise<DoubaoSpeechCapability> {
	try {
		const models = await listMuseModels(c.env, { enabled: true, kind: "audio" });
		const ttsEnabled = models.some((model) => {
			if (!isSelectableMuseModel(model)) return false;
			const tags = readCatalogTags(model);
			return tags.includes("tapcanvas:audio-type=speech")
				&& tags.includes("tapcanvas:audio-engine=doubao");
		});
		return { ttsEnabled };
	} catch {
		return { ttsEnabled: false };
	}
}

/** 模型是否为豆包语音（doubao-seed-audio 前缀）。 */
export function isDoubaoSpeechModel(model: string | null | undefined): boolean {
	return String(model || "")
		.trim()
		.toLowerCase()
		.startsWith("doubao-seed-audio");
}

/** 按实际合成秒数计费（向上取整秒，封顶 120s，最低 1 积分）。 */
export function computeDoubaoSpeechCredits(durationSec: number): number {
	const secs = Math.min(
		DOUBAO_SEED_AUDIO_MAX_SECONDS,
		Math.max(0, Number.isFinite(durationSec) ? durationSec : 0),
	);
	return Math.max(1, Math.ceil(secs * DOUBAO_CREDITS_PER_SECOND));
}

/** 预留上限（封顶秒数对应积分），实际按时长结算后释放差额。 */
export function doubaoSpeechReserveCeiling(): number {
	return DOUBAO_SEED_AUDIO_MAX_SECONDS * DOUBAO_CREDITS_PER_SECOND;
}

function clampNum(value: unknown, lo: number, hi: number): number | null {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n)) return null;
	return Math.min(hi, Math.max(lo, Math.round(n)));
}

export type SynthesizeDoubaoSpeechInput = {
	text: string;
	model?: string | null;
	/** 预设音色 speaker id（与克隆参考互斥，有参考时被 relay 清空）。 */
	voiceId?: string | null;
	/** 语速 -50~100（0=不变）。 */
	speechRate?: number | null;
	/** 音调 -12~12。 */
	pitchRate?: number | null;
	/** 响度 -50~100。 */
	loudnessRate?: number | null;
	sampleRate?: number | null;
	/** 输出格式：当前统一转存 mp3，保留入参兼容。 */
	responseFormat?: string | null;
	/** 音色克隆：参考音频（最多 3），与参考图互斥。 */
	referenceAudioUrls?: string[] | null;
	/** 音色克隆：参考图（图优先于音频）。 */
	referenceImageUrl?: string | null;
};

export type SynthesizeDoubaoSpeechResult = {
	url: string;
	key: string;
	bytes: number;
	durationSec: number | null;
	model: string;
	voiceId: string;
};

// 单段上限（JS 字符）；各引擎可按自己的单请求限制传入更小的上限。
const SPEECH_SEGMENT_MAX_CHARS = 2000;

/** 按句读边界把长文案切成 ≤maxLen 的段落，供分段合成。 */
export function splitSpeechTextIntoSegments(text: string, maxLen = SPEECH_SEGMENT_MAX_CHARS): string[] {
	const trimmed = (text || "").trim();
	if (!trimmed) return [];
	if (trimmed.length <= maxLen) return [trimmed];
	const sentences = trimmed.match(/[^。！？!?\n]+[。！？!?\n]*/g) || [trimmed];
	const segments: string[] = [];
	let current = "";
	for (const sentence of sentences) {
		if (current && current.length + sentence.length > maxLen) {
			segments.push(current);
			current = "";
		}
		// 单句超长时硬切
		if (sentence.length > maxLen) {
			if (current) {
				segments.push(current);
				current = "";
			}
			for (let i = 0; i < sentence.length; i += maxLen) {
				segments.push(sentence.slice(i, i + maxLen));
			}
			continue;
		}
		current += sentence;
	}
	if (current) segments.push(current);
	return segments.map((s) => s.trim()).filter(Boolean);
}

/**
 * 调 seed-audio relay（/v1/audio/speech，model=doubao-seed-audio-1-0），
 * 拿到音频字节后转存对象存储；返回公开 URL + 实际时长（用于按秒结算）。
 */
export async function synthesizeDoubaoSpeechToStorage(
	c: AppContext,
	userId: string,
	input: SynthesizeDoubaoSpeechInput,
): Promise<SynthesizeDoubaoSpeechResult> {
	const text = (input.text || "").trim();
	if (!text) throw new Error("text is required");
	if (text.length > MAX_SPEECH_TEXT_LENGTH) {
		throw new Error(`text too long (max ${MAX_SPEECH_TEXT_LENGTH} chars)`);
	}

	const capability = await resolveDoubaoSpeechCapability(c);
	if (!capability.ttsEnabled) {
		throw new AppError("当前环境未接入语音合成引擎", {
			status: 503,
			code: "tts_unavailable",
		});
	}

	const relay = readMusePoolRelayConfig(c);
	if (!relay) throw new Error("MUSE2API_BASE_URL / MUSE2API_API_KEY 未配置");

	const mediaTarget = requirePublicMediaTarget(c);

	const catalogModel = await requireSelectableAudioModel(c, input.model, "speech");
	if (!catalogModel.tags.some((tag) => tag.trim().toLowerCase() === "tapcanvas:audio-engine=doubao")) {
		throw new AppError("所选语音模型不支持豆包 TTS 执行端点", {
			status: 400,
			code: "audio_model_engine_mismatch",
			details: { model: catalogModel.modelName, expectedEngine: "doubao" },
		});
	}
	const model = catalogModel.requestModelKey;
	const voiceId = (input.voiceId || "").trim();
	const speechRate = clampNum(input.speechRate, -50, 100);
	const pitchRate = clampNum(input.pitchRate, -12, 12);
	const loudnessRate = clampNum(input.loudnessRate, -50, 100);
	const sampleRate =
		typeof input.sampleRate === "number" && Number.isFinite(input.sampleRate)
			? Math.max(0, Math.trunc(input.sampleRate))
			: null;

	// 音色克隆参考（图优先、与音频互斥），双端兜底。
	const refImage = (input.referenceImageUrl || "").trim();
	const refAudios = Array.isArray(input.referenceAudioUrls)
		? input.referenceAudioUrls
				.map((u) => (typeof u === "string" ? u.trim() : ""))
				.filter(Boolean)
				.slice(0, 3)
		: [];
	const metadata: Record<string, unknown> = {};
	if (sampleRate) metadata.sample_rate = sampleRate;
	if (loudnessRate !== null) metadata.loudness_rate = loudnessRate;
	if (pitchRate !== null) metadata.pitch_rate = pitchRate;
	if (refImage) {
		metadata.image_url = refImage;
	} else if (refAudios.length === 1) {
		metadata.audio_url = refAudios[0];
	} else if (refAudios.length > 1) {
		metadata.references = refAudios.map((audio_url) => ({ audio_url }));
	}

	const fetchSegment = async (segmentText: string): Promise<Buffer> => {
		const body: Record<string, unknown> = {
			model,
			input: segmentText,
			// 统一转存 mp3，便于波形/下载与 MiniMax 路径一致。
			response_format: "mp3",
			metadata,
		};
		if (voiceId) body.voice = voiceId;
		if (speechRate !== null) body.speed = speechRate;

		// EXP-84 P0-3.4：muse2api 出站统一收口（注入 X-Request-ID + http_debug 日志）
		const upstreamRes = await muse2apiFetch(c, `${relay.baseUrl}/v1/audio/speech`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${relay.token}`,
			},
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(120_000),
		});
		if (!upstreamRes.ok) {
			const detail = await upstreamRes.text().catch(() => "");
			throw new Error(
				`seed-audio relay failed (${upstreamRes.status}): ${detail.slice(0, 500) || upstreamRes.statusText}`,
			);
		}
		const buf = Buffer.from(await upstreamRes.arrayBuffer());
		if (buf.byteLength < 128) {
			throw new Error("seed-audio relay returned empty audio payload");
		}
		return buf;
	};

	const segments = splitSpeechTextIntoSegments(text, DOUBAO_SEGMENT_MAX_CHARS);
	const workDir = await mkdtemp(join(tmpdir(), "seedtts-"));
	let audioBuf: Buffer;
	let durationSec: number | null = null;
	try {
		if (segments.length <= 1) {
			audioBuf = await fetchSegment(segments[0] ?? text);
			const tempFile = join(workDir, "speech.mp3");
			await writeFile(tempFile, audioBuf);
			durationSec = await probeDurationSec(tempFile);
		} else {
			const parts: string[] = [];
			for (let i = 0; i < segments.length; i += 1) {
				const buf = await fetchSegment(segments[i]);
				const partFile = join(workDir, `part-${i}.mp3`);
				await writeFile(partFile, buf);
				parts.push(partFile);
			}
			const listFile = join(workDir, "list.txt");
			await writeFile(
				listFile,
				parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"),
				"utf-8",
			);
			const outFile = join(workDir, "speech.mp3");
			await execFileAsync("ffmpeg", [
				"-y",
				"-f",
				"concat",
				"-safe",
				"0",
				"-i",
				listFile,
				"-c:a",
				"libmp3lame",
				"-q:a",
				"2",
				outFile,
			]);
			audioBuf = Buffer.from(await readFile(outFile));
			durationSec = await probeDurationSec(outFile);
		}
	} finally {
		await rm(workDir, { recursive: true, force: true }).catch(() => {});
	}

	const { url, key } = await storeGeneratedAudio(mediaTarget, userId, audioBuf);

	return {
		url,
		key,
		bytes: audioBuf.byteLength,
		durationSec,
		model,
		voiceId,
	};
}

