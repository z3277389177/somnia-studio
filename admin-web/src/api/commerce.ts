import { apiRequest } from './http'

export interface ProductDto {
  id: string
  title: string
  subtitle?: string | null
  description?: string | null
  currency: string
  priceCents: number
  stock: number
  status: 'draft' | 'active' | 'inactive'
  coverImageUrl?: string | null
  entitlementType?: string | null
  entitlement?: {
    entitlementType: string
    config?: Record<string, unknown>
  } | null
  createdAt?: string
  updatedAt?: string
}

export interface DictionaryItemDto {
  id: string
  dictType: string
  code: string
  name: string
  valueJson?: string | null
  enabled: boolean
  sortOrder: number
}

export interface TeamDto {
  id: string
  name: string
  credits: number
  creditsFrozen: number
  creditsAvailable: number
  maxMembers: number
  memberCount: number
  personal?: boolean
  createdAt: string
  updatedAt: string
}

export interface TeamMemberDto {
  id?: string
  userId: string
  login?: string
  name?: string | null
  email?: string | null
  role: string
  createdAt?: string
}

export interface TeamSubscriptionPlanDto {
  id: string
  name: string
  tier: string
  maxSeats: number
  minSeats: number
  features?: Record<string, unknown> | string[]
  sortWeight?: number
  enabled: boolean
}

export interface TeamCreditLedgerEntryDto {
  id: string
  entryType: string
  amount: number
  note?: string | null
  createdAt: string
}

export function listProducts(query: { keyword?: string; status?: string; entitlementType?: string; page?: number; size?: number }) {
  return apiRequest<{ items: ProductDto[]; total: number; page: number; size: number }>('/products', { query })
}

export function createProduct(body: {
  title: string
  subtitle?: string
  description?: string
  currency?: string
  priceCents: number
  stock: number
  status?: 'draft' | 'active' | 'inactive'
  coverImageUrl?: string
}) {
  return apiRequest<ProductDto>('/products', { method: 'POST', body })
}

export function updateProduct(id: string, body: Record<string, unknown>) {
  return apiRequest<ProductDto>(`/products/${encodeURIComponent(id)}`, { method: 'PUT', body })
}

export function updateProductStatus(id: string, status: 'draft' | 'active' | 'inactive') {
  return apiRequest<ProductDto>(`/products/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: { status },
  })
}

export function deleteProduct(id: string) {
  return apiRequest<void>(`/products/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function bindProductEntitlement(productId: string, entitlementType: string, config: Record<string, unknown>) {
  return apiRequest<Record<string, unknown>>(`/commerce/products/${encodeURIComponent(productId)}/entitlement`, {
    method: 'POST',
    body: { entitlementType, config },
  })
}

export function listDictionaries(dictType?: string) {
  return apiRequest<DictionaryItemDto[]>('/commerce/dictionaries', { query: { dictType } })
}

export function upsertDictionary(body: {
  id?: string
  dictType: string
  code: string
  name: string
  valueJson?: string
  enabled?: boolean
  sortOrder?: number
}) {
  return apiRequest<DictionaryItemDto>('/commerce/dictionaries', { method: 'POST', body })
}

export function deleteDictionary(id: string) {
  return apiRequest<void>(`/commerce/dictionaries/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listTeams() {
  return apiRequest<TeamDto[]>('/teams')
}

export function createTeam(body: { name: string; ownerLogin?: string; ownerUserId?: string }) {
  return apiRequest<{ id: string }>('/teams', { method: 'POST', body })
}

export function topupTeam(teamId: string, amount: number, note?: string) {
  return apiRequest<TeamDto>(`/teams/${encodeURIComponent(teamId)}/topup`, {
    method: 'POST',
    body: { amount, note: note || undefined },
  })
}

export function listTeamMembers(teamId: string) {
  return apiRequest<TeamMemberDto[]>(`/teams/${encodeURIComponent(teamId)}/members`)
}

export function addTeamMember(teamId: string, body: { login?: string; userId?: string; role?: string }) {
  return apiRequest<void>(`/teams/${encodeURIComponent(teamId)}/members`, { method: 'POST', body })
}

export function listTeamLedger(teamId: string, limit = 30) {
  return apiRequest<{ items: TeamCreditLedgerEntryDto[]; hasMore: boolean }>(
    `/teams/${encodeURIComponent(teamId)}/ledger`,
    { query: { limit } },
  )
}

export function listAllTeamPlans() {
  return apiRequest<TeamSubscriptionPlanDto[]>('/teams/subscription-plans/admin/all')
}

export function upsertTeamPlan(body: {
  id?: string
  name: string
  tier: string
  maxSeats: number
  minSeats: number
  features: Record<string, unknown>
  sortWeight?: number
  enabled?: boolean
}) {
  if (body.id) {
    return apiRequest<TeamSubscriptionPlanDto>(`/teams/subscription-plans/admin/${encodeURIComponent(body.id)}`, {
      method: 'PUT',
      body,
    })
  }
  return apiRequest<TeamSubscriptionPlanDto>('/teams/subscription-plans/admin', {
    method: 'POST',
    body,
  })
}

export function activateTeamSubscription(teamId: string, body: { planId: string; billingCycle: 'annual'; seatCount: number; issueCreditsNow?: boolean }) {
  return apiRequest<Record<string, unknown>>(`/teams/${encodeURIComponent(teamId)}/subscription`, {
    method: 'POST',
    body,
  })
}
