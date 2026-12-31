import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryEvidenceCatalog, inspectArtifactDeliveryReport } from './artifact-delivery-report.js';
import type { RemoteToolExecution } from './mcp-gateway.js';
const receipt = { protocolVersion: 'tapcanvas.workflow-execution-receipt/v1', terminal: true, status: 'success', acceptedAsync: false,
  executionId: 'exec', workflowOutputs: [{ ports: { output: { video: ['https://assets.example/movie.mp4'] } } }] };
const executions: RemoteToolExecution[] = [{ name: 'inspect', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 0, outputText: '', structuredOutput: receipt }];
const frozenContract = { version: 2, contractHash: 'hash', delivery: { mode: 'artifact', mediaType: 'video' }, must: [{ id: 'final', statement: 'Complete requested film' }] };
const args = () => ({ expectedDelivery: frozenContract, criteria: [{ requirementId: 'final', evidenceIds: [deliveryEvidenceCatalog(executions)[0]!.evidenceId], rationale: 'The terminal output is the requested complete film after checking source coverage.' }], rationale: 'Checked user scope against full terminal output.' });

test('agent semantic mapping must cite real terminal evidence for all frozen criteria', () => {
  assert.ok(inspectArtifactDeliveryReport({ args: args(), frozenContract, executions }).delivery);
  assert.equal(inspectArtifactDeliveryReport({ args: { ...args(), criteria: [{ requirementId: 'final', evidenceIds: ['invented'], rationale: 'done' }] }, frozenContract, executions }).delivery, null);
  assert.equal(inspectArtifactDeliveryReport({ args: { ...args(), expectedDelivery: { ...frozenContract, must: [] } }, frozenContract, executions }).delivery, null);
});

test('pending receipt and text-only output cannot fulfill media artifact self-check', () => {
  const pending = [{ ...executions[0]!, structuredOutput: { ...receipt, terminal: false, status: 'running', acceptedAsync: true } }];
  assert.deepEqual(deliveryEvidenceCatalog(pending), []);
  assert.equal(inspectArtifactDeliveryReport({ args: args(), frozenContract, executions: pending }).delivery, null);
  const text = [{ ...executions[0]!, structuredOutput: { ...receipt, workflowOutputs: [{ ports: { output: { text: ['all done'] } } }] } }];
  const evidence = deliveryEvidenceCatalog(text)[0]!;
  assert.equal(inspectArtifactDeliveryReport({ args: { ...args(), criteria: [{ requirementId: 'final', evidenceIds: [evidence.evidenceId], rationale: 'done' }] }, frozenContract, executions: text }).delivery, null);
});

test('only the latest receipt for an execution can supply artifact evidence', () => {
  for (const status of ['failed', 'canceled', 'running']) {
    const updated = [...executions, { ...executions[0]!, structuredOutput: { ...receipt, status, terminal: status !== 'running', acceptedAsync: status === 'running' } }];
    assert.deepEqual(deliveryEvidenceCatalog(updated), []);
    assert.equal(inspectArtifactDeliveryReport({ args: args(), frozenContract, executions: updated }).delivery, null);
  }
});

const stateChangeContract = {
  version: 2,
  contractHash: 'sha256:state-change',
  delivery: { mode: 'state_change', mediaType: null, kind: 'canvas_mutation', output: '新建一个未运行的音频节点' },
  must: [{ id: 'create-audio-node', statement: '新建一个未运行的音频节点' }],
};
const patchExecution: RemoteToolExecution = {
  name: 'tapcanvas_flow_patch', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 76,
  outputText: '{"ok":true,"flowId":"flow-1","stats":{"createdNodes":1}}',
  structuredOutput: { ok: true, flowId: 'flow-1', stats: { createdNodes: 1 } },
};

test('successful canvas state_change tool output supplies terminal evidence without a workflow receipt', () => {
  const entries = deliveryEvidenceCatalog([patchExecution]);
  assert.ok(entries.length > 0);
  assert.ok(entries.every((entry) => entry.kind === 'state_change_output'));
  const reportArgs = {
    expectedDelivery: stateChangeContract,
    criteria: [{
      requirementId: 'create-audio-node',
      evidenceIds: [entries[0]!.evidenceId],
      rationale: 'tapcanvas_flow_patch 成功创建了未运行的音频节点。',
    }],
    rationale: '用户只要求建节点，不要求运行。',
  };
  const inspected = inspectArtifactDeliveryReport({ args: reportArgs, frozenContract: stateChangeContract, executions: [patchExecution] });
  assert.ok(inspected.delivery);
  const deliveryEvidence = inspected.delivery?.deliveryEvidence as Array<Record<string, unknown>>;
  assert.ok(deliveryEvidence.length > 0);
  for (const item of deliveryEvidence) {
    assert.equal(item.kind, 'tool_call');
    assert.deepEqual(item.requirementIds, ['create-audio-node']);
    assert.equal(Object.hasOwn(item, 'mediaType'), false);
    for (const value of Object.values(item.attributes as Record<string, unknown>)) {
      assert.ok(value === null || ['string', 'number', 'boolean'].includes(typeof value));
    }
  }
  const verification = inspected.delivery?.deliveryVerification as Record<string, unknown>;
  const criteria = verification.criteria as Array<Record<string, unknown>>;
  assert.ok(criteria.every((criterion) => typeof criterion.reason === 'string' && criterion.reason.length > 0));
});

test('sourceEvidence ids resolve to the same successful execution as catalog ids', () => {
  const reportArgs = (evidenceIds: string[]) => ({
    expectedDelivery: stateChangeContract,
    criteria: [{ requirementId: 'create-audio-node', evidenceIds, rationale: 'tapcanvas_flow_patch 成功创建了未运行的音频节点。' }],
    rationale: '用户只要求建节点，不要求运行。',
  });
  const inspected = inspectArtifactDeliveryReport({ args: reportArgs(['source:0']), frozenContract: stateChangeContract, executions: [patchExecution] });
  assert.ok(inspected.delivery);
  const evidence = inspected.delivery?.deliveryEvidence as Array<Record<string, unknown>>;
  const attributes = evidence[0]?.attributes as Record<string, unknown>;
  // 落到执行 0 在证据目录里的同一条真实终态证据。
  assert.match(String(evidence[0]?.evidenceId), /^state-change:0:/u);
  assert.equal(attributes.sourceKind, 'state_change_output');
  // 混用两套 ID 时，criteria 回写解析后的 ID，保持 Hono 的 evidence ⊆ deliveryEvidence 结构一致。
  const twoMust = { ...stateChangeContract, must: [...stateChangeContract.must, { id: 'not-run', statement: '保持不运行' }] };
  const mixedOk = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: twoMust,
      criteria: [
        { requirementId: 'create-audio-node', evidenceIds: ['state-change:0:["ok"]'], rationale: 'flow_patch ok' },
        { requirementId: 'not-run', evidenceIds: ['source:0'], rationale: 'idle' },
      ],
      rationale: '用户只要求建节点，不要求运行。',
    },
    frozenContract: twoMust, executions: [patchExecution],
  });
  assert.ok(mixedOk.delivery);
  const mixedEvidence = mixedOk.delivery?.deliveryEvidence as Array<Record<string, unknown>>;
  const mixedCriteria = (mixedOk.delivery?.deliveryVerification as Record<string, unknown>).criteria as Array<Record<string, unknown>>;
  assert.deepEqual(mixedCriteria.map((criterion) => criterion.evidenceIds), [['state-change:0:["ok"]'], ['state-change:0:["ok"]']]);
  assert.ok(mixedCriteria.every((criterion) => (criterion.evidenceIds as string[]).every((id) =>
    (mixedEvidence.find((item) => item.evidenceId === id)?.requirementIds as string[]).includes(String(criterion.requirementId)))));
  // 执行序号不在证据目录内（内部工具 / 失败执行 / 越界）仍然视为未知证据。
  const internal: RemoteToolExecution = { ...patchExecution, name: 'record_user_intent' };
  const failed: RemoteToolExecution = { ...patchExecution, status: 'failed' };
  for (const [id, executions] of [['source:0', [internal]], ['source:0', [failed]], ['source:1', [patchExecution]], ['invented', [patchExecution]]] as const) {
    assert.equal(inspectArtifactDeliveryReport({ args: reportArgs([id]), frozenContract: stateChangeContract, executions }).delivery, null, id);
  }
  // 异步媒体回执同样可以按 source:N 引用。
  const imageContract = {
    version: 2, contractHash: 'sha256:async-source',
    delivery: { mode: 'async_artifact', mediaType: 'image', kind: 'keyframe', output: '生成首幕关键帧并落到画布' },
    must: [{ id: 'keyframe', statement: '生成首幕关键帧并落到画布' }],
  };
  const submission: RemoteToolExecution = {
    name: 'tapcanvas_image_generate_to_canvas', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 80,
    outputText: '{"ok":true,"nodeId":"n-1","taskId":"task-1","status":"running","completionBoundary":"submission"}',
    structuredOutput: { ok: true, nodeId: 'n-1', taskId: 'task-1', status: 'running', completionBoundary: 'submission' },
  };
  const asyncInspected = inspectArtifactDeliveryReport({
    args: { expectedDelivery: imageContract, criteria: [{ requirementId: 'keyframe', evidenceIds: ['source:0'], rationale: '生图已受理。' }], rationale: '提交已完成。' },
    frozenContract: imageContract, executions: [submission],
  });
  assert.ok(asyncInspected.delivery);
  assert.equal(((asyncInspected.delivery?.deliveryEvidence as Array<Record<string, unknown>>)[0]?.attributes as Record<string, unknown>).taskId, 'task-1');
});

test('accepted async media submission receipt satisfies async_artifact media self-check', () => {
  const imageContract = {
    version: 2,
    contractHash: 'sha256:async-image',
    delivery: { mode: 'async_artifact', mediaType: 'image', kind: 'keyframe', output: '生成首幕关键帧并落到画布' },
    must: [{ id: 'keyframe', statement: '生成首幕关键帧并落到画布' }],
  };
  const submission: RemoteToolExecution = {
    name: 'tapcanvas_image_generate_to_canvas', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 80,
    outputText: '{"ok":true,"nodeId":"n-1","taskId":"task-1","status":"running","completionBoundary":"submission"}',
    structuredOutput: { ok: true, nodeId: 'n-1', taskId: 'task-1', status: 'running', completionBoundary: 'submission' },
  };
  const entries = deliveryEvidenceCatalog([submission]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.kind, 'async_submission');
  const inspected = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageContract,
      criteria: [{ requirementId: 'keyframe', evidenceIds: [entries[0]!.evidenceId], rationale: '生图已受理并落画布节点，由持久执行器物化。' }],
      rationale: '提交已完成。',
    },
    frozenContract: imageContract,
    executions: [submission],
  });
  assert.ok(inspected.delivery);
  const evidence = inspected.delivery?.deliveryEvidence as Array<Record<string, unknown>>;
  assert.equal((evidence[0]?.attributes as Record<string, unknown>).taskId, 'task-1');
  assert.equal((evidence[0]?.attributes as Record<string, unknown>).nodeId, 'n-1');
  // Hono 工具桥响应把结果放在 data 下，同样必须识别。
  const wrapped: RemoteToolExecution = { ...submission,
    outputText: JSON.stringify({ ok: true, content: '...', data: { ok: true, nodeId: 'n-2', taskId: 'task-2', status: 'running', completionBoundary: 'submission' } }),
    structuredOutput: { ok: true, content: '...', data: { ok: true, nodeId: 'n-2', taskId: 'task-2', status: 'running', completionBoundary: 'submission' } } };
  const wrappedEntries = deliveryEvidenceCatalog([wrapped]);
  assert.equal(wrappedEntries.length, 1);
  assert.equal(wrappedEntries[0]!.taskId, 'task-2');
  assert.equal(wrappedEntries[0]!.nodeId, 'n-2');
  // Wrong media type cannot borrow another media submission.
  const videoContract = { ...imageContract, contractHash: 'sha256:async-video', delivery: { ...imageContract.delivery, mediaType: 'video' } };
  assert.equal(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: videoContract,
      criteria: [{ requirementId: 'keyframe', evidenceIds: [entries[0]!.evidenceId], rationale: 'wrong media' }],
      rationale: '提交已完成。',
    },
    frozenContract: videoContract,
    executions: [submission],
  }).delivery, null);
});

test('failed mutation execution and state-change evidence cannot satisfy media delivery', () => {
  const failed = [{ ...patchExecution, status: 'failed' as const }];
  assert.deepEqual(deliveryEvidenceCatalog(failed), []);
  const mediaContract = {
    version: 2,
    contractHash: 'hash-media',
    delivery: { mode: 'async_artifact', mediaType: 'video' },
    must: [{ id: 'final', statement: 'Complete requested film' }],
  };
  const entries = deliveryEvidenceCatalog([patchExecution]);
  assert.equal(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: mediaContract,
      criteria: [{ requirementId: 'final', evidenceIds: [entries[0]!.evidenceId], rationale: 'Claimed state change as media.' }],
      rationale: 'Checked.',
    },
    frozenContract: mediaContract,
    executions: [patchExecution],
  }).delivery, null);
});
