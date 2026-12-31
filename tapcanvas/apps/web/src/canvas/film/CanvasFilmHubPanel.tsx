import React from 'react'
import {
  IconArrowRight,
  IconBookUpload,
  IconFileText,
  IconFocus2,
  IconLayoutDashboard,
  IconListCheck,
  IconLoader2,
  IconMessageCircle,
  IconMovie,
  IconRefresh,
  IconRoute,
  IconSparkles,
  IconX,
} from '@tabler/icons-react'
import { getChapterFilmSpec, type ChapterFilmSegmentPlanDto, type ChapterFilmSpecDto } from '../../api/server'
import { useChatCommandStore } from '../../ui/chat/chatCommandStore'
import BodyPortal from '../../ui/BodyPortal'
import { PanelCard } from '../../ui/PanelCard'
import { toast } from '../../ui/toast'
import { useUIStore } from '../../ui/uiStore'
import { bottomBarCenteredPanelStyle } from '../../ui/utils/panelPosition'
import { stopPanelWheelPropagation } from '../../ui/utils/panelWheel'
import {
  CANVAS_ONE_LINE_ASPECT_RATIOS,
  CANVAS_ONE_LINE_EXAMPLES,
  launchCanvasOneLineFilm,
  type OneLineAspectRatio,
} from '../components/CanvasOneLineFilmCard'
import { useWorkbenchViewStore } from '../workbench/workbenchViewStore'
import type { ChapterFilmSpec } from '../nodes/taskNode/ChapterFilmSpecModal'
import {
  FILM_MODE_OPTIONS,
  SHOT_DURATION_STRATEGY_OPTIONS,
  chapterFilmSpecFromDto,
  formatDurationSeconds,
  readLastFilmSpecPrefs,
  updateLastFilmSpecPrefs,
  writeSkillKeysToStorage,
} from './chapterFilmSpec'
import {
  resolveDefaultFilmHubTab,
  type CanvasFilmContext,
  type CanvasFilmHubTab,
} from './canvasFilmState'
import { FilmSkillLoadoutModal } from './FilmSkillLoadoutModal'
import { FilmTracePanel } from './FilmTracePanel'
import { useFilmLaunch } from './useFilmLaunch'
import './CanvasOneClickFilm.css'

const FILM_STAGE_LABELS = ['剧本改编', '资产准备', '镜头制作', '合成成片'] as const
const PORTAL_EXEMPT_SELECTOR = '[data-portal], .mantine-Popover-dropdown, .mantine-Menu-dropdown, .mantine-Modal-root'

export type CanvasFilmHubPanelProps = Readonly<{
  opened: boolean
  context: CanvasFilmContext
  onClose: () => void
  onOpenChapterSpec: () => void
  /** 分段计划续拍：派发下一段（由 Dock 侧的 useFilmLaunch 提供）。 */
  onContinueSegment?: (spec: ChapterFilmSpec, plan: ChapterFilmSegmentPlanDto) => void
}>

function focusNodeOnCanvas(nodeId: string): void {
  const focus = (window as unknown as { __tcFocusNode?: (id: string) => void }).__tcFocusNode
  focus?.(nodeId)
}

function FilmHubStatusBanner({
  liveStatus,
  onClose,
  onOpenTrace,
}: Readonly<{
  liveStatus: CanvasFilmContext['liveStatus']
  onClose: () => void
  onOpenTrace?: () => void
}>): JSX.Element | null {
  if (liveStatus.kind === 'idle') return null
  const dotTone = liveStatus.kind === 'failed'
    ? 'danger'
    : liveStatus.kind === 'running' && liveStatus.stalled
      ? 'warning'
      : 'success'
  return (
    <div className="tc-film-hub__status" data-tone={liveStatus.kind} role="status">
      <div className="tc-film-hub__status-main">
        <span
          className="floating-nav-film-cta__dot"
          data-tone={dotTone}
          data-pulse={liveStatus.kind === 'running' ? 'true' : 'false'}
          aria-hidden="true"
        />
        <div className="tc-film-hub__status-copy">
          <span className="tc-film-hub__status-label">{liveStatus.label}</span>
          <span className="tc-film-hub__status-detail" title={liveStatus.detail}>
            {liveStatus.detail}
          </span>
        </div>
      </div>
      <div className="tc-film-hub__status-actions">
        {onOpenTrace ? (
          <button type="button" className="tc-film-btn-secondary" onClick={onOpenTrace}>
            <IconRoute className="tc-film-btn-icon" size={14} stroke={1.8} />
            追踪
          </button>
        ) : null}
        {liveStatus.nodeId ? (
          <button
            type="button"
            className="tc-film-btn-secondary"
            onClick={() => {
              focusNodeOnCanvas(liveStatus.nodeId!)
              onClose()
            }}
          >
            <IconFocus2 className="tc-film-btn-icon" size={14} stroke={1.8} />
            定位节点
          </button>
        ) : null}
        <button
          type="button"
          className="tc-film-btn-secondary"
          onClick={() => {
            useWorkbenchViewStore.getState().setView('workbench')
            onClose()
          }}
        >
          <IconLayoutDashboard className="tc-film-btn-icon" size={14} stroke={1.8} />
          流水线
        </button>
        <button
          type="button"
          className="tc-film-btn-secondary"
          onClick={() => {
            useUIStore.getState().setAiChatOpen(true)
            onClose()
          }}
        >
          <IconMessageCircle className="tc-film-btn-icon" size={14} stroke={1.8} />
          小T
        </button>
      </div>
    </div>
  )
}

function FilmHubChapterTab({
  context,
  busy,
  storedSpec,
  onClose,
  onOpenChapterSpec,
  onOpenLoadout,
  onContinueSegment,
}: Readonly<{
  context: CanvasFilmContext
  busy: boolean
  storedSpec: ChapterFilmSpecDto | null
  onClose: () => void
  onOpenChapterSpec: () => void
  onOpenLoadout: () => void
  onContinueSegment?: (plan: ChapterFilmSegmentPlanDto) => void
}>): JSX.Element {
  const [prefs, setPrefs] = React.useState(() => readLastFilmSpecPrefs())
  const segmentPlan = storedSpec?.segmentPlan ?? null
  const nextSegment = segmentPlan ? segmentPlan.segments[segmentPlan.nextSegmentIndex] ?? null : null
  const canContinue = Boolean(segmentPlan && nextSegment && onContinueSegment && !busy && context.liveStatus.kind !== 'running')
  return (
    <>
      <div className="tc-film-info-block">
        <span className="tc-film-info-block__title">
          {context.chapterTitle || '当前章节'}
        </span>
        <p className="tc-film-info-block__desc">
          {context.chapterSeedReady
            ? '按当前章节原文自动拆解剧本、复用项目角色与场景设定，产出完整连续短剧。'
            : '正在加载本章正文节点，就绪后即可配置并启动本章一键成片。'}
        </p>
      </div>
      <div className="tc-film-governance">
        <div className="tc-film-governance__row">
          <span className="tc-film-governance__label">成片模式</span>
          <div className="tc-film-segmented" role="group" aria-label="成片模式">
            {FILM_MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="tc-film-segmented__btn"
                aria-pressed={(prefs.filmMode ?? 'premium') === option.value}
                disabled={busy}
                onClick={() => {
                  updateLastFilmSpecPrefs({ filmMode: option.value })
                  setPrefs(readLastFilmSpecPrefs())
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="tc-film-governance__row">
          <span className="tc-film-governance__label">镜头时长策略</span>
          <div className="tc-film-segmented" role="group" aria-label="镜头时长策略">
            <button
              type="button"
              className="tc-film-segmented__btn"
              aria-pressed={prefs.shotDurationStrategy === undefined}
              disabled={busy}
              onClick={() => {
                updateLastFilmSpecPrefs({ shotDurationStrategy: undefined })
                setPrefs(readLastFilmSpecPrefs())
              }}
            >
              默认
            </button>
            {SHOT_DURATION_STRATEGY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="tc-film-segmented__btn"
                aria-pressed={prefs.shotDurationStrategy === option.value}
                disabled={busy || option.value === 'custom'}
                title={option.value === 'custom' ? '自定义秒数请在「配置并启动」里填写' : undefined}
                onClick={() => {
                  updateLastFilmSpecPrefs({ shotDurationStrategy: option.value })
                  setPrefs(readLastFilmSpecPrefs())
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="tc-film-governance__row">
          <span className="tc-film-governance__label">技能装配</span>
          <button type="button" className="tc-film-btn-secondary" disabled={busy} onClick={onOpenLoadout}>
            <IconListCheck className="tc-film-btn-icon" size={14} stroke={1.8} />
            {storedSpec?.skillKeys?.length ? `已装配 ${storedSpec.skillKeys.length} 个技能` : '选择项目 / 全局技能'}
          </button>
        </div>
      </div>
      {segmentPlan && nextSegment ? (
        <div className="tc-film-segment" data-ux-panel>
          <IconRoute className="tc-film-segment__icon" size={14} stroke={1.8} aria-hidden="true" />
          <span className="tc-film-segment__text">
            分段计划 第 {nextSegment.index}/{segmentPlan.segments.length} 段 · 下一段 {formatDurationSeconds(nextSegment.targetDurationSeconds)} · {nextSegment.clipDurations.length} 镜
          </span>
          <button
            type="button"
            className="tc-film-btn-secondary"
            disabled={!canContinue}
            title={context.liveStatus.kind === 'running' ? '当前成片进行中，完成后再继续下一段' : undefined}
            onClick={() => { if (segmentPlan) onContinueSegment?.(segmentPlan) }}
          >
            <IconRefresh className="tc-film-btn-icon" size={13} stroke={2} />
            继续生成下一段
          </button>
        </div>
      ) : null}
      <div className="tc-film-controls-row">
        <div className="tc-film-controls-group" style={{ display: 'inline-flex', gap: 8 }}>
          <button
            type="button"
            className="tc-film-btn-secondary"
            onClick={() => {
              useUIStore.getState().openAssetManager('catalog')
              onClose()
            }}
          >
            <IconBookUpload className="tc-film-btn-icon" size={14} stroke={1.8} />
            切换章节
          </button>
          <button
            type="button"
            className="tc-film-btn-secondary"
            onClick={() => {
              useWorkbenchViewStore.getState().setView('workbench')
              onClose()
            }}
          >
            <IconLayoutDashboard className="tc-film-btn-icon" size={14} stroke={1.8} />
            流水线视图
          </button>
        </div>
        <button
          type="button"
          className="tc-film-btn-primary"
          disabled={!context.chapterSeedReady || busy}
          aria-busy={!context.chapterSeedReady || busy}
          onClick={() => {
            onClose()
            onOpenChapterSpec()
          }}
        >
          {!context.chapterSeedReady ? (
            <>
              <IconLoader2 size={15} className="tc-film-spinner" />
              加载章节中…
            </>
          ) : (
            <>
              <IconMovie className="tc-film-btn-icon" size={15} stroke={1.9} />
              配置并启动本章成片
            </>
          )}
        </button>
      </div>
    </>
  )
}

function FilmHubScriptTab({
  textNodes,
  effectiveTextId,
  selectedTextNode,
  busy,
  onSelectText,
  onLaunchScript,
}: Readonly<{
  textNodes: CanvasFilmContext['textNodes']
  effectiveTextId: string | null
  selectedTextNode: CanvasFilmContext['textNodes'][number] | null
  busy: boolean
  onSelectText: (id: string) => void
  onLaunchScript: () => void
}>): JSX.Element {
  return (
    <>
      <div className="tc-film-script-list" role="listbox" aria-label="选择画布文本剧本">
        {textNodes.map((node) => (
          <button
            key={node.id}
            type="button"
            role="option"
            aria-selected={node.id === effectiveTextId}
            className="tc-film-script-item"
            onClick={() => onSelectText(node.id)}
          >
            <div className="tc-film-script-item__head">
              <span className="tc-film-script-item__name">
                <IconFileText className="tc-film-script-item__icon" size={13} stroke={1.8} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden="true" />
                {node.label}
                {node.selected ? ' · 当前选中' : ''}
              </span>
              <span className="tc-film-script-item__meta">
                {node.charCount > 0 ? `${node.charCount} 字` : '暂无正文'}
              </span>
            </div>
            <span className="tc-film-script-item__preview">
              {node.preview || '该节点暂无内容，点击节点填写后再成片'}
            </span>
          </button>
        ))}
      </div>

      <div className="tc-film-controls-row">
        <span className="tc-film-hint">选中画布中的文本节点，直接交由小T执行完整成片流程</span>
        <button
          type="button"
          className="tc-film-btn-primary"
          disabled={busy || !selectedTextNode || selectedTextNode.charCount === 0}
          aria-busy={busy}
          onClick={onLaunchScript}
        >
          {busy ? (
            <>
              <IconLoader2 size={15} className="tc-film-spinner" />
              正在启动…
            </>
          ) : (
            <>
              <IconSparkles className="tc-film-btn-icon" size={15} stroke={1.9} />
              立即一键成片
            </>
          )}
        </button>
      </div>
      {selectedTextNode && selectedTextNode.charCount === 0 ? (
        <div className="tc-film-hint">
          所选节点内容为空；你可以先双击该节点输入剧本，或切到「一句话成片」直接输入创意。
        </div>
      ) : null}
    </>
  )
}

function FilmHubIdeaTab({
  idea,
  aspectRatio,
  busy,
  onChangeIdea,
  onSelectSample,
  onChangeAspectRatio,
  onLaunchIdea,
}: Readonly<{
  idea: string
  aspectRatio: OneLineAspectRatio
  busy: boolean
  onChangeIdea: (value: string) => void
  onSelectSample: (sample: string) => void
  onChangeAspectRatio: (value: OneLineAspectRatio) => void
  onLaunchIdea: () => void
}>): JSX.Element {
  return (
    <>
      <textarea
        className="tc-film-textarea"
        rows={3}
        value={idea}
        disabled={busy}
        onChange={(event) => onChangeIdea(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onLaunchIdea()
          }
        }}
        placeholder="输入一句话故事或画面创意，例如：雨夜古巷，提灯女子推开木门，门后是霓虹闪烁的未来城"
        aria-label="输入一句话故事创意"
        autoFocus
      />
      <div className="tc-film-samples" aria-label="灵感示例">
        {CANVAS_ONE_LINE_EXAMPLES.map((sample, index) => (
          <button
            key={sample}
            type="button"
            className="tc-film-sample-chip"
            disabled={busy}
            onClick={() => onSelectSample(sample)}
          >
            示例 {index + 1}：{sample}
          </button>
        ))}
      </div>
      <div className="tc-film-controls-row">
        <div className="tc-film-segmented" role="group" aria-label="画幅比例">
          {CANVAS_ONE_LINE_ASPECT_RATIOS.map((ratio) => (
            <button
              key={ratio.value}
              type="button"
              className="tc-film-segmented__btn"
              aria-pressed={aspectRatio === ratio.value}
              disabled={busy}
              onClick={() => onChangeAspectRatio(ratio.value)}
            >
              {ratio.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="tc-film-btn-primary"
          disabled={busy || !idea.trim()}
          aria-busy={busy}
          onClick={onLaunchIdea}
        >
          {busy ? (
            <>
              <IconLoader2 size={15} className="tc-film-spinner" />
              正在启动…
            </>
          ) : (
            <>
              立即一键成片
              <IconArrowRight className="tc-film-btn-icon" size={15} stroke={1.9} />
            </>
          )}
        </button>
      </div>
    </>
  )
}

function FilmHubNovelTab({ onClose }: Readonly<{ onClose: () => void }>): JSX.Element {
  return (
    <>
      <div className="tc-film-info-block">
        <span className="tc-film-info-block__title">长篇小说 / 连续短剧按章一键成片</span>
        <p className="tc-film-info-block__desc">
          导入 TXT/文档自动拆章；项目级锁定画风与角色设定，后续章节自动沿用人物与场景，每一步留在画布上可单独修改。
        </p>
      </div>
      <div className="tc-film-controls-row">
        <span className="tc-film-hint">导入后可在章节目录选择任意章启动一键成片</span>
        <button
          type="button"
          className="tc-film-btn-primary"
          onClick={() => {
            useUIStore.getState().openAssetManager('catalog')
            onClose()
          }}
        >
          <IconBookUpload className="tc-film-btn-icon" size={15} stroke={1.9} />
          上传小说 / 管理章节
        </button>
      </div>
    </>
  )
}

export function CanvasFilmHubPanel({
  opened,
  context,
  onClose,
  onOpenChapterSpec,
  onContinueSegment,
}: CanvasFilmHubPanelProps): JSX.Element | null {
  const panelRef = React.useRef<HTMLDivElement | null>(null)
  const chatPending = useChatCommandStore((state) => Boolean(state.pending))
  const [activeTab, setActiveTab] = React.useState<CanvasFilmHubTab>(() => resolveDefaultFilmHubTab(context))
  const [selectedTextId, setSelectedTextId] = React.useState<string | null>(context.defaultTextNodeId)
  const [idea, setIdea] = React.useState('')
  const [aspectRatio, setAspectRatio] = React.useState<OneLineAspectRatio>('9:16')
  const [submitting, setSubmitting] = React.useState(false)
  const [localError, setLocalError] = React.useState('')
  const [loadoutOpened, setLoadoutOpened] = React.useState(false)
  const [loadoutKeys, setLoadoutKeys] = React.useState<string[]>([])
  const [storedSpec, setStoredSpec] = React.useState<ChapterFilmSpecDto | null>(null)
  const submittingRef = React.useRef(false)
  const executionId = context.pipelineCard?.executionId ?? null

  // 回读章级已冻结的成片规格：技能装配与分段计划进度在章节页展示。
  React.useEffect(() => {
    if (!opened || !context.chapterId) return
    let cancelled = false
    void getChapterFilmSpec(context.chapterId)
      .then((result) => { if (!cancelled) setStoredSpec(result.spec) })
      .catch(() => { if (!cancelled) setStoredSpec(null) })
    return () => { cancelled = true }
  }, [opened, context.chapterId, context.liveStatus.kind])

  // Re-evaluate smart default tab & selected text candidate each time the hub opens.
  React.useEffect(() => {
    if (!opened) return
    setActiveTab(resolveDefaultFilmHubTab(context))
    setSelectedTextId(context.defaultTextNodeId)
    setLocalError('')
  }, [opened]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep selectedTextId valid if canvas text nodes change while the panel stays open.
  const effectiveTextId = React.useMemo(() => {
    if (selectedTextId && context.textNodes.some((node) => node.id === selectedTextId)) {
      return selectedTextId
    }
    return context.defaultTextNodeId
  }, [context.defaultTextNodeId, context.textNodes, selectedTextId])

  const selectedTextNode = React.useMemo(
    () => context.textNodes.find((node) => node.id === effectiveTextId) ?? null,
    [context.textNodes, effectiveTextId],
  )

  const { preparing, error: launchError, clearError, launchTextFilm } = useFilmLaunch(effectiveTextId)

  // Close on Escape or outside click (excluding the dock trigger button & Mantine portals).
  React.useEffect(() => {
    if (!opened) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node) || panelRef.current?.contains(target)) return
      if (target instanceof Element && (target.closest('.floating-nav-film-cta') || target.closest(PORTAL_EXEMPT_SELECTOR))) {
        return
      }
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('pointerdown', handlePointerDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('pointerdown', handlePointerDown, true)
    }
  }, [opened, onClose])

  if (!opened) return null

  const busy = submitting || preparing || chatPending
  const errorText = localError || launchError

  const tabs: readonly { id: CanvasFilmHubTab; label: string; count?: number }[] = [
    ...(context.mode === 'chapter' ? [{ id: 'chapter' as const, label: '当前章节' }] : []),
    ...(context.textNodes.length > 0 ? [{ id: 'script' as const, label: '画布剧本', count: context.textNodes.length }] : []),
    { id: 'idea' as const, label: '一句话成片' },
    { id: 'novel' as const, label: '小说按章' },
    ...(executionId ? [{ id: 'trace' as const, label: '成片追踪' }] : []),
  ]

  const currentTab: CanvasFilmHubTab = tabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : (tabs[0]?.id ?? 'idea')

  const handleLaunchIdea = (): void => {
    if (submittingRef.current || busy) return
    submittingRef.current = true
    setSubmitting(true)
    setLocalError('')
    clearError()
    try {
      const result = launchCanvasOneLineFilm({ idea, aspectRatio })
      if (!result.ok) {
        setLocalError(result.error)
        toast(result.error, 'error')
        return
      }
      setIdea('')
      onClose()
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const handleLaunchScript = (): void => {
    if (busy) return
    setLocalError('')
    clearError()
    if (!effectiveTextId || !selectedTextNode) {
      setLocalError('请先选择一个包含正文的文本节点')
      return
    }
    if (selectedTextNode.charCount === 0) {
      setLocalError('所选文本节点内容为空，请先填写剧本正文或切换到「一句话成片」')
      return
    }
    if (launchTextFilm()) {
      onClose()
    }
  }

  return (
    <BodyPortal>
      <div
        ref={panelRef}
        className="tc-film-hub-anchor"
        style={bottomBarCenteredPanelStyle({ zIndex: 310, halfWidth: 260 })}
        data-ux-panel
        role="dialog"
        aria-label="一键成片工作台"
      >
        <PanelCard
          className="tc-film-hub"
          padding="compact"
          onWheelCapture={stopPanelWheelPropagation}
          data-ux-panel
        >
          <div className="tc-film-hub__header">
            <div className="tc-film-hub__title-group">
              <IconMovie className="tc-film-hub__icon" size={17} stroke={1.8} aria-hidden="true" />
              <h2 className="tc-film-hub__title">一键成片</h2>
              {context.mode === 'chapter' && context.chapterTitle ? (
                <span className="tc-film-hub__scope-chip" title={context.chapterTitle}>
                  {context.chapterTitle}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              className="tc-film-hub__close"
              aria-label="关闭一键成片面板"
              onClick={onClose}
            >
              <IconX className="tc-film-hub__close-icon" size={16} stroke={1.8} />
            </button>
          </div>

          <FilmHubStatusBanner
            liveStatus={context.liveStatus}
            onClose={onClose}
            onOpenTrace={executionId ? () => setActiveTab('trace') : undefined}
          />

          <div className="tc-film-hub__tabs" role="tablist" aria-label="成片来源方式">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                className="tc-film-hub__tab"
                aria-selected={currentTab === tab.id}
                onClick={() => {
                  setActiveTab(tab.id)
                  setLocalError('')
                  clearError()
                }}
              >
                <span className="tc-film-hub__tab-label">{tab.label}</span>
                {typeof tab.count === 'number' ? (
                  <span className="tc-film-script-item__meta">{tab.count}</span>
                ) : null}
              </button>
            ))}
          </div>

          <div className="tc-film-hub__body">
            <div className="tc-film-steps" aria-label="一键成片流程">
              {FILM_STAGE_LABELS.map((stage, index) => (
                <React.Fragment key={stage}>
                  <span className="tc-film-steps__item">
                    <span className="tc-film-steps__num">{index + 1}</span>
                    <span className="tc-film-steps__label">{stage}</span>
                  </span>
                  {index < FILM_STAGE_LABELS.length - 1 ? (
                    <span className="tc-film-steps__sep" aria-hidden="true">→</span>
                  ) : null}
                </React.Fragment>
              ))}
            </div>

            {currentTab === 'chapter' ? (
              <FilmHubChapterTab
                context={context}
                busy={busy}
                storedSpec={storedSpec}
                onClose={onClose}
                onOpenChapterSpec={onOpenChapterSpec}
                onOpenLoadout={() => {
                  setLoadoutKeys(storedSpec?.skillKeys ? [...storedSpec.skillKeys] : [])
                  setLoadoutOpened(true)
                }}
                onContinueSegment={onContinueSegment && context.chapterId ? (plan) => {
                  const spec = chapterFilmSpecFromDto(storedSpec)
                  if (!spec) {
                    toast('章级成片规格已失效，请重新配置后再继续下一段', 'error')
                    return
                  }
                  onClose()
                  onContinueSegment(spec, { ...plan, nextSegmentIndex: plan.nextSegmentIndex })
                } : undefined}
              />
            ) : null}

            {currentTab === 'trace' && executionId ? (
              <FilmTracePanel executionId={executionId} chapterId={context.chapterId} />
            ) : null}

            {currentTab === 'script' ? (
              <FilmHubScriptTab
                textNodes={context.textNodes}
                effectiveTextId={effectiveTextId}
                selectedTextNode={selectedTextNode}
                busy={busy}
                onSelectText={(id) => {
                  setSelectedTextId(id)
                  setLocalError('')
                  clearError()
                }}
                onLaunchScript={handleLaunchScript}
              />
            ) : null}

            {currentTab === 'idea' ? (
              <FilmHubIdeaTab
                idea={idea}
                aspectRatio={aspectRatio}
                busy={busy}
                onChangeIdea={(value) => {
                  setIdea(value)
                  if (localError) setLocalError('')
                }}
                onSelectSample={(sample) => {
                  setIdea(sample)
                  setLocalError('')
                }}
                onChangeAspectRatio={setAspectRatio}
                onLaunchIdea={handleLaunchIdea}
              />
            ) : null}

            {currentTab === 'novel' ? <FilmHubNovelTab onClose={onClose} /> : null}

            {errorText ? (
              <div className="tc-film-error" role="alert">
                {errorText}
              </div>
            ) : null}
          </div>
        </PanelCard>
      </div>
      <FilmSkillLoadoutModal
        opened={loadoutOpened}
        projectId={context.projectId}
        selectedKeys={loadoutKeys}
        onClose={() => setLoadoutOpened(false)}
        onConfirm={(keys) => {
          setLoadoutOpened(false)
          setStoredSpec((current) => (current ? { ...current, skillKeys: keys } : current))
          writeSkillKeysToStorage(keys)
        }}
      />
    </BodyPortal>
  )
}
