import { apiRequest } from './http'

export interface AccountSettings {
  checkInEnabled: boolean
  checkInRewardCredits: number
  membershipEnabled: boolean
  sessionTtlDays: number
  maxActiveSessions: number
}

export interface AccountSettingsState {
  configured: boolean
  settings: AccountSettings | null
  effectiveSessionTtlDays: number
  effectiveMaxActiveSessions: number
}

export interface ReferralConfigRow {
  id?: string
  enabled: boolean
  title: string
  body: string
  cta_text: string
  image_url?: string | null
  anti_self_check: boolean
  anti_self_window_days: number
  invitee_welcome_credits: number
  updated_at?: string | null
}

export interface ReferralOverviewItem {
  referrer_user_id: string
  referrer_login: string
  referrer_phone?: string | null
  referrer_invite_code?: string | null
  invitee_count: number
  total_granted_credits: number
  last_grant_at?: string | null
}

export interface ReferralBindingItem {
  invitee_user_id: string
  invitee_login: string
  invitee_phone?: string | null
  referrer_user_id: string
  referrer_login: string
  referrer_phone?: string | null
  referrer_bound_at?: string | null
  invitee_grant_total: number
}

export interface ReferralGrantItem {
  id: string
  referrer_user_id: string
  invitee_user_id: string
  referrer_login?: string | null
  invitee_login?: string | null
  kind: string
  granted_credits: number
  created_at: string
}

export function getAccountSettings() {
  return apiRequest<AccountSettingsState>('/admin/account/settings')
}

export function saveAccountSettings(body: AccountSettings) {
  return apiRequest<AccountSettingsState>('/admin/account/settings', { method: 'PUT', body })
}

export function getReferralConfig() {
  return apiRequest<ReferralConfigRow>('/admin/referral/config')
}

export function saveReferralConfig(body: Partial<ReferralConfigRow>) {
  return apiRequest<ReferralConfigRow>('/admin/referral/config', { method: 'PUT', body })
}

export function regenerateReferralImage() {
  return apiRequest<ReferralConfigRow>('/admin/referral/image:regenerate', { method: 'POST' })
}

export function listReferralOverview(search?: string, limit = 100) {
  return apiRequest<{ items: ReferralOverviewItem[] }>('/admin/referral/overview', {
    query: { search, limit },
  })
}

export function listReferralBindings(referrerUserId?: string, limit = 200) {
  return apiRequest<{ items: ReferralBindingItem[] }>('/admin/referral/bindings', {
    query: { referrerUserId, limit },
  })
}

export function listReferralGrants(referrerUserId?: string, limit = 200) {
  return apiRequest<{ items: ReferralGrantItem[] }>('/admin/referral/grants', {
    query: { referrerUserId, limit },
  })
}
