import { apiRequest } from './http'

export interface AdminProjectDto {
  id: string
  name: string
  isPublic: boolean
  ownerId: string
  owner?: string | null
  ownerName?: string | null
  cloneCount: number
  sortWeight: number
  flowCount: number
  templateTitle?: string | null
  templateDescription?: string | null
  templateCoverUrl?: string | null
  createdAt: string
  updatedAt: string
}

export interface PromptLibrarySummary {
  entryCount: number
  mediaCount: number
  sourceCount: number
  modelCount: number
}

export interface PromptLibraryCrawlRun {
  id: string
  targetSite?: string
  status: string
  discoveredCount: number
  processedCount: number
  importedCount: number
  deduplicatedCount: number
  skippedCount: number
  failedCount: number
  currentUrl?: string | null
  errorMessage?: string | null
  startedAt?: string | null
  finishedAt?: string | null
  createdAt: string
}

export interface AgentSkillDto {
  id: string
  key: string
  name: string
  description?: string | null
  content?: string | null
  logoUrl?: string | null
  category?: string | null
  enabled: boolean
  visible: boolean
  sortOrder: number
}

export interface BuiltInCapabilityDto {
  key: string
  name?: string
  description?: string | null
  enabled: boolean
  category?: string | null
}

export interface NodePresetDto {
  id: string
  title: string
  type: 'text' | 'image' | 'video'
  prompt: string
  description?: string | null
  enabled: boolean
  sortOrder: number
}

export interface KnowledgeCardDto {
  id: string
  domain: string
  facet: string
  title: string
  roleScope: string[]
  keywords: string[]
  sourceUrls?: string[]
  body: string
}

export function listAdminProjects(query: { q?: string; isPublic?: string; limit?: number }) {
  return apiRequest<AdminProjectDto[]>('/admin/projects', { query })
}

export function updateAdminProject(
  projectId: string,
  body: {
    name?: string
    isPublic?: boolean
    templateTitle?: string
    templateDescription?: string
    templateCoverUrl?: string
    sortWeight?: number
  },
) {
  return apiRequest<AdminProjectDto>(`/admin/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteAdminProject(projectId: string) {
  return apiRequest<void>(`/admin/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' })
}

export function getPromptLibrarySummary() {
  return apiRequest<PromptLibrarySummary>('/admin/prompt-library/summary')
}

export function listPromptLibraryCrawls() {
  return apiRequest<PromptLibraryCrawlRun[]>('/admin/prompt-library/crawls')
}

export function startPromptLibraryCrawl() {
  return apiRequest<PromptLibraryCrawlRun>('/admin/prompt-library/crawls', { method: 'POST' })
}

export function resumePromptLibraryCrawl(id: string) {
  return apiRequest<PromptLibraryCrawlRun>(`/admin/prompt-library/crawls/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
  })
}

export function listAgentSkills() {
  return apiRequest<AgentSkillDto[]>('/admin/agents/skills')
}

export function upsertAgentSkill(body: Partial<AgentSkillDto>) {
  return apiRequest<AgentSkillDto>('/admin/agents/skills', { method: 'POST', body })
}

export function deleteAgentSkill(id: string) {
  return apiRequest<void>(`/admin/agents/skills/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listBuiltInCapabilities() {
  return apiRequest<BuiltInCapabilityDto[]>('/admin/agents/built-ins')
}

export function updateBuiltInCapability(key: string, enabled: boolean) {
  return apiRequest<BuiltInCapabilityDto>(`/admin/agents/built-ins/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: { enabled },
  })
}

export function listNodePresets(type?: string) {
  return apiRequest<NodePresetDto[]>('/admin/ai/node-presets', { query: { type } })
}

export function upsertNodePreset(body: Partial<NodePresetDto>) {
  return apiRequest<NodePresetDto>('/admin/ai/node-presets', { method: 'POST', body })
}

export function deleteNodePreset(id: string) {
  return apiRequest<void>(`/admin/ai/node-presets/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listKnowledgeCards(query: { query?: string; domain?: string; page?: number; pageSize?: number }) {
  return apiRequest<{
    embeddingModel?: string
    cards: KnowledgeCardDto[]
    pagination?: { page: number; pageSize: number; total: number }
    filters?: { domains?: string[]; facets?: string[]; roles?: string[] }
  }>('/admin/knowledge', { query })
}

export function syncKnowledgeBase() {
  return apiRequest<{ status: string; indexedCards?: number; totalCards?: number }>('/admin/knowledge/sync', {
    method: 'POST',
  })
}
