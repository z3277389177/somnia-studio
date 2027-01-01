import { API_BASE, type CommerceProductDto } from '../api/server'
import { appendTraceCode, readResponseTraceId } from '../utils/traceCode'

export type AccountProfile = {
  id: string
  login: string
  name: string
  avatarUrl: string | null
  bio: string | null
  email: string | null
  phone: string | null
  guest: boolean
  createdAt: string
}

export type AccountProject = {
  id: string
  name: string
  description: string | null
  coverUrl: string | null
  isPublic: boolean
  publishedAt: string | null
  likeCount: number
  viewCount: number
  updatedAt: string
}

export type AccountPublishedWork = {
  id: string
  title: string
  description: string | null
  videoUrl: string
  coverImageUrl: string | null
  publishedAt: string
  published: boolean
  sourceProjectId: string | null
  sourceProjectName: string | null
  sourceOwnerType: 'project' | 'chapter' | 'shortFilm' | null
  sourceOwnerId: string | null
  sourceChapterTitle: string | null
}

export type AccountOverview = {
  profile: AccountProfile
  credits: { balance: number; frozen: number }
  unreadCount: number
  membership: {
    enabled: boolean
    configured: boolean
    current: {
      planCode: string
      planName: string
      startAt: string
      endAt: string
      billingCycle: 'monthly' | 'annual'
      monthlyCredits: number
      dailyGiftCredits: number
      concurrencyLimit: number
      capacityLabel: string
    } | null
    plans: CommerceProductDto[]
  }
  guestRestricted: boolean
  checkIn: AccountCheckIn | null
}

export type AccountCheckIn = {
  configured: boolean
  enabled: boolean
  rewardCredits: number | null
  today: string
  checkedInToday: boolean
  cumulativeDays: number
  missedDays: number
  balance: number
}

export type AccountNotification = {
  id: string
  type: string
  title: string
  body: string
  actionUrl: string | null
  metadata: Record<string, unknown> | null
  readAt: string | null
  createdAt: string
}

export type AccountSession = {
  id: string
  deviceLabel: string
  createdAt: string
  lastSeenAt: string
  expiresAt: string
  revokedAt: string | null
  revokedReason: string | null
  active: boolean
  current: boolean
}

export type AccountCreditEntry = {
  id: string
  type: string
  amount: number
  taskId: string | null
  taskKind: string | null
  note: string | null
  createdAt: string
  creditsTotalAfter: number
  creditsFrozenAfter: number
  creditsAvailableAfter: number
  settlesReservation: boolean
}

export type AccountCreditsPage = CursorPage<AccountCreditEntry> & {
  creditsTotal: number
  creditsFrozen: number
  creditsAvailable: number
}

export type AccountCreditCategory = {
  key: 'chat' | 'image' | 'video' | 'compose' | 'other' | string
  label: string
  credits: number
  entries: number
}

export type AccountCreditCategorySummary = {
  totalCredits: number
  categories: AccountCreditCategory[]
}

export type ProjectCreditEntry = {
  id: string
  type: string
  amount: number
  taskId: string | null
  taskKind: string | null
  note: string | null
  createdAt: string
  settlesReservation: boolean
  settlementState: 'settling' | 'settled' | 'released'
  category: AccountCreditCategory['key']
  taskStatus: string | null
  nodeId: string | null
  workflowExecutionId: string | null
  failureReason: string | null
}

export type ProjectCreditsSummary = {
  frozenCredits: number
  deductedCredits: number
  releasedCredits: number
  settlingCount: number
  settledCount: number
  failedTaskCount: number
}

export type ProjectCreditsPage = CursorPage<ProjectCreditEntry> & {
  project: { id: string; name: string }
  summary: ProjectCreditsSummary
}

function accountContractRecord(value: unknown, scope: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${scope}响应合同不匹配：预期对象`)
  }
  return value as Record<string, unknown>
}

function accountContractString(record: Record<string, unknown>, key: string, scope: string): string {
  const value = record[key]
  if (typeof value !== 'string') throw new Error(`${scope}响应合同不匹配：${key} 必须是字符串`)
  return value
}

function accountContractNullableString(record: Record<string, unknown>, key: string, scope: string): string | null {
  const value = record[key]
  if (value === null) return null
  if (typeof value !== 'string') throw new Error(`${scope}响应合同不匹配：${key} 必须是字符串或 null`)
  return value
}

function accountContractNumber(record: Record<string, unknown>, key: string, scope: string): number {
  const value = record[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${scope}响应合同不匹配：${key} 必须是有限数值`)
  }
  return value
}

function accountContractBoolean(record: Record<string, unknown>, key: string, scope: string): boolean {
  const value = record[key]
  if (typeof value !== 'boolean') throw new Error(`${scope}响应合同不匹配：${key} 必须是布尔值`)
  return value
}

export function parseAccountCreditsPage(value: unknown): AccountCreditsPage {
  const scope = '积分账单'
  const record = accountContractRecord(value, scope)
  const rawItems = record.items
  if (!Array.isArray(rawItems)) throw new Error(`${scope}响应合同不匹配：items 必须是数组`)
  const nextCursor = accountContractNullableString(record, 'nextCursor', scope)
  return {
    creditsTotal: accountContractNumber(record, 'creditsTotal', scope),
    creditsFrozen: accountContractNumber(record, 'creditsFrozen', scope),
    creditsAvailable: accountContractNumber(record, 'creditsAvailable', scope),
    nextCursor,
    items: rawItems.map((value, index) => {
      const itemScope = `${scope}第 ${index + 1} 条记录`
      const item = accountContractRecord(value, itemScope)
      return {
        id: accountContractString(item, 'id', itemScope),
        type: accountContractString(item, 'type', itemScope),
        amount: accountContractNumber(item, 'amount', itemScope),
        taskId: accountContractNullableString(item, 'taskId', itemScope),
        taskKind: accountContractNullableString(item, 'taskKind', itemScope),
        note: accountContractNullableString(item, 'note', itemScope),
        createdAt: accountContractString(item, 'createdAt', itemScope),
        creditsTotalAfter: accountContractNumber(item, 'creditsTotalAfter', itemScope),
        creditsFrozenAfter: accountContractNumber(item, 'creditsFrozenAfter', itemScope),
        creditsAvailableAfter: accountContractNumber(item, 'creditsAvailableAfter', itemScope),
        settlesReservation: accountContractBoolean(item, 'settlesReservation', itemScope),
      }
    }),
  }
}

export function parseAccountCreditSummary(value: unknown): AccountCreditCategorySummary {
  const scope = '积分消费汇总'
  const record = accountContractRecord(value, scope)
  const rawCategories = record.categories
  if (!Array.isArray(rawCategories)) throw new Error(`${scope}响应合同不匹配：categories 必须是数组`)
  return {
    totalCredits: accountContractNumber(record, 'totalCredits', scope),
    categories: rawCategories.map((value, index) => {
      const itemScope = `${scope}第 ${index + 1} 类`
      const item = accountContractRecord(value, itemScope)
      return {
        key: accountContractString(item, 'key', itemScope),
        label: accountContractString(item, 'label', itemScope),
        credits: accountContractNumber(item, 'credits', itemScope),
        entries: accountContractNumber(item, 'entries', itemScope),
      }
    }),
  }
}

export function parseProjectCreditsPage(value: unknown): ProjectCreditsPage {
  const scope = '项目积分明细'
  const record = accountContractRecord(value, scope)
  const project = accountContractRecord(record.project, `${scope}项目`)
  const summary = accountContractRecord(record.summary, `${scope}汇总`)
  const rawItems = record.items
  if (!Array.isArray(rawItems)) throw new Error(`${scope}响应合同不匹配：items 必须是数组`)
  const nextCursor = accountContractNullableString(record, 'nextCursor', scope)
  const settlementStates = new Set(['settling', 'settled', 'released'])
  return {
    project: {
      id: accountContractString(project, 'id', `${scope}项目`),
      name: accountContractString(project, 'name', `${scope}项目`),
    },
    summary: {
      frozenCredits: accountContractNumber(summary, 'frozenCredits', `${scope}汇总`),
      deductedCredits: accountContractNumber(summary, 'deductedCredits', `${scope}汇总`),
      releasedCredits: accountContractNumber(summary, 'releasedCredits', `${scope}汇总`),
      settlingCount: accountContractNumber(summary, 'settlingCount', `${scope}汇总`),
      settledCount: accountContractNumber(summary, 'settledCount', `${scope}汇总`),
      failedTaskCount: accountContractNumber(summary, 'failedTaskCount', `${scope}汇总`),
    },
    nextCursor,
    items: rawItems.map((value, index) => {
      const itemScope = `${scope}第 ${index + 1} 条记录`
      const item = accountContractRecord(value, itemScope)
      const settlementState = accountContractString(item, 'settlementState', itemScope)
      if (!settlementStates.has(settlementState)) {
        throw new Error(`${itemScope}响应合同不匹配：settlementState 无效`)
      }
      return {
        id: accountContractString(item, 'id', itemScope),
        type: accountContractString(item, 'type', itemScope),
        amount: accountContractNumber(item, 'amount', itemScope),
        taskId: accountContractNullableString(item, 'taskId', itemScope),
        taskKind: accountContractNullableString(item, 'taskKind', itemScope),
        note: accountContractNullableString(item, 'note', itemScope),
        createdAt: accountContractString(item, 'createdAt', itemScope),
        settlesReservation: accountContractBoolean(item, 'settlesReservation', itemScope),
        settlementState: settlementState as ProjectCreditEntry['settlementState'],
        category: accountContractString(item, 'category', itemScope),
        taskStatus: accountContractNullableString(item, 'taskStatus', itemScope),
        nodeId: accountContractNullableString(item, 'nodeId', itemScope),
        workflowExecutionId: accountContractNullableString(item, 'workflowExecutionId', itemScope),
        failureReason: accountContractNullableString(item, 'failureReason', itemScope),
      }
    }),
  }
}

type CursorPage<T> = { items: T[]; nextCursor: string | null }

export const SAVED_ACCOUNT_PROBE_HEADER = 'X-TapCanvas-Source'
export const SAVED_ACCOUNT_PROBE_VALUE = 'saved-account-candidate'

async function readErrorMessage(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null)
  const message = body && typeof body === 'object'
    ? String((body as Record<string, unknown>).error || (body as Record<string, unknown>).message || '')
    : ''
  return appendTraceCode(message || `请求失败 (${response.status})`, readResponseTraceId(response, body))
}

async function accountRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.headers || {}),
    },
  })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  return await response.json() as T
}

function cursorPath(path: string, cursor?: string | null): string {
  const query = new URLSearchParams({ limit: '20' })
  if (cursor) query.set('cursor', cursor)
  return `${path}?${query.toString()}`
}

export const getAccountOverview = (): Promise<AccountOverview> => accountRequest('/account/overview')

export const getAccountProfile = (): Promise<AccountProfile> => accountRequest('/account/profile')
export const updateAccountProfile = (payload: { name?: string; bio?: string | null; avatarUrl?: string | null }): Promise<AccountProfile> =>
  accountRequest('/account/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
export const getAccountCheckIn = (): Promise<AccountCheckIn> => accountRequest('/account/check-in')
export const performAccountCheckIn = (): Promise<AccountCheckIn & { awarded: boolean }> => accountRequest('/account/check-in', { method: 'POST' })
export const listAccountWorks = (cursor?: string | null): Promise<CursorPage<AccountPublishedWork>> => accountRequest(cursorPath('/account/works', cursor))
export const updateAccountWorkPublication = (id: string, published: boolean): Promise<{ id: string; published: boolean }> =>
  accountRequest(`/account/works/${encodeURIComponent(id)}/publication`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ published }) })
export const deleteAccountWork = (id: string): Promise<{ id: string; deleted: boolean }> =>
  accountRequest(`/account/works/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const listAccountLikes = (cursor?: string | null): Promise<CursorPage<{
  likeId: string
  likedAt: string
  available: boolean
  project: (AccountProject & { owner: { login: string; name: string | null; avatarUrl: string | null } | null }) | null
}>> => accountRequest(cursorPath('/account/likes', cursor))
export const listAccountCredits = async (cursor?: string | null): Promise<AccountCreditsPage> =>
  parseAccountCreditsPage(await accountRequest<unknown>(cursorPath('/account/credits', cursor)))
export const getAccountCreditSummary = async (): Promise<AccountCreditCategorySummary> =>
  parseAccountCreditSummary(await accountRequest<unknown>('/account/credits/summary'))
export const getProjectCredits = async (projectId: string, cursor?: string | null): Promise<ProjectCreditsPage> =>
  parseProjectCreditsPage(await accountRequest<unknown>(cursorPath(`/account/projects/${encodeURIComponent(projectId)}/credits`, cursor)))
export const listAccountNotifications = (filter: 'all' | 'unread' | 'read', cursor?: string | null): Promise<CursorPage<AccountNotification> & { unreadCount: number }> => {
  const query = new URLSearchParams({ limit: '20', filter })
  if (cursor) query.set('cursor', cursor)
  return accountRequest(`/account/notifications?${query.toString()}`)
}
export const readAccountNotification = (id: string): Promise<{ id: string; readAt: string; updated: boolean }> =>
  accountRequest(`/account/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' })
export const readAllAccountNotifications = (): Promise<{ updatedCount: number; readAt: string }> =>
  accountRequest('/account/notifications/read-all', { method: 'POST' })
export const listAccountSessions = (): Promise<{ items: AccountSession[] }> => accountRequest('/account/sessions')
export const revokeAccountSession = (id: string): Promise<{ id: string; revokedAt: string; current: boolean }> =>
  accountRequest(`/account/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const logoutAccount = (): Promise<{ revoked: boolean }> => accountRequest('/account/logout', { method: 'POST' })

export type SiteAnnouncement = {
  id: string; version: number; positionKey: string; audience: string; title: string; html: string;
  button: { label: string; url: string } | null; startAt: string; endAt: string; priority: number; sortWeight: number;
  dismissPolicy: string; noticeVersion: number; publishedAt: string | null; dismissed: boolean; dismissedUntil: string | null;
}

export type SiteAnnouncementsResponse = { items: SiteAnnouncement[]; serverTime: string; nextChangeAt: string | null }

export const listSiteAnnouncements = (position?: string): Promise<SiteAnnouncementsResponse> =>
  accountRequest(`/site/announcements${position ? `?position=${encodeURIComponent(position)}` : ''}`)

export const dismissAccountAnnouncement = (id: string, noticeVersion: number): Promise<{ announcementId: string; dismissedAt: string; untilAt: string | null }> =>
  accountRequest(`/account/announcements/${encodeURIComponent(id)}/dismiss`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ noticeVersion }) })

export const recordSiteAnnouncementEvent = (id: string, payload: { version: number; kind: 'view' | 'click'; eventId: string }): Promise<{ accepted: boolean }> =>
  accountRequest(`/site/announcements/${encodeURIComponent(id)}/events`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })

export type NotificationPreferences = { promoEnabled: boolean; quietStart: string | null; quietEnd: string | null; timezone: string }
export const getAccountNotificationPreferences = (): Promise<NotificationPreferences> => accountRequest('/account/notification-preferences')
export const updateAccountNotificationPreferences = (payload: Partial<NotificationPreferences>): Promise<NotificationPreferences> =>
  accountRequest('/account/notification-preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
