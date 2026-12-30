import React from 'react'
import { Modal } from '@mantine/core'
import { IconChevronDown, IconLoader2 } from '@tabler/icons-react'
import { listProjectChapters, type ChapterDto, type ProjectDto } from '../api/server'
import {
  HOME_FILM_ASPECT_RATIOS,
  HOME_FILM_SOURCES,
  type HomeFilmSource,
} from './homeComposerModel'
import { resolveErrorMessage } from './homeConversation'

export type HomeFilmLaunchPlan =
  | Readonly<{ source: 'idea'; idea: string; aspectRatio: string }>
  | Readonly<{ source: 'novel'; projectId: string | null }>
  | Readonly<{ source: 'script'; projectId: string }>
  | Readonly<{ source: 'chapter'; projectId: string; chapterId: string }>

export type HomeFilmLauncherProps = Readonly<{
  opened: boolean
  // 输入框里已写的内容直接作为「一句话」初稿，不用再抄一遍。
  initialIdea: string
  projects: readonly ProjectDto[]
  busy: boolean
  onClose: () => void
  onLaunch: (plan: HomeFilmLaunchPlan) => void
}>

const NEW_CANVAS_VALUE = '__new__'
const SUBMIT_LABELS: Record<HomeFilmSource, string> = {
  idea: '开始成片',
  novel: '去上传小说',
  script: '打开画布',
  chapter: '进入章节',
}

// 首页「一键成片」：四个来源沿用画布一键成片工作台的 Tab 语义，选定后直接落到对应画布。
export function HomeFilmLauncher({ opened, initialIdea, projects, busy, onClose, onLaunch }: HomeFilmLauncherProps): JSX.Element {
  const [source, setSource] = React.useState<HomeFilmSource>('idea')
  const [idea, setIdea] = React.useState('')
  const [aspectRatio, setAspectRatio] = React.useState<string>(HOME_FILM_ASPECT_RATIOS[0])
  const [projectId, setProjectId] = React.useState(NEW_CANVAS_VALUE)
  const [chapters, setChapters] = React.useState<ChapterDto[]>([])
  const [chaptersLoading, setChaptersLoading] = React.useState(false)
  const [chaptersError, setChaptersError] = React.useState('')
  const [chapterId, setChapterId] = React.useState('')
  const recentProjects = React.useMemo(() => projects.slice(0, 12), [projects])

  React.useEffect(() => {
    if (!opened) return
    setSource('idea')
    setIdea(initialIdea)
    setAspectRatio(HOME_FILM_ASPECT_RATIOS[0])
    setProjectId(NEW_CANVAS_VALUE)
    setChapters([])
    setChaptersError('')
    setChapterId('')
  }, [initialIdea, opened])

  // 剧本 / 章节必须落在已有画布（画布列表异步到达时再补默认值）；小说按章默认新建。
  React.useEffect(() => {
    if (!opened || source === 'novel' || projectId || !recentProjects.length) return
    setProjectId(recentProjects[0].id)
  }, [opened, projectId, recentProjects, source])

  function selectSource(next: HomeFilmSource): void {
    setSource(next)
    setProjectId(next === 'novel' ? NEW_CANVAS_VALUE : recentProjects[0]?.id ?? '')
  }

  React.useEffect(() => {
    if (!opened || source !== 'chapter' || !projectId) {
      setChapters([])
      setChapterId('')
      return
    }
    let active = true
    setChaptersLoading(true)
    setChaptersError('')
    listProjectChapters(projectId)
      .then((items) => { if (active) { setChapters(items); setChapterId(items[0]?.id ?? '') } })
      .catch((reason: unknown) => { if (active) setChaptersError(resolveErrorMessage(reason, '章节加载失败')) })
      .finally(() => { if (active) setChaptersLoading(false) })
    return () => { active = false }
  }, [opened, projectId, source])

  const canSubmit = source === 'idea'
    ? Boolean(idea.trim())
    : source === 'novel'
      ? true
      : source === 'script'
        ? Boolean(projectId)
        : Boolean(projectId && chapterId)

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!canSubmit || busy) return
    if (source === 'idea') onLaunch({ source, idea, aspectRatio })
    else if (source === 'novel') onLaunch({ source, projectId: projectId === NEW_CANVAS_VALUE ? null : projectId })
    else if (source === 'script') onLaunch({ source, projectId })
    else onLaunch({ source, projectId, chapterId })
  }

  const needsProject = source === 'novel' || source === 'script' || source === 'chapter'
  const noProjectsForSource = needsProject && source !== 'novel' && !recentProjects.length

  return (
    <Modal className="somnia-film-modal" opened={opened} onClose={onClose} title="一键成片" centered size="lg">
      <form className="somnia-film" onSubmit={submit}>
        <div className="somnia-film__sources" role="tablist" aria-label="成片来源">
          {HOME_FILM_SOURCES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={source === item.key}
              className={`somnia-film__source${source === item.key ? ' is-active' : ''}`}
              onClick={() => selectSource(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {source === 'idea' ? (
          <textarea
            className="somnia-film__idea"
            aria-label="一句话故事或画面描述"
            placeholder="一句话描述故事或画面，例如：雨夜古巷，提灯女子推开木门，门后是霓虹闪烁的未来城。"
            value={idea}
            rows={3}
            autoFocus
            onChange={(event) => setIdea(event.currentTarget.value)}
          />
        ) : null}

        {needsProject ? (
          <label className="somnia-film__field">
            <span className="somnia-film__field-label">{source === 'novel' ? '目标画布' : '选择画布'}</span>
            <span className="somnia-select-pill somnia-select-pill--wide">
              <select
                className="somnia-select-pill__native"
                aria-label="选择画布"
                value={projectId}
                onChange={(event) => setProjectId(event.currentTarget.value)}
              >
                {source === 'novel' ? <option value={NEW_CANVAS_VALUE}>新建画布</option> : null}
                {recentProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </span>
            {noProjectsForSource ? <span className="somnia-film__hint">还没有画布，先去「我的画布」新建一个</span> : null}
          </label>
        ) : null}

        {source === 'chapter' ? (
          <label className="somnia-film__field">
            <span className="somnia-film__field-label">章节</span>
            <span className="somnia-select-pill somnia-select-pill--wide">
              <select
                className="somnia-select-pill__native"
                aria-label="章节"
                value={chapterId}
                disabled={chaptersLoading || !chapters.length}
                onChange={(event) => setChapterId(event.currentTarget.value)}
              >
                {chapters.length
                  ? chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title || `第 ${chapter.index} 章`}</option>)
                  : <option value="">{chaptersLoading ? '加载中…' : '暂无章节'}</option>}
              </select>
            </span>
            {chaptersError ? <span className="somnia-film__hint somnia-error" role="alert">{chaptersError}</span> : null}
          </label>
        ) : null}

        {source === 'idea' ? (
          <label className="somnia-film__field">
            <span className="somnia-film__field-label">画幅</span>
            <span className="somnia-select-pill">
              <select
                className="somnia-select-pill__native"
                aria-label="画幅"
                value={aspectRatio}
                onChange={(event) => setAspectRatio(event.currentTarget.value)}
              >
                {HOME_FILM_ASPECT_RATIOS.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
              </select>
              <IconChevronDown className="somnia-select-pill__caret" size={13} stroke={1.8} aria-hidden="true" />
            </span>
          </label>
        ) : null}

        <div className="somnia-film__actions">
          <button type="button" className="somnia-film__cancel" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="somnia-film__submit" disabled={!canSubmit || busy}>
            {busy ? <IconLoader2 className="somnia-spin" size={15} stroke={2} aria-hidden="true" /> : null}
            {SUBMIT_LABELS[source]}
          </button>
        </div>
      </form>
    </Modal>
  )
}
