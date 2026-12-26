import { getSharedRedis } from "../../platform/redis-shared";
import { TaskProgressStore } from "./task-progress-store";
import {
	TaskProgressSchema,
	TaskProgressSnapshotSchema,
	type TaskKind,
	type TaskProgressDto,
	type TaskProgressSnapshotDto,
	type TaskStatus,
} from "./task.schemas";

// Single store for the per-user "latest pending snapshot" used by GET
// /tasks/pending. Backed by Redis when REDIS_URL is set (self-expiring + shared
// across api replicas, so polling works behind a round-robin LB); otherwise a
// bounded in-memory store with TTL + per-user LRU. Either way it can no longer
// grow without bound — the previous Map leaked a permanent entry per user and
// pinned every non-terminal task forever. Set TASK_PROGRESS_REDIS=0 to force the
// in-memory backend even when REDIS_URL is present.
function resolveStore(): TaskProgressStore {
	const useRedis = String(process.env.TASK_PROGRESS_REDIS ?? "1") !== "0";
	return new TaskProgressStore({ redis: useRedis ? getSharedRedis() : null });
}

const store = resolveStore();

export function emitTaskProgress(
	userId: string,
	event: {
		nodeId?: string;
		nodeKind?: string;
		taskId?: string;
		taskKind?: TaskProgressSnapshotDto["taskKind"];
		vendor?: string;
		status: TaskProgressSnapshotDto["status"];
		progress?: number;
		message?: string;
		assets?: TaskProgressSnapshotDto["assets"];
		raw?: unknown;
		timestamp?: number;
	},
): void {
	if (!userId || !event || !event.status) return;
	const payload = TaskProgressSnapshotSchema.parse({
		...event,
		timestamp: event.timestamp ?? Date.now(),
	});

	// Persist latest snapshot for pending queries (fire-and-forget: this is a
	// read-through cache, never block the emitting path on it).
	void store.store(userId, payload).catch((err) => {
		console.warn("[task-progress] store failed", err);
	});
}

export function getPendingTaskSnapshots(
	userId: string,
	vendor?: string,
): Promise<TaskProgressSnapshotDto[]> {
	return store.getPending(userId, vendor);
}

const VIDEO_TASK_KINDS = new Set<TaskKind>(["text_to_video", "image_to_video", "video_edit"]);
const IMAGE_TASK_KINDS = new Set<TaskKind>(["text_to_image", "image_edit"]);

const PROGRESS_STATUS_TEXT = {
	queued: "排队中",
	preparing: "准备生成",
	generating: "正在生成",
	fetching: "已出片，正在取回",
	finalizing: "正在收尾",
} as const;

function readRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
	const num = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(num)) return fallback;
	return Math.min(max, Math.max(min, Math.trunc(num)));
}

// 号池任务 created_at 是 Unix 秒；hono 存储行是 ISO 字符串；也兼容毫秒时间戳。
function readTimestampMs(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		return value > 1e12 ? value : value * 1000;
	}
	if (typeof value === "string" && value.trim()) {
		const parsed = Date.parse(value);
		return Number.isFinite(parsed) ? parsed : null;
	}
	return null;
}

export type TaskProgressInput = Readonly<{
	kind: TaskKind;
	status: TaskStatus;
	raw: unknown;
	storedCreatedAt?: string | number | null;
	nowMs?: number;
}>;

/**
 * Phase A 进度快照：号池视频按里程碑映射五个阶段，图片用排队/运行两个常量。
 * 终态不返回进度；界面只展示阶段文案与计时，不展示百分比。
 */
export function buildTaskProgressSnapshot(input: TaskProgressInput): TaskProgressDto | null {
	if (input.status !== "queued" && input.status !== "running") return null;
	const raw = readRecord(input.raw);
	const response = readRecord(raw?.response);
	const isVideo = VIDEO_TASK_KINDS.has(input.kind);
	const isImage = IMAGE_TASK_KINDS.has(input.kind);
	if (!isVideo && !isImage) return null;

	const nowMs = input.nowMs ?? Date.now();
	const createdAtMs =
		readTimestampMs(response?.created_at) ?? readTimestampMs(input.storedCreatedAt);
	const elapsedSeconds = createdAtMs === null
		? 0
		: clampInt((nowMs - createdAtMs) / 1000, 0, 86_400, 0);

	if (isImage) {
		const queued = input.status === "queued";
		const poolProgress = clampInt(response?.progress, 0, 100, 0);
		// 同步长连接（Phase A）只有 running 无进度；异步中转（S2-6）带号池里程碑，满 25 进入绘制。
		const generating = !queued && poolProgress >= 25;
		return TaskProgressSchema.parse({
			stage: queued ? "queued" : generating ? "generating" : "preparing",
			progress: queued ? 5 : generating ? poolProgress : Math.max(20, poolProgress),
			elapsedSeconds,
			queueElapsedSeconds: 0,
			statusText: queued
				? PROGRESS_STATUS_TEXT.queued
				: generating
					? "正在绘制"
					: PROGRESS_STATUS_TEXT.preparing,
		});
	}

	const poolProgress = clampInt(response?.progress, 0, 100, 0);
	const queueElapsedSeconds = clampInt(response?.queue_elapsed, 0, 86_400, 0);
	const hostingPending = readRecord(raw?.hosting) !== null;
	const poolStage = typeof response?.stage === "string" ? response.stage.trim().toLowerCase() : "";
	let stage: TaskProgressDto["stage"];
	if (input.status === "queued") {
		stage = "queued";
	} else if (hostingPending) {
		stage = "finalizing";
	} else if (poolStage === "fetching" || poolStage === "downloading" || poolProgress >= 80) {
		stage = "fetching";
	} else if (poolProgress >= 25) {
		stage = "generating";
	} else {
		stage = "preparing";
	}

	let statusText: string = PROGRESS_STATUS_TEXT[stage];
	if (stage === "generating") {
		const durationSeconds = clampInt(
			response?.duration ?? raw?.durationSeconds,
			1,
			300,
			0,
		);
		statusText = durationSeconds > 0
			? `正在渲染 ${durationSeconds} 秒视频`
			: "正在渲染视频";
	}

	return TaskProgressSchema.parse({
		stage,
		progress: poolProgress,
		elapsedSeconds,
		queueElapsedSeconds,
		statusText,
	});
}
