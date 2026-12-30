import { apiRequest } from './http'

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
