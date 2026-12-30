import React from 'react'
import { upsertProject } from '../api/server'
import { useAuth } from '../auth/store'
import { useActiveTeamId } from '../ui/team/activeTeam'
import { toast } from '../ui/toast'
import { buildStudioUrl } from '../utils/appRoutes'
import { writeHomePendingPrompt } from '../utils/homePendingPrompt'
import { spaNavigate } from '../utils/spaNavigate'
import { useRouteNavigationLease } from '../utils/useRouteNavigationLease'
import { buildCanvasPromptWithReferences } from './homeComposerModel'
import { resolveErrorMessage } from './homeConversation'

// 「转入画布」：新建一张画布，并让画布 Agent 自动发送这段带参考图的请求。
export function useOpenCanvas(input: Readonly<{
  onNavigate?: (href: string) => void
  onRequestLogin: () => void
}>): Readonly<{
  creating: boolean
  openCanvas: (promptText: string, referenceUrls?: readonly string[], options?: Readonly<{ name?: string }>) => Promise<boolean>
}> {
  const authenticated = Boolean(useAuth((state) => state.token))
  const activeTeamId = useActiveTeamId()
  const acquireRouteNavigationLease = useRouteNavigationLease()
  const [creating, setCreating] = React.useState(false)

  const openCanvas = React.useCallback(async (
    promptText: string,
    referenceUrls: readonly string[] = [],
    options: Readonly<{ name?: string }> = {},
  ): Promise<boolean> => {
    if (!authenticated) {
      toast('请先登录后再转入画布', 'info')
      input.onRequestLogin()
      return false
    }
    const navigationLease = acquireRouteNavigationLease()
    setCreating(true)
    try {
      // 画布名取指定名称或提示词的首行，多行提示词不整个塞进标题。
      const title = (options.name?.trim() || promptText.trim() || '未命名画布').split('\n')[0].slice(0, 36)
      const project = await upsertProject({
        name: title,
        ...(activeTeamId ? { teamId: activeTeamId } : {}),
      })
      if (promptText.trim()) {
        writeHomePendingPrompt(project.id, buildCanvasPromptWithReferences(promptText, referenceUrls))
      }
      if (navigationLease.isCurrent()) {
        const studioUrl = buildStudioUrl({ projectId: project.id, ownerType: 'project', ownerId: project.id })
        if (input.onNavigate) input.onNavigate(studioUrl)
        else spaNavigate(studioUrl)
      }
      return true
    } catch (reason: unknown) {
      toast(resolveErrorMessage(reason, '创建画布失败'), 'error')
      return false
    } finally {
      setCreating(false)
    }
  }, [acquireRouteNavigationLease, activeTeamId, authenticated, input.onNavigate, input.onRequestLogin])

  return { creating, openCanvas }
}
