import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { characterIdentityBoardSpecToolSchema } from "../ai/tool-schemas";
import { parseCharacterIdentityBoardSpec } from "../execution/execution.character-identity-contract";
import * as imageGenerationRuntime from "./agents-tool-bridge.generate-image-to-canvas";

const completeIdentityBoard = {
  layout: "identity_board_four_view",
  faceViews: ["front", "profile"],
  fullBodyViews: ["front", "back"],
  crossViewConsistency: true,
  referenceRoleIsolation: true,
  neutralReferenceBackground: true,
  readableTextVisible: true,
  brandingVisible: false,
  neutralBaseState: true,
  canonicalNameVisible: false,
  ipSafeOriginal: true,
} as const;

describe("character identity board runtime contract", () => {
  it("does not expose a Hono runtime quality gate for identity-board generation", () => {
    expect(imageGenerationRuntime).not.toHaveProperty("assertCharacterIdentityBoardContract");
  });

  it("accepts the same identity board that the execution-side parser accepts", () => {
    expect(parseCharacterIdentityBoardSpec(completeIdentityBoard, "identityBoardSpec")).toEqual(completeIdentityBoard);
    const toolEnums = characterIdentityBoardSpecToolSchema.properties;
    for (const [key, value] of Object.entries(completeIdentityBoard)) {
      const property = (toolEnums as unknown as Record<string, { enum?: unknown[]; items?: { enum?: unknown[] } }>)[key];
      if (Array.isArray(value)) expect(property?.items?.enum).toEqual(value);
      else expect(property?.enum).toEqual([value]);
    }
  });

  it("keeps the model-visible tool schema aligned with the runtime contract", () => {
    expect(characterIdentityBoardSpecToolSchema.properties.layout.enum).toEqual([
      "identity_board_four_view",
    ]);
    expect(characterIdentityBoardSpecToolSchema.properties.faceViews.items.enum).toEqual([
      "front",
      "profile",
    ]);
    expect(characterIdentityBoardSpecToolSchema.properties.fullBodyViews.items.enum).toEqual([
      "front",
      "back",
    ]);
    expect(characterIdentityBoardSpecToolSchema.properties).not.toHaveProperty("bodyProportion");
    expect(characterIdentityBoardSpecToolSchema.properties).not.toHaveProperty("renderingMode");
    expect(characterIdentityBoardSpecToolSchema.properties).not.toHaveProperty("lens");
    expect(characterIdentityBoardSpecToolSchema.required).toEqual(
      expect.arrayContaining([
        "faceViews",
        "crossViewConsistency",
        "referenceRoleIsolation",
        "neutralReferenceBackground",
        "readableTextVisible",
        "brandingVisible",
      ]),
    );
  });

  it("documents the single-track source-grounded contract in the authoritative agents skill", async () => {
    const skillDoc = await fs.readFile(
      path.resolve(
        process.cwd(),
        "../agents-cli/skills/tapcanvas-character-card/SKILL.md",
      ),
      "utf8",
    );

    expect(skillDoc).toContain("角色卡与群演选角视觉参考生成方法论的唯一权威");
    expect(skillDoc).toContain("identity_board_four_view");
    expect(skillDoc).toContain("正面脸、侧面脸、正面全身、背面全身");
    expect(skillDoc).toContain("参考图各自只负责身份、布局、内容或风格");
    expect(skillDoc).toContain("不强制九头身、真人写实、特定镜头焦段");
    expect(skillDoc).not.toContain("活人感随机池");
    expect(skillDoc).not.toContain("same face / sibling resemblance");
  });
});
