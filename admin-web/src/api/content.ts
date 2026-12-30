import { apiRequest } from './http'
import { adminWrite } from './commercial'

// ---- 技能管理 ----
export interface AgentSkillDto {
  id: string
  key: string
  name: string
  description: string | null
  content: string
  logoUrl: string | null
  category: string
  enabled: boolean
  visible: boolean
  sortOrder: number | null
  createdAt: string
  updatedAt: string
}

export interface AgentSkillUpsertBody {
  id?: string
  key?: string
  name?: string
  description?: string | null
  content?: string
  logoUrl?: string | null
  category?: string
  enabled?: boolean
  visible?: boolean
  sortOrder?: number | null
}

export function listAgentSkills() {
  return apiRequest<AgentSkillDto[]>('/admin/agents/skills')
}

export function upsertAgentSkill(body: AgentSkillUpsertBody) {
  return adminWrite<AgentSkillDto>('/admin/agents/skills', body)
}

export function deleteAgentSkill(id: string) {
  return adminWrite<void>(`/admin/agents/skills/${encodeURIComponent(id)}`, undefined, { method: 'DELETE' })
}

// ---- 提示词库管理 ----
export interface PromptLibraryModelDto {
  slug: string
  name: string
}

export interface PromptLibraryMediaDto {
  id?: string
  kind: 'image' | 'video'
  url: string
  thumbnailUrl?: string | null
  width?: number | null
  height?: number | null
  order?: number
}

export interface PromptLibraryMetricsDto {
  likes: number
  views: number
  shares: number
  comments: number
  bookmarks: number
  quotes: number
}

export interface PromptLibraryAdminEntryDto {
  id: string
  key: string | null
  title: string
  description: string | null
  promptText: string
  promptTextOriginal: string | null
  mediaType: 'image' | 'video'
  enabled: boolean
  authorLabel: string
  publishedAt: string | null
  latestSourceAt: string
  createdAt: string
  updatedAt: string
  likes: number
  comments: number
  categories: string[]
  sourceUrl: string
  sourceSite: string
  originalLanguage: string | null
  metrics: PromptLibraryMetricsDto
  models: PromptLibraryModelDto[]
  media: PromptLibraryMediaDto[]
}

export interface PromptLibraryAdminEntryInput {
  key?: string
  title: string
  description?: string | null
  promptText: string
  promptTextOriginal?: string | null
  mediaType: 'image' | 'video'
  authorLabel?: string
  publishedAt?: string | null
  categories?: string[]
  models?: PromptLibraryModelDto[]
  media?: PromptLibraryMediaDto[]
  sourceUrl?: string
  sourceSite?: string
  originalLanguage?: string | null
  metrics?: Partial<PromptLibraryMetricsDto>
}

export interface PromptLibraryImportResult {
  total: number
  created: number
  updated: number
}

export function listAdminPromptEntries(query: { query?: string; mediaType?: string; page?: number; pageSize?: number }) {
  return apiRequest<{ items: PromptLibraryAdminEntryDto[]; total: number; page: number; pageSize: number }>('/admin/prompt-library/entries', { query })
}

export function createAdminPromptEntry(body: PromptLibraryAdminEntryInput) {
  return adminWrite<PromptLibraryAdminEntryDto>('/admin/prompt-library/entries', body)
}

export function updateAdminPromptEntry(id: string, body: PromptLibraryAdminEntryInput) {
  return adminWrite<PromptLibraryAdminEntryDto>(`/admin/prompt-library/entries/${encodeURIComponent(id)}`, body, { method: 'PUT' })
}

export function setAdminPromptEntryVisibility(id: string, enabled: boolean) {
  return adminWrite<PromptLibraryAdminEntryDto>(`/admin/prompt-library/entries/${encodeURIComponent(id)}/visibility`, { enabled }, { method: 'PATCH' })
}

export function deleteAdminPromptEntry(id: string) {
  return adminWrite<void>(`/admin/prompt-library/entries/${encodeURIComponent(id)}`, undefined, { method: 'DELETE' })
}

export function importSeedPromptEntries() {
  return adminWrite<PromptLibraryImportResult>('/admin/prompt-library/entries/import-seeds', {})
}

// ---- 首页装修与门面 ----
export interface HomepageSkillCardDto {
  title: string
  subtitle: string | null
  imageUrl: string | null
  link: string | null
}

export interface HomepageDecorationDto {
  greetingSubtitle: string | null
  heroPlaceholder: string | null
  skillCards: HomepageSkillCardDto[]
  loginVideos: Array<{ url: string; posterUrl: string | null; caption: string | null }>
  updatedAt?: string | null
}

export function getHomepageDecoration() {
  return apiRequest<HomepageDecorationDto>('/assets/homepage-decoration')
}

export function saveHomepageDecoration(body: { greetingSubtitle: string | null; heroPlaceholder: string | null; skillCards: HomepageSkillCardDto[] }) {
  return adminWrite<HomepageDecorationDto>('/admin/showcase/homepage-decoration', body, { method: 'PUT' })
}

export interface HomepageCarouselSlideDto {
  imageUrl: string
  title: string | null
  linkUrl: string | null
}

export function getHomepageCarousel() {
  return apiRequest<{ slides: HomepageCarouselSlideDto[] }>('/assets/homepage-carousel')
}

export interface HomepagePublishedAssetDto {
  id: string
  name: string
  type: 'image' | 'video'
  url: string
  createdAt: string
}

export function getHomepagePublishedAssets() {
  return apiRequest<HomepagePublishedAssetDto[]>('/assets/published', { query: { surface: 'homepage', limit: 8 } })
}

export function getSiteShowcaseWeights() {
  return apiRequest<{ items: Record<string, { weights?: Record<string, number> }> }>('/site/showcase', { query: { slot: 'hub-carousel' } })
}
