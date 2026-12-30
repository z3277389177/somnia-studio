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

export function listProducts(query: { keyword?: string; status?: string; entitlementType?: string; page?: number; size?: number }) {
  return apiRequest<{ items: ProductDto[]; total: number; page: number; size: number }>('/products', { query })
}
