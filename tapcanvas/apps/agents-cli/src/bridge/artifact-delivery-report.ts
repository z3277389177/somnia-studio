import { isDeepStrictEqual } from "node:util";
import { createHash } from 'node:crypto';
import { isJsonObject, type JsonObject, type RemoteToolDefinition } from './contracts.js';
import type { RemoteToolExecution } from './mcp-gateway.js';
import { findWorkflowReceipt, latestWorkflowReceipts } from './tool-delivery-evidence.js';
import { evidenceExecutionIndex } from './response-source-evidence.js';

export const DELIVERY_EVIDENCE_TOOL: RemoteToolDefinition = {
  name: 'get_delivery_evidence', description: 'Read the real successful terminal workflow outputs or successful canvas state-change tool outputs available for final delivery self-check. Use exact evidence IDs in report_delivery. Async acceptance never supplies terminal evidence.',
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

/**
 * 画布媒体工具在供应商受理后会返回持久异步回执（ok + taskId + nodeId +
 * completionBoundary=submission）。该提交即 async_artifact 合同的终态证据，
 * 节点由画布 SSE/reconcile 在后台完成物化。
 */
function findAsyncSubmissionPayload(value: unknown, depth = 0): JsonObject | null {
  if (!isJsonObject(value) || depth > 3) return null;
  if (typeof value.taskId === 'string' || typeof value.nodeId === 'string'
    || typeof value.status === 'string' || typeof value.completionBoundary === 'string') return value;
  for (const key of ['data', 'result', 'response'] as const) {
    const nested = findAsyncSubmissionPayload(value[key], depth + 1);
    if (nested) return nested;
  }
  return null;
}

export function asyncMediaSubmissionEvidence(execution: RemoteToolExecution): {
  mediaType: 'image' | 'video' | 'audio'; taskId: string; nodeId: string; status: string; completionBoundary: string;
} | null {
  if (execution.status !== 'succeeded') return null;
  const mediaType = ASYNC_MEDIA_SUBMISSION_TOOLS[execution.name];
  if (!mediaType) return null;
  const outer = isJsonObject(execution.structuredOutput) ? execution.structuredOutput : null;
  const output = findAsyncSubmissionPayload(execution.structuredOutput);
  if (!output) return null;
  const accepted = outer?.ok === true || outer?.success === true || output.ok === true || output.success === true;
  if (!accepted) return null;
  const taskId = typeof output.taskId === 'string' ? output.taskId.trim() : '';
  const nodeId = typeof output.nodeId === 'string' ? output.nodeId.trim() : '';
  const status = typeof output.status === 'string' ? output.status.trim().toLowerCase() : '';
  const completionBoundary = typeof output.completionBoundary === 'string' ? output.completionBoundary.trim() : '';
  if (!taskId || !nodeId || (completionBoundary !== 'submission' && status !== 'running' && status !== 'queued')) return null;
  return { mediaType, taskId, nodeId, status: status || 'running', completionBoundary: completionBoundary || 'submission' };
}

export function isSuccessfulStateChangeExecution(execution: RemoteToolExecution): boolean {
  if (execution.status !== 'succeeded' || !STATE_CHANGE_TOOL_NAMES.has(execution.name)) return false;
  const output = execution.structuredOutput;
  if (!isJsonObject(output)) return false;
  return output.ok === true || output.success === true;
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
    const submission = asyncMediaSubmissionEvidence(execution);
    if (!submission) return;
    entries.push({ evidenceId: `async-submission:${index}`, kind: 'async_submission', sourceRef: `tool:${index}`,
      toolName: execution.name, ...submission });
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

// get_delivery_evidence 同时返回 evidence 与 sourceEvidence 两套 ID，`source:N` 按执行序号落到该次执行的
// 一条终态证据（优先完整输出 content，其次可持久化的 HTTP(S) 媒体地址）；执行不在证据目录内则仍视为未知。
function resolveDeliveryEvidence(id: unknown, catalog: readonly JsonObject[], catalogById: Map<unknown, JsonObject>): JsonObject | null {
  if (typeof id !== 'string') return null;
  const own = catalogById.get(id);
  if (own) return own;
  const index = evidenceExecutionIndex(id);
  if (index === null) return null;
  const matches = catalog.filter((item) => evidenceExecutionIndex(String(item.evidenceId)) === index);
  return matches.find((item) => JSON.stringify(item.path) === '["content"]')
    ?? matches.find((item) => httpUrl(item.value))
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
    const hasTerminalUrl = usedEvidence.some(item => item.kind === 'workflow_output' && httpUrl(item.value));
    const hasAsyncSubmission = deliverySpec.mode === 'async_artifact'
      && usedEvidence.some(item => item.kind === 'async_submission' && item.mediaType === deliverySpec.mediaType);
    if (!hasTerminalUrl && !hasAsyncSubmission) {
      return { delivery: null, error: 'Media delivery requires a real persistent HTTP(S) asset locator from terminal workflow output or an accepted async submission receipt.' };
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
  const entry = deliveryEvidenceCatalog(input.executions)
    .filter(item => item.kind === 'async_submission' && item.mediaType === delivery.mediaType)
    .pop();
  if (!entry) return null;
  const evidenceId = String(entry.evidenceId);
  const contractHash = input.contract.contractHash;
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
