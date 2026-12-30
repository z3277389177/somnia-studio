import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowRow } from "../flow/flow.repo";
import type { AppContext } from "../../types";
import { AppError } from "../../middleware/error";
import { extractLastFrameToImage } from "./agents-tool-bridge.extract-last-frame";

const dependencies = vi.hoisted(() => ({
  createAssetRow: vi.fn(),
  createObjectStorageClientFromConfig: vi.fn(),
  resolveObjectStorageConfig: vi.fn(),
}));

vi.mock("../asset/asset.repo", () => ({
  createAssetRow: dependencies.createAssetRow,
}));

vi.mock("../asset/rustfs.client", () => ({
  createObjectStorageClientFromConfig:
    dependencies.createObjectStorageClientFromConfig,
  resolveObjectStorageConfig: dependencies.resolveObjectStorageConfig,
}));

function makeRow(nodes: Array<Record<string, unknown>>): FlowRow {
  return {
    id: "flow-1",
    name: "Flow",
    data: JSON.stringify({ nodes, edges: [] }),
    owner_id: "user-1",
    project_id: "project-1",
    created_at: "2026-05-31T00:00:00.000Z",
    updated_at: "2026-05-31T00:00:00.000Z",
  };
}

describe("extractLastFrameToImage input resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dependencies.resolveObjectStorageConfig.mockReturnValue(undefined);
  });

  it("throws missing-video when neither videoUrl nor a resolvable node is given", async () => {
    const err = await extractLastFrameToImage({
      c: { env: {} } as AppContext,
      ownerId: "user-1",
      row: makeRow([]),
      bodyArgs: {},
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("agents_tool_extract_frame_missing_video");
  });

  it("throws missing-video when the referenced node has no videoUrl", async () => {
    const err = await extractLastFrameToImage({
      c: { env: {} } as AppContext,
      ownerId: "user-1",
      row: makeRow([{ id: "n1", type: "taskNode", data: { kind: "video" } }]),
      bodyArgs: { nodeId: "n1" },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("agents_tool_extract_frame_missing_video");
  });

  it("resolves a video url from node data before any ffmpeg work", async () => {
    // With a resolvable videoUrl the missing-video gate must pass; depending on
    // whether object storage env is present the next failure is either the
    // storage check or the (unreachable example URL) download/ffmpeg step —
    // both prove the nodeId -> data.videoUrl resolution path executed.
    const err = await extractLastFrameToImage({
      c: { env: {} } as AppContext,
      ownerId: "user-1",
      row: makeRow([
        {
          id: "n1",
          type: "taskNode",
          data: { kind: "video", videoUrl: "https://example.invalid/clip.mp4" },
        },
      ]),
      bodyArgs: { nodeId: "n1" },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).not.toBe("agents_tool_extract_frame_missing_video");
    expect([
      "agents_tool_extract_frame_storage_unconfigured",
      "agents_tool_extract_frame_failed",
    ]).toContain((err as AppError).code);
  });
});
