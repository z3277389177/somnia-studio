import type { JsonObject } from './contracts.js';
import type { RemoteToolExecution } from './mcp-gateway.js';

/** Settled request-scoped facts; tool names never determine semantic relevance. */
export function responseSourceEvidence(executions: readonly RemoteToolExecution[]): JsonObject[] {
  const internalTools = new Set(['report_delivery', 'record_user_intent', 'submit_structured_output', 'get_delivery_evidence']);
  return executions.flatMap((execution, index) => execution.status === 'succeeded' && !internalTools.has(execution.name) ? [{
    evidenceId: `source:${index}`, kind: 'source', sourceRef: `tool:${index}`,
    attributes: { toolName: execution.name, status: execution.status, args: execution.args,
      output: execution.structuredOutput ?? execution.outputText, finishedAt: execution.finishedAt },
  }] : []);
}

/**
 * get_delivery_evidence 同时返回 `evidence`（state-change / tool-output / async-submission）与
 * `sourceEvidence`（source）两套 ID；它们指向的都是某一次工具执行，这里归一出执行序号。
 */
export function evidenceExecutionIndex(evidenceId: string): number | null {
  const match = /^source:(\d+)$/u.exec(evidenceId)
    ?? /^async-submission:(\d+)(?::\d+)?$/u.exec(evidenceId)
    ?? /^(?:state-change|tool-output):(\d+):/u.exec(evidenceId);
  return match ? Number(match[1]) : null;
}

export function bindResponseSources(requirements: readonly JsonObject[], executions: readonly RemoteToolExecution[]): {
  evidence: JsonObject[]; byRequirement: Record<string, string[]>; error: string | null;
} {
  const catalog = new Map(responseSourceEvidence(executions).map(item => [item.evidenceId, item]));
  const selected = new Map<string, JsonObject>();
  const byRequirement: Record<string, string[]> = {};
  for (const requirement of requirements) {
    if (typeof requirement.id !== 'string') return { evidence: [], byRequirement: {}, error: 'Requirement identity missing.' };
    const ids = requirement.sourceEvidenceIds;
    if (ids !== undefined && !Array.isArray(ids)) {
      return { evidence: [], byRequirement: {}, error: `Unknown or failed source evidence for ${requirement.id}.` };
    }
    const bound: string[] = [];
    for (const id of Array.isArray(ids) ? ids : []) {
      const index = typeof id === 'string' ? evidenceExecutionIndex(id) : null;
      const sourceId = index === null ? '' : `source:${index}`;
      if (!catalog.has(sourceId)) return { evidence: [], byRequirement: {}, error: `Unknown or failed source evidence for ${requirement.id}.` };
      bound.push(sourceId);
    }
    if (requirement.requiresToolEvidence === true && !bound.length) {
      return { evidence: [], byRequirement: {}, error: `Requirement ${requirement.id} needs a settled successful tool receipt, not final prose.` };
    }
    byRequirement[requirement.id] = bound;
    for (const id of bound) selected.set(id, catalog.get(id)!);
  }
  return { evidence: [...selected.values()], byRequirement, error: null };
}
