import type { PrismaClient } from "../../types";
import { buildProviderTaskFailureMessage } from "../task/provider-task-failure";
import { buildWorkflowImageTaskId } from "../task/workflow-image-effect-claim";
import { TaskResultSchema } from "../task/task.schemas";
import { isProviderTaskPendingStatus } from "../task/provider-task-status";
import type { CanvasFlow } from "./chapter.canvas-flow.schemas";

// 任务注册和画布回写分两次完成。只用当前所有者、特效和任务三者一致的终态修正占位，
// 不能把预分配的 workflowTaskId 或等待时间当成供应商失败凭据。
export async function projectChapterImageReceipts(db: PrismaClient, ownerId: string, flow: CanvasFlow): Promise<CanvasFlow> {
	const claims = new Map<number, string>();
	flow.nodes.forEach((node, index) => {
		const data = node.data as Record<string, unknown> | undefined;
		if (!data || (data.kind !== "image" && data.kind !== "imageEdit")
			|| typeof data.status !== "string"
			|| !(isProviderTaskPendingStatus(data.status) || ["waiting_external", "processing", "pending"].includes(data.status)
				|| (data.status === "error" && data.workflowSubmissionState === "submitting" && !data.taskId))
			|| data.imageUrl || (Array.isArray(data.imageResults) && data.imageResults.length)
			|| typeof data.workflowEffectId !== "string" || !data.workflowEffectId.trim()
			|| !data.workflowExecutionFamilyId || !data.workflowTaskId) return;
		const taskId = buildWorkflowImageTaskId({ ownerId, effectId: data.workflowEffectId });
		if (data.workflowTaskId !== taskId || (data.taskId && data.taskId !== taskId)
			|| (data.imageTaskId && data.imageTaskId !== taskId)) return;
		claims.set(index, taskId);
	});
	if (!claims.size) return flow;
	const rows = await db.task_results.findMany({
		where: { user_id: ownerId, task_id: { in: [...claims.values()] }, status: { in: ["succeeded", "failed"] } },
		select: { task_id: true, status: true, result: true },
	});
	if (!rows.length) return flow;
	const byId = new Map(rows.map(row => [row.task_id, row]));
	const nodes = [...flow.nodes];
	for (const [index, taskId] of claims) {
		const row = byId.get(taskId);
		if (!row) continue;
		let receipt: unknown;
		try {
			receipt = JSON.parse(row.result);
		} catch {
			// 单条损坏的旧回执不能阻断整个章节的加载和其他任务的对账。
			continue;
		}
		const parsed = TaskResultSchema.safeParse(receipt);
		if (!parsed.success) {
			console.warn("[chapter] 图片回执格式不正确", { taskId });
			continue;
		}
		const result = parsed.data;
		if (result.id !== taskId || result.status !== row.status) continue;
		const node = nodes[index]!;
		const data: Record<string, unknown> = { ...(node.data as Record<string, unknown>), taskId, imageTaskId: taskId };
		delete data.lastError;
		delete data.error;
		delete data.errorMessage;
		delete data.providerStatus;
		if (result.status === "failed") {
			const message = buildProviderTaskFailureMessage(result) || "图片生成失败，请重试";
			nodes[index] = { ...node, data: { ...data, status: "error", providerStatus: "failed",
				workflowSubmissionState: "accepted", error: message, errorMessage: message } };
		} else if (result.status === "succeeded") {
			const images = result.assets.filter(asset => asset.type === "image" && /^https?:\/\//i.test(asset.url));
			const first = images[0];
			if (!first) continue;
			nodes[index] = { ...node, data: { ...data, status: "success", workflowSubmissionState: "materialized",
				imageUrl: first.url, imageResults: images, imagePrimaryIndex: 0, assetId: first.assetId } };
		}
	}
	return { ...flow, nodes };
}
