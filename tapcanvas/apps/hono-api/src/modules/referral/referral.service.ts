import { effective } from "../commercial/settings.service";
import { schemas } from "../commercial/settings-schema";
import { grantTeamCreditsInTransaction } from "../team/team-credit-batch.service";
import { execute, queryOne } from "../../db/db";
import type { Prisma } from "@prisma/client";
type Tx = Prisma.TransactionClient;
import type { AppContext } from "../../types";
import { muse2apiFetch } from "../../muse2apiRequest"; // EXP-84 P0-3.4
import { PutObjectCommand } from "@aws-sdk/client-s3";
import {
	createObjectStorageClientFromConfig,
	resolveObjectStorageConfig,
} from "../asset/rustfs.client";
import { resolvePublicAssetBaseUrl } from "../asset/asset.publicBase";
import * as repo from "./referral.repo";
import { topUpTeamCredits } from "../team/team.repo";
import {
	MUSE_IMAGE_MODEL_KEY,
	readMusePoolRelay,
} from "../muse-pool/muse-pool.service";

const INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // base32 minus 0/1/O/I

function generateInviteCode(): string {
	const buf = new Uint8Array(6);
	crypto.getRandomValues(buf);
	let out = "";
	for (let i = 0; i < 6; i++) {
		out += INVITE_CODE_ALPHABET[buf[i] % INVITE_CODE_ALPHABET.length];
	}
	return out;
}

export async function getOrCreateInviteCode(
	c: AppContext,
	userId: string,
): Promise<string> {
	const existing = await repo.getUserInviteCode(c.env.DB, userId);
	if (existing) return existing;
	const nowIso = new Date().toISOString();
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = generateInviteCode();
		const ok = await repo.setUserInviteCode(c.env.DB, userId, code, nowIso);
		if (ok) {
			const after = await repo.getUserInviteCode(c.env.DB, userId);
			if (after) return after;
		}
	}
	throw new Error("failed to allocate invite code");
}

type ReferralRewardConfig = {
	enabled: boolean; startAt: string; endAt: string; title: string; body: string; ctaText: string; posterUrl: string;
	antiSelfCheck: boolean; antiSelfWindowDays: number; inviteeExtraCredits: number; referrerRewardCredits: number;
	dailyLimit: number; totalLimit: number; budgetCredits: number; anomalyFreeze: boolean;
};

async function readReferralPolicy(c: AppContext): Promise<ReferralRewardConfig | null> {
	const rewards = await effective(c.env.DB, "rewards");
	if (rewards.version) {
		const v = schemas.rewards.parse(rewards.values);
		return {
			enabled: v.referralEnabled, startAt: v.referralStartAt, endAt: v.referralEndAt, title: v.referralTitle, body: v.referralBody,
			ctaText: v.referralCtaText, posterUrl: v.referralPosterUrl, antiSelfCheck: v.referralAntiSelfCheck,
			antiSelfWindowDays: v.referralAntiSelfWindowDays, inviteeExtraCredits: v.inviteeExtraCredits, referrerRewardCredits: v.referrerRewardCredits,
			dailyLimit: v.referralDailyLimitPerUser, totalLimit: v.referralTotalLimitPerUser, budgetCredits: v.referralBudgetCredits, anomalyFreeze: v.referralAnomalyFreeze,
		};
	}
	const config = await repo.getReferralConfig(c.env.DB);
	if (!config) return null;
	// 兼容未发布 rewards 的旧库；不再使用 1000 分默认值。
	return {
		enabled: Boolean(config.enabled), startAt: "", endAt: "", title: config.title, body: config.body, ctaText: config.cta_text,
		posterUrl: config.image_url || "", antiSelfCheck: Boolean(config.anti_self_check), antiSelfWindowDays: config.anti_self_window_days,
		inviteeExtraCredits: 0, referrerRewardCredits: 0, dailyLimit: 5, totalLimit: 20, budgetCredits: 0, anomalyFreeze: true,
	};
}

function campaignIdFor(policy: ReferralRewardConfig): string {
	return `referral:${policy.startAt || "legacy"}`;
}

async function ensureBudget(tx: Tx, campaignId: string, capCredits: number) {
	await execute(tx, `INSERT INTO reward_budgets(campaign_id,cap_credits,granted_credits) VALUES(?,?,0) ON CONFLICT(campaign_id) DO NOTHING`, [campaignId, capCredits]);
	return await queryOne<{ campaign_id: string; cap_credits: number; granted_credits: number }>(tx, `SELECT * FROM reward_budgets WHERE campaign_id=? FOR UPDATE`, [campaignId]);
}

async function recordDenied(db: Tx, eventKey: string, referrerId: string, inviteeId: string, kind: string, reason: string, nowIso: string) {
	await execute(db, `INSERT INTO referral_grant_log(id,source_topup_ledger_id,referrer_user_id,invitee_user_id,kind,granted_credits,ledger_entry_id,created_at) VALUES(?,?,?,?,?,0,?,?) ON CONFLICT(source_topup_ledger_id,referrer_user_id,kind) DO NOTHING`, [crypto.randomUUID(), `${eventKey}:denied`, referrerId, inviteeId, `${kind}_denied:${reason}`, "", nowIso]).catch(() => undefined);
}

/** 纯预算判定：并发路径在事务内用 SELECT ... FOR UPDATE 串行化后再调用。 */
export function budgetAllows(capCredits: number, grantedCredits: number, credits: number): boolean {
	return credits > 0 && Number(grantedCredits) + Number(credits) <= Number(capCredits);
}

/** 奖励预算 + 事件去重 + 发放在同一事务；超限记录拒发原因且不回滚注册。 */
export async function grantBudgetedReferralReward(
	tx: Tx,
	input: { campaignId: string; beneficiaryId: string; inviteeId: string; kind: "invitee_extra" | "referrer_reward"; credits: number; eventKey: string; budgetCapCredits: number; inviteeIdForLog?: string },
): Promise<{ granted: boolean; reason?: string; credits: number }> {
	if (input.credits <= 0) return { granted: false, credits: 0 };
	const now = new Date(); const nowIso = now.toISOString();
	const budget = await ensureBudget(tx, input.campaignId, input.budgetCapCredits);
	if (!budget) return { granted: false, reason: "budget_missing", credits: 0 };
	const existing = await queryOne<{ event_key: string }>(tx, `SELECT event_key FROM reward_events WHERE event_key=?`, [input.eventKey]);
	if (existing) return { granted: false, reason: "duplicate", credits: 0 };
	if (!budgetAllows(Number(budget.cap_credits), Number(budget.granted_credits), input.credits)) {
		await recordDenied(tx, input.eventKey, input.beneficiaryId, input.inviteeId, input.kind, "budget_exceeded", nowIso);
		return { granted: false, reason: "budget_exceeded", credits: 0 };
	}
	await tx.$executeRawUnsafe(`UPDATE reward_budgets SET granted_credits=granted_credits+$1 WHERE campaign_id=$2`, input.credits, input.campaignId);
	await execute(tx, `INSERT INTO reward_events(event_key,campaign_id,beneficiary_id,invitee_id,kind,credits,granted_at) VALUES(?,?,?,?,?,?,?::timestamptz)`, [input.eventKey, input.campaignId, input.beneficiaryId, input.inviteeId, input.kind, input.credits, nowIso]);
	const teamId = `personal_${input.beneficiaryId}`;
	const credit = await grantTeamCreditsInTransaction(tx, {
		teamId, entryType: "topup", amount: input.credits, taskId: input.eventKey, taskKind: `referral_${input.kind}`,
		actorUserId: input.beneficiaryId, note: JSON.stringify({ kind: "referral", campaignId: input.campaignId, inviteeId: input.inviteeId }),
		nowIso, sourceType: `referral_${input.kind}`, sourceKey: input.eventKey,
	});
	if (!credit.ledgerEntryId) throw new Error(`referral credit ledger missing: ${input.eventKey}`);
	await execute(tx, `INSERT INTO referral_grant_log(id,source_topup_ledger_id,referrer_user_id,invitee_user_id,kind,granted_credits,ledger_entry_id,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(source_topup_ledger_id,referrer_user_id,kind) DO NOTHING`, [crypto.randomUUID(), input.eventKey, input.beneficiaryId, input.inviteeId, input.kind, input.credits, credit.ledgerEntryId, nowIso]);
	return { granted: true, credits: input.credits };
}

export async function bindReferrerOnRegister(
	c: AppContext,
	userId: string,
	refCode: string | null,
	_clientIp: string | null,
	_fingerprint: string | null,
): Promise<void> {
	const policy = await readReferralPolicy(c);
	if (!policy || !policy.enabled) return;
	const now = new Date();
	if (policy.startAt && Date.parse(policy.startAt) > now.getTime()) return;
	if (policy.endAt && now.getTime() >= Date.parse(policy.endAt)) return;
	if (policy.budgetCredits <= 0 && (policy.inviteeExtraCredits > 0 || policy.referrerRewardCredits > 0)) return;
	if (!refCode || typeof refCode !== "string") return;
	const trimmed = refCode.trim().toUpperCase();
	if (!/^[A-HJ-NP-Z2-9]{6}$/.test(trimmed)) return;

	try {
		const referrer = await repo.findUserByInviteCode(c.env.DB, trimmed);
		if (!referrer) return;
		if (referrer.id === userId) return;
		const me = await queryOne<{ id: string; phone: string | null; referrer_user_id: string | null }>(c.env.DB, `SELECT id,phone,referrer_user_id FROM users WHERE id=?`, [userId]);
		if (!me || me.referrer_user_id) return;
		if (policy.antiSelfCheck && referrer.phone && me.phone && referrer.phone === me.phone) return;
		const campaignId = campaignIdFor(policy);
		const nowIso = now.toISOString();
		await c.env.DB.$transaction(async tx => {
			await execute(tx, `UPDATE users SET referrer_user_id=?,referrer_bound_at=?,updated_at=? WHERE id=? AND referrer_user_id IS NULL`, [referrer.id, nowIso, nowIso, userId]);
			if (policy.inviteeExtraCredits > 0) {
				await grantBudgetedReferralReward(tx, { campaignId, beneficiaryId: userId, inviteeId: userId, kind: "invitee_extra", credits: policy.inviteeExtraCredits, eventKey: `${campaignId}:invitee:${userId}`, budgetCapCredits: policy.budgetCredits });
			}
			if (policy.referrerRewardCredits > 0) {
				const today = await queryOne<{ n: number }>(tx, `SELECT count(*)::int AS n FROM reward_events WHERE beneficiary_id=? AND kind='referrer_reward' AND (granted_at AT TIME ZONE 'Asia/Shanghai')::date = (now() AT TIME ZONE 'Asia/Shanghai')::date`, [referrer.id]);
				const total = await queryOne<{ n: number }>(tx, `SELECT count(*)::int AS n FROM reward_events WHERE beneficiary_id=? AND kind='referrer_reward'`, [referrer.id]);
				if ((today?.n || 0) >= policy.dailyLimit || (total?.n || 0) >= policy.totalLimit) {
					await recordDenied(tx, `${campaignId}:referrer:${userId}`, referrer.id, userId, "referrer_reward", "user_limit", nowIso);
				} else {
					await grantBudgetedReferralReward(tx, { campaignId, beneficiaryId: referrer.id, inviteeId: userId, kind: "referrer_reward", credits: policy.referrerRewardCredits, eventKey: `${campaignId}:referrer:${userId}`, budgetCapCredits: policy.budgetCredits });
				}
			}
		});
	} catch (err) {
		console.error("[referral] bindReferrerOnRegister failed", err);
	}
}

export type CampaignPublic = {
	enabled: boolean;
	title: string;
	body: string;
	ctaText: string;
	imageUrl: string | null;
	inviteeWelcomeCredits: number;
	referrerRewardCredits?: number;
	startsAt?: string | null;
	endsAt?: string | null;
	budgetRemainingCredits?: number | null;
};

export async function getCampaignForPublic(
	c: AppContext,
): Promise<CampaignPublic> {
	const policy = await readReferralPolicy(c);
	if (!policy) {
		return { enabled: false, title: "", body: "", ctaText: "", imageUrl: null, inviteeWelcomeCredits: 0 };
	}
	if (policy.enabled && !policy.posterUrl) scheduleEnsureCampaignImage(c);
	const now = new Date();
	const inWindow = (!policy.startAt || Date.parse(policy.startAt) <= now.getTime()) && (!policy.endAt || now.getTime() < Date.parse(policy.endAt));
	const budget = await queryOne<{ cap_credits: number; granted_credits: number }>(c.env.DB, `SELECT cap_credits,granted_credits FROM reward_budgets WHERE campaign_id=?`, [campaignIdFor(policy)]).catch(() => null);
	return {
		enabled: policy.enabled && inWindow && (!policy.startAt || Boolean(policy.endAt)),
		title: policy.title, body: policy.body, ctaText: policy.ctaText, imageUrl: policy.posterUrl || null,
		inviteeWelcomeCredits: policy.inviteeExtraCredits, referrerRewardCredits: policy.referrerRewardCredits,
		startsAt: policy.startAt || null, endsAt: policy.endAt || null,
		budgetRemainingCredits: budget ? Math.max(0, Number(budget.cap_credits) - Number(budget.granted_credits)) : null,
	};
}

export async function getReferralStats(
	c: AppContext,
	userId: string,
): Promise<{ inviteeCount: number; totalGrantedCredits: number }> {
	const [inviteeCount, totalGrantedCredits] = await Promise.all([
		repo.countInviteesByReferrer(c.env.DB, userId),
		repo.sumGrantedCreditsByReferrer(c.env.DB, userId),
	]);
	return { inviteeCount, totalGrantedCredits };
}

// Fixed marketing prompt — admins no longer pick prompts; the popup cover is a
// brand-consistent illustration generated once and reused.
const CAMPAIGN_IMAGE_PROMPT = [
	"A premium marketing hero illustration for a creative AI canvas product's referral campaign.",
	"Friends sharing rewards and creative sparks — flat modern vector style with soft volumetric light.",
	"Vibrant gradient palette: violet, magenta, warm orange highlights on a deep navy background.",
	"Floating UI cards, sparkles, gift envelopes and abstract canvas/node motifs.",
	"Clean composition with strong central focal point and generous negative space at the top.",
	"No text, no logos, no watermarks. Cinematic, polished, social-share ready.",
].join(" ");

let campaignImageGenerationInFlight = false;

function isCampaignImageReady(url: string | null | undefined): boolean {
	return typeof url === "string" && url.trim().length > 0;
}

export async function ensureCampaignImage(
	c: AppContext,
	opts?: { force?: boolean },
): Promise<string | null> {
	const config = await repo.getReferralConfig(c.env.DB);
	if (!config) return null;
	if (!opts?.force && isCampaignImageReady(config.image_url)) {
		return config.image_url;
	}
	if (campaignImageGenerationInFlight) return config.image_url;
	campaignImageGenerationInFlight = true;
	try {
		const url = await generateAndHostCampaignImage(c);
		if (!url) return config.image_url;
		await repo.updateReferralConfig(
			c.env.DB,
			{ image_url: url },
			new Date().toISOString(),
		);
		return url;
	} catch (err) {
		console.error("[referral] ensureCampaignImage failed", err);
		return config.image_url;
	} finally {
		campaignImageGenerationInFlight = false;
	}
}

export function scheduleEnsureCampaignImage(c: AppContext): void {
	const work = async () => {
		try {
			await ensureCampaignImage(c);
		} catch (err) {
			console.warn("[referral] scheduled ensureCampaignImage failed", err);
		}
	};
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const execCtx = (c as any)?.executionCtx;
	try {
		if (execCtx && typeof execCtx.waitUntil === "function") {
			execCtx.waitUntil(work());
			return;
		}
	} catch {
		// fall through
	}
	void work();
}

async function generateAndHostCampaignImage(
	c: AppContext,
): Promise<string | null> {
	const relay = readMusePoolRelay(c.env);
	if (!relay) throw new Error("MUSE2API_BASE_URL / MUSE2API_API_KEY 未配置");

	// EXP-84 P0-3.4：muse2api 出站统一收口（注入 X-Request-ID + http_debug 日志）
	const resp = await muse2apiFetch(c, `${relay.baseUrl}/v1/images/generations`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${relay.token}`,
		},
		body: JSON.stringify({
			model: MUSE_IMAGE_MODEL_KEY,
			prompt: CAMPAIGN_IMAGE_PROMPT,
			n: 1,
			size: "1:1",
			response_format: "b64_json",
		}),
		signal: AbortSignal.timeout(3 * 60_000),
	});
	if (!resp.ok) {
		const text = await resp.text().catch(() => "");
		throw new Error(
			`Muse pool image generation failed (${resp.status}): ${text}`,
		);
	}
	const data = (await resp.json()) as {
		data?: Array<{ url?: string; b64_json?: string }>;
	};
	const payload = pickFirstImagePayload(data.data ?? []);
	if (!payload) return null;
	return await uploadCampaignImageToObjectStorage(c, payload);
}

type CampaignImagePayload =
	| { kind: "url"; url: string }
	| { kind: "base64"; mimeType: string; base64: string };

function pickFirstImagePayload(
	rows: Array<{ url?: string; b64_json?: string }>,
): CampaignImagePayload | null {
	for (const row of rows) {
		if (typeof row.url === "string" && row.url.trim()) {
			return { kind: "url", url: row.url.trim() };
		}
		if (typeof row.b64_json === "string" && row.b64_json.trim()) {
			return {
				kind: "base64",
				mimeType: "image/png",
				base64: row.b64_json.trim(),
			};
		}
	}
	return null;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
	const cleaned = (base64 || "").replace(/\s+/g, "");
	if (!cleaned) return new Uint8Array(0);
	if (typeof atob === "function") {
		const binary = atob(cleaned);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
		return bytes;
	}
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const anyGlobal: any = globalThis as any;
	if (anyGlobal?.Buffer) {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		return new Uint8Array((anyGlobal.Buffer as any).from(cleaned, "base64"));
	}
	throw new Error("base64 decode not supported in this runtime");
}

function detectImageExtension(contentType: string, fallbackUrl?: string): string {
	const known: Record<string, string> = {
		"image/png": "png",
		"image/jpeg": "jpg",
		"image/webp": "webp",
		"image/gif": "gif",
	};
	if (contentType && known[contentType]) return known[contentType];
	if (fallbackUrl) {
		try {
			const parsed = new URL(fallbackUrl);
			const ext = (parsed.pathname.split(".").pop() || "").toLowerCase();
			if (/^[a-z0-9]+$/.test(ext)) return ext;
		} catch {
			// ignore
		}
	}
	return "png";
}

async function uploadCampaignImageToObjectStorage(
	c: AppContext,
	payload: CampaignImagePayload,
): Promise<string> {
	const storage = resolveObjectStorageConfig(c.env);
	if (!storage) {
		throw new Error("Object storage is not configured");
	}
	const publicBase = resolvePublicAssetBaseUrl(c).trim().replace(/\/+$/, "");

	let body: Uint8Array;
	let contentType = "image/png";
	let sourceUrlForExt: string | undefined;

	if (payload.kind === "url") {
		const res = await fetch(payload.url);
		if (!res.ok) {
			throw new Error(
				`fetch upstream image failed (${res.status} ${res.statusText})`,
			);
		}
		const ct = res.headers.get("content-type") || "image/png";
		contentType = ct.split(";")[0].trim() || "image/png";
		body = new Uint8Array(await res.arrayBuffer());
		sourceUrlForExt = payload.url;
	} else {
		body = decodeBase64ToBytes(payload.base64);
		contentType = payload.mimeType || "image/png";
	}

	const ext = detectImageExtension(contentType, sourceUrlForExt);
	const date = new Date();
	const datePrefix = `${date.getUTCFullYear()}${String(
		date.getUTCMonth() + 1,
	).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`;
	const key = `gen/referral/${datePrefix}/${crypto.randomUUID()}.${ext}`;

	const client = createObjectStorageClientFromConfig(storage);
	await client.send(
		new PutObjectCommand({
			Bucket: storage.bucket,
			Key: key,
			Body: body,
			ContentType: contentType,
			CacheControl: "public, max-age=31536000, immutable",
			ContentLength: body.byteLength,
		}),
	);

	return publicBase ? `${publicBase}/${key}` : `/${key}`;
}
