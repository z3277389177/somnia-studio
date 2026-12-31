import assert from "node:assert/strict";
import test from "node:test";

import { buildHarnessDeliveryClosure } from "./delivery-contract.js";

const responseContract = {
  version: 2,
  contractHash: "sha256:identity-contract",
  delivery: {
    mode: "response",
    mediaType: null,
    kind: "answer",
    output: "回答助手身份",
  },
  must: [{ id: "must:identity", statement: "说明助手身份" }],
  unresolved: [],
};

test("binds a completed response-mode turn to the exact final response", () => {
  const closure = buildHarnessDeliveryClosure({
    turnContext: {
      logicalTaskId: "turn-1",
      userIntentContract: responseContract,
    },
    deliveryReport: { expectedDelivery: responseContract, taskSummary: {}, requirementIds: ['must:identity'],
      successCriteria: ['说明助手身份'], rationale: 'Checked the response' },
    text: "我是小T。",
    harnessCompleted: true,
    exitedAt: "2026-08-31T04:00:00.000Z",
  });

  assert.equal(closure.succeeded, true);
  assert.deepEqual(closure.runOutcome, {
    version: 1,
    terminal: true,
    status: "succeeded",
    reason: "delivery_verified",
  });
  const terminalDelivery = closure.runtime.terminalDelivery as Record<string, unknown>;
  const evidence = terminalDelivery.deliveryEvidence as Array<Record<string, unknown>>;
  assert.match(String((evidence[0]?.attributes as Record<string, unknown>).sha256), /^[a-f0-9]{64}$/u);
});

test("verifies a non-media state_change response after a successful canvas mutation", () => {
  const stateChangeContract = {
    version: 2,
    contractHash: "sha256:state-change-contract",
    delivery: {
      mode: "state_change",
      mediaType: null,
      kind: "canvas_doubao_voice_audio_node",
      output: "在当前画布新建一个未运行的音频节点",
    },
    must: [{ id: "create-audio-node", statement: "在当前画布新建一个音频节点" }],
    unresolved: [],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: {
      logicalTaskId: "turn-state-change",
      userIntentContract: stateChangeContract,
    },
    deliveryReport: {
      expectedDelivery: stateChangeContract,
      taskSummary: {},
      requirementIds: ["create-audio-node"],
      successCriteria: ["在当前画布新建一个音频节点"],
      rationale: "节点已通过 tapcanvas_flow_patch 创建且保持未运行。",
    },
    text: "已创建音频节点，尚未运行。",
    harnessCompleted: true,
    exitedAt: "2026-12-31T05:00:00.000Z",
    remoteExecutions: [{
      name: "tapcanvas_flow_patch",
      args: { createNodes: [] },
      startedAt: "2026-12-31T04:59:59.000Z",
      finishedAt: "2026-12-31T05:00:00.000Z",
      durationMs: 76,
      status: "succeeded",
      outputText: "{\"ok\":true,\"flowId\":\"flow-1\"}",
      structuredOutput: { ok: true, flowId: "flow-1" },
    }],
  });

  assert.equal(closure.succeeded, true);
  assert.equal(closure.runOutcome.reason, "delivery_verified");
  const terminalDelivery = closure.runtime.terminalDelivery as Record<string, unknown>;
  const verification = terminalDelivery.deliveryVerification as Record<string, unknown>;
  assert.match(JSON.stringify(verification.criteria), /state_change/u);
});

test("still rejects a state_change response without a successful mutation tool execution", () => {
  const stateChangeContract = {
    version: 2,
    contractHash: "sha256:state-change-no-tool",
    delivery: { mode: "state_change", mediaType: null, kind: "canvas_mutation", output: "写入画布" },
    must: [{ id: "create-audio-node", statement: "在当前画布新建一个音频节点" }],
    unresolved: [],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-state-change-no-tool", userIntentContract: stateChangeContract },
    deliveryReport: {
      expectedDelivery: stateChangeContract,
      taskSummary: {},
      requirementIds: ["create-audio-node"],
      successCriteria: ["在当前画布新建一个音频节点"],
      rationale: "声称已完成。",
    },
    text: "已经建好了。",
    harnessCompleted: true,
  });

  assert.equal(closure.succeeded, false);
  assert.equal(closure.runOutcome.reason, "delivery_verification_missing");
});

test("refuses to manufacture success for an executable delivery from response text", () => {
  const closure = buildHarnessDeliveryClosure({
    turnContext: {
      logicalTaskId: "turn-2",
      userIntentContract: {
        ...responseContract,
        delivery: {
          mode: "state_change",
          mediaType: null,
          kind: "canvas_mutation",
          output: "写入画布",
        },
      },
    },
    text: "我已经写入画布。",
    harnessCompleted: true,
  });

  assert.equal(closure.succeeded, false);
  assert.equal(closure.runtime.terminalDelivery, undefined);
  assert.equal(closure.runOutcome.reason, "delivery_verification_missing");
});

test("verifies a response that reports unresolved blockers blocking an artifact delivery", () => {
  const blockedContract = {
    version: 2,
    contractHash: "sha256:blocked-artifact",
    delivery: {
      mode: "async_artifact",
      mediaType: "video",
      kind: "video_nodes",
      output: "创建可手动生成的视频节点",
    },
    must: [{ id: "only_video_nodes", statement: "只创建可手动生成的视频节点" }],
    unresolved: ["偏好模型不在本轮实时目录中"],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-blocked", userIntentContract: blockedContract },
    deliveryReport: {
      expectedDelivery: blockedContract,
      taskSummary: {},
      requirementIds: ["only_video_nodes"],
      successCriteria: ["只创建可手动生成的视频节点"],
      rationale: "Reported the blocking conflict without executing side effects.",
    },
    text: "无法提交：账号偏好模型不在实时目录中，请确认目录内规格。",
    harnessCompleted: true,
    exitedAt: "2026-08-31T04:00:00.000Z",
  });

  assert.equal(closure.succeeded, true);
  assert.deepEqual(closure.runOutcome, {
    version: 1,
    terminal: true,
    status: "succeeded",
    reason: "delivery_verified",
  });
  const terminalDelivery = closure.runtime.terminalDelivery as Record<string, unknown>;
  assert.equal((terminalDelivery.expectedDelivery as Record<string, unknown>).contractHash, "sha256:blocked-artifact");
  const verification = terminalDelivery.deliveryVerification as Record<string, unknown>;
  assert.equal(verification.status, "satisfied");
  assert.match(JSON.stringify(verification.criteria), /unresolved blockers/u);
});

test("verifies a clarification response contract that freezes mode=response with unresolved blockers", () => {
  const clarificationContract = {
    version: 2,
    contractHash: "sha256:clarification-response",
    delivery: {
      mode: "response",
      mediaType: null,
      kind: "clarification",
      output: "说明参考图当前不可验证并请用户确认创作方向",
    },
    must: [{ id: "report-blockers", statement: "明确说明阻塞并请用户确认" }],
    unresolved: ["参考图没有可验证的节点或资产 ID"],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-clarification", userIntentContract: clarificationContract },
    deliveryReport: {
      expectedDelivery: clarificationContract,
      taskSummary: {},
      requirementIds: ["report-blockers"],
      successCriteria: ["明确说明阻塞并请用户确认"],
      rationale: "报告阻塞并请求用户确认。",
    },
    text: "暂时读不到这张参考图，请确认创作方向。",
    harnessCompleted: true,
    exitedAt: "2026-12-31T07:15:49.000Z",
  });

  assert.equal(closure.succeeded, true);
  assert.equal(closure.runOutcome.reason, "delivery_verified");
  const terminalDelivery = closure.runtime.terminalDelivery as Record<string, unknown>;
  const verification = terminalDelivery.deliveryVerification as Record<string, unknown>;
  assert.equal(verification.status, "satisfied");
  assert.match(JSON.stringify(verification.criteria), /unresolved blockers/u);
});

test("verifies an async_artifact contract from a durable async media submission receipt", () => {
  const imageContract = {
    version: 2,
    contractHash: "sha256:async-image",
    delivery: { mode: "async_artifact", mediaType: "image", kind: "keyframe", output: "生成首幕关键帧并落到画布" },
    must: [{ id: "keyframe", statement: "生成首幕关键帧并落到画布" }],
    unresolved: [],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-async-image", userIntentContract: imageContract },
    text: "首幕关键帧已提交生成并落到画布，节点完成物化后会显示在画布上。",
    harnessCompleted: true,
    exitedAt: "2026-12-31T07:49:00.000Z",
    remoteExecutions: [{
      name: "tapcanvas_image_generate_to_canvas",
      args: {},
      startedAt: "2026-12-31T07:43:14.000Z",
      finishedAt: "2026-12-31T07:43:14.900Z",
      durationMs: 900,
      status: "succeeded",
      outputText: '{"ok":true,"nodeId":"n-1","taskId":"task-1","status":"running","completionBoundary":"submission"}',
      structuredOutput: { ok: true, nodeId: "n-1", taskId: "task-1", status: "running", completionBoundary: "submission" },
    }],
  });
  assert.equal(closure.succeeded, true);
  assert.equal(closure.runOutcome.reason, "tool_delivery_verified");
  const terminalDelivery = closure.runtime.terminalDelivery as Record<string, unknown>;
  assert.equal((terminalDelivery.expectedDelivery as Record<string, unknown>).contractHash, "sha256:async-image");
  const verification = terminalDelivery.deliveryVerification as Record<string, unknown>;
  assert.equal(verification.status, "satisfied");
});

test("still requires a verified report for an unresolved blocker response", () => {
  const blockedContract = {
    version: 2,
    contractHash: "sha256:blocked-artifact",
    delivery: {
      mode: "async_artifact",
      mediaType: "video",
      kind: "video_nodes",
      output: "创建可手动生成的视频节点",
    },
    must: [{ id: "only_video_nodes", statement: "只创建可手动生成的视频节点" }],
    unresolved: ["偏好模型不在本轮实时目录中"],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-blocked-no-report", userIntentContract: blockedContract },
    text: "无法提交：账号偏好模型不在实时目录中，请确认目录内规格。",
    harnessCompleted: true,
  });

  assert.equal(closure.succeeded, false);
  assert.equal(closure.runOutcome.reason, "delivery_verification_missing");
});

test("does not verify an artifact delivery from prose when no blockers are recorded", () => {
  const contract = {
    version: 2,
    contractHash: "sha256:unblocked-artifact",
    delivery: {
      mode: "async_artifact",
      mediaType: "video",
      kind: "video_nodes",
      output: "创建可手动生成的视频节点",
    },
    must: [{ id: "only_video_nodes", statement: "只创建可手动生成的视频节点" }],
    unresolved: [],
  };
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-unblocked-artifact", userIntentContract: contract },
    deliveryReport: {
      expectedDelivery: contract,
      taskSummary: {},
      requirementIds: ["only_video_nodes"],
      successCriteria: ["只创建可手动生成的视频节点"],
      rationale: "Claimed response delivery.",
    },
    text: "我已经创建好了视频节点。",
    harnessCompleted: true,
  });

  assert.equal(closure.succeeded, false);
  assert.equal(closure.runOutcome.reason, "delivery_verification_missing");
});

test("projects an incomplete Harness turn as an explicit failed physical exit", () => {
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-3" },
    text: "",
    harnessCompleted: false,
  });

  assert.equal(closure.succeeded, false);
  assert.equal(closure.runOutcome.reason, "deepseek_harness_turn_incomplete");
});

test("verifies an exact user response from a terminal standard workflow output", () => {
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-workflow-response" },
    text: "固定工作流回复",
    harnessCompleted: true,
    exitedAt: "2026-08-31T08:00:00.000Z",
    remoteExecutions: [{
      name: "tapcanvas_equipped_workflow_run",
      args: { idempotencyKey: "stable-key" },
      startedAt: "2026-08-31T07:59:59.000Z",
      finishedAt: "2026-08-31T08:00:00.000Z",
      durationMs: 1_000,
      status: "succeeded",
      outputText: "workflow receipt",
      structuredOutput: {
        ok: true,
        data: {
          protocolVersion: "tapcanvas.workflow-execution-receipt/v1",
          executionId: "execution-1",
          status: "success",
          terminal: true,
          workflowOutputs: [{
            nodeId: "output-1",
            ports: { output: { text: ["固定工作流回复"] } },
            artifacts: [],
          }],
        },
      },
    }],
  });

  assert.equal(closure.succeeded, true);
  assert.equal(closure.runOutcome.reason, "delivery_verified");
  const terminalDelivery = closure.runtime.terminalDelivery as Record<string, unknown>;
  const evidence = terminalDelivery.deliveryEvidence as Array<Record<string, unknown>>;
  assert.deepEqual(evidence.map((item) => item.kind), ["tool_call", "final_response"]);
});

test("rejects a response that differs from the terminal workflow output", () => {
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: "turn-workflow-mismatch" },
    text: "被改写的回复",
    harnessCompleted: true,
    remoteExecutions: [{
      name: "tapcanvas_equipped_workflow_run",
      args: {},
      startedAt: "2026-08-31T07:59:59.000Z",
      finishedAt: "2026-08-31T08:00:00.000Z",
      durationMs: 1_000,
      status: "succeeded",
      outputText: "workflow receipt",
      structuredOutput: {
        protocolVersion: "tapcanvas.workflow-execution-receipt/v1",
        executionId: "execution-2",
        status: "success",
        terminal: true,
        workflowOutputs: [{ ports: { output: { text: ["原始回复"] } } }],
      },
    }],
  });

  assert.equal(closure.succeeded, false);
  assert.equal(closure.runOutcome.reason, "delivery_verification_missing");
});

test('preserves the upstream failure message instead of reporting an unexplained incomplete turn', () => {
  const message = '403: {"code":"pre_consume_token_quota_failed","message":"token quota is not enough"}';
  const closure = buildHarnessDeliveryClosure({
    turnContext: { logicalTaskId: 'failed-provider-turn' }, text: '', harnessCompleted: false,
    termination: { kind: 'error', error: { code: 'AUTH', message } },
  });
  assert.equal(closure.succeeded, false);
  assert.equal(closure.runOutcome.reason, 'deepseek_harness_provider_error');
  assert.equal(closure.runOutcome.message, message);
  assert.equal(closure.completion.rationale, message);
});
