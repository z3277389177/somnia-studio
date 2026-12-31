import { isDeepStrictEqual } from "node:util";
import { createHash } from 'node:crypto';
import { isJsonObject, type JsonObject, type RemoteToolDefinition } from './contracts.js';
import type { RemoteToolExecution } from './mcp-gateway.js';
import { findWorkflowReceipt, latestWorkflowReceipts } from './tool-delivery-evidence.js';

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

export function inspectArtifactDeliveryReport(input: { args: JsonObject; frozenContract: JsonObject | null; executions: readonly RemoteToolExecution[] }): {
  delivery: JsonObject | null; error: string | null;
} {
  const expected = isJsonObject(input.args.expectedDelivery) ? input.args.expectedDelivery : null;
  if (!expected || !isJsonObject(expected.delivery) || (typeof expected.delivery.mode !== 'string' || !expected.delivery.mode.trim() || expected.delivery.mode === 'response') || !Array.isArray(expected.must)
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
    for (const id of criterion.evidenceIds) {
      const evidence = catalogById.get(id);
      if (typeof id !== 'string' || !evidence) return { delivery: null, error: `Unknown terminal tool evidence: ${String(id)}.` };
      used.set(id, evidence);
      const referenced = evidenceRequirementIds.get(id) ?? new Set<string>();
      referenced.add(requirement.id);
      evidenceRequirementIds.set(id, referenced);
    }
    criteria.push({ ...criterion, status: 'satisfied', reason: criterion.rationale });
  }
  if (input.args.criteria.length !== criteria.length) return { delivery: null, error: 'Every submitted criterion must match exactly one frozen requirement.' };
  if (expected.delivery.mediaType !== null && expected.delivery.mediaType !== undefined
    && ![...used.values()].some(item => item.kind === 'workflow_output' && httpUrl(item.value))) {
    return { delivery: null, error: 'Media delivery requires a real persistent HTTP(S) asset locator from terminal workflow output.' };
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
    },
  }));
  return { delivery: { expectedDelivery: { ...expected, contractHash }, deliveryEvidence: transportEvidence,
    deliveryVerification: { version: 2, contractHash, status: 'satisfied', criteria, verifiedAt: new Date().toISOString(), rationale: input.args.rationale } }, error: null };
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
