import { apiRequest } from './http'

export type MusePoolReadinessReason =
  | 'pool_unconfigured'
  | 'pool_unreachable'
  | 'pool_auth_failed'
  | 'no_account'
  | 'no_enabled_models'
  | 'no_executable_models'

export interface MusePoolReadiness {
  ready: boolean
  reasons: MusePoolReadinessReason[]
  accountCount: number | null
  modelCount: number
  enabledModelCount: number
  executableModelCount: number
}

export type MuseModelKind = 'text' | 'image' | 'video' | 'audio'

export interface MuseModelDto {
  modelName: string
  requestModelKey: string
  routingAliases: string[]
  displayLabel: string
  description: string | null
  tags: string[]
  endpoints: string[]
  runtimeEndpoints: string[]
  kind: MuseModelKind
  enabled: boolean
  meta: Record<string, unknown> | null
  pricing?: {
    cost: number
    enabled: boolean
    specCosts: Array<{ specKey: string; cost: number; enabled: boolean }>
  }
  videoAnalysisPricing?: unknown
}

export interface ModelCatalogVendorDto {
  key: string
  name: string
  enabled: boolean
  baseUrlHost?: string | null
  hasApiKey?: boolean
  apiKeyEnabled?: boolean
}

export interface ModelCatalogModelDto {
  modelKey: string
  vendorKey: string
  labelZh: string
  kind: string
  enabled: boolean
  pricing?: {
    cost?: number
    enabled?: boolean
    specCosts?: Array<{ specKey: string; cost: number; enabled: boolean }>
  } | null
}

export interface BillingModelOption {
  modelKey: string
  labelZh: string
  kind: 'text' | 'image' | 'video' | string
  vendor?: string | null
}

export interface ModelCreditCostDto {
  modelKey: string
  specKey?: string | null
  cost: number
  enabled: boolean
  createdAt?: string
  updatedAt?: string
}

export function getMusePoolReadiness() {
  return apiRequest<MusePoolReadiness>('/muse-models/readiness')
}

export function listMuseModels(query?: { kind?: string; refresh?: boolean }) {
  return apiRequest<MuseModelDto[]>('/muse-models', {
    query: {
      kind: query?.kind,
      refresh: query?.refresh ? '1' : undefined,
    },
  })
}

export function updateMuseModelStatus(modelKey: string, enabled: boolean) {
  return apiRequest<MuseModelDto>('/muse-models/status', {
    method: 'PUT',
    body: { modelKey, enabled },
  })
}

export function listCatalogVendors() {
  return apiRequest<ModelCatalogVendorDto[]>('/model-catalog/vendors')
}

export function listCatalogModels(query?: { vendorKey?: string; kind?: string }) {
  return apiRequest<ModelCatalogModelDto[]>('/model-catalog/models', { query })
}

export function listBillingModels() {
  return apiRequest<BillingModelOption[]>('/billing/models')
}

export function listModelCreditCosts() {
  return apiRequest<ModelCreditCostDto[]>('/billing/model-costs')
}

export function upsertModelCreditCost(body: { modelKey: string; specKey?: string; cost: number; enabled: boolean }) {
  return apiRequest<ModelCreditCostDto>('/billing/model-costs', {
    method: 'POST',
    body,
  })
}

export function deleteModelCreditCost(modelKey: string, specKey?: string) {
  return apiRequest<void>(`/billing/model-costs/${encodeURIComponent(modelKey)}`, {
    method: 'DELETE',
    query: { specKey },
  })
}
