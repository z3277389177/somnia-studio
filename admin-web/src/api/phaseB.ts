import { apiRequest } from './http'
import { adminWrite, previewAction, type ConfirmationInput } from './commercial'

async function confirmFlow(action: string, objectId: string, revision: number, input: Record<string, unknown>, reason: string): Promise<ConfirmationInput> {
  const preview = await previewAction(action, objectId, revision, input)
  return { previewId: preview.previewId, expectedRevision: revision, reason }
}

// ---- 全站公告 ----
export interface AnnouncementDto {
  id: string; version: number; positionKey: string; audience: string; title: string; sourceFormat: string; sourceBody: string;
  html: string; button: { label: string; url: string } | null; startAt: string; endAt: string; priority: number; sortWeight: number;
  dismissPolicy: string; noticeVersion: number; state: string; publishedAt: string | null; offlineAt: string | null; views: number; clicks: number;
}
export function listAdminAnnouncements() {
  return apiRequest<{ items: AnnouncementDto[] }>('/admin/announcements')
}
export function createAnnouncement(body: Record<string, unknown>) {
  return adminWrite<{ id: string; version: number; state: string }>('/admin/announcements', body)
}
export function updateAnnouncement(id: string, body: Record<string, unknown>) {
  return adminWrite<{ id: string; version: number; state: string }>(`/admin/announcements/${id}`, body, { method: 'PATCH' })
}
export function previewAnnouncement(id: string, body: Record<string, unknown>) {
  return adminWrite<{ matches: boolean; html: string; title: string; button: unknown }>(`/admin/announcements/${id}/preview`, body)
}
export async function publishAnnouncement(id: string, body: { version: number; startAt: string; endAt: string; renotify?: boolean }, reason: string) {
  const confirmation = await confirmFlow('announcement.publish', id, body.version, body, reason)
  return adminWrite<{ id: string; version: number; state: string; noticeVersion: number }>(`/admin/announcements/${id}/publish`, { ...body, ...confirmation })
}
export async function offlineAnnouncement(id: string, version: number, reason: string) {
  const confirmation = await confirmFlow('announcement.offline', id, version, { version }, reason)
  return adminWrite<{ id: string; state: string }>(`/admin/announcements/${id}/offline`, { version, ...confirmation })
}

// ---- 消息模板与站内发送 ----
export interface NotificationTemplateDto {
  key: string; version: number; type: string; title: string; body: string; actionUrl: string | null;
  variables: Array<{ key: string; required?: boolean; label?: string }>; enabled: boolean;
}
export interface CampaignDto {
  id: string; status: string; executionVersion: number; templateSnapshot: { key: string; version: number; type: string; title: string; body: string };
  audience: unknown; snapshotAt: string; expiresAt: string; scheduledAt: string | null; stopReason: string | null; createdAt: string; finishedAt: string | null;
  counts: Record<string, number>;
  metrics: { frozen: number; pending: number; stopped: number; skipped: number; failed: number; delivered: number; revokedUnread: number; effectiveDelivered: number; read: number; visibleUnread: number; readRate: number | null; historicalReadRate: number | null; conserved: boolean };
}
export function listNotificationTemplates() {
  return apiRequest<{ items: NotificationTemplateDto[] }>('/admin/notification-templates')
}
export function createNotificationTemplate(body: Record<string, unknown>) {
  return adminWrite<{ key: string; version: number }>('/admin/notification-templates', body)
}
export function previewCampaign(body: Record<string, unknown>) {
  return adminWrite<{ snapshotId: string; recipientCount: number; skipped: Record<string, number>; sample: Array<Record<string, unknown>>; rendered: Record<string, unknown>; expiresAt: string; scheduledAt: string | null }>('/admin/notification-campaigns/preview', body)
}
export async function sendCampaign(body: { snapshotId: string; scheduledAt?: string | null }, reason: string) {
  const confirmation = await confirmFlow('notification.send', body.snapshotId, 0, { snapshotId: body.snapshotId, targetCount: 0 }, reason)
  return adminWrite<{ id: string; state: string }>('/admin/notification-campaigns', { ...body, ...confirmation })
}
export function listCampaigns() {
  return apiRequest<{ items: CampaignDto[] }>('/admin/notification-campaigns')
}
export function listCampaignRecipients(id: string, state?: string) {
  return apiRequest<{ items: Array<Record<string, unknown>>; nextCursor: string | null }>(`/admin/notification-campaigns/${id}/recipients`, { query: { state } })
}
async function campaignAction(id: string, action: 'stop' | 'recall-unread' | 'retry-failed', executionVersion: number, reason: string) {
  const previewActionName = action === 'stop' ? 'notification.stop' : action === 'recall-unread' ? 'notification.recall' : 'notification.retry'
  const confirmation = await confirmFlow(previewActionName, id, executionVersion, { executionVersion }, reason)
  return adminWrite<Record<string, unknown>>(`/admin/notification-campaigns/${id}/${action}`, { executionVersion, ...confirmation })
}
export function stopCampaign(id: string, executionVersion: number, reason: string) { return campaignAction(id, 'stop', executionVersion, reason) }
export function recallCampaign(id: string, executionVersion: number, reason: string) { return campaignAction(id, 'recall-unread', executionVersion, reason) }
export function retryCampaign(id: string, executionVersion: number, reason: string) { return campaignAction(id, 'retry-failed', executionVersion, reason) }

// ---- 门面、模板与审核 ----
export function listShowcaseVersions(slot?: string) {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/showcase/versions', { query: { slot } })
}
export function createShowcaseVersion(body: Record<string, unknown>) {
  return adminWrite<Record<string, unknown>>('/admin/showcase/versions', body)
}
export async function publishShowcaseVersion(id: string, version: number, reason: string) {
  const confirmation = await confirmFlow('showcase.publish', id, version, { id }, reason)
  return adminWrite<Record<string, unknown>>(`/admin/showcase/${id}/publish`, confirmation)
}
export function rollbackShowcaseVersion(id: string) {
  return adminWrite<Record<string, unknown>>(`/admin/showcase/${id}/rollback`, {})
}
export function listModerationCases(query: Record<string, string | undefined> = {}) {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/moderation/cases', { query })
}
export function openModerationCase(body: Record<string, unknown>) {
  return adminWrite<Record<string, unknown>>('/admin/moderation/cases', body)
}
export async function decideModerationCase(id: string, body: { decision: string; version: number; publicReason: string }, reason: string) {
  const confirmation = await confirmFlow('moderation.decision', id, body.version, { decision: body.decision, version: body.version, publicReason: body.publicReason }, reason)
  return adminWrite<Record<string, unknown>>(`/admin/moderation/cases/${id}/decisions`, { ...body, ...confirmation })
}
export function listModerationAppeals() {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/moderation/appeals')
}
export function decideAppeal(id: string, body: { decision: 'RESTORE' | 'REJECT' }) {
  return adminWrite<Record<string, unknown>>(`/admin/moderation/appeals/${id}/decisions`, body)
}

// ---- 订阅期次 ----
export function listAdminSubscriptions(ownerId?: string, status?: string) {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/billing/subscriptions', { query: { ownerId, status } })
}
export function listSubscriptionGrants(id: string) {
  return apiRequest<{ subscription: Record<string, unknown>; items: Array<Record<string, unknown>> }>(`/admin/billing/subscriptions/${id}/grants`)
}
export async function changeSubscription(id: string, body: { action: 'REPAIR_SCHEDULE' | 'STOP_FUTURE'; caseId: string }, reason: string) {
  const confirmation = await confirmFlow('subscription.change', id, 0, body, reason)
  return adminWrite<Record<string, unknown>>(`/admin/billing/subscriptions/${id}/changes`, { ...body, ...confirmation })
}

// ---- 号池告警、定价历史与成本 ----
export function getPoolHealth() {
  return apiRequest<Record<string, unknown>>('/admin/pool/health')
}
export function runPoolProbe(body: Record<string, unknown>) {
  return adminWrite<Record<string, unknown>>('/admin/pool/probes', body)
}
export function listIncidents(state?: string) {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/incidents', { query: { state } })
}
export async function incidentAction(id: string, body: Record<string, unknown>, revision: number, reason: string) {
  const confirmation = await confirmFlow('incident.action', id, revision, body, reason)
  return adminWrite<Record<string, unknown>>(`/admin/incidents/${id}/actions`, { ...body, ...confirmation })
}
export function listPricingVersions(query: Record<string, string | undefined> = {}) {
  return apiRequest<{ items: Array<Record<string, unknown>> }>('/admin/pricing/versions', { query })
}
export function getTaskCosts(query: Record<string, string | undefined> = {}) {
  return apiRequest<Record<string, unknown>>('/admin/metrics/task-costs', { query })
}
export function testSetting(scope: string, body: Record<string, unknown>) {
  return adminWrite<Record<string, unknown>>(`/admin/settings/${scope}/test`, body)
}
