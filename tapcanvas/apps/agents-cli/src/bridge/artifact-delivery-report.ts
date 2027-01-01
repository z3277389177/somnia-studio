import { isDeepStrictEqual } from "node:util";
import { createHash } from 'node:crypto';
import { isJsonObject, type JsonObject, type RemoteToolDefinition } from './contracts.js';
import type { RemoteToolExecution } from './mcp-gateway.js';
import { findWorkflowReceipt, latestWorkflowReceipts } from './tool-delivery-evidence.js';
import { evidenceExecutionIndex } from './response-source-evidence.js';

export const DELIVERY_EVIDENCE_TOOL: RemoteToolDefinition = {
  name: 'get_delivery_evidence', description: 'Read the real successful terminal workflow outputs, successful canvas state-change / media materialization tool outputs, and accepted async media submission receipts (including batch receipts) available for final delivery self-check. Use exact evidence IDs in report_delivery. Async acceptance never supplies terminal evidence.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
};
export const ARTIFACT_REPORT_PARAMETERS: JsonObject = {
  type: 'object', additionalProperties: false,
  properties: {
    expectedDelivery: { type: 'object', description: 'The frozen UserIntentContract, or an explicit agent-authored delivery contract if none was supplied. Include delivery.mode, delivery.mediaType and every must requirement with id and statement.' },
    criteria: { type: 'array', minItems: 1, items: { type: 'object', additionalProperties: false,
      properties: { requirementId: { type: 'string' }, evidenceIds: { type: 'array', minItems: 1, items: { type: 'string' } }, rationale: { type: 'string', minLength: 1 } }, required: ['requirementId', 'evidenceIds', 'rationale'] } },
    rationale: { type: 'string', minLength: 1 },
  }, required: ['expectedDelivery', 'criteria', 'rationale'],
};

/**
 * Successful direct canvas/state mutations are terminal tool evidence for a
 * non-media state_change contract even when no durable workflow receipt exists.
 * Creating a node and explicitly leaving it unrun is a completed state change.
 */
export const STATE_CHANGE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'tapcanvas_flow_patch',
  'tapcanvas_node_text_edit',
  'tapcanvas_asset_add_to_canvas',
  'tapcanvas_annotate_shot',
  'tapcanvas_master_storyboard_split',
  'tapcanvas_project_creative_brief_update',
  'tapcanvas_project_chapter_update',
  'tapcanvas_book_style_confirm',
  'tapcanvas_book_chapter_summary_set',
  'tapcanvas_book_worldbible_confirm',
  'tapcanvas_book_storyboard_plan_upsert',
  'tapcanvas_story_facts_commit',
  'tapcanvas_material_asset_version_create',
  'tapcanvas_material_asset_delete',
  'tapcanvas_material_assets_sync',
  'tapcanvas_set_style_reference',
  'tapcanvas_project_look_bible_confirm',
  'tapcanvas_image_reconcile',
  'tapcanvas_video_reconcile',
]);

export const ASYNC_MEDIA_SUBMISSION_TOOLS: Readonly<Record<string, 'image' | 'video' | 'audio'>> = {
  tapcanvas_image_generate_to_canvas: 'image',
  tapcanvas_video_generate_to_canvas: 'video',
  tapcanvas_audio_generate_to_canvas: 'audio',
};

type AsyncMediaSubmission = {
  mediaType: 'image' | 'video' | 'audio'; taskId: string; nodeId: string; status: string; completionBoundary: string;
  resultIndex?: number;
};

function nonEmptyText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 在工具桥响应里定位真实结果对象：Hono 路由把工具结果放在 data 下，直接执行时也可能在顶层。 */
function findResultPayload(value: unknown, predicate: (payload: JsonObject) => boolean, depth = 0): JsonObject | null {
  if (!isJsonObject(value) || depth > 4) return null;
  if (predicate(value)) return value;
  for (const key of ['data', 'result', 'response'] as const) {
    const nested = findResultPayload(value[key], predicate, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function isSubmissionCarrier(value: JsonObject): boolean {
  return typeof value.taskId === 'string' || typeof value.nodeId === 'string'
    || typeof value.status === 'string' || typeof value.completionBoundary === 'string'
    || value.batch === true || Array.isArray(value.results);
}

function payloadAccepted(payload: JsonObject, outer: JsonObject | null): boolean {
  if (payload.ok === false || payload.success === false) return false;
  return payload.ok === true || payload.success === true || outer?.ok === true || outer?.success === true;
}

function buildAsyncSubmission(fields: {
  taskId?: unknown; nodeId?: unknown; status?: unknown; completionBoundary?: unknown;
}, mediaType: 'image' | 'video' | 'audio', resultIndex?: number): AsyncMediaSubmission | null {
  const taskId = nonEmptyText(fields.taskId);
  const nodeId = nonEmptyText(fields.nodeId);
  const status = nonEmptyText(fields.status).toLowerCase();
  const completionBoundary = nonEmptyText(fields.completionBoundary);
  if (!taskId || !nodeId || (completionBoundary !== 'submission' && status !== 'running' && status !== 'queued')) return null;
  return {
    mediaType, taskId, nodeId, status: status || 'running', completionBoundary: completionBoundary || 'submission',
    ...(resultIndex !== undefined ? { resultIndex } : {}),
  };
}

/**
 * 画布媒体工具在供应商受理后会返回持久异步回执（ok + taskId + nodeId +
 * completionBoundary=submission）；generate_advanced 批量生图会返回 results[] 多节点回执。
 * 该提交即 async_artifact 合同的终态证据，节点由画布 SSE/reconcile 在后台完成物化。
 */
export function asyncMediaSubmissionEvidences(execution: RemoteToolExecution): AsyncMediaSubmission[] {
  if (execution.status !== 'succeeded') return [];
  const mediaType = ASYNC_MEDIA_SUBMISSION_TOOLS[execution.name];
  if (!mediaType) return [];
  const outer = isJsonObject(execution.structuredOutput) ? execution.structuredOutput : null;
  const payload = findResultPayload(execution.structuredOutput, isSubmissionCarrier);
  if (!payload || !payloadAccepted(payload, outer)) return [];
  if (Array.isArray(payload.results)) {
    const submissions: AsyncMediaSubmission[] = [];
    payload.results.forEach((item, resultIndex) => {
      if (!isJsonObject(item) || item.ok !== true) return;
      const submission = buildAsyncSubmission({
        taskId: item.taskId, nodeId: item.nodeId, status: item.status, completionBoundary: payload.completionBoundary,
      }, mediaType, resultIndex);
      if (submission) submissions.push(submission);
    });
    return submissions;
  }
  if (payload.batch === true) return [];
  const submission = buildAsyncSubmission(payload, mediaType);
  return submission ? [submission] : [];
}

export function asyncMediaSubmissionEvidence(execution: RemoteToolExecution): AsyncMediaSubmission | null {
  return asyncMediaSubmissionEvidences(execution)[0] ?? null;
}

export function isSuccessfulStateChangeExecution(execution: RemoteToolExecution): boolean {
  if (execution.status !== 'succeeded' || !STATE_CHANGE_TOOL_NAMES.has(execution.name)) return false;
  const output = execution.structuredOutput;
  if (!isJsonObject(output)) return false;
  return output.ok === true || output.success === true;
}

type MediaCompletionReceipt = {
  mediaType: 'image' | 'video' | 'audio'; nodeId: string; toolName: string; taskId?: string; assetId?: string; locator?: string;
};

function mediaCompletionReceipts(execution: RemoteToolExecution): MediaCompletionReceipt[] {
  if (execution.status !== 'succeeded') return [];
  const toolName = execution.name;
  const outer = isJsonObject(execution.structuredOutput) ? execution.structuredOutput : null;
  const payload = findResultPayload(execution.structuredOutput, (value) =>
    Array.isArray(value.details) || Array.isArray(value.results) || typeof value.nodeId === 'string');
  if (!payload || !payloadAccepted(payload, outer)) return [];
  const receipts: MediaCompletionReceipt[] = [];
  if (toolName === 'tapcanvas_image_reconcile' || toolName === 'tapcanvas_video_reconcile') {
    const mediaType = toolName === 'tapcanvas_image_reconcile' ? 'image' : 'video';
    const details = Array.isArray(payload.details) ? payload.details : [];
    for (const detail of details) {
      if (!isJsonObject(detail) || nonEmptyText(detail.status).toLowerCase() !== 'success') continue;
      const nodeId = nonEmptyText(detail.nodeId);
      const taskId = nonEmptyText(detail.taskId);
      const assetId = nonEmptyText(detail.assetId);
      const locator = [detail.imageUrl, detail.videoUrl, detail.assetUrl].map(nonEmptyText).find(persistentMediaLocator);
      if (!nodeId || (!taskId && !assetId && !locator)) continue;
      receipts.push({
        mediaType, nodeId, toolName,
        ...(taskId ? { taskId } : {}), ...(assetId ? { assetId } : {}), ...(locator ? { locator } : {}),
      });
    }
    return receipts;
  }
  if (toolName === 'tapcanvas_material_assets_sync') {
    const results = Array.isArray(payload.results) ? payload.results : [];
    for (const item of results) {
      if (!isJsonObject(item)) continue;
      const status = nonEmptyText(item.status).toLowerCase();
      if (status !== 'synced' && status !== 'canvas_authoritative') continue;
      const nodeId = nonEmptyText(item.nodeId);
      const assetId = nonEmptyText(item.assetId);
      const locator = [item.imageUrl, item.url].map(nonEmptyText).find(persistentMediaLocator);
      if (!nodeId || (!assetId && !locator)) continue;
      receipts.push({
        mediaType: 'image', nodeId, toolName,
        ...(assetId ? { assetId } : {}), ...(locator ? { locator } : {}),
      });
    }
    return receipts;
  }
  const mediaType = ASYNC_MEDIA_SUBMISSION_TOOLS[toolName];
  if (!mediaType) return receipts;
  const urlKey = mediaType === 'image' ? 'imageUrl' : mediaType === 'video' ? 'videoUrl' : 'audioUrl';
  if (Array.isArray(payload.results)) {
    for (const item of payload.results) {
      if (!isJsonObject(item) || item.ok !== true) continue;
      if (nonEmptyText(item.status).toLowerCase() !== 'success') continue;
      const nodeId = nonEmptyText(item.nodeId);
      const assetId = nonEmptyText(item.assetId);
      const locator = [item[urlKey], item.url].map(nonEmptyText).find(persistentMediaLocator);
      if (!nodeId || (!assetId && !locator)) continue;
      receipts.push({
        mediaType, nodeId, toolName,
        ...(assetId ? { assetId } : {}), ...(locator ? { locator } : {}),
      });
    }
    return receipts;
  }
  if (nonEmptyText(payload.status).toLowerCase() !== 'success') return receipts;
  const nodeId = nonEmptyText(payload.nodeId);
  const assetId = nonEmptyText(payload.assetId);
  const locator = [payload[urlKey], payload.url].map(nonEmptyText).find(persistentMediaLocator);
  if (nodeId && (assetId || locator)) receipts.push({
    mediaType, nodeId, toolName, ...(assetId ? { assetId } : {}), ...(locator ? { locator } : {}),
  });
  return receipts;
}

export function deliveryEvidenceCatalog(executions: readonly RemoteToolExecution[]): JsonObject[] {
  const entries: JsonObject[] = [];
  const latestReceipts = new Set(latestWorkflowReceipts(executions));
  executions.forEach((execution, index) => {
    if (execution.status !== 'succeeded') return;
    const receipt = findWorkflowReceipt(execution.structuredOutput);
    if (!receipt || !latestReceipts.has(receipt) || receipt.terminal !== true || receipt.status !== 'success' || receipt.acceptedAsync === true
      || typeof receipt.executionId !== 'string' || !receipt.executionId || !Array.isArray(receipt.workflowOutputs)) return;
    const visit = (value: unknown, path: readonly (string | number)[]): void => {
      if (value === null || value === undefined) return;
      if (Array.isArray(value)) { value.forEach((item, itemIndex) => visit(item, [...path, itemIndex])); return; }
      if (isJsonObject(value)) { for (const [key, item] of Object.entries(value)) visit(item, [...path, key]); return; }
      const evidenceId = `tool-output:${index}:${JSON.stringify(path)}`;
      entries.push({ evidenceId, kind: 'workflow_output', sourceRef: receipt.executionId, toolName: execution.name,
        executionId: receipt.executionId, path, value });
    };
    receipt.workflowOutputs.forEach((output, outputIndex) => {
      if (isJsonObject(output) && isJsonObject(output.ports)) visit(output.ports, ['workflowOutputs', outputIndex, 'ports']);
    });
  });
  executions.forEach((execution, index) => {
    asyncMediaSubmissionEvidences(execution).forEach((submission) => {
      const { resultIndex, ...fields } = submission;
      const evidenceId = resultIndex === undefined
        ? `async-submission:${index}`
        : `async-submission:${index}:${resultIndex}`;
      entries.push({ evidenceId, kind: 'async_submission', sourceRef: `tool:${index}`, toolName: execution.name, ...fields });
    });
  });
  executions.forEach((execution, index) => {
    if (!isSuccessfulStateChangeExecution(execution)) return;
    const visit = (value: unknown, path: readonly (string | number)[]): void => {
      if (value === null || value === undefined) return;
      if (Array.isArray(value)) { value.forEach((item, itemIndex) => visit(item, [...path, itemIndex])); return; }
      if (isJsonObject(value)) { for (const [key, item] of Object.entries(value)) visit(item, [...path, key]); return; }
      entries.push({ evidenceId: `state-change:${index}:${JSON.stringify(path)}`, kind: 'state_change_output',
        sourceRef: `tool:${index}`, toolName: execution.name, path, value });
    };
    visit(execution.structuredOutput, []);
  });
  return entries;
}

function httpUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:'; } catch { return false; }
}

/** 媒体资产定位器：公网绝对 HTTP(S) URL，或无对象存储时的持久本地 /assets/... 路径。 */
function persistentMediaLocator(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (!text) return false;
  if (httpUrl(text)) return true;
  return text.startsWith('/assets/') && text.length > '/assets/'.length && !/\s/u.test(text);
}

// get_delivery_evidence 同时返回 evidence 与 sourceEvidence 两套 ID，`source:N` 按执行序号落到该次执行的
// 一条终态证据（优先完整输出 content，其次可持久化的媒体定位符）；执行不在证据目录内则仍视为未知。
function resolveDeliveryEvidence(id: unknown, catalog: readonly JsonObject[], catalogById: Map<unknown, JsonObject>): JsonObject | null {
  if (typeof id !== 'string') return null;
  const own = catalogById.get(id);
  if (own) return own;
  const index = evidenceExecutionIndex(id);
  if (index === null) return null;
  const matches = catalog.filter((item) => evidenceExecutionIndex(String(item.evidenceId)) === index);
  return matches.find((item) => JSON.stringify(item.path) === '["content"]')
    ?? matches.find((item) => persistentMediaLocator(item.value))
    ?? matches[0]
    ?? null;
}

export function inspectArtifactDeliveryReport(input: { args: JsonObject; frozenContract: JsonObject | null; executions: readonly RemoteToolExecution[] }): {
  delivery: JsonObject | null; error: string | null;
} {
  const expected = isJsonObject(input.args.expectedDelivery) ? input.args.expectedDelivery : null;
  const deliverySpec = expected && isJsonObject(expected.delivery) ? expected.delivery : null;
  if (!expected || !deliverySpec || (typeof deliverySpec.mode !== 'string' || !deliverySpec.mode.trim() || deliverySpec.mode === 'response') || !Array.isArray(expected.must)
    || expected.must.length === 0 || !Array.isArray(input.args.criteria) || typeof input.args.rationale !== 'string' || !input.args.rationale.trim()) {
    return { delivery: null, error: 'Artifact report requires explicit delivery, nonempty must criteria and rationale.' };
  }
  if (input.frozenContract && !isDeepStrictEqual(input.frozenContract, expected)) {
    return { delivery: null, error: 'Expected delivery must preserve the complete frozen user intent contract.' };
  }
  const catalog = deliveryEvidenceCatalog(input.executions);
  const catalogById = new Map(catalog.map(item => [item.evidenceId, item]));
  const ids = new Set<string>();
  const criteria: JsonObject[] = [];
  const used = new Map<string, JsonObject>();
  const evidenceRequirementIds = new Map<string, Set<string>>();
  for (const requirement of expected.must) {
    if (!isJsonObject(requirement) || typeof requirement.id !== 'string' || !requirement.id.trim() || ids.has(requirement.id) || typeof requirement.statement !== 'string' || !requirement.statement.trim()) {
      return { delivery: null, error: 'Must requirement identities must be unique with explicit statements.' };
    }
    ids.add(requirement.id);
    const matching = input.args.criteria.filter(item => isJsonObject(item) && item.requirementId === requirement.id);
    const criterion = matching.length === 1 && isJsonObject(matching[0]) ? matching[0] : null;
    if (!criterion || !Array.isArray(criterion.evidenceIds) || !criterion.evidenceIds.length || typeof criterion.rationale !== 'string' || !criterion.rationale.trim()) {
      return { delivery: null, error: `Missing semantic self-check and evidence for ${requirement.id}.` };
    }
    const resolvedIds: string[] = [];
    for (const id of criterion.evidenceIds) {
      const evidence = resolveDeliveryEvidence(id, catalog, catalogById);
      if (!evidence) return { delivery: null, error: `Unknown terminal tool evidence: ${String(id)}.` };
      const resolvedId = String(evidence.evidenceId);
      if (!resolvedIds.includes(resolvedId)) resolvedIds.push(resolvedId);
      used.set(resolvedId, evidence);
      const referenced = evidenceRequirementIds.get(resolvedId) ?? new Set<string>();
      referenced.add(requirement.id);
      evidenceRequirementIds.set(resolvedId, referenced);
    }
    // Hono 按 criteria[].evidenceIds ⊆ deliveryEvidence[].evidenceId 校验终态合同，必须回写解析后的 ID。
    criteria.push({ ...criterion, evidenceIds: resolvedIds, status: 'satisfied', reason: criterion.rationale });
  }
  if (input.args.criteria.length !== criteria.length) return { delivery: null, error: 'Every submitted criterion must match exactly one frozen requirement.' };
  if (deliverySpec.mediaType !== null && deliverySpec.mediaType !== undefined) {
    const usedEvidence = [...used.values()];
    const mediaType = typeof deliverySpec.mediaType === 'string' ? deliverySpec.mediaType : '';
    const hasTerminalUrl = usedEvidence.some(item => item.kind === 'workflow_output' && persistentMediaLocator(item.value));
    const hasAsyncSubmission = deliverySpec.mode === 'async_artifact'
      && usedEvidence.some(item => item.kind === 'async_submission' && item.mediaType === mediaType);
    const referencedExecutions = new Set<number>();
    for (const item of usedEvidence) {
      const index = evidenceExecutionIndex(String(item.evidenceId));
      if (index !== null) referencedExecutions.add(index);
    }
    const hasTerminalMediaReceipt = [...referencedExecutions].some((index) => {
      const execution = input.executions[index];
      return !!execution && mediaCompletionReceipts(execution).some(receipt => receipt.mediaType === mediaType);
    });
    if (!hasTerminalUrl && !hasAsyncSubmission && !hasTerminalMediaReceipt) {
      return { delivery: null, error: 'Media delivery requires a real persistent asset locator or accepted async submission receipt from terminal media output, or a confirmed successful media node receipt from reconcile/material sync.' };
    }
  }
  const contractHash = typeof expected.contractHash === 'string' ? expected.contractHash
    : `sha256:${createHash('sha256').update(JSON.stringify(expected)).digest('hex')}`;
  // 终态交付通过 Hono 的公开对话传输合同校验：证据必须是 tool_call 形状、带 requirementIds 与标量 attributes。
  const transportEvidence = [...used.entries()].map(([id, item]) => ({
    evidenceId: id,
    kind: 'tool_call',
    sourceRef: typeof item.sourceRef === 'string' && item.sourceRef.trim() ? item.sourceRef : `tool:${id}`,
    requirementIds: [...(evidenceRequirementIds.get(id) ?? ids)],
    attributes: {
      toolName: typeof item.toolName === 'string' ? item.toolName : null,
      sourceKind: typeof item.kind === 'string' ? item.kind : null,
      path: JSON.stringify(item.path ?? []).slice(0, 1_000),
      value: transportEvidenceValue(item.value),
      ...(typeof item.executionId === 'string' ? { executionId: item.executionId.slice(0, 1_000) } : {}),
      ...(item.kind === 'async_submission' ? {
        taskId: String(item.taskId ?? ''), nodeId: String(item.nodeId ?? ''),
        status: String(item.status ?? ''), completionBoundary: String(item.completionBoundary ?? ''),
        mediaType: String(item.mediaType ?? ''),
      } : {}),
    },
  }));
  return { delivery: { expectedDelivery: { ...expected, contractHash }, deliveryEvidence: transportEvidence,
    deliveryVerification: { version: 2, contractHash, status: 'satisfied', criteria, verifiedAt: new Date().toISOString(), rationale: input.args.rationale } }, error: null };
}

export function verifiedAsyncMediaSubmissionDelivery(input: {
  contract: unknown; executions: readonly RemoteToolExecution[];
}): JsonObject | null {
  if (!isJsonObject(input.contract) || typeof input.contract.contractHash !== 'string') return null;
  const delivery = isJsonObject(input.contract.delivery) ? input.contract.delivery : null;
  if (!delivery || delivery.mode !== 'async_artifact'
    || (delivery.mediaType !== 'image' && delivery.mediaType !== 'video' && delivery.mediaType !== 'audio')) return null;
  const must = Array.isArray(input.contract.must) ? input.contract.must.filter(isJsonObject) : [];
  const requirementIds = must.map(item => typeof item.id === 'string' ? item.id.trim() : '');
  if (must.length === 0 || requirementIds.some(id => !id)) return null;
  const contractHash = input.contract.contractHash;
  const entry = deliveryEvidenceCatalog(input.executions)
    .filter(item => item.kind === 'async_submission' && item.mediaType === delivery.mediaType)
    .pop();
  if (entry) {
    const evidenceId = String(entry.evidenceId);
    const deliveryEvidence: JsonObject[] = [{
      evidenceId,
      kind: 'tool_call',
      sourceRef: `tool:${String(entry.toolName || 'async_submission')}`,
      requirementIds,
      attributes: {
        toolName: String(entry.toolName ?? ''),
        sourceKind: 'async_submission',
        taskId: String(entry.taskId ?? ''),
        nodeId: String(entry.nodeId ?? ''),
        status: String(entry.status ?? ''),
        completionBoundary: String(entry.completionBoundary ?? ''),
        mediaType: String(entry.mediaType ?? ''),
      },
    }];
    const deliveryVerification: JsonObject = {
      version: 2,
      contractHash,
      status: 'satisfied',
      criteria: requirementIds.map(requirementId => ({
        requirementId,
        status: 'satisfied',
        evidenceIds: [evidenceId],
        reason: 'The runtime verified a durable async media submission receipt; the canvas node owns later materialization.',
      })),
      verifiedAt: new Date().toISOString(),
    };
    return { expectedDelivery: { ...input.contract, contractHash }, deliveryEvidence, deliveryVerification };
  }
  const completion = input.executions
    .map((execution, index) => ({
      index,
      receipts: mediaCompletionReceipts(execution).filter(receipt => receipt.mediaType === delivery.mediaType),
    }))
    .filter(item => item.receipts.length > 0)
    .pop();
  const receipt = completion?.receipts[0];
  if (!completion || !receipt) return null;
  const evidenceId = `media-completion:${completion.index}`;
  const deliveryEvidence: JsonObject[] = [{
    evidenceId,
    kind: 'tool_call',
    sourceRef: `tool:${receipt.toolName}`,
    requirementIds,
    attributes: {
      toolName: receipt.toolName,
      sourceKind: 'media_completion',
      nodeId: receipt.nodeId,
      status: 'success',
      mediaType: delivery.mediaType,
      ...(receipt.taskId ? { taskId: receipt.taskId } : {}),
      ...(receipt.assetId ? { assetId: receipt.assetId } : {}),
      ...(receipt.locator ? { locator: receipt.locator } : {}),
    },
  }];
  const deliveryVerification: JsonObject = {
    version: 2,
    contractHash,
    status: 'satisfied',
    criteria: requirementIds.map(requirementId => ({
      requirementId,
      status: 'satisfied',
      evidenceIds: [evidenceId],
      reason: 'The runtime verified a successful terminal media node receipt; the asset is materialized on the canvas.',
    })),
    verifiedAt: new Date().toISOString(),
  };
  return { expectedDelivery: { ...input.contract, contractHash }, deliveryEvidence, deliveryVerification };
}

function transportEvidenceValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || typeof value === 'string') return String(value).slice(0, 1_000) || null;
  try {
    return (JSON.stringify(value) || 'null').slice(0, 1_000);
  } catch {
    return String(value).slice(0, 1_000);
  }
}
