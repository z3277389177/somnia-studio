import { apiRequest } from './http'

export interface AuthUser {
  sub: string
  login: string
  name?: string | null
  avatarUrl?: string | null
  email?: string | null
  phone?: string | null
  hasPassword?: boolean
  role: string | null
  guest?: boolean
}

export interface AuthSessionResponse {
  authenticated: boolean
  user?: AuthUser
}

export function loginAdmin(username: string, password: string) {
  return apiRequest<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    body: { username, password },
    skipRefresh: true,
  })
}

export function fetchSession() {
  return apiRequest<AuthSessionResponse>('/auth/session', {
    skipRefresh: false,
  })
}

export function logoutAdmin() {
  return apiRequest<{ revoked: boolean }>('/account/logout', {
    method: 'POST',
    skipRefresh: true,
  })
}
