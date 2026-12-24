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
