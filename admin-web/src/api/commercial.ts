import { apiRequest } from './http'
import { useAuthStore } from '@/stores/auth'

export interface PreviewResult {
  previewId: string
  expiresAt: string
  impact?: unknown
  safeDiff?: unknown
}

export interface ConfirmationInput {
  previewId: string
  expectedRevision: number
  reason: string
}

export async function csrfToken(): Promise<string> {
  const token = useAuthStore().user?.sub || ''
  if (!token) throw new Error('登录已失效')
  const res = await apiRequest<{ token: string }>('/admin/security/csrf')
  return res.token
}

export async function adminWrite<T>(path: string, body: unknown, options?: { method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; skipRefresh?: boolean }): Promise<T> {
  const token = await csrfToken()
  return apiRequest<T>(path, {
    method: options?.method || 'POST',
    body,
    headers: {
      'X-CSRF-Token': token,
      'Idempotency-Key': crypto.randomUUID(),
    },
    skipRefresh: options?.skipRefresh,
  })
}

export async function adminWriteForm<T>(path: string, form: FormData): Promise<T> {
  const token = await csrfToken()
  return apiRequest<T>(path, {
    method: 'POST',
    body: form,
    headers: {
      'X-CSRF-Token': token,
      'Idempotency-Key': crypto.randomUUID(),
    },
    skipRefresh: true,
  })
}

export function previewAction(action: string, objectId: string, revision: number, input: Record<string, unknown>) {
  return adminWrite<PreviewResult>('/admin/action-previews', { action, objectId, revision, input })
}

// ---- Settings ----
export interface SettingSecretState { configured: boolean; mask?: string; updatedAt?: string }
export interface SettingState {
  scope: string
  revision: number
  version: number
  values: Record<string, unknown>
  secrets: Record<string, SettingSecretState>
  source?: string
  observedVersions?: Record<string, unknown>
}
export interface SettingListResponse { items: SettingState[] }
export interface SettingVersionDto { scope: string; version: number; status: string; values: Record<string, unknown>; secrets: Record<string, SettingSecretState>; createdAt?: string; publishedAt?: string }

export function listSettings() {
  return apiRequest<SettingListResponse>('/admin/settings')
}
export function getSetting(scope: string) {
  return apiRequest<SettingState>(`/admin/settings/${scope}`)
}
export function validateSetting(scope: string, baseRevision: number, patch: Record<string, unknown>, secretOps?: Record<string, unknown>) {
  return adminWrite<{ valid: boolean; changedFields: string[]; secretChanges: string[] }>(`/admin/settings/${scope}/validate`, { baseRevision, patch, ...(secretOps ? { secretOps } : {}) })
}
export function createSettingVersion(scope: string, baseRevision: number, patch: Record<string, unknown>, secretOps?: Record<string, unknown>) {
  return adminWrite<{ version: number; revision: number; validation: string }>(`/admin/settings/${scope}/versions`, { baseRevision, patch, ...(secretOps ? { secretOps } : {}) })
}
export function publishSetting(scope: string, body: { version: number; testId?: string } & ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/settings/${scope}/publish`, body)
}
export function settingHistory(scope: string) {
  return apiRequest<{ items: SettingVersionDto[]; nextCursor: string | null }>(`/admin/settings/${scope}/history`)
}
export function rollbackSetting(scope: string, baseRevision: number, sourceVersion: number) {
  return adminWrite<{ version: number; revision: number }>(`/admin/settings/${scope}/rollback`, { baseRevision, sourceVersion })
}
export function resetSettingDefaults(scope: string, baseRevision: number) {
  return adminWrite<{ version: number; revision: number }>(`/admin/settings/${scope}/reset-defaults`, { baseRevision })
}
export function testMail(version: number, channelId: string, templateKey: string, verifiedRecipientId: string) {
  return adminWrite<{ testId: string; status: string; stage: string; latencyMs: number; checkedAt: string }>('/admin/settings/mail/test', { version, channelId, templateKey, verifiedRecipientId })
}
export function testZpay(version: number, knownOrderId?: string) {
  return adminWrite<{ testId: string; status: string; stage: string; latencyMs: number; checkedAt: string; traceId: string }>('/admin/settings/payment-channels/zpay/test', { version, ...(knownOrderId ? { knownOrderId } : {}) })
}
export interface PaymentChannelsStatus { effectiveEnabled: boolean; blockingReasons: string[]; revision: number; channelRevision: number }
export function getPaymentChannelsStatus() {
  return apiRequest<PaymentChannelsStatus>('/admin/settings/payment-channels')
}
export function setGlobalSuspension(suspended: boolean, confirmation: ConfirmationInput) {
  return adminWrite<Record<string, unknown>>('/admin/settings/payment-suspension', { suspended, ...confirmation })
}
export function setChannelSuspension(action: 'suspend' | 'resume', confirmation: ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/settings/payment-channels/zpay/${action}`, { ...confirmation })
}

// ---- Products ----
export interface AdminProduct {
  id: string; sku: string; version: number; name: string; kind: string; priceFen: number;
  baseCredits: number; bonusCredits: number; validDays?: number; terms: string; state: string;
}
export function listAdminProducts() {
  return apiRequest<{ items: AdminProduct[] }>('/admin/billing/products')
}
export function createAdminProduct(body: Record<string, unknown>) {
  return adminWrite<{ id: string; version: number; state: string }>('/admin/billing/products', body)
}
export function publishAdminProduct(id: string, confirmation: ConfirmationInput) {
  return adminWrite<{ id: string; state: string; version: number }>(`/admin/billing/products/${id}/publish`, confirmation)
}
export function offlineAdminProduct(id: string, confirmation: ConfirmationInput) {
  return adminWrite<{ id: string; state: string; version: number }>(`/admin/billing/products/${id}/offline`, confirmation)
}

// ---- Orders & refunds ----
export interface AdminOrder {
  id: string; orderNo: string; name: string; amountFen: number; baseCredits: number; bonusCredits: number;
  payState: string; fulfillmentState: string; refundState: string; latePaid: boolean; expiresAt: string; serverTime: string; revision: number;
  productId: string; version: number; type: string; paidAt: string | null; creditedAt: string | null;
}
export interface AdminOrderDetail {
  order: AdminOrder;
  attempts: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
  fulfillments: Array<Record<string, unknown>>;
  ledgerRefs: Array<Record<string, unknown>>;
  refunds: Array<Record<string, unknown>>;
  cases: Array<Record<string, unknown>>;
  timeline: Array<{ at: string; kind: string; summary: string }>;
}
export function listAdminOrders(query: Record<string, string | number | undefined>) {
  return apiRequest<{ items: AdminOrder[]; nextCursor: string | null }>('/admin/billing/orders', { query })
}
export function getAdminOrder(id: string) {
  return apiRequest<AdminOrderDetail>(`/admin/billing/orders/${id}`)
}
export function verifyAdminOrder(id: string, attemptId?: string) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/orders/${id}/verify`, { ...(attemptId ? { attemptId } : {}) })
}
export function retryAdminFulfillment(id: string, confirmation: ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/orders/${id}/retry-fulfillment`, confirmation)
}
export interface AdminRefund {
  id: string; refundNo: string; orderId: string; orderNo: string; buyerId: string; transactionId: string; tradeNo: string;
  amountFen: number; state: string; reason: string; shortfallCredits: number; revision: number;
  createdAt: string; submittedAt: string | null; confirmedAt: string | null; evidenceRef: string | null; checkedAt: string | null;
}
export function listAdminRefunds(query: Record<string, string | number | undefined>) {
  return apiRequest<{ items: AdminRefund[]; nextCursor: string | null }>('/admin/billing/refunds', { query })
}
export function getAdminRefund(id: string) {
  return apiRequest<Record<string, unknown>>(`/admin/billing/refunds/${id}`)
}
export function createAdminRefund(body: { transactionId: string } & ConfirmationInput) {
  return adminWrite<{ id: string; refundNo: string; state: string; amountFen: number }>('/admin/billing/refunds', body)
}
export function previewAdminRefund(id: string) {
  return adminWrite<{ refundId: string; refundNo: string; amountFen: number; recoverable: boolean; shortfallCredits: number; holds: Array<{ batchId: string; credits: number }>; revision: number; previewId: string; expiresAt: string }>(`/admin/billing/refunds/${id}/preview`, {})
}
export function submitAdminRefund(id: string, confirmation: ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/refunds/${id}/submit`, confirmation)
}
export function rejectAdminRefund(id: string, confirmation: ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/refunds/${id}/reject`, confirmation)
}
export function resolveAdminRefund(id: string, body: { decision: 'REFUNDED' | 'REFUND_FAILED'; evidenceRef: string; checkedAt: string; verifiedAmountFen?: number } & ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/refunds/${id}/resolve`, body)
}

// ---- Ledger ----
export interface LedgerItem {
  id: string; teamId: string; beneficiaryId: string | null; actorId: string | null; entryType: string; amount: number;
  taskId: string | null; taskKind: string | null; note: string | null; createdAt: string; orderId: string | null;
  allocations: Array<{ batchId: string; priority: number; amount: number; expiredAmount: number }>;
}
export function listLedger(query: Record<string, string | number | undefined>) {
  return apiRequest<{ items: LedgerItem[]; nextCursor: string | null }>('/admin/billing/ledger', { query })
}
export function getTaskTrace(id: string) {
  return apiRequest<Record<string, unknown>>(`/admin/billing/tasks/${encodeURIComponent(id)}/trace`)
}
export function adjustCredits(body: { beneficiaryId: string; direction: 'CREDIT' | 'DEBIT'; credits: number; caseId: string } & ConfirmationInput) {
  return adminWrite<Record<string, unknown>>('/admin/billing/adjustments', body)
}
export function compensateTask(taskId: string, body: { deductLedgerId: string; caseId: string } & ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/tasks/${encodeURIComponent(taskId)}/compensations`, body)
}

// ---- Reconciliation ----
export interface ReconciliationRun {
  id: string; merchantRef: string; mode: string; importId: string | null; previousId: string | null; environment: string;
  startsAt: string; endsAt: string; state: string; totals: Record<string, number | boolean | null>; coverage: Record<string, unknown>; createdAt: string; completedAt: string | null;
}
export function previewReconciliationCsv(form: FormData) {
  return adminWriteForm<Record<string, unknown>>('/admin/billing/reconciliation-imports/preview', form)
}
export function createReconciliationRun(body: Record<string, unknown>) {
  return adminWrite<{ id: string; state: string; mode: string }>('/admin/billing/reconciliation-runs', body)
}
export function listReconciliationRuns() {
  return apiRequest<{ items: ReconciliationRun[]; nextCursor: string | null }>('/admin/billing/reconciliation-runs', { query: { limit: 50 } })
}
export function getReconciliationRun(id: string) {
  return apiRequest<Record<string, unknown>>(`/admin/billing/reconciliation-runs/${id}`)
}
export function recordSettlement(runId: string, body: { batchRef: string; creditedAt: string; netFen: number; evidenceRef: string } & ConfirmationInput) {
  return adminWrite<Record<string, unknown>>(`/admin/billing/reconciliation-runs/${runId}/settlements`, body)
}
export interface ReconciliationCase {
  id: string; caseKey: string; kind: string; objectRef: string; orderId: string | null; state: string;
  deltaFen: number | null; deltaCredits: number | null; evidenceRef: string | null; revision: number; updatedAt: string; actions: string[];
}
export function listReconciliationCases(query: Record<string, string | number | undefined>) {
  return apiRequest<{ items: ReconciliationCase[]; nextCursor: string | null }>('/admin/billing/cases', { query })
}
export function getReconciliationCase(id: string) {
  return apiRequest<{ case: ReconciliationCase; findings: Array<Record<string, unknown>>; timeline: Array<Record<string, unknown>> }>(`/admin/billing/cases/${id}`)
}
export function applyCaseAction(id: string, body: { action: string; evidenceRef?: string } & ConfirmationInput) {
  return adminWrite<{ case: ReconciliationCase }>(`/admin/billing/cases/${id}/actions`, body)
}

// ---- Overview / audit / content ----
export function getMetricsOverview(query: Record<string, string | undefined>) {
  return apiRequest<Record<string, unknown>>('/admin/metrics/overview', { query })
}
export interface AuditLogItem {
  id: string; occurred_at: string; admin_id: string; action: string; object_type: string; object_id: string;
  before_safe: unknown; after_safe: unknown; reason: string; result: string; request_id: string; trace_id: string;
}
export function listAuditLogs(query: Record<string, string | number | undefined>) {
  return apiRequest<{ items: AuditLogItem[]; nextCursor: string | null }>('/admin/audit-logs', { query })
}
export function listContentModerationCases() {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/content/moderation-cases')
}
