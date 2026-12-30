import { z } from "zod";
import type { AppContext } from "../../types";
import { execute, queryAll, queryOne, type SqlClient } from "../../db/db";
import { audit, confirm, fail, once, type Confirmation, type Tx } from "./security";
import { sanitizeHomepageDecoration, type HomepageDecoration } from "../asset/homepage-decoration";

// home-showcase：登录态首页「精选横滑」消费位，与既有 4 个 slot 同构；
// 通过 GET /site/showcase?slot=home-showcase（或全量 /site/showcase 的 items['home-showcase']）读取 LIVE 版本。
export const SHOWCASE_SLOTS = ["login-video", "home-ambient", "hub-carousel", "public-templates", "home-showcase"] as const;
export type ShowcaseSlot = typeof SHOWCASE_SLOTS[number];

const HOMEPAGE_DECORATION_ASSET_NAME = "homepageDecoration";

const HomepageSkillCardInputSchema = z
	.object({
		title: z.string().trim().min(1, "技能卡片标题不能为空").max(80),
		subtitle: z.string().trim().max(160).nullable().optional(),
		imageUrl: z.string().trim().max(2_048).nullable().optional(),
		link: z.string().trim().max(500).nullable().optional(),
	})
	.strict();

export const HomepageDecorationInputSchema = z
	.object({
		greetingSubtitle: z.string().trim().max(120).nullable().optional(),
		heroPlaceholder: z.string().trim().max(200).nullable().optional(),
		skillCards: z.array(HomepageSkillCardInputSchema).max(20).optional(),
	})
	.strict();

export type HomepageDecorationInput = z.infer<typeof HomepageDecorationInputSchema>;

function nullableText(value: string | null | undefined): string | null {
	const trimmed = typeof value === "string" ? value.trim() : "";
	return trimmed || null;
}

export function normalizeHomepageDecorationInput(
	input: HomepageDecorationInput,
): { greetingSubtitle: string | null; heroPlaceholder: string | null; skillCards: HomepageDecoration["skillCards"] } {
	return {
		greetingSubtitle: nullableText(input.greetingSubtitle),
		heroPlaceholder: nullableText(input.heroPlaceholder),
		skillCards: (input.skillCards ?? []).map((card) => ({
			title: card.title.trim(),
			subtitle: nullableText(card.subtitle),
			imageUrl: nullableText(card.imageUrl),
			link: nullableText(card.link),
		})),
	};
}

function parseHomepageDecorationRaw(data: string | null | undefined): unknown {
	if (!data) return null;
	try {
		return JSON.parse(data) as unknown;
	} catch {
		return null;
	}
}

export async function getAdminHomepageDecoration(c: AppContext) {
	const row = await queryOne<{ id: string; data: string | null; updated_at: string }>(
		c.env.DB,
		`SELECT id,data,updated_at FROM assets WHERE name=? ORDER BY created_at DESC LIMIT 1`,
		[HOMEPAGE_DECORATION_ASSET_NAME],
	);
	return {
		...sanitizeHomepageDecoration(parseHomepageDecorationRaw(row?.data)),
		updatedAt: row?.updated_at ?? null,
	};
}

export async function saveHomepageDecoration(c: AppContext, input: HomepageDecorationInput) {
	const normalized = normalizeHomepageDecorationInput(input);
	return c.env.DB.$transaction(async (tx) =>
		once(tx, c, "showcase.homepage-decoration", normalized, async () => {
			const row = await queryOne<{ id: string; data: string | null }>(
				tx,
				`SELECT id,data FROM assets WHERE name=? ORDER BY created_at DESC LIMIT 1`,
				[HOMEPAGE_DECORATION_ASSET_NAME],
			);
			const existing = sanitizeHomepageDecoration(parseHomepageDecorationRaw(row?.data));
			const next: HomepageDecoration = sanitizeHomepageDecoration({
				greetingSubtitle: input.greetingSubtitle === undefined ? existing.greetingSubtitle : normalized.greetingSubtitle,
				heroPlaceholder: input.heroPlaceholder === undefined ? existing.heroPlaceholder : normalized.heroPlaceholder,
				skillCards: input.skillCards === undefined ? existing.skillCards : normalized.skillCards,
				loginVideos: existing.loginVideos,
			});
			const nowIso = new Date().toISOString();
			let assetId = row?.id ?? "";
			if (!row) {
				assetId = crypto.randomUUID();
				await execute(
					tx,
					`INSERT INTO assets(id,name,data,owner_id,project_id,created_at,updated_at) VALUES(?,?,?,?,NULL,?,?)`,
					[assetId, HOMEPAGE_DECORATION_ASSET_NAME, JSON.stringify(next), c.get("userId")!, nowIso, nowIso],
				);
			} else {
				await execute(tx, `UPDATE assets SET data=?,updated_at=? WHERE id=?`, [JSON.stringify(next), nowIso, row.id]);
			}
			await audit(tx, c, "showcase.homepage-decoration", assetId, "保存首页装修", existing, next);
			return { ...next, updatedAt: nowIso };
		}),
	);
}

export type ShowcaseContent = { assetIds: string[]; projectIds: string[]; weights: Record<string, number>; note?: string };
export type ShowcaseRow = { id: string; slot: string; version: number; content: ShowcaseContent; start_at: string; end_at: string; state: string; created_at: string };

export function normalizeShowcaseContent(raw: Record<string, unknown>): ShowcaseContent {
	const uniqueStrings = (v: unknown) => {
		const arr = Array.isArray(v) ? v : [];
		const out: string[] = [];
		for (const item of arr) { const s = String(item || "").trim(); if (s && !out.includes(s)) out.push(s); }
		return out.slice(0, 100);
	};
	const assetIds = uniqueStrings(raw.assetIds ?? raw.asset_ids);
	const projectIds = uniqueStrings(raw.projectIds ?? raw.project_ids);
	const weights: Record<string, number> = {};
	const rawWeights = (raw.weights && typeof raw.weights === "object" ? raw.weights : {}) as Record<string, unknown>;
	for (const key of [...assetIds, ...projectIds]) {
		const value = Number(rawWeights[key] ?? 1);
		if (!Number.isFinite(value) || value < 0 || value > 1_000_000) fail("SHOWCASE_WEIGHT_INVALID", "展示权重无效");
		weights[key] = value;
	}
	if (!assetIds.length && !projectIds.length) fail("SHOWCASE_EMPTY", "至少选择一个可见内容");
	return { assetIds, projectIds, weights, note: raw.note ? String(raw.note).slice(0, 200) : undefined };
}

/** 复核展示内容可见性：下架/驳回对象不再出现在发布或回滚的结果中。 */
export async function filterVisibleShowcaseContent(db: SqlClient, content: ShowcaseContent): Promise<{ content: ShowcaseContent; removed: string[] }> {
	const removed: string[] = [];
	const assets: string[] = [];
	for (const assetId of content.assetIds) {
		const row = await queryOne<{ id: string }>(db, `SELECT a.id FROM assets a WHERE a.id=? AND NOT EXISTS (SELECT 1 FROM moderation_cases m WHERE m.object_type='asset' AND m.object_id=a.id AND m.state IN ('TAKEDOWN','REJECT') AND m.updated_at = (SELECT max(m2.updated_at) FROM moderation_cases m2 WHERE m2.object_type='asset' AND m2.object_id=a.id))`, [assetId]);
		if (row) assets.push(assetId); else removed.push(assetId);
	}
	const projects: string[] = [];
	for (const projectId of content.projectIds) {
		const row = await queryOne<{ id: string }>(db, `SELECT p.id FROM projects p WHERE p.id=? AND p.is_public=1 AND NOT EXISTS (SELECT 1 FROM moderation_cases m WHERE m.object_type='project' AND m.object_id=p.id AND m.state IN ('TAKEDOWN','REJECT') AND m.updated_at = (SELECT max(m2.updated_at) FROM moderation_cases m2 WHERE m2.object_type='project' AND m2.object_id=p.id) AND NOT EXISTS (SELECT 1 FROM moderation_cases m3 WHERE m3.object_type='project' AND m3.object_id=p.id AND m3.state IN ('RESTORE','APPROVE') AND m3.updated_at > m.updated_at))`, [projectId]);
		if (row) projects.push(projectId); else removed.push(projectId);
	}
	const weights: Record<string, number> = {};
	for (const id of [...assets, ...projects]) weights[id] = content.weights[id] ?? 1;
	return { content: { ...content, assetIds: assets, projectIds: projects, weights }, removed };
}

export async function createShowcaseVersion(c: AppContext, raw: Record<string, unknown>) {
	const slot = String(raw.slot || "");
	if (!SHOWCASE_SLOTS.includes(slot as ShowcaseSlot)) fail("SHOWCASE_SLOT_INVALID", "展示位置无效");
	const content = normalizeShowcaseContent(raw);
	const startMs = Date.parse(String(raw.startAt || raw.start_at || ""));
	const endMs = Date.parse(String(raw.endAt || raw.end_at || ""));
	if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) fail("SHOWCASE_WINDOW_INVALID", "展示时间窗无效");
	return c.env.DB.$transaction(async tx => once(tx, c, "showcase.create", { slot, content, startMs, endMs }, async () => {
		const next = (await queryOne<{ n: number }>(tx, `SELECT COALESCE(MAX(version),0)+1 AS n FROM showcase_versions WHERE slot=?`, [slot]))!.n;
		const id = crypto.randomUUID();
		await execute(tx, `INSERT INTO showcase_versions(id,slot,version,content,start_at,end_at,state) VALUES(?,?,?,?::jsonb,?::timestamptz,?::timestamptz,'DRAFT')`, [id, slot, next, JSON.stringify(content), new Date(startMs).toISOString(), new Date(endMs).toISOString()]);
		await audit(tx, c, "showcase.create", id, "新建门面版本草稿", null, { slot, version: next, assetCount: content.assetIds.length, projectCount: content.projectIds.length });
		return { id, slot, version: next, state: "DRAFT" };
	}));
}

export async function publishShowcaseVersion(c: AppContext, id: string, raw: Record<string, unknown>, confirmation: Confirmation) {
	return c.env.DB.$transaction(async tx => once(tx, c, "showcase.publish", { id, ...raw }, async () => {
		const row = await queryOne<ShowcaseRow>(tx, `SELECT * FROM showcase_versions WHERE id=? FOR UPDATE`, [id]);
		if (!row) fail("SHOWCASE_NOT_FOUND", "门面版本不存在", 404);
		if (row.state !== "DRAFT") fail("SHOWCASE_STATE_CONFLICT", "仅草稿可发布", 409);
		const filtered = await filterVisibleShowcaseContent(tx, row.content);
		confirm(c, "showcase.publish", id, row.version, { id }, confirmation);
		await execute(tx, `UPDATE showcase_versions SET content=?::jsonb,state='LIVE' WHERE id=?`, [JSON.stringify(filtered.content), id]);
		await execute(tx, `UPDATE showcase_versions SET state='ARCHIVED' WHERE slot=? AND state='LIVE' AND id<>?`, [row.slot, id]);
		await audit(tx, c, "showcase.publish", id, confirmation.reason, { state: "DRAFT" }, { slot: row.slot, version: row.version, state: "LIVE", removed: filtered.removed });
		return { id, slot: row.slot, version: row.version, state: "LIVE", content: filtered.content, removed: filtered.removed };
	}));
}

export async function rollbackShowcaseVersion(c: AppContext, id: string, raw: Record<string, unknown>) {
	return c.env.DB.$transaction(async tx => once(tx, c, "showcase.rollback", { id, ...raw }, async () => {
		const source = await queryOne<ShowcaseRow>(tx, `SELECT * FROM showcase_versions WHERE id=?`, [id]);
		if (!source) fail("SHOWCASE_NOT_FOUND", "门面版本不存在", 404);
		const filtered = await filterVisibleShowcaseContent(tx, source.content);
		const next = (await queryOne<{ n: number }>(tx, `SELECT COALESCE(MAX(version),0)+1 AS n FROM showcase_versions WHERE slot=?`, [source.slot]))!.n;
		const newId = crypto.randomUUID();
		await execute(tx, `INSERT INTO showcase_versions(id,slot,version,content,start_at,end_at,state) VALUES(?,?,?,?::jsonb,?::timestamptz,?::timestamptz,'DRAFT')`, [newId, source.slot, next, JSON.stringify(filtered.content), source.start_at, source.end_at]);
		await audit(tx, c, "showcase.rollback", newId, "从历史门面版本生成回滚草稿", { sourceId: id, version: source.version }, { version: next, removed: filtered.removed });
		return { id: newId, slot: source.slot, version: next, state: "DRAFT", content: filtered.content, removed: filtered.removed };
	}));
}

export async function listShowcaseVersions(c: AppContext, slot?: string) {
	const rows = await queryAll<ShowcaseRow>(c.env.DB, `SELECT * FROM showcase_versions ${slot ? "WHERE slot=?" : ""} ORDER BY slot,version DESC LIMIT 200`, slot ? [slot] : []);
	return rows.map(row => ({ id: row.id, slot: row.slot, version: row.version, content: row.content, startAt: row.start_at, endAt: row.end_at, state: row.state, createdAt: row.created_at }));
}

function assetUrls(dataRaw: string | null): { url: string; posterUrl: string | null; caption: string | null } {
	try {
		const data = JSON.parse(dataRaw || "{}") as Record<string, unknown>;
		const url = [data.videoUrl, data.url, data.publicUrl, data.imageUrl].find(v => typeof v === "string" && v.trim());
		const poster = [data.posterUrl, data.thumbnailUrl, data.coverImageUrl].find(v => typeof v === "string" && v.trim());
		return { url: typeof url === "string" ? url : "", posterUrl: typeof poster === "string" ? poster : null, caption: typeof data.title === "string" ? data.title : null };
	} catch { return { url: "", posterUrl: null, caption: null }; }
}

export async function publicShowcase(c: AppContext, slot = "") {
	const now = new Date();
	const slots = slot ? [slot] : [...SHOWCASE_SLOTS];
	const result: Record<string, unknown> = {};
	for (const s of slots) {
		if (!SHOWCASE_SLOTS.includes(s as ShowcaseSlot)) continue;
		const row = await queryOne<ShowcaseRow>(c.env.DB, `SELECT * FROM showcase_versions WHERE slot=? AND state='LIVE' AND start_at <= ?::timestamptz AND end_at > ?::timestamptz LIMIT 1`, [s, now.toISOString(), now.toISOString()]);
		if (!row) continue;
		const filtered = await filterVisibleShowcaseContent(c.env.DB, row.content);
		const assets = [];
		for (const assetId of filtered.content.assetIds) {
			const asset = await queryOne<{ id: string; name: string; data: string | null }>(c.env.DB, `SELECT id,name,data FROM assets WHERE id=?`, [assetId]);
			if (!asset) continue;
			const urls = assetUrls(asset.data);
			assets.push({ id: asset.id, name: asset.name, ...urls });
		}
		const projects = [];
		for (const projectId of filtered.content.projectIds) {
			const project = await queryOne<{ id: string; name: string; description: string | null; cover_url: string | null }>(c.env.DB, `SELECT id,name,description,cover_url FROM projects WHERE id=? AND is_public=1`, [projectId]);
			if (project) projects.push({ id: project.id, name: project.name, description: project.description, coverUrl: project.cover_url });
		}
		result[s] = { version: row.version, startAt: row.start_at, endAt: row.end_at, weights: filtered.content.weights, note: filtered.content.note, assets, projects };
	}
	return { items: result, serverTime: now.toISOString() };
}

export type ModerationCaseRow = { id: string; object_type: string; object_id: string; object_version: string; state: string; public_reason: string | null; evidence_ref: string | null; revision: number; updated_at: string };

export async function listModerationCases(c: AppContext, query: { objectType?: string; state?: string }) {
	const where: string[] = ["1=1"]; const bind: unknown[] = [];
	if (query.objectType) { where.push("m.object_type=?"); bind.push(query.objectType); }
	if (query.state) { where.push("m.state=?"); bind.push(query.state); }
	const rows = await queryAll<ModerationCaseRow & { appeal_count: number }>(c.env.DB, `SELECT m.*, (SELECT count(*)::int FROM moderation_appeals a WHERE a.case_id=m.id) AS appeal_count FROM moderation_cases m WHERE ${where.join(" AND ")} ORDER BY m.updated_at DESC,m.id DESC LIMIT 100`, bind);
	return rows.map(row => ({ id: row.id, objectType: row.object_type, objectId: row.object_id, objectVersion: row.object_version, state: row.state, publicReason: row.public_reason, evidenceRef: row.evidence_ref, revision: row.revision, updatedAt: row.updated_at, appealCount: row.appeal_count, availableActions: availableModerationActions(row.state) }));
}

export function availableModerationActions(state: string): string[] {
	if (state === "PENDING_REVIEW") return ["APPROVE", "REJECT"];
	if (state === "APPEALED") return ["RESTORE", "KEEP"];
	if (["TAKEDOWN", "REJECT"].includes(state)) return ["RESTORE", "KEEP"];
	return ["TAKEDOWN"];
}

export function nextModerationState(current: string, decision: string): { state: string; visibleChange: 1 | 0 | null } {
	if (!["APPROVE", "REJECT", "TAKEDOWN", "RESTORE", "KEEP"].includes(decision)) fail("MODERATION_DECISION_INVALID", "审核决定无效");
	if (decision === "KEEP") return { state: current === "APPEALED" ? "TAKEDOWN" : current, visibleChange: null };
	if (decision === "APPROVE") return { state: "APPROVED", visibleChange: 1 };
	if (decision === "RESTORE") return { state: "RESTORED", visibleChange: 1 };
	if (decision === "REJECT") return { state: "REJECT", visibleChange: 0 };
	return { state: "TAKEDOWN", visibleChange: 0 };
}

async function setObjectVisibility(tx: Tx, objectType: string, objectId: string, visible: 1 | 0 | null) {
	if (visible === null) return;
	if (objectType === "project") await execute(tx, `UPDATE projects SET is_public=?,updated_at=? WHERE id=?`, [visible, new Date().toISOString(), objectId]);
	if (objectType === "asset") {
		const row = await queryOne<{ data: string | null }>(tx, `SELECT data FROM assets WHERE id=?`, [objectId]);
		if (row) {
			let data: Record<string, unknown> = {};
			try { data = JSON.parse(row.data || "{}") as Record<string, unknown>; } catch { data = {}; }
			data.moderationHidden = visible === 0;
			await execute(tx, `UPDATE assets SET data=?,updated_at=? WHERE id=?`, [JSON.stringify(data), new Date().toISOString(), objectId]);
		}
	}
}

export async function decideModerationCase(c: AppContext, id: string, raw: Record<string, unknown>, confirmation: Confirmation) {
	return c.env.DB.$transaction(async tx => once(tx, c, `moderation.decision:${id}`, raw, async () => {
		const row = await queryOne<ModerationCaseRow>(tx, `SELECT * FROM moderation_cases WHERE id=? FOR UPDATE`, [id]);
		if (!row) fail("MODERATION_CASE_NOT_FOUND", "审核案件不存在", 404);
		const decision = String(raw.decision || "");
		const expectedVersion = Number(raw.version ?? row.revision);
		if (expectedVersion !== Number(row.revision)) fail("CASE_VERSION_CONFLICT", "案件版本已变化", 409);
		const result = nextModerationState(row.state, decision);
		const reason = String(raw.publicReason ?? "").trim() || confirmation.reason;
		confirm(c, "moderation.decision", id, Number(row.revision), { decision, version: expectedVersion, publicReason: reason }, confirmation);
		await execute(tx, `UPDATE moderation_cases SET state=?,public_reason=?,revision=revision+1,updated_at=now() WHERE id=?`, [result.state, reason.slice(0, 500), id]);
		await setObjectVisibility(tx, row.object_type, row.object_id, result.visibleChange);
		let notified = false;
		let ownerId = row.object_type === "project" ? (await queryOne<{ owner_id: string | null }>(tx, `SELECT owner_id FROM projects WHERE id=?`, [row.object_id]))?.owner_id : (await queryOne<{ owner_id: string }>(tx, `SELECT owner_id FROM assets WHERE id=?`, [row.object_id]))?.owner_id;
		if (ownerId && ["TAKEDOWN", "REJECT", "RESTORE", "APPROVE"].includes(decision)) {
			const title = decision === "RESTORE" || decision === "APPROVE" ? "作品状态更新" : "作品已下架";
			const { enqueueSingleNotification } = await import("./notifications.service");
			const out = await enqueueSingleNotification(tx, {
				eventKey: `moderation:${row.id}:${decision}:${row.object_version}`, type: "takedown", userId: ownerId,
				title, body: `${row.object_type === "project" ? "作品" : "素材"}已处理：${reason}`, actionUrl: "/account", metadata: { caseId: row.id, decision },
			});
			notified = out.created;
		}
		await audit(tx, c, "moderation.decision", id, confirmation.reason, { state: row.state, revision: row.revision }, { state: result.state, decision, notified });
		return { id, state: result.state, decision, visibility: result.visibleChange, notified };
	}));
}

export async function createModerationAppeal(c: AppContext, userId: string, workId: string, raw: Record<string, unknown>) {
	const caseId = String(raw.caseId || "").trim();
	const body = String(raw.text ?? raw.body ?? "").trim();
	if (!caseId || !body || body.length > 2000) fail("APPEAL_INVALID", "请填写申诉说明");
	const caseRow = await queryOne<ModerationCaseRow>(c.env.DB, `SELECT * FROM moderation_cases WHERE id=?`, [caseId]);
	if (!caseRow) fail("MODERATION_CASE_NOT_FOUND", "审核案件不存在", 404);
	if (caseRow.object_id !== workId) fail("APPEAL_OWNER_MISMATCH", "申诉对象与案件不一致", 403);
	const project = await queryOne<{ owner_id: string | null }>(c.env.DB, `SELECT owner_id FROM projects WHERE id=?`, [workId]);
	const asset = project ? null : await queryOne<{ owner_id: string }>(c.env.DB, `SELECT owner_id FROM assets WHERE id=?`, [workId]);
	const ownerId = project?.owner_id ?? asset?.owner_id;
	if (!ownerId || ownerId !== userId) fail("APPEAL_FORBIDDEN", "仅作者本人可申诉", 403);
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await execute(c.env.DB, `INSERT INTO moderation_appeals(id,case_id,author_id,body,state,created_at) VALUES(?,?,?,?,'PENDING',?)`, [id, caseId, userId, body, nowIso]);
	await execute(c.env.DB, `UPDATE moderation_cases SET state='APPEALED',revision=revision+1,updated_at=now() WHERE id=?`, [caseId]);
	return { id, caseId, state: "PENDING", createdAt: nowIso };
}

export async function listModerationAppeals(c: AppContext) {
	const rows = await queryAll<{ id: string; case_id: string; author_id: string; body: string; state: string; created_at: string }>(c.env.DB, `SELECT * FROM moderation_appeals ORDER BY created_at DESC LIMIT 100`);
	return rows.map(r => ({ id: r.id, caseId: r.case_id, authorId: r.author_id, body: r.body, state: r.state, createdAt: r.created_at }));
}

export async function decideAppeal(c: AppContext, id: string, raw: Record<string, unknown>) {
	return c.env.DB.$transaction(async tx => once(tx, c, `moderation.appeal:${id}`, raw, async () => {
		const appeal = await queryOne<{ id: string; case_id: string; state: string }>(tx, `SELECT * FROM moderation_appeals WHERE id=? FOR UPDATE`, [id]);
		if (!appeal) fail("APPEAL_NOT_FOUND", "申诉不存在", 404);
		if (appeal.state !== "PENDING") fail("APPEAL_STATE_CONFLICT", "申诉已处理", 409);
		const decision = String(raw.decision || "");
		const state = decision === "RESTORE" ? "APPROVED" : "REJECTED";
		await execute(tx, `UPDATE moderation_appeals SET state=? WHERE id=?`, [state, id]);
		if (decision === "RESTORE") {
			const caseRow = await queryOne<ModerationCaseRow>(tx, `SELECT * FROM moderation_cases WHERE id=?`, [appeal.case_id]);
			if (caseRow) {
				await execute(tx, `UPDATE moderation_cases SET state='RESTORED',revision=revision+1,updated_at=now() WHERE id=?`, [caseRow.id]);
				await setObjectVisibility(tx, caseRow.object_type, caseRow.object_id, 1);
			}
		}
		return { id, state, decision };
	}));
}
