import { apiRequest } from './http'

export interface PlatformStats {
  onlineUsers: number
  totalUsers: number
  newUsersToday: number
  circulatingCredits: number
  consumedCredits: number
}

export interface DauSeriesPoint {
  day: string
  activeUsers: number
}

export interface DauResponse {
  days: number
  series: DauSeriesPoint[]
}

export interface VendorStatItem {
  vendor: string
  total: number
  success: number
  successRate: number
  avgDurationMs: number | null
  lastStatus: 'succeeded' | 'failed' | null
  lastAt: string | null
  lastDurationMs: number | null
  history: Array<{ status: 'succeeded' | 'failed'; finishedAt: string }>
}

export interface VendorStatsResponse {
  days: number
  points: number
  vendors: VendorStatItem[]
}

export function getPlatformStats() {
  return apiRequest<PlatformStats>('/stats')
}

export function getDailyActiveUsers(days = 30) {
  return apiRequest<DauResponse>('/stats/dau', { query: { days } })
}

export function getVendorStats(days = 7, points = 60) {
  return apiRequest<VendorStatsResponse>('/stats/vendors', { query: { days, points } })
}
