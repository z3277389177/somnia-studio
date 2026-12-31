import React from 'react'
import { IconArrowRight, IconSearch } from '@tabler/icons-react'
import type { ProjectDto } from '../api/server'
import { CanvasHubProjectGrid, type CanvasHubProjectEntry } from './CanvasHubProjectGrid'
import type { ProjectScope } from './NeoTvProjectShelf'
import type { ProjectLibrary } from './useProjectLibrary'
import './CanvasHubPage.css'
import './CanvasHubProjectDirectory.css'

export const HOME_RECENT_PROJECT_LIMIT = 4

const SCOPE_TABS: readonly Readonly<{ value: ProjectScope; label: string }>[] = [
  { value: 'all', label: '全部' },
  { value: 'personal', label: '个人' },
  { value: 'collab', label: '协作' },
]

export type HomeRecentCanvasBandProps = Readonly<{
  library: ProjectLibrary
  creatingProject: boolean
  onCreateProject: () => void
  onOpenProject: (projectId: string) => void
  onViewAll: () => void
}>

export function filterRecentCanvasProjects(
  projects: readonly ProjectDto[],
  projectCovers: Record<string, string>,
  scope: ProjectScope,
  query: string,
): CanvasHubProjectEntry[] {
  const normalized = query.trim().toLocaleLowerCase('zh-CN')
  return projects.flatMap((project): CanvasHubProjectEntry[] => {
    const collaborative = project.access === 'team_edit' || Boolean(project.teamShared)
    const matchesScope = scope === 'all'
      || (scope === 'collab' && collaborative)
      || (scope === 'personal' && !collaborative)
    if (!matchesScope || (normalized && !project.name.toLocaleLowerCase('zh-CN').includes(normalized))) return []
    return [{
      nodeId: project.id,
      project,
      cover: projectCovers[project.id] || project.templateCoverUrl?.trim() || '',
      location: null,
    }]
  }).slice(0, HOME_RECENT_PROJECT_LIMIT)
}

const noop = (): void => {}
const rejectAction = async (): Promise<boolean> => false

// 空态输入框下方的「最近画布」：复用画布中心的卡片网格，只保留最近 4 个与新建卡，不做管理操作。
export function HomeRecentCanvasBand({
  library, creatingProject, onCreateProject, onOpenProject, onViewAll,
}: HomeRecentCanvasBandProps): JSX.Element {
  const [scope, setScope] = React.useState<ProjectScope>('all')
  const [query, setQuery] = React.useState('')
  const entries = React.useMemo(
    () => filterRecentCanvasProjects(library.projects, library.projectCovers, scope, query),
    [library.projectCovers, library.projects, query, scope],
  )
  const empty = !library.loading && !library.error && entries.length === 0

  return (
    <section className="somnia-band somnia-band--canvas" aria-label="最近画布">
      <header className="somnia-band__head">
        <h2 className="somnia-band__title">最近画布</h2>
        <div className="somnia-band__tabs" role="tablist" aria-label="画布范围">
          {SCOPE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={scope === tab.value}
              className={`somnia-band__tab${scope === tab.value ? ' is-active' : ''}`}
              onClick={() => setScope(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <label className="somnia-band__search">
          <IconSearch size={14} stroke={1.9} aria-hidden="true" />
          <input
            type="search"
            value={query}
            aria-label="搜索画布"
            placeholder="搜索"
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <button type="button" className="somnia-band__link" onClick={onViewAll}>
          所有画布
          <IconArrowRight size={14} stroke={1.9} aria-hidden="true" />
        </button>
      </header>

      {library.error ? <p className="somnia-band__error somnia-error" role="alert">{library.error}</p> : null}
      {empty && query.trim() ? <p className="somnia-band__note">没有匹配的画布</p> : null}

      <div className="somnia-home-band">
        <CanvasHubProjectGrid
          cardSize="small"
          authenticated
          loading={library.loading}
          creatingProject={creatingProject}
          directorySaving={false}
          directoryConflicted={false}
          showFolderComposer={false}
          sharingProjectId={null}
          managingProjectId={null}
          shareAvailable={false}
          folders={[]}
          projects={entries}
          dragNodeId={null}
          onDragNodeChange={noop}
          onCreateProject={onCreateProject}
          onCloseFolderComposer={noop}
          onCreateFolder={rejectAction}
          onOpenFolder={noop}
          canMoveNode={() => false}
          onMoveNode={rejectAction}
          onOpenProject={onOpenProject}
          onRenameProject={noop}
          onDeleteProject={noop}
          onToggleShare={async () => {}}
        />
      </div>
    </section>
  )
}
