import React from 'react'
import { upsertProject } from '../api/server'
import { useAuth } from '../auth/store'
import { useWorkbenchViewStore } from '../canvas/workbench/workbenchViewStore'
import { useActiveTeamId } from '../ui/team/activeTeam'
import { toast } from '../ui/toast'
import { useUIStore } from '../ui/uiStore'
import { buildProjectChapterCanvasUrl, buildStudioUrl } from '../utils/appRoutes'
import { writeHomePendingPrompt } from '../utils/homePendingPrompt'
import { spaNavigate } from '../utils/spaNavigate'
import { useRouteNavigationLease } from '../utils/useRouteNavigationLease'
import { buildCanvasPromptWithReferences } from './homeComposerModel'
import { resolveErrorMessage } from './homeConversation'

// 进入画布时要打开的面板：一键成片工作台（Dock）或资产抽屉的「目录」页（小说上传）。
export type OpenCanvasPanel = 'one-click-film' | 'asset-catalog'

export type OpenCanvasOptions = Readonly<{
  name?: string
  requiredSkills?: readonly string[]
  panel?: OpenCanvasPanel
}>

function openCanvasPanel(panel: OpenCanvasPanel | undefined): void {
  const ui = useUIStore.getState()
  if (panel === 'asset-catalog') {
    ui.openAssetManager('catalog')
  } else if (panel === 'one-click-film') {
    useWorkbenchViewStore.getState().setView('canvas')
    ui.setActivePanel('one-click-film')
  }
}

// 「转入画布」：新建一张画布，并让画布 Agent 自动发送这段带参考图的请求。
export function useOpenCanvas(input: Readonly<{
  onNavigate?: (href: string) => void
  onRequestLogin: () => void
}>): Readonly<{
  creating: boolean
  openCanvas: (promptText: string, referenceUrls?: readonly string[], options?: OpenCanvasOptions) => Promise<boolean>
  openProject: (projectId: string, options?: Readonly<{ chapterId?: string; panel?: OpenCanvasPanel }>) => void
}> {
  const authenticated = Boolean(useAuth((state) => state.token))
  const activeTeamId = useActiveTeamId()
  const acquireRouteNavigationLease = useRouteNavigationLease()
  const [creating, setCreating] = React.useState(false)

  const openProject = React.useCallback((projectId: string, options: Readonly<{ chapterId?: string; panel?: OpenCanvasPanel }> = {}): void => {
    openCanvasPanel(options.panel)
    const url = options.chapterId
      ? buildProjectChapterCanvasUrl(projectId, options.chapterId)
      : buildStudioUrl({ projectId, ownerType: 'project', ownerId: projectId })
    if (input.onNavigate) input.onNavigate(url)
    else spaNavigate(url)
  }, [input.onNavigate])

  const openCanvas = React.useCallback(async (
    promptText: string,
    referenceUrls: readonly string[] = [],
    options: OpenCanvasOptions = {},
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
        writeHomePendingPrompt(
          project.id,
          buildCanvasPromptWithReferences(promptText, referenceUrls),
          [...(options.requiredSkills ?? [])],
          referenceUrls,
        )
      }
      if (navigationLease.isCurrent()) {
        openCanvasPanel(options.panel)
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

  return { creating, openCanvas, openProject }
}
