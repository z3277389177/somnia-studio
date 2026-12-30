import { readFirstImageResult } from "../material/material.image-source";

type CanvasImageNode = Readonly<{ id: string; data: Readonly<Record<string, unknown>> }>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Resolve an unsubmitted video's planned image handle through exact persisted retry receipts. */
export function authorizedImageRetryUrl(plannedNodeId: string, canvasNodes: readonly CanvasImageNode[]): string {
  const imageNodes = canvasNodes.filter((node) => node.data.kind === "image" || node.data.kind === "imageEdit");
  const byId = new Map(imageNodes.map((node) => [node.id, node] as const));
  const planned = byId.get(plannedNodeId);
  if (!planned) return "";
  const familyId = text(planned.data.workflowExecutionFamilyId);
  const assetReuseKey = text(planned.data.assetReuseKey);
  if (!familyId || !assetReuseKey) return "";

  const visited = new Set<string>();
  let parent = planned;
  let latest = "";
  while (!visited.has(parent.id)) {
    visited.add(parent.id);
    const parentTaskId = text(parent.data.taskId) || text(parent.data.imageTaskId);
    const parentRuntimeNodeId = text(parent.data.workflowRuntimeNodeId);
    const failed = ["error", "failed"].includes(text(parent.data.status)) && !readFirstImageResult(parent.data);
    if (!parentTaskId || !parentRuntimeNodeId || (!failed && parent.data.status !== "success")) break;
    const children = imageNodes.filter(child => {
      const authorization = child.data.workflowMediaRetry;
      if (!authorization || typeof authorization !== "object" || Array.isArray(authorization)) return false;
      const retry = authorization as Record<string, unknown>;
      const retryKey = text(retry.retryKey);
      if (text(retry.canvasNodeId) !== parent.id || text(retry.taskId) !== parentTaskId
        || !retryKey || !child.id.endsWith(`::retry::${retryKey}`)
        || text(child.data.workflowRuntimeNodeId) !== parentRuntimeNodeId
        || text(child.data.workflowExecutionFamilyId) !== familyId
        || text(child.data.assetReuseKey) !== assetReuseKey
        || text(child.data.workflowObjectId) !== text(planned.data.workflowObjectId)) return false;
      if (retry.mode === "canvas") {
        const effect = text(parent.data.workflowEffectId);
        return !!effect && retryKey === parentTaskId && parent.data.workflowTaskId === parentTaskId
          && child.data.workflowEffectId === effect.split("::retry::")[0] + "::retry::" + retryKey;
      }
      const nodeId = text(retry.nodeId);
      const itemId = text(retry.itemId);
      const runtimeId = retry.executionMode === "each" && nodeId && itemId
        ? `${nodeId}::item::${encodeURIComponent(itemId)}` : retry.executionMode === "once" ? nodeId : "";
      return failed && retry.executorRef === "tapcanvas.image.generate/v1" && runtimeId === parentRuntimeNodeId;
    });
    if (!children.length) break;
    if (children.length !== 1 || visited.has(children[0]!.id)) return "";
    parent = children[0]!;
    if (parent.data.status === "success") {
      const result = readFirstImageResult(parent.data);
      if (!result?.url || !(text(parent.data.assetId) || result.assetId)) return "";
      latest = result.url;
    }
  }
  return latest;
}
