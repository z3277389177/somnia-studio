import { expect, it, vi } from "vitest";
import type { PrismaClient } from "../../types";
import { buildWorkflowImageTaskId } from "../task/workflow-image-effect-claim";
import { projectChapterImageReceipts } from "./chapter.image-receipts";

it("仅对同一用户和特效绑定的图片回填真实终态，不覆盖已有产物和在途任务", async () => {
	const nodes = ["failed", "succeeded", "running", "changed", "has-image"].map(effectId => ({
		id: effectId, data: { kind: "image", status: "submitting", workflowExecutionFamilyId: "family",
			workflowEffectId: effectId, workflowTaskId: buildWorkflowImageTaskId({ ownerId: "owner", effectId }),
			...(effectId === "changed" ? { taskId: "other" } : {}),
			...(effectId === "has-image" ? { imageUrl: "https://example.org/existing.png" } : {}) },
	}));
	const findMany = vi.fn().mockResolvedValue(nodes.slice(0, 2).map(node => ({
		task_id: node.data.workflowTaskId, status: node.id,
		result: JSON.stringify({ id: node.data.workflowTaskId, status: node.id, kind: "text_to_image",
			assets: node.id === "failed" ? [] : [{ type: "image", url: "https://example.org/new.png" }],
			raw: { failureReason: "请求超时" } }),
	})));
	const db = { task_results: { findMany } } as unknown as PrismaClient;
	const result = await projectChapterImageReceipts(db, "owner", { nodes, edges: [] });
	expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
		user_id: "owner", task_id: { in: nodes.slice(0, 3).map(node => node.data.workflowTaskId) },
	}) }));
	expect(result.nodes[0]?.data).toMatchObject({ status: "error", taskId: nodes[0]?.data.workflowTaskId, errorMessage: "请求超时" });
	expect(result.nodes[1]?.data).toMatchObject({ status: "success", imageUrl: "https://example.org/new.png" });
	expect(result.nodes.slice(2)).toEqual(nodes.slice(2));
	expect(nodes[0]?.data.status).toBe("submitting");
	const stale = { ...nodes[0], data: { ...nodes[0]?.data, status: "error", workflowSubmissionState: "submitting" } };
	const restored = await projectChapterImageReceipts(db, "owner", { nodes: [stale], edges: [] });
	expect(restored.nodes[0]?.data).toMatchObject({ taskId: nodes[0]?.data.workflowTaskId, workflowSubmissionState: "accepted" });
});

it("单条旧数据损坏不影响其他等待中的图片，成功后清除旧错误", async () => {
	const nodes = ["pending", "processing", "waiting_external"].map(status => ({
		id: status, data: { kind: "image", status, workflowExecutionFamilyId: "family", lastError: "旧错误",
			workflowEffectId: status, workflowTaskId: buildWorkflowImageTaskId({ ownerId: "owner", effectId: status }) },
	}));
	const findMany = vi.fn().mockResolvedValue(nodes.map(({ id, data }) => ({
		task_id: data.workflowTaskId, status: "succeeded", result: id === "pending" ? "{" : JSON.stringify({
			id: data.workflowTaskId, kind: "text_to_image", status: "succeeded",
			assets: [{ type: "image", url: "https://example.org/new.png" }],
		}),
	})));
	const result = await projectChapterImageReceipts({ task_results: { findMany } } as unknown as PrismaClient, "owner", { nodes, edges: [] });
	expect(result.nodes[0]).toBe(nodes[0]);
	for (const node of result.nodes.slice(1)) {
		expect(node.data).toMatchObject({ status: "success", imageUrl: "https://example.org/new.png" });
		expect(node.data).not.toHaveProperty("lastError");
	}
});
