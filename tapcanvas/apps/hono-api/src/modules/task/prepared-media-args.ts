import { projectCanvasMembership } from "@tapcanvas/workflow-kernel-protocol";
import { AppError } from "../../middleware/error";
import type { PrismaClient } from "../../types";
import { getWorkflowExecutionFamilyPageForOwner } from "../execution/execution.family-store";

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** UI 只提交节点标识。使用已授权画布中的冻结参数，不接受调用方覆盖任务身份或引用。 */
export async function preparedMediaArgs(db: PrismaClient, ownerId: string, flow: unknown, args: unknown, kind: "image" | "video") {
  if (!record(args) || args.node !== undefined || typeof args.nodeId !== "string") return args;
  const visible = projectCanvasMembership(flow);
  const nodes: unknown[] = record(visible) && Array.isArray(visible.nodes) ? visible.nodes : [];
  const node = nodes.filter(record).find(candidate => candidate.id === args.nodeId);
  const data = record(node) && record(node.data) ? node.data : null;
  if (!node || !data || (data.kind !== kind && !(kind === "image" && data.kind === "imageEdit"))
    || data.workflowPreparedOnly !== true || data.status !== "idle" || data.readOnly
    || data.workflowSubmissionState || data.taskId || data.videoTaskId || data.imageTaskId
    || data.videoUrl || data.imageUrl || [data.videoResults, data.imageResults].some(value => Array.isArray(value) && value.length)
    || !data.workflowEffectId || typeof data.workflowExecutionId !== "string") {
    throw new AppError("素材不在待生成状态，请刷新画布确认结果", { status: 409, code: "prepared_media_not_idle" });
  }
  const family = await getWorkflowExecutionFamilyPageForOwner(db, { ownerId, executionId: data.workflowExecutionId, limit: 1 });
  if (!family || family.executionFamilyId !== data.workflowExecutionFamilyId || family.activeExecutionCount > 0) {
    throw new AppError("原工作流尚未结束或素材归属已改变，请刷新画布", { status: 409, code: "prepared_media_family_changed" });
  }
  const { lastError: _lastError, ...saved } = data;
  return { node: { id: args.nodeId, type: "taskNode", position: node.position,
    data: { ...saved, mediaTaskExecutionOwner: "canvas_prepared", workflowPreparedOnly: false, waitForResult: false } } };
}
