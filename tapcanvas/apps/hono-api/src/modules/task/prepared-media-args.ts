import { projectCanvasMembership } from "@tapcanvas/workflow-kernel-protocol";
import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import { getWorkflowExecutionFamilyPageForOwner } from "../execution/execution.family-store";
import { resolveVideoGenerationContract } from "./video-orchestrator.generation-contract";
import { checkCanvasMediaCapacity } from "../muse-pool/muse-models.service";
import { buildWorkflowImageTaskId } from "./workflow-image-effect-claim";

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function staleImage(): never {
  throw new AppError("图片任务已变更或尚未结束，请刷新画布查看最新结果", { status: 409, code: "canvas_image_attempt_changed" });
}

/** 独立版本只从已确认终态的原图派生。相同父任务得到同一新身份，由图片提交的 CAS 防止重复受理。 */
async function regenerateImage(c: AppContext, ownerId: string, nodes: Record<string, unknown>[],
  nodeId: string, data: Record<string, unknown>, previousTaskId: unknown) {
  if (typeof data.workflowEffectId !== "string" || !data.workflowRuntimeNodeId || !data.workflowObjectId
    || !data.assetReuseKey || !data.workflowExecutionFamilyId) staleImage();
  const taskId = buildWorkflowImageTaskId({ ownerId, effectId: data.workflowEffectId });
  const success = data.status === "success" || data.status === "succeeded";
  if (previousTaskId !== taskId || data.workflowTaskId !== taskId || (data.taskId || data.imageTaskId) !== taskId
    || (data.imageTaskId && data.imageTaskId !== taskId)
    || (!success && (data.status !== "error" && data.status !== "failed" || data.imageUrl
      || Array.isArray(data.imageResults) && data.imageResults.length))
    || nodes.some(n => record(n.data) && record(n.data.workflowMediaRetry)
      && n.data.workflowMediaRetry.canvasNodeId === nodeId)) staleImage();
  const receipt = await c.env.DB.task_results.findUnique({
    where: { user_id_task_id: { user_id: ownerId, task_id: taskId } },
    select: { status: true, kind: true },
  });
  if (!receipt || receipt.status !== (success ? "succeeded" : "failed")
    || !["text_to_image", "image_edit"].includes(receipt.kind)) staleImage();
  await checkCanvasMediaCapacity(c.env, "image");
  const suffix = "::retry::" + taskId;
  const effectId = data.workflowEffectId.split("::retry::")[0] + suffix;
  const saved = { ...data };
  for (const field of ["taskId", "imageTaskId", "imageUrl", "imageResults", "imagePrimaryIndex", "assetId",
    "materialAssetId", "materialRegisteredImageUrl", "lastError", "error", "errorMessage", "providerStatus",
    "workflowSubmissionState", "workflowSubmissionClaimedAt", "workflowSubmissionAcceptedAt", "workflowMaterializedAt",
    "workflowSubmissionRejectedAt", "workflowSubmissionError", "assetState", "progress"]) delete saved[field];
  return {
    id: nodeId.split("::retry::")[0] + suffix,
    data: { ...saved, status: "idle", workflowPreparedOnly: false, waitForResult: false,
      workflowEffectId: effectId, workflowTaskId: buildWorkflowImageTaskId({ ownerId, effectId }),
      workflowMediaRetry: { mode: "canvas", canvasNodeId: nodeId, taskId, retryKey: taskId } },
  };
}

/** UI 只提交节点标识。使用已授权画布中的冻结参数，不接受调用方覆盖任务身份或引用。 */
export async function preparedMediaArgs(c: AppContext, ownerId: string, flow: unknown, args: unknown, kind: "image" | "video") {
  if (!record(args) || args.node !== undefined || typeof args.nodeId !== "string") return args;
  const visible = projectCanvasMembership(flow);
  const nodes = record(visible) && Array.isArray(visible.nodes) ? visible.nodes.filter(record) : [];
  const node = nodes.find(candidate => candidate.id === args.nodeId);
  const data = record(node) && record(node.data) ? node.data : null;
  const regenerate = kind === "image" && args.previousTaskId !== undefined;
  if (!node || !data || (data.kind !== kind && !(kind === "image" && data.kind === "imageEdit"))
    || data.readOnly || !data.workflowEffectId || typeof data.workflowExecutionId !== "string"
    || (!regenerate && (data.workflowPreparedOnly !== true || data.status !== "idle" || data.workflowSubmissionState
      || data.taskId || data.videoTaskId || data.imageTaskId || data.videoUrl || data.imageUrl
      || [data.videoResults, data.imageResults].some(value => Array.isArray(value) && value.length)))) {
    throw new AppError("素材不在待生成状态，请刷新画布确认结果", { status: 409, code: "prepared_media_not_idle" });
  }
  const family = await getWorkflowExecutionFamilyPageForOwner(c.env.DB, { ownerId, executionId: data.workflowExecutionId, limit: 1 });
  if (!family || family.executionFamilyId !== data.workflowExecutionFamilyId || family.activeExecutionCount > 0) {
    throw new AppError("原工作流尚未结束或素材归属已改变，请刷新画布", { status: 409, code: "prepared_media_family_changed" });
  }
  if (regenerate) {
    const next = await regenerateImage(c, ownerId, nodes, args.nodeId, data, args.previousTaskId);
    return { node: { ...next, type: "taskNode", position: node.position } };
  }
  const { lastError: _lastError, ...saved } = data;
  // 预排 Clip 可能只有模型标识。首次提交时以一次目录快照同时校验时长、模式和引用上限。
  if (kind === "video" && saved.workflowVideoInputMode && saved.generationContract === undefined) {
    try {
      saved.generationContract = await resolveVideoGenerationContract({
        c, videoModel: String(saved.modelKey || saved.videoModel || ""),
      });
    } catch {
      throw new AppError("暂时无法确认所选视频模型的能力，请检查模型是否可用后重试", {
        status: 422, code: "video_generation_contract_unavailable",
      });
    }
  }
  return { node: { id: args.nodeId, type: "taskNode", position: node.position,
    data: { ...saved, mediaTaskExecutionOwner: "canvas_prepared", workflowPreparedOnly: false, waitForResult: false } } };
}
