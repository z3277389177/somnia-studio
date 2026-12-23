import { apiRequest } from './http'

export interface AdminUserMembership {
  subscriptionId: string
  planCode: string
  startAt: string
  endAt: string
  billingCycle: 'monthly' | 'annual' | string
  monthlyCredits: number
  dailyGiftCredits: number
  concurrencyLimit: number
  capacityLabel?: string | null
  timezone?: string | null
}

export interface AdminUserDto {
  id: string
  login: string
  name?: string | null
  avatarUrl?: string | null
  email?: string | null
  phone?: string | null
  role: string | null
  guest: boolean
  disabled: boolean
  deletedAt?: string | null
  lastSeenAt?: string | null
  createdAt: string
  updatedAt: string
  accountId?: string | null
  accountName?: string | null
  credits: number
  creditsFrozen: number
  creditsAvailable: number
  membership?: AdminUserMembership | null
}

export interface AdminUsersResponse {
  items: AdminUserDto[]
  total: number
  page: number
  pageSize: number
}

export interface AdminUserCreditsOverview {
  userId: string
  teamId?: string | null
  totals: {
    deductTotal: number
    deductMonth: number
    deductToday: number
    frozenNow: number
    countTotal: number
  }
  byTaskKind: Array<{ taskKind: string; count: number; amount: number }>
}

export interface AdminLedgerEntry {
  id: string
  entryType: string
  amount: number
  taskId?: string | null
  taskKind?: string | null
  actorUserId?: string | null
  note?: string | null
  createdAt: string
}

export interface AdminTaskLogBundle {
  taskId: string
  userId: string
  result: {
    vendor?: string
    kind?: string
    status?: string
    completedAt?: string | null
    updatedAt?: string | null
    raw?: unknown
  } | null
  credits: {
    reserved: number
    deducted: number
    released: number
    pending: number
  }
  statuses: Array<{
    id?: string
    provider?: string
    status?: string
    data?: unknown
    createdAt?: string
    completedAt?: string | null
  }>
  vendorCalls: Array<{
    rowId?: string | number
    vendor?: string
    status?: string
    startedAt?: string | null
    finishedAt?: string | null
    durationMs?: number | null
    errorMessage?: string | null
    requestJson?: unknown
    responseJson?: unknown
  }>
}

export interface AdminCreditGrantRecord {
  id: string
  subscriptionId?: string
  ownerId?: string
  teamId?: string
  userLogin?: string | null
  userName?: string | null
  userEmail?: string | null
  planCode?: string | null
  subscriptionStatus?: string | null
  grantType: 'monthly' | 'daily' | string
  grantKey?: string | null
  amount: number
  grantedAt: string
  expiresAt?: string | null
  expiredAmount?: number | null
  processedAt?: string | null
}

export interface VendorCallLogItem {
  vendor: string
  taskId: string
  userId: string
  userLogin?: string | null
  userName?: string | null
  taskKind?: string | null
  status: string
  startedAt?: string | null
  finishedAt?: string | null
  durationMs?: number | null
  errorMessage?: string | null
  requestPayload?: unknown
  upstreamResponse?: unknown
  createdAt: string
  updatedAt?: string
}

export function listAdminUsers(query: { q?: string; page?: number; pageSize?: number; includeDeleted?: boolean }) {
  return apiRequest<AdminUsersResponse>('/admin/users', {
    query: {
      q: query.q,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      includeDeleted: query.includeDeleted ? '1' : '0',
    },
  })
}

export function updateAdminUser(userId: string, patch: { role?: 'admin' | null; disabled?: boolean }) {
  return apiRequest<AdminUserDto>(`/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteAdminUser(userId: string) {
  return apiRequest<void>(`/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  })
}

export function adjustAdminUserCredits(userId: string, delta: number, note?: string) {
  return apiRequest<AdminUserDto>(`/admin/users/${encodeURIComponent(userId)}/credits`, {
    method: 'POST',
    body: { delta, note: note || undefined },
  })
}

export function setAdminUserMembership(
  userId: string,
  payload: { productId: string | null; skuId?: string | null; endAt?: string | null },
) {
  return apiRequest<AdminUserDto>(`/admin/users/${encodeURIComponent(userId)}/membership`, {
    method: 'PUT',
    body: payload,
  })
}

export function fetchAdminUserCredits(userId: string) {
  return apiRequest<AdminUserCreditsOverview>(`/admin/users/${encodeURIComponent(userId)}/credits`)
}

export function fetchAdminUserCreditsLedger(
  userId: string,
  query: {
    entryTypes?: string
    taskIdLike?: string
    since?: string
    until?: string
    cursor?: string
    cursorAt?: string
    limit?: number
  },
) {
  return apiRequest<{ items: AdminLedgerEntry[]; nextCursor: { id: string; createdAt: string } | null }>(
    `/admin/users/${encodeURIComponent(userId)}/credits/ledger`,
    { query },
  )
}

export function fetchAdminUserTaskLog(userId: string, taskId: string) {
  return apiRequest<AdminTaskLogBundle>(
    `/admin/users/${encodeURIComponent(userId)}/tasks/${encodeURIComponent(taskId)}/log`,
  )
}

export function listAdminCreditGrants(query: {
  q?: string
  grantType?: string
  from?: string
  to?: string
  page?: number
  pageSize?: number
}) {
  return apiRequest<{ items: AdminCreditGrantRecord[]; total: number; page: number; pageSize: number }>(
    '/admin/users/credit-grants',
    { query },
  )
}

export function listEmailCampaignRecipients(page = 1, pageSize = 20) {
  return apiRequest<{ items: Array<{ id: string; email: string; login: string }>; total: number; page: number; pageSize: number }>(
    '/admin/users/email-campaign/recipients',
    { query: { page, pageSize } },
  )
}

export function sendEmailCampaign(subject: string, body: string) {
  return apiRequest<{ total: number; sent: number; failed: number; skippedNoEmail: number }>(
    '/admin/users/email-campaign',
    { method: 'POST', body: { subject, body } },
  )
}

export function listPlatformTaskLogs(query: {
  page?: number
  pageSize?: number
  vendor?: string
  userId?: string
  taskId?: string
  status?: string
  taskKind?: string
  createdFrom?: string
  createdTo?: string
}) {
  return apiRequest<{ items: VendorCallLogItem[]; page: number; pageSize: number; total: number; totalPages: number }>(
    '/tasks/logs',
    { query },
  )
}
