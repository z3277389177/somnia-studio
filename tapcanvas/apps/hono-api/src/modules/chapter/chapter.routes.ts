import { Hono } from "hono";
import type { AppEnv } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import {
	CreateChapterShotSchema,
	ChapterSchema,
	ChapterWorkbenchSchema,
	UpdateChapterSchema,
} from "./chapter.schemas";
import {
	createChapterShotForUser,
	deleteChapterForUser,
	getChapterForUser,
	getChapterWorkbenchForUser,
	updateChapterForUser,
} from "./chapter.service";
const CANVAS_CONN_ID_HEADER = "X-Canvas-Conn-Id";
import {
	GetCanvasFlowResponseSchema,
	PutCanvasFlowRequestSchema,
	PutCanvasFlowResponseSchema,
} from "./chapter.canvas-flow.schemas";
import {
	getChapterCanvasFlow,
	putChapterCanvasFlow,
	CanvasFlowNotFoundError,
	CanvasFlowRevisionConflictError,
} from "./chapter.canvas-flow.service";
import { subscribeToChapter, broadcastPatch } from "./canvas-sse.manager";

import { parseStoredChapterFilmSpec, setChapterFilmSpec } from "../task/video-orchestrator.authoring.repo";
import { mergeChapterFilmSpec, parseChapterFilmSpecUpdate } from "./chapter.film-spec";
import { parseChapterFilmPlanPreviewRequest, previewChapterFilmPlan } from "./chapter.film-plan";
import { buildChapterVideoRunStatusSnapshot } from "../task/video-run.status-snapshot";
import { isAdminRequest } from "../team/team.service";


export const chapterRouter = new Hono<AppEnv>();

const authed = new Hono<AppEnv>();
authed.use("*", authMiddleware);

authed.get("/:id", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const chapter = await getChapterForUser(c, userId, c.req.param("id"));
	return c.json(ChapterSchema.parse(chapter));
});

authed.delete("/:id", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const result = await deleteChapterForUser(c, userId, c.req.param("id"));
	return c.json(result);
});

authed.patch("/:id", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = UpdateChapterSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid request body", issues: parsed.error.issues },
			400,
		);
	}
	const chapter = await updateChapterForUser(
		c,
		userId,
		c.req.param("id"),
		parsed.data,
	);
	return c.json(ChapterSchema.parse(chapter));
});

authed.get("/:id/workbench", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const workbench = await getChapterWorkbenchForUser(c, userId, c.req.param("id"));
	return c.json(ChapterWorkbenchSchema.parse(workbench));
});

authed.post("/:id/shots", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = CreateChapterShotSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid request body", issues: parsed.error.issues },
			400,
		);
	}
	const shot = await createChapterShotForUser(c, userId, c.req.param("id"));
	return c.json(shot);
});

authed.get("/:id/canvas-flow", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	try {
		const result = await getChapterCanvasFlow(c, userId, c.req.param("id"));
		return c.json(GetCanvasFlowResponseSchema.parse(result));
	} catch (err) {
		if (err instanceof CanvasFlowNotFoundError) {
			return c.json({ error: "Not found" }, 404);
		}
		throw err;
	}
});

// 与整图读取使用相同的章节访问控制和可见性过滤，只返回目标节点。
authed.get("/:id/canvas-nodes/:nodeId", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	try {
		const { flow } = await getChapterCanvasFlow(c, userId, c.req.param("id"));
		const node = flow?.nodes.find(candidate => candidate.id === c.req.param("nodeId"));
		if (!node) return c.json({ code: "canvas_node_not_found", error: "画布节点不存在" }, 404);
		return c.json({ data: node.data });
	} catch (err) {
		if (err instanceof CanvasFlowNotFoundError) return c.json({ error: "Not found" }, 404);
		throw err;
	}
});

authed.put("/:id/canvas-flow", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = PutCanvasFlowRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid request body", issues: parsed.error.issues },
			400,
		);
	}
	try {
		const result = await putChapterCanvasFlow(
			c,
			userId,
			c.req.param("id"),
			parsed.data,
		);
		return c.json(PutCanvasFlowResponseSchema.parse(result));
	} catch (err) {
		if (err instanceof CanvasFlowNotFoundError) {
			return c.json({ error: "Not found" }, 404);
		}
		if (err instanceof CanvasFlowRevisionConflictError) {
			return c.json(
				{
					error: "Revision conflict",
					expected: err.expected,
					actual: err.actual,
				},
				409,
			);
		}
		throw err;
	}
});

// ── Real-time canvas sync ────────────────────────────────────────────────────

authed.get("/:id/canvas-events", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const chapterId = c.req.param("id");

	// Verify access using team-aware check
	try {
		await getChapterForUser(c, userId, chapterId);
	} catch {
		return c.json({ error: "Forbidden" }, 403);
	}

	const enc = new TextEncoder();
	const stream = new ReadableStream({
		start(controller) {
			const { connId, unsubscribe } = subscribeToChapter(chapterId, userId, controller, {
				canViewAdminWorkflow: isAdminRequest(c),
			});
			// Send connId so client can identify itself when posting patches
			try {
				controller.enqueue(enc.encode(`event: conn-id\ndata: ${connId}\n\n`));
			} catch { /* already closed */ }
			// 章节页刷新或重连发送单一权威快照；前端原子替换作用域状态。
			void (async () => {
				try {
					const snapshot = await buildChapterVideoRunStatusSnapshot(chapterId);
					controller.enqueue(enc.encode(`event: run-status-snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
				} catch (error) {
					console.error("[chapter-canvas-events] required run-status snapshot failed", error);
					unsubscribe();
					try { controller.error(error); } catch { /* already closed */ }
				}
			})();
			c.req.raw.signal.addEventListener("abort", () => {
				unsubscribe();
				try { controller.close(); } catch { /* already closed */ }
			});
		},
	});

	return new Response(stream, {
		headers: {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-cache, no-store",
			"Connection": "keep-alive",
			"X-Accel-Buffering": "no",
		},
	});
});

// 章级入口持久化交付范围、改编模式与成片治理合同（模式 / 镜头时长策略 / 技能装配 / 分段计划）。
// 增量合并到既有规格（不再丢 onlyVideoNodes）；开头片段目标时长超出单次规划上限时，
// 必须带上与当前输入一致的 planHash 表示用户已在分段确认弹窗里确认，否则 409 并附分段方案。
authed.put("/:id/film-spec", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const chapterId = c.req.param("id");
	const body = await c.req.json().catch(() => null);
	const update = parseChapterFilmSpecUpdate(body);
	const prisma = c.env.DB;
	const chapter = await prisma.chapters.findFirst({
		where: { id: chapterId, owner_id: userId },
		select: { id: true, project_id: true, film_spec: true },
	});
	if (!chapter) return c.json({ error: "chapter not found" }, 404);
	const merged = mergeChapterFilmSpec(parseStoredChapterFilmSpec(chapter.film_spec), update);
	if (merged.deliveryScope === "opening_duration" && merged.targetDurationSeconds) {
		const preview = await previewChapterFilmPlan({
			c,
			userId,
			projectId: chapter.project_id,
			request: {
				deliveryScope: "opening_duration",
				targetDurationSeconds: merged.targetDurationSeconds,
				...(merged.shotDurationStrategy
					? { shotDurationStrategy: merged.shotDurationStrategy, customShotSeconds: merged.customShotSeconds }
					: {}),
			},
		});
		if (preview.overflow) {
			if (!update.segmentPlan || update.segmentPlan.planHash !== preview.planHash) {
				return c.json({
					error: "目标时长超出单次规划上限，请先确认分段方案后再派发",
					code: "chapter_film_plan_confirmation_required",
					details: { plan: preview },
				}, 409);
			}
			merged.segmentPlan = {
				planHash: preview.planHash,
				singlePlanMaxClips: preview.singlePlanMaxClips,
				videoModelKey: preview.videoModelKey,
				durationOptions: preview.durationOptions,
				...(preview.shotDurationStrategy ? { shotDurationStrategy: preview.shotDurationStrategy } : {}),
				...(preview.customShotSeconds !== undefined ? { customShotSeconds: preview.customShotSeconds } : {}),
				nextSegmentIndex: update.segmentPlan.nextSegmentIndex,
				segments: preview.segments.map((segment) => ({
					index: segment.index,
					targetDurationSeconds: segment.targetDurationSeconds,
					clipDurations: segment.clipDurations,
				})),
			};
		} else {
			delete merged.segmentPlan;
		}
	}
	const ok = await setChapterFilmSpec({
		chapterId,
		ownerId: userId,
		spec: merged,
		nowIso: new Date().toISOString(),
	});
	if (!ok) return c.json({ error: "chapter not found" }, 404);
	return c.json({ ok: true, spec: merged });
});

// 读取章级成片规格（Hub 展示已冻结的模式 / 策略 / 分段计划进度）。
authed.get("/:id/film-spec", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const chapter = await c.env.DB.chapters.findFirst({
		where: { id: c.req.param("id"), owner_id: userId },
		select: { film_spec: true },
	});
	if (!chapter) return c.json({ error: "chapter not found" }, 404);
	return c.json({ spec: parseStoredChapterFilmSpec(chapter.film_spec) });
});

// 时长超限分段方案预览：纯计算，不写库、不预扣积分、不派发。
authed.post("/:id/film-plan/preview", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const request = parseChapterFilmPlanPreviewRequest(await c.req.json().catch(() => null));
	const chapter = await c.env.DB.chapters.findFirst({
		where: { id: c.req.param("id"), owner_id: userId },
		select: { project_id: true },
	});
	if (!chapter) return c.json({ error: "chapter not found" }, 404);
	return c.json(await previewChapterFilmPlan({ c, userId, projectId: chapter.project_id, request }));
});

authed.post("/:id/canvas-patches", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const chapterId = c.req.param("id");
	const senderConnId = c.req.header(CANVAS_CONN_ID_HEADER) ?? "";
	const body = await c.req.json().catch(() => null);
	if (!body || typeof body !== "object") {
		return c.json({ error: "Invalid patch" }, 400);
	}
	broadcastPatch(chapterId, body, senderConnId);
	return c.body(null, 204);
});

chapterRouter.route("/", authed);
