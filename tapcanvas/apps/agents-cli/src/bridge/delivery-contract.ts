import { responseSourceEvidence } from "./response-source-evidence.js";
import { isDeepStrictEqual } from "node:util";
import { latestWorkflowReceipts, verifiedToolDelivery } from "./tool-delivery-evidence.js";
import { isSuccessfulStateChangeExecution, verifiedAsyncMediaSubmissionDelivery } from "./artifact-delivery-report.js";
import type { StructuredSubmission } from "./structured-output.js";
import { createHash } from "node:crypto";

import type { JsonObject } from "./contracts.js";
import { BridgeRequestError, isJsonObject } from "./contracts.js";
import type {
  HarnessDeliveryReport,
  RemoteToolExecution,
} from "./mcp-gateway.js";

type CompletionSource = "runtime" | "terminal_delivery_verifier";

export type HarnessDeliveryClosure = Readonly<{
  runtime: JsonObject;
  completion: JsonObject;
  runOutcome: JsonObject;
  succeeded: boolean;
}>;

type FrozenResponseContract = Readonly<{
  value: JsonObject;
  contractHash: string;
  requirementIds: readonly string[];
  successCriteria: readonly string[];
  blockedResponse?: true;
  mutationResponse?: true;
  workflowReceipt?: Readonly<{
    executionId: string;
    toolName: string;
  }>;
}>;

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function logicalTaskId(turnContext: JsonObject): string {
  const value = nonEmptyString(turnContext.logicalTaskId)
    ?? nonEmptyString(turnContext.publicTurnId);
  if (!value) {
    throw new BridgeRequestError(
      "Somnia 创作引擎运行缺少 logicalTaskId/publicTurnId，无法提交物理退出合同",
      "deepseek_harness_logical_task_id_required",
      502,
    );
  }
  return value;
}

function taskRevision(turnContext: JsonObject): number {
  const value = turnContext.taskRevision;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function readFrozenMust(must: unknown): Pick<FrozenResponseContract, "requirementIds" | "successCriteria"> | null {
  if (!Array.isArray(must)) return null;
  const requirementIds: string[] = [];
  const successCriteria: string[] = [];
  const seen = new Set<string>();
  for (const item of must) {
    if (!isJsonObject(item)) return null;
    const id = nonEmptyString(item.id);
    const statement = nonEmptyString(item.statement);
    if (!id || !statement || seen.has(id)) return null;
    seen.add(id);
    requirementIds.push(id);
    successCriteria.push(statement);
  }
  return requirementIds.length === 0 ? null : { requirementIds, successCriteria };
}

function readFrozenResponseContract(value: unknown): FrozenResponseContract | null {
  if (!isJsonObject(value) || value.version !== 2) return null;
  const contractHash = nonEmptyString(value.contractHash);
  const delivery = isJsonObject(value.delivery) ? value.delivery : null;
  const unresolved = Array.isArray(value.unresolved) ? value.unresolved : null;
  if (
    !contractHash
    || !delivery
    || delivery.mode !== "response"
    || delivery.mediaType !== null
    || !nonEmptyString(delivery.kind)
    || !nonEmptyString(delivery.output)
    || !unresolved
    || unresolved.length > 0
    || !Array.isArray(value.must)
  ) return null;

  const must = readFrozenMust(value.must);
  return must ? { value, contractHash, ...must } : null;
}

/**
 * A frozen intent contract with unresolved blockers cannot execute its
 * artifact/state-change delivery. The root agent may still return a verified
 * response describing the blockers and what the user must confirm; that
 * response is bound to the same frozen contract's must requirements. A
 * clarification response may itself freeze delivery.mode="response", so that
 * mode is accepted here as a blocked response too.
 */
function readFrozenBlockedResponseContract(value: unknown): FrozenResponseContract | null {
  if (!isJsonObject(value) || value.version !== 2) return null;
  const contractHash = nonEmptyString(value.contractHash);
  const delivery = isJsonObject(value.delivery) ? value.delivery : null;
  const unresolved = Array.isArray(value.unresolved)
    ? value.unresolved.filter((item) => nonEmptyString(item))
    : null;
  const mode = delivery?.mode;
  if (
    !contractHash
    || !delivery
    || (mode !== "state_change" && mode !== "async_artifact" && mode !== "response")
    || !nonEmptyString(delivery.kind)
    || !nonEmptyString(delivery.output)
    || !unresolved
    || unresolved.length === 0
  ) return null;

  const must = readFrozenMust(value.must);
  return must ? { value, contractHash, ...must, blockedResponse: true } : null;
}

/**
 * A non-media state_change contract (for example "create this node and leave it
 * unrun") is completed by a successful direct canvas mutation without any
 * durable workflow receipt or media output. A response-mode report that
 * preserves the frozen contract may close the turn after that mutation.
 */
function readFrozenMutationResponseContract(
  value: unknown,
  executions: readonly RemoteToolExecution[],
): FrozenResponseContract | null {
  if (!isJsonObject(value) || value.version !== 2) return null;
  const contractHash = nonEmptyString(value.contractHash);
  const delivery = isJsonObject(value.delivery) ? value.delivery : null;
  const unresolved = Array.isArray(value.unresolved) ? value.unresolved : null;
  if (
    !contractHash
    || !delivery
    || delivery.mode !== "state_change"
    || (delivery.mediaType !== null && delivery.mediaType !== undefined)
    || !nonEmptyString(delivery.kind)
    || !nonEmptyString(delivery.output)
    || !unresolved
    || unresolved.length > 0
    || !executions.some(isSuccessfulStateChangeExecution)
  ) return null;

  const must = readFrozenMust(value.must);
  return must ? { value, contractHash, ...must, mutationResponse: true } : null;
}

function findWorkflowExecutionReceipt(value: unknown, depth = 0): JsonObject | null {
  if (!isJsonObject(value) || depth > 3) return null;
  if (value.protocolVersion === "tapcanvas.workflow-execution-receipt/v1") return value;
  for (const key of ["data", "result", "response"] as const) {
    const nested = findWorkflowExecutionReceipt(value[key], depth + 1);
    if (nested) return nested;
  }
  return null;
}

function readSingleWorkflowResponseText(receipt: JsonObject): string | null {
  if (receipt.terminal !== true || receipt.status !== "success") return null;
  if (!Array.isArray(receipt.workflowOutputs)) return null;
  const texts: string[] = [];
  for (const candidate of receipt.workflowOutputs) {
    if (!isJsonObject(candidate)) return null;
    const ports = isJsonObject(candidate.ports) ? candidate.ports : null;
    const output = isJsonObject(ports?.output) ? ports.output : null;
    if (!Array.isArray(output?.text)) continue;
    for (const text of output.text) {
      if (typeof text !== "string" || text.length === 0) return null;
      texts.push(text);
    }
  }
  return texts.length === 1 ? texts[0]! : null;
}

function readFrozenWorkflowResponseContract(
  executions: readonly RemoteToolExecution[],
  finalText: string,
): FrozenResponseContract | null {
  const latestReceipts = new Set(latestWorkflowReceipts(executions));
  for (let index = executions.length - 1; index >= 0; index -= 1) {
    const execution = executions[index];
    if (!execution || execution.status !== "succeeded" || !execution.structuredOutput) continue;
    const receipt = findWorkflowExecutionReceipt(execution.structuredOutput);
    if (!receipt || !latestReceipts.has(receipt)) continue;
    const workflowText = readSingleWorkflowResponseText(receipt);
    const executionId = nonEmptyString(receipt.executionId);
    if (!workflowText || !executionId || finalText !== workflowText) continue;
    const requirementId = "must:workflow-authored-response-exact";
    const statement = "最终响应逐字等于成功工作流的唯一标准文本输出";
    const unsignedContract: JsonObject = {
      version: 2,
      referenceResolution: {
        mode: "workflow_execution_receipt",
        executionId,
      },
      delivery: {
        mode: "response",
        mediaType: null,
        kind: "workflow_authored_response",
        output: "原样交付成功工作流的唯一标准文本输出",
      },
      must: [{
        id: requirementId,
        statement,
        source: "workflow_execution_receipt",
        evidence: ["terminal workflow.output/v1", "exact final response"],
      }],
      forbid: [],
      prefer: [],
      confirmedFacts: [{ executionId, toolName: execution.name }],
      unresolved: [],
      precedence: ["provider_protocol_limits", "workflow_authored_output"],
    };
    const contractHash = `sha256:${createHash("sha256")
      .update(JSON.stringify(unsignedContract), "utf8")
      .digest("hex")}`;
    return {
      value: { ...unsignedContract, contractHash },
      contractHash,
      requirementIds: [requirementId],
      successCriteria: [statement],
      workflowReceipt: { executionId, toolName: execution.name },
    };
  }
  return null;
}

function physicalExit(input: {
  turnContext: JsonObject;
  succeeded: boolean;
  reasonCode: string;
  exitedAt: string;
}): JsonObject {
  return {
    version: 1,
    kind: "logical_terminal",
    logicalTaskId: logicalTaskId(input.turnContext),
    taskNodeId: nonEmptyString(input.turnContext.taskNodeId) ?? "root",
    taskRevision: taskRevision(input.turnContext),
    taskStatus: input.succeeded ? "satisfied" : "failed",
    reasonCode: input.reasonCode,
    exitedAt: input.exitedAt,
    continuationTicket: null,
  };
}

function completion(input: {
  source: CompletionSource;
  succeeded: boolean;
  reason: string;
  successCriteria: readonly string[];
}): JsonObject {
  return {
    version: 1,
    source: input.source,
    terminal: input.succeeded ? "success" : "failure",
    allowFinish: input.succeeded,
    failureReason: input.succeeded ? null : input.reason,
    rationale: input.reason,
    successCriteria: [...input.successCriteria],
    missingCriteria: input.succeeded ? [] : [...input.successCriteria],
    requiredActions: [],
  };
}

function runOutcome(succeeded: boolean, reason: string): JsonObject {
  return {
    version: 1,
    terminal: true,
    status: succeeded ? "succeeded" : "failed",
    reason,
  };
}

function failedClosure(input: {
  turnContext: JsonObject;
  reasonCode: string;
  rationale: string;
  exitedAt: string;
  successCriteria?: readonly string[];
}): HarnessDeliveryClosure {
  return {
    runtime: {
      terminalAuthority: input.turnContext.executeForcedAgentDirectly === true
        ? "workflow_action"
        : "user_delivery",
      physicalRunExit: physicalExit({
        turnContext: input.turnContext,
        succeeded: false,
        reasonCode: input.reasonCode,
        exitedAt: input.exitedAt,
      }),
    },
    completion: completion({
      source: "runtime",
      succeeded: false,
      reason: input.rationale,
      successCriteria: input.successCriteria ?? [],
    }),
    runOutcome: runOutcome(false, input.reasonCode),
    succeeded: false,
  };
}

function transportEvidenceAttributes(value: unknown): JsonObject {
  const source = isJsonObject(value) ? value : {};
  const result: JsonObject = {};
  for (const [key, item] of Object.entries(source).slice(0, 32)) {
    const normalizedKey = key.trim().slice(0, 120);
    if (!normalizedKey) continue;
    if (item === null || typeof item === "boolean") {
      result[normalizedKey] = item;
    } else if (typeof item === "number") {
      result[normalizedKey] = Number.isFinite(item) ? item : null;
    } else if (typeof item === "string") {
      result[normalizedKey] = item.slice(0, 1_000) || null;
    } else if (item !== undefined) {
      let serialized = "";
      try {
        serialized = JSON.stringify(item);
      } catch {
        serialized = String(item);
      }
      result[normalizedKey] = (serialized || "null").slice(0, 1_000);
    }
  }
  return result;
}

/**
 * Closes one DeepSeek Harness physical run using TapCanvas's durable protocol.
 * The function only projects frozen structured facts. It never infers intent
 * from prompt text. Response delivery is bound to the exact emitted text hash;
 * executable/state-changing delivery must supply its own tool-backed verifier
 * and therefore fails explicitly until that verifier is present.
 */
export function buildHarnessDeliveryClosure(input: {
  turnContext: JsonObject;
  text: string;
  harnessCompleted: boolean;
  termination?: JsonObject;
  deliveryReport?: HarnessDeliveryReport | null;
  remoteExecutions?: readonly RemoteToolExecution[];
  exitedAt?: string;
  structuredSubmission?: StructuredSubmission | null;
  artifactDelivery?: JsonObject | null;
}): HarnessDeliveryClosure {
  const exitedAt = input.exitedAt ?? new Date().toISOString();
  const authority = input.turnContext.executeForcedAgentDirectly === true
    ? "workflow_action"
    : "user_delivery";

  if (!input.harnessCompleted) {
    const failure = isJsonObject(input.termination?.error) ? input.termination.error : null;
    const message = typeof failure?.message === 'string' ? failure.message.trim() : '';
    const closure = failedClosure({
      turnContext: input.turnContext,
      reasonCode: failure ? "deepseek_harness_provider_error" : "deepseek_harness_turn_incomplete",
      rationale: message || "The Somnia creative engine did not reach a completed turn boundary.",
      exitedAt,
    });
    if (message) closure.runOutcome.message = message;
    return closure;
  }

  if (authority === "workflow_action" && isJsonObject(input.turnContext.outputContract) && !input.structuredSubmission) {
    return failedClosure({ turnContext: input.turnContext, reasonCode: 'structured_output_submission_missing',
      rationale: 'The workflow requires a structurally valid submit_structured_output receipt; completing a Harness turn is insufficient.', exitedAt });
  }
  if (authority === "workflow_action") {
    const reasonCode = "workflow_action_completed";
    return {
      runtime: {
        terminalAuthority: authority,
        physicalRunExit: physicalExit({
          turnContext: input.turnContext,
          succeeded: true,
          reasonCode,
          exitedAt,
        }),
      },
      completion: completion({
        source: "runtime",
        succeeded: true,
        reason: "The Somnia creative engine completed the atomic workflow action.",
        successCriteria: [],
      }),
      runOutcome: runOutcome(true, reasonCode),
      succeeded: true,
    };
  }

  const verified = input.artifactDelivery ?? verifiedToolDelivery(input.remoteExecutions ?? [], input.turnContext.userIntentContract);
  if (verified) {
    const reasonCode = 'tool_delivery_verified';
    return {
      runtime: { terminalAuthority: authority, userIntentContract: verified.expectedDelivery,
        terminalDelivery: { version: 1, requestTerminal: { version: 1, terminal: true, status: 'succeeded', reason: reasonCode }, ...verified },
        physicalRunExit: physicalExit({ turnContext: input.turnContext, succeeded: true, reasonCode, exitedAt }) },
      completion: completion({ source: 'terminal_delivery_verifier', succeeded: true, reason: reasonCode, successCriteria: [] }),
      runOutcome: runOutcome(true, reasonCode), succeeded: true,
    };
  }
  const asyncMediaSubmission = input.text.trim()
    ? verifiedAsyncMediaSubmissionDelivery({
        contract: input.turnContext.userIntentContract ?? input.deliveryReport?.expectedDelivery,
        executions: input.remoteExecutions ?? [],
      })
    : null;
  if (asyncMediaSubmission) {
    const reasonCode = 'tool_delivery_verified';
    return {
      runtime: {
        terminalAuthority: authority,
        userIntentContract: asyncMediaSubmission.expectedDelivery,
        terminalDelivery: {
          version: 1,
          requestTerminal: { version: 1, terminal: true, status: 'succeeded', reason: reasonCode },
          ...asyncMediaSubmission,
        },
        physicalRunExit: physicalExit({ turnContext: input.turnContext, succeeded: true, reasonCode, exitedAt }),
      },
      completion: completion({
        source: 'terminal_delivery_verifier',
        succeeded: true,
        reason: 'The runtime verified an accepted async media submission receipt and bound the final response to the frozen contract.',
        successCriteria: [],
      }),
      runOutcome: runOutcome(true, reasonCode),
      succeeded: true,
    };
  }
  const pendingReceipts = latestWorkflowReceipts(input.remoteExecutions ?? []).filter(receipt => receipt.acceptedAsync === true
    && receipt.terminal !== true && (receipt.status === 'queued' || receipt.status === 'running'));
  if (pendingReceipts.length > 0 && pendingReceipts.every(receipt => receipt.completionBoundary === 'submission'
    && receipt.executionOwner === 'durable_executor')) {
    const reasonCode = 'workflow_submission_handoff_completed';
    return {
      runtime: { terminalAuthority: authority, completionBoundary: 'submission', executionOwner: 'durable_executor',
        submissionHandoff: { version: 1, completionBoundary: 'submission', executionOwner: 'durable_executor', receipts: pendingReceipts, expectedDelivery: input.turnContext.userIntentContract },
        userIntentContract: input.turnContext.userIntentContract,
        physicalRunExit: physicalExit({ turnContext: input.turnContext, succeeded: true, reasonCode, exitedAt }) },
      completion: completion({ source: 'runtime', succeeded: true,
        reason: 'Submission handoff completed. The durable executor exclusively owns production and final media verification; no conversation continuation is registered.', successCriteria: ['durable submission receipt'] }),
      runOutcome: { ...runOutcome(true, reasonCode), completionBoundary: 'submission', mediaDeliveryStatus: 'pending' },
      succeeded: true,
    };
  }
  if (pendingReceipts.length > 0) {
    const taskId = logicalTaskId(input.turnContext);
    const nodeId = nonEmptyString(input.turnContext.taskNodeId) ?? 'root';
    const revision = taskRevision(input.turnContext);
    const reasonCode = 'workflow_execution_pending';
    return {
      runtime: { terminalAuthority: authority, durableTaskReferences: pendingReceipts.map(receipt => ({ executionId: receipt.executionId, executionFamilyId: receipt.executionFamilyId })),
        physicalRunExit: { version: 1, kind: 'waiting_external', logicalTaskId: taskId, taskNodeId: nodeId, taskRevision: revision,
          taskStatus: 'waiting_for_evidence', reasonCode, exitedAt,
          continuationTicket: { version: 1, ticketId: `${taskId}:${nodeId}:${revision}`, logicalTaskId: taskId,
            taskNodeId: nodeId, taskRevision: revision, resumeFromStatus: 'waiting_for_evidence', nextTrigger: 'external_evidence', reasonCode, issuedAt: exitedAt } } },
      completion: { version: 1, source: 'runtime', terminal: 'pending', allowFinish: false, failureReason: null,
        rationale: 'The durable workflow accepted execution; final delivery evidence is still pending.', successCriteria: [], missingCriteria: ['terminal delivery evidence'], requiredActions: ['inspect the same workflow execution'] },
      runOutcome: { version: 1, terminal: false, status: 'running', reason: reasonCode }, succeeded: false,
    };
  }

  const frozenSource = input.turnContext.userIntentContract ?? input.deliveryReport?.expectedDelivery;
  const frozenContract = readFrozenResponseContract(frozenSource)
    ?? readFrozenWorkflowResponseContract(input.remoteExecutions ?? [], input.text)
    ?? readFrozenBlockedResponseContract(frozenSource)
    ?? readFrozenMutationResponseContract(frozenSource, input.remoteExecutions ?? []);
  const reportMatches = input.deliveryReport && frozenContract
    && isDeepStrictEqual(input.deliveryReport.expectedDelivery, frozenContract.value)
    && frozenContract.requirementIds.every(id => input.deliveryReport?.requirementIds.includes(id));
  const realSources = new Map(responseSourceEvidence(input.remoteExecutions ?? []).map(item => [item.evidenceId, item]));
  const sourceEvidenceValid = (input.deliveryReport?.sourceEvidence ?? []).every(item =>
    typeof item.evidenceId === 'string' && isDeepStrictEqual(realSources.get(item.evidenceId), item))
    && Object.values(input.deliveryReport?.sourceEvidenceByRequirement ?? {}).every(ids => ids.every(id => realSources.has(id)));
  if (!frozenContract || !input.text.trim() || (!frozenContract.workflowReceipt && !reportMatches) || !sourceEvidenceValid) {
    return failedClosure({
      turnContext: input.turnContext,
      reasonCode: "delivery_verification_missing",
      rationale:
        "The run did not provide a non-empty final response bound to a valid frozen response delivery contract.",
      exitedAt,
      successCriteria: frozenContract?.successCriteria,
    });
  }

  const evidenceId = "runtime-final-response";
  const textSha256 = createHash("sha256").update(input.text, "utf8").digest("hex");
  const transportSourceEvidence = (input.deliveryReport?.sourceEvidence ?? []).map((item) => {
    const itemEvidenceId = typeof item.evidenceId === "string" ? item.evidenceId : "";
    const boundRequirementIds = Object.entries(input.deliveryReport?.sourceEvidenceByRequirement ?? {})
      .filter(([, ids]) => Array.isArray(ids) && ids.includes(itemEvidenceId))
      .map(([requirementId]) => requirementId);
    return {
      evidenceId: itemEvidenceId,
      kind: typeof item.kind === "string" ? item.kind : "source",
      sourceRef: typeof item.sourceRef === "string" ? item.sourceRef : itemEvidenceId,
      requirementIds: boundRequirementIds.length ? boundRequirementIds : [...frozenContract.requirementIds],
      attributes: transportEvidenceAttributes(item.attributes),
    };
  });
  const evidence: JsonObject = {
    evidenceId,
    kind: "final_response",
    sourceRef: "final_response",
    requirementIds: [...frozenContract.requirementIds],
    attributes: { sha256: textSha256 },
  };
  const workflowEvidenceId = frozenContract.workflowReceipt
    ? "runtime-workflow-execution-receipt"
    : null;
  const deliveryEvidence: JsonObject[] = [
    ...transportSourceEvidence,
    ...(frozenContract.workflowReceipt ? [{
      evidenceId: workflowEvidenceId!,
      kind: "tool_call",
      sourceRef: `workflow_execution:${frozenContract.workflowReceipt.executionId}`,
      requirementIds: [...frozenContract.requirementIds],
      attributes: {
        toolName: frozenContract.workflowReceipt.toolName,
        executionId: frozenContract.workflowReceipt.executionId,
        terminal: true,
        status: "success",
      },
    }] : []),
    evidence,
  ];
  const criterionEvidenceIds = workflowEvidenceId
    ? [workflowEvidenceId, evidenceId]
    : [evidenceId];
  const verification: JsonObject = {
    version: 2,
    contractHash: frozenContract.contractHash,
    status: "satisfied",
    criteria: frozenContract.requirementIds.map((requirementId) => ({
      requirementId,
      status: "satisfied",
      evidenceIds: input.deliveryReport?.sourceEvidenceByRequirement?.[requirementId]?.length
        ? input.deliveryReport.sourceEvidenceByRequirement[requirementId]
        : criterionEvidenceIds,
      reason: workflowEvidenceId
        ? "The runtime verified a successful terminal workflow receipt and exact equality between its sole authored text output and the emitted final response."
        : frozenContract.mutationResponse
          ? "The frozen state_change contract is satisfied by a successful direct mutation tool output, and the runtime bound the emitted final response to the exact frozen contract by SHA-256."
          : frozenContract.blockedResponse
          ? "The frozen intent contract has unresolved blockers; the runtime bound the emitted blocker report to the final response by SHA-256."
          : "The Somnia creative engine completed the frozen response requirement and the runtime bound the emitted final response by SHA-256.",
    })),
    verifiedAt: exitedAt,
  };
  const reasonCode = "delivery_verified";
  const terminalDelivery: JsonObject = {
    version: 1,
    requestTerminal: {
      version: 1,
      terminal: true,
      status: "succeeded",
      reason: reasonCode,
    },
    expectedDelivery: frozenContract.value,
    deliveryEvidence,
    deliveryVerification: verification,
  };
  return {
    runtime: {
      terminalAuthority: authority,
      userIntentContract: frozenContract.value,
      physicalRunExit: physicalExit({
        turnContext: input.turnContext,
        succeeded: true,
        reasonCode,
        exitedAt,
      }),
      terminalDelivery,
    },
    completion: completion({
      source: "terminal_delivery_verifier",
      succeeded: true,
      reason: "The frozen response contract is bound to the exact emitted final response.",
      successCriteria: frozenContract.successCriteria,
    }),
    runOutcome: runOutcome(true, reasonCode),
    succeeded: true,
  };
}
