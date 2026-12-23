import { apiRequest } from './http'

export interface AdminNotificationItem {
  id: string
  userId: string
  userName?: string | null
  type: string
  title: string
  body: string
  readAt?: string | null
  createdAt: string
}

export interface AdminSessionItem {
  id: string
  userId: string
  userName?: string | null
  deviceLabel?: string | null
  createdAt: string
  lastSeenAt?: string | null
  expiresAt?: string | null
  revokedAt?: string | null
  revokedReason?: string | null
}

export function listAdminNotifications(limit = 30) {
  return apiRequest<{ items: AdminNotificationItem[]; nextCursor?: string | null; hasMore?: boolean }>(
    '/admin/account/notifications',
    { query: { limit } },
  )
}

export function sendAdminNotification(body: {
  audience: 'all' | 'users'
  userIds?: string[]
  type: string
  title: string
  body: string
  actionUrl?: string | null
}) {
  return apiRequest<{ createdCount: number; createdAt: string }>('/admin/account/notifications', {
    method: 'POST',
    body,
  })
}

export function listAdminSessions(query: { userId?: string; activeOnly?: boolean; limit?: number }) {
  return apiRequest<{ items: AdminSessionItem[]; nextCursor?: string | null; hasMore?: boolean }>(
    '/admin/account/sessions',
    {
      query: {
        userId: query.userId,
        activeOnly: query.activeOnly === false ? 'false' : 'true',
        limit: query.limit ?? 50,
      },
    },
  )
}

export function revokeAdminSession(id: string) {
  return apiRequest<{ id: string; revokedAt: string }>(`/admin/account/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
