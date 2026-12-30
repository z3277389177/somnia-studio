import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";
import { preparedMediaArgs } from "./prepared-media-args";
import { buildWorkflowImageTaskId } from "./workflow-image-effect-claim";
import { authorizedImageRetryUrl } from "./workflow-prepared-video-image-retry";

const mocks = vi.hoisted(() => ({ family: vi.fn(), contract: vi.fn(), receipt: vi.fn(), capacity: vi.fn() }));
vi.mock("../execution/execution.family-store", () => ({ getWorkflowExecutionFamilyPageForOwner: mocks.family }));
vi.mock("./video-orchestrator.generation-contract", () => ({ resolveVideoGenerationContract: mocks.contract }));
vi.mock("../muse-pool/muse-models.service", () => ({ checkCanvasMediaCapacity: mocks.capacity }));

const c = { env: { DB: { task_results: { findUnique: mocks.receipt } } } } as unknown as AppContext;
const common = { workflowExecutionId: "run", workflowExecutionFamilyId: "family", workflowEffectId: "effect" };
const taskId = buildWorkflowImageTaskId({ ownerId: "owner", effectId: "effect" });
const source = { id: "card", position: { x: 2, y: 3 }, data: { ...common, kind: "image", status: "error",
  workflowObjectId: "obj", workflowRuntimeNodeId: "step", assetReuseKey: "reuse", workflowTaskId: taskId, taskId,
  prompt: "原图提示", lastError: "超时" } };
const video = { id: "clip", data: { ...common, workflowPreparedOnly: true, status: "idle", kind: "video",
  modelKey: "model", workflowVideoInputMode: "reference_to_video", videoDurationSeconds: 15 } };
const regenerate = (nodes: unknown[] = [source], previousTaskId = taskId) =>
  preparedMediaArgs(c, "owner", { nodes }, { nodeId: source.id, previousTaskId, prompt: "不可覆盖" }, "image");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.family.mockResolvedValue({ executionFamilyId: "family", activeExecutionCount: 0 });
  mocks.receipt.mockResolvedValue({ status: "failed", kind: "text_to_image" });
});

describe("章节独立素材生成", () => {
  it("由已保存的失败任务派生唯一版本，不继承结果和错误，也不接受外部覆盖", async () => {
    const first = await regenerate() as { node: typeof source };
    expect(first).toEqual(await regenerate());
    expect(first.node.id).not.toBe(source.id);
    expect(first.node.data).toMatchObject({ prompt: source.data.prompt, workflowMediaRetry: { canvasNodeId: source.id, taskId } });
    expect(first.node.data.workflowTaskId).not.toBe(taskId);
    expect(first.node.data).not.toHaveProperty("lastError");
    expect(first.node.data).not.toHaveProperty("taskId");
    expect(mocks.receipt).toHaveBeenCalledWith(expect.objectContaining({
      where: { user_id_task_id: { user_id: "owner", task_id: taskId } },
    }));
    await expect(regenerate([source, first.node])).rejects.toMatchObject({ status: 409 });
  });

  it("原执行活跃、任务冲突、无终态、不同归属时均不重提", async () => {
    mocks.family.mockResolvedValueOnce({ executionFamilyId: "family", activeExecutionCount: 1 })
      .mockResolvedValueOnce({ executionFamilyId: "other", activeExecutionCount: 0 });
    await expect(regenerate()).rejects.toMatchObject({ status: 409 });
    await expect(regenerate()).rejects.toMatchObject({ status: 409 });
    await expect(regenerate([source], "different")).rejects.toMatchObject({ status: 409 });
    mocks.receipt.mockResolvedValueOnce(null).mockResolvedValueOnce({ status: "running", kind: "text_to_image" });
    await expect(regenerate()).rejects.toMatchObject({ status: 409 });
    await expect(regenerate()).rejects.toMatchObject({ status: 409 });
    expect(mocks.capacity).not.toHaveBeenCalled();
  });

  it("用新版本替换规划引用时要求同族、同一对象与匹配的前序任务", async () => {
    const original = { ...source, data: { ...source.data, status: "success", imageUrl: "https://example.org/old", assetId: "old" } };
    mocks.receipt.mockResolvedValue({ status: "succeeded", kind: "text_to_image" });
    const { node } = await regenerate([original]) as { node: typeof source };
    expect(node.data).not.toHaveProperty("imageUrl");
    const result = { ...node, data: { ...node.data, status: "success", taskId: node.data.workflowTaskId,
      imageUrl: "https://example.org/new", assetId: "new" } };
    expect(authorizedImageRetryUrl(source.id, [original, result])).toBe(result.data.imageUrl);
    for (const patch of [{ workflowObjectId: "other" }, { workflowExecutionFamilyId: "other" }, { workflowEffectId: "other" }]) {
      expect(authorizedImageRetryUrl(source.id, [original, { ...result, data: { ...result.data, ...patch } }])).toBe("");
    }
  });

  it("预排视频仅在缺少合同时按已保存模型解析，保留原有合同与时长", async () => {
    const contract = { videoModel: "model", supportsReferenceImages: true, maxReferenceImages: 4 };
    mocks.contract.mockResolvedValue(contract);
    const args = { nodeId: "clip", modelKey: "other" };
    const result = await preparedMediaArgs(c, "owner", { nodes: [video] }, args, "video");
    expect(result).toMatchObject({ node: { data: { generationContract: contract, videoDurationSeconds: 15 } } });
    expect(mocks.contract).toHaveBeenCalledWith({ c, videoModel: "model" });
    const frozen = { ...contract, supportsReferenceImages: false };
    const nodes = [{ ...video, data: { ...video.data, generationContract: frozen } }];
    expect(await preparedMediaArgs(c, "owner", { nodes }, args, "video")).toMatchObject({ node: { data: { generationContract: frozen } } });
    expect(mocks.contract).toHaveBeenCalledTimes(1);
  });
});
