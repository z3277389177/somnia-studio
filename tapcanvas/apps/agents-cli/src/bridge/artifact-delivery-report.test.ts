import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryEvidenceCatalog, inspectArtifactDeliveryReport, verifiedAsyncMediaSubmissionDelivery } from './artifact-delivery-report.js';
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

const batchImageContract = {
  version: 2,
  contractHash: 'sha256:batch-image',
  delivery: { mode: 'async_artifact', mediaType: 'image', kind: 'scene_and_character_references', output: '批量生成三张参考图并落到画布' },
  must: [
    { id: 'scene', statement: '生成场景参考图并落到画布' },
    { id: 'dekan', statement: '生成德坎参考图并落到画布' },
    { id: 'theresia', statement: '生成特蕾西娅参考图并落到画布' },
  ],
};

const batchImageExecution: RemoteToolExecution = {
  name: 'tapcanvas_image_generate_to_canvas', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 900,
  outputText: '{"ok":true,"batch":true,"count":3,"succeeded":3,"completionBoundary":"submission"}',
  structuredOutput: {
    ok: true,
    content: '{"ok":true,"batch":true,"count":3,"succeeded":3,"completionBoundary":"submission"}',
    data: {
      ok: true, batch: true, flowId: 'flow-1', updatedAt: '2026-12-31T14:53:18.504Z', count: 3, succeeded: 3,
      completionBoundary: 'submission',
      results: [
        { index: 0, ok: true, nodeId: 'node-1', taskId: 'task-1', imageUrl: '', status: 'running' },
        { index: 1, ok: true, nodeId: 'node-2', taskId: 'task-2', imageUrl: '', status: 'running' },
        { index: 2, ok: true, nodeId: 'node-3', taskId: 'task-3', imageUrl: '', status: 'running' },
      ],
    },
  },
};

test('generate_advanced batch receipts expose one async_submission per node and pass media self-check', () => {
  const entries = deliveryEvidenceCatalog([batchImageExecution]);
  assert.deepEqual(entries.map((entry) => entry.evidenceId), ['async-submission:0:0', 'async-submission:0:1', 'async-submission:0:2']);
  assert.deepEqual(entries.map((entry) => entry.nodeId), ['node-1', 'node-2', 'node-3']);
  assert.ok(entries.every((entry) => entry.kind === 'async_submission' && entry.mediaType === 'image'
    && entry.completionBoundary === 'submission' && entry.sourceRef === 'tool:0'));
  const inspected = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: batchImageContract,
      criteria: [
        { requirementId: 'scene', evidenceIds: [entries[0]!.evidenceId], rationale: '场景参考图已受理并落到画布节点。' },
        { requirementId: 'dekan', evidenceIds: [entries[1]!.evidenceId], rationale: '德坎参考图已受理并落到画布节点。' },
        { requirementId: 'theresia', evidenceIds: [entries[2]!.evidenceId], rationale: '特蕾西娅参考图已受理并落到画布节点。' },
      ],
      rationale: '批量生图三张均已受理并持久化节点与任务回执。',
    },
    frozenContract: batchImageContract,
    executions: [batchImageExecution],
  });
  assert.ok(inspected.delivery);
  const evidence = inspected.delivery?.deliveryEvidence as Array<Record<string, unknown>>;
  assert.equal(evidence.length, 3);
  const attributes = evidence.map((item) => item.attributes as Record<string, unknown>);
  assert.deepEqual(attributes.map((item) => item.nodeId), ['node-1', 'node-2', 'node-3']);
  assert.deepEqual(attributes.map((item) => item.taskId), ['task-1', 'task-2', 'task-3']);
  assert.ok(attributes.every((item) => item.mediaType === 'image' && item.completionBoundary === 'submission'));
  assert.ok(evidence.every((item) => item.kind === 'tool_call' && (item.requirementIds as string[]).length > 0));
  // source:N 也可指向批量回执所在执行，复写后保持 criteria 与 deliveryEvidence 一致。
  const sourceInspected = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: batchImageContract,
      criteria: [
        { requirementId: 'scene', evidenceIds: ['source:0'], rationale: '批量提交已受理。' },
        { requirementId: 'dekan', evidenceIds: ['source:0'], rationale: '批量提交已受理。' },
        { requirementId: 'theresia', evidenceIds: ['source:0'], rationale: '批量提交已受理。' },
      ],
      rationale: '批量生图三张均已受理。',
    },
    frozenContract: batchImageContract,
    executions: [batchImageExecution],
  });
  assert.ok(sourceInspected.delivery);
  const sourceCriteria = (sourceInspected.delivery?.deliveryVerification as Record<string, unknown>).criteria as Array<Record<string, unknown>>;
  assert.ok(sourceCriteria.every((criterion) => (criterion.evidenceIds as string[]).every((id) => id === 'async-submission:0:0')));
  // 无 report_delivery 时的兜底路径同样识别批量回执。
  assert.ok(verifiedAsyncMediaSubmissionDelivery({ contract: batchImageContract, executions: [batchImageExecution] }));
});

test('batch media submission without real task/node receipts cannot satisfy media delivery', () => {
  const partial: RemoteToolExecution = {
    ...batchImageExecution,
    structuredOutput: {
      ok: true, content: '...',
      data: {
        ok: true, batch: true, completionBoundary: 'submission', count: 3, succeeded: 1,
        results: [
          { index: 0, ok: true, nodeId: 'node-1', taskId: '', imageUrl: '', status: 'running' },
          { index: 1, ok: false, error: 'upstream rejected' },
          { index: 2, ok: true, nodeId: 'node-3', status: 'running' },
        ],
      },
    },
  };
  assert.deepEqual(deliveryEvidenceCatalog([partial]), []);
  assert.equal(verifiedAsyncMediaSubmissionDelivery({ contract: batchImageContract, executions: [partial] }), null);
  const failed: RemoteToolExecution = { ...batchImageExecution, status: 'failed' };
  assert.deepEqual(deliveryEvidenceCatalog([failed]), []);
  const rejected: RemoteToolExecution = {
    ...batchImageExecution,
    structuredOutput: { ok: true, content: '...', data: { ok: false, batch: true, completionBoundary: 'submission', results: [{ index: 0, ok: true, nodeId: 'node-1', taskId: 'task-1', status: 'running' }] } },
  };
  assert.deepEqual(deliveryEvidenceCatalog([rejected]), []);
});

const reconcileImageExecution: RemoteToolExecution = {
  name: 'tapcanvas_image_reconcile', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 320,
  outputText: '{"ok":true,"reconciled":1,"failed":0,"stillRunning":0,"details":[{"nodeId":"node-1","taskId":"task-1","status":"success"}]}',
  structuredOutput: {
    ok: true,
    content: '{"ok":true,"reconciled":1,"failed":0,"stillRunning":0,"details":[{"nodeId":"node-1","taskId":"task-1","status":"success"}]}',
    data: { ok: true, reconciled: 1, failed: 0, stillRunning: 0, details: [{ nodeId: 'node-1', taskId: 'task-1', status: 'success' }] },
  },
};

const materialSyncExecution: RemoteToolExecution = {
  name: 'tapcanvas_material_assets_sync', args: {}, status: 'succeeded', startedAt: '', finishedAt: '', durationMs: 180,
  outputText: '{"ok":true,"syncedCount":1,"failedCount":0}',
  structuredOutput: {
    ok: true,
    content: '{"ok":true,"syncedCount":1,"failedCount":0,"results":[{"nodeId":"node-1","kind":"scene","name":"边境杂货店","status":"synced","assetId":"asset-1","reason":"existing_canonical"}]}',
    data: {
      ok: true, projectId: 'project-1', flowId: 'flow-1', syncedCount: 1, canvasAuthoritativeCount: 0, failedCount: 0,
      results: [{ nodeId: 'node-1', kind: 'scene', name: '边境杂货店', status: 'synced', assetId: 'asset-1', reason: 'existing_canonical' }],
    },
  },
};

const imageReconcileContract = {
  version: 2,
  contractHash: 'sha256:image-reconcile',
  delivery: { mode: 'async_artifact', mediaType: 'image', kind: 'scene_and_character_references', output: '生成场景参考图并落到画布' },
  must: [{ id: 'scene', statement: '生成场景参考图并落到画布' }],
};

const reconcileEntriesFor = (execution: RemoteToolExecution) => deliveryEvidenceCatalog([execution]);
const findStateChangeEntry = (entries: ReturnType<typeof deliveryEvidenceCatalog>, path: string) =>
  entries.find((entry) => JSON.stringify(entry.path) === path)!;

test('successful reconcile and material sync receipts satisfy media delivery without absolute HTTP(S) URL', () => {
  const entries = reconcileEntriesFor(reconcileImageExecution);
  const nodeIdEntry = findStateChangeEntry(entries, '["data","details",0,"nodeId"]');
  const statusEntry = findStateChangeEntry(entries, '["data","details",0,"status"]');
  const nodeIdEvidenceId = String(nodeIdEntry.evidenceId);
  const statusEvidenceId = String(statusEntry.evidenceId);
  assert.ok(nodeIdEvidenceId.startsWith('state-change:0:') && statusEvidenceId.startsWith('state-change:0:'));
  const inspected = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [nodeIdEvidenceId, statusEvidenceId], rationale: 'reconcile 确认节点 node-1 已生成成功。' }],
      rationale: '场景参考图已真实生成并落库。',
    },
    frozenContract: imageReconcileContract,
    executions: [reconcileImageExecution],
  });
  assert.ok(inspected.delivery);
  assert.ok(verifiedAsyncMediaSubmissionDelivery({ contract: imageReconcileContract, executions: [reconcileImageExecution] }));
  const transport = inspected.delivery?.deliveryEvidence as Array<Record<string, unknown>>;
  assert.ok(transport.length > 0);
  for (const item of transport) {
    assert.equal(item.kind, 'tool_call');
    for (const value of Object.values(item.attributes as Record<string, unknown>)) {
      assert.ok(value === null || ['string', 'number', 'boolean'].includes(typeof value));
    }
  }
  // 同一轮 trace：reconcile 成功回执 + 素材同步 assetId 回执。
  const syncEntries = deliveryEvidenceCatalog([reconcileImageExecution, materialSyncExecution]);
  const syncContent = syncEntries.find((entry) => entry.evidenceId === 'state-change:1:["content"]')!;
  const traceInspected = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [nodeIdEvidenceId, statusEvidenceId, String(syncContent.evidenceId)], rationale: 'reconcile 成功且素材已同步为 asset-1。' }],
      rationale: '场景参考图已真实生成并落库、同步素材。',
    },
    frozenContract: imageReconcileContract,
    executions: [reconcileImageExecution, materialSyncExecution],
  });
  assert.ok(traceInspected.delivery);
  // 仅引用素材同步的 synced + assetId 回执同样成立。
  const syncOnlyEntries = deliveryEvidenceCatalog([materialSyncExecution]);
  const syncAssetEntry = findStateChangeEntry(syncOnlyEntries, '["data","results",0,"assetId"]');
  const syncOnly = inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [String(syncAssetEntry.evidenceId)], rationale: '素材同步返回真实 assetId。' }],
      rationale: '场景参考图已同步为真实素材资产。',
    },
    frozenContract: imageReconcileContract,
    executions: [materialSyncExecution],
  });
  assert.ok(syncOnly.delivery);
});

test('terminal media receipts accept durable local /assets locators and video reconcile success', () => {
  const localReconcile: RemoteToolExecution = {
    ...reconcileImageExecution,
    structuredOutput: {
      ok: true, content: '...',
      data: { ok: true, reconciled: 1, failed: 0, stillRunning: 0, details: [{ nodeId: 'node-local', status: 'success', imageUrl: '/assets/local/generated-1.png' }] },
    },
  };
  const localEntry = reconcileEntriesFor(localReconcile).find((entry) => JSON.stringify(entry.path) === '["data","details",0,"imageUrl"]')!;
  assert.ok(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [String(localEntry.evidenceId)], rationale: 'reconcile 返回持久本地 /assets 路径。' }],
      rationale: '场景参考图已生成到本地持久资产目录。',
    },
    frozenContract: imageReconcileContract,
    executions: [localReconcile],
  }).delivery);
  const localWorkflow: RemoteToolExecution = {
    ...executions[0]!,
    structuredOutput: { ...receipt, workflowOutputs: [{ ports: { output: { image: ['/assets/local/generated-2.png'] } } }] },
  };
  const workflowEntry = deliveryEvidenceCatalog([localWorkflow])[0]!;
  assert.ok(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [String(workflowEntry.evidenceId)], rationale: '终态工作流输出持久本地 /assets 路径。' }],
      rationale: '场景参考图已由终态工作流生成。',
    },
    frozenContract: imageReconcileContract,
    executions: [localWorkflow],
  }).delivery);
  const videoContract = {
    version: 2,
    contractHash: 'sha256:video-reconcile',
    delivery: { mode: 'async_artifact', mediaType: 'video', kind: 'shot_clip', output: '生成镜头视频并落到画布' },
    must: [{ id: 'clip', statement: '生成镜头视频并落到画布' }],
  };
  const videoReconcile: RemoteToolExecution = {
    ...reconcileImageExecution,
    name: 'tapcanvas_video_reconcile',
    structuredOutput: {
      ok: true, content: '...',
      data: { ok: true, reconciled: 1, failed: 0, stillRunning: 0, details: [{ nodeId: 'node-v', taskId: 'task-v', status: 'success' }] },
    },
  };
  const videoEntries = deliveryEvidenceCatalog([videoReconcile]);
  const videoStatus = findStateChangeEntry(videoEntries, '["data","details",0,"status"]');
  assert.ok(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: videoContract,
      criteria: [{ requirementId: 'clip', evidenceIds: [String(videoStatus.evidenceId)], rationale: '视频 reconcile 确认节点成功。' }],
      rationale: '镜头视频已真实生成并落库。',
    },
    frozenContract: videoContract,
    executions: [videoReconcile],
  }).delivery);
  // 视频 reconcile 不能冒充图片交付。
  assert.equal(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [String(videoStatus.evidenceId)], rationale: '用视频回执冒充图片。' }],
      rationale: '错误媒体类型。',
    },
    frozenContract: imageReconcileContract,
    executions: [videoReconcile],
  }).delivery, null);
});

test('unconfirmed or fake-success media state receipts stay rejected', () => {
  for (const detail of [
    { nodeId: 'node-1', taskId: 'task-1', status: 'running' },
    { nodeId: 'node-1', taskId: 'task-1', status: 'failed' },
    { nodeId: 'node-1', taskId: 'task-1', status: 'lookup_failed' },
    { taskId: 'task-1', status: 'success' },
    { nodeId: 'node-1', status: 'success' },
  ]) {
    const execution: RemoteToolExecution = {
      ...reconcileImageExecution,
      structuredOutput: { ok: true, content: '...', data: { ok: true, reconciled: 0, failed: 0, stillRunning: 0, details: [detail] } },
    };
    const entries = reconcileEntriesFor(execution);
    const id = entries[0]?.evidenceId ?? 'state-change:0:["ok"]';
    assert.equal(inspectArtifactDeliveryReport({
      args: {
        expectedDelivery: imageReconcileContract,
        criteria: [{ requirementId: 'scene', evidenceIds: [id], rationale: '未确认成功。' }],
        rationale: '未确认真实生成成功。',
      },
      frozenContract: imageReconcileContract,
      executions: [execution],
    }).delivery, null, JSON.stringify(detail));
    assert.equal(verifiedAsyncMediaSubmissionDelivery({ contract: imageReconcileContract, executions: [execution] }), null, JSON.stringify(detail));
  }
  for (const result of [
    { nodeId: 'node-1', kind: 'scene', name: '边境杂货店', status: 'failed', reason: 'canvas_node_has_no_real_image' },
    { nodeId: 'node-1', kind: 'scene', name: '边境杂货店', status: 'synced' },
  ]) {
    const execution: RemoteToolExecution = {
      ...materialSyncExecution,
      structuredOutput: { ok: true, content: '...', data: { ok: true, syncedCount: 0, failedCount: 1, results: [result] } },
    };
    const entries = reconcileEntriesFor(execution);
    const id = entries.find((entry) => JSON.stringify(entry.path) === '["data","results",0,"status"]')!.evidenceId;
    assert.equal(inspectArtifactDeliveryReport({
      args: {
        expectedDelivery: imageReconcileContract,
        criteria: [{ requirementId: 'scene', evidenceIds: [id], rationale: '素材同步未成功或缺少 assetId。' }],
        rationale: '未确认真实素材落库。',
      },
      frozenContract: imageReconcileContract,
      executions: [execution],
    }).delivery, null, JSON.stringify(result));
    assert.equal(verifiedAsyncMediaSubmissionDelivery({ contract: imageReconcileContract, executions: [execution] }), null, JSON.stringify(result));
  }
  // 未真实生图时仅引用无关画布变更仍必须被拦截。
  const unrelated = reconcileEntriesFor(patchExecution);
  assert.equal(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: [String(unrelated[0]!.evidenceId)], rationale: '仅建了空节点。' }],
      rationale: '没有真实图片资产。',
    },
    frozenContract: imageReconcileContract,
    executions: [patchExecution],
  }).delivery, null);
  // 生图工具返回 ok:true 但 status=success 且没有真实图片地址/资产时仍不能通过。
  const emptySuccess: RemoteToolExecution = {
    ...reconcileImageExecution,
    name: 'tapcanvas_image_generate_to_canvas',
    structuredOutput: { ok: true, content: '...', data: { ok: true, nodeId: 'node-1', status: 'success', imageUrl: '' } },
  };
  assert.equal(inspectArtifactDeliveryReport({
    args: {
      expectedDelivery: imageReconcileContract,
      criteria: [{ requirementId: 'scene', evidenceIds: ['source:0'], rationale: '声称成功但没有真实资产。' }],
      rationale: '假成功空承诺。',
    },
    frozenContract: imageReconcileContract,
    executions: [emptySuccess],
  }).delivery, null);
});
