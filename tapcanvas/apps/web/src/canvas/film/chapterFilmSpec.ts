import type {
  ChapterFilmPlanPreviewDto,
  ChapterFilmSegmentPlanDto,
  ChapterFilmSpecDto,
} from '../../api/server'
import type { ChapterFilmSpec } from '../nodes/taskNode/ChapterFilmSpecModal'

export const FILM_MODE_OPTIONS: readonly { value: NonNullable<ChapterFilmSpec['filmMode']>; label: string }[] = [
  { value: 'quick', label: '快速' },
  { value: 'premium', label: '精品' },
]

export const SHOT_DURATION_STRATEGY_OPTIONS: readonly { value: NonNullable<ChapterFilmSpec['shotDurationStrategy']>; label: string }[] = [
  { value: 'uniform', label: '均匀' },
  { value: 'fast_cut', label: '快切' },
  { value: 'slow_narrative', label: '慢叙' },
  { value: 'custom', label: '自定义' },
]

export const FILM_SKILL_LOADOUT_STORAGE_KEY = 'tc_chapter_film_skill_loadout_last'
export const FILM_SKILL_KEYS_MAX = 20

export function filmModeLabel(mode: ChapterFilmSpec['filmMode'] | undefined): string {
  return mode === 'quick' ? '快速' : '精品'
}

export function shotDurationStrategyLabel(strategy: ChapterFilmSpec['shotDurationStrategy'] | undefined): string {
  if (strategy === 'custom') return '自定义秒数'
  return SHOT_DURATION_STRATEGY_OPTIONS.find((option) => option.value === strategy)?.label ?? '工作流默认'
}

/** 规格提交前的最终整形：整章成片不带目标时长/策略/自定义秒数（后端会拒绝该组合）。 */
export function normalizeChapterFilmSpec(spec: ChapterFilmSpec): ChapterFilmSpec {
  if (spec.deliveryScope !== 'opening_duration') {
    return { ...spec, targetDurationSeconds: undefined, shotDurationStrategy: undefined, customShotSeconds: undefined }
  }
  if (spec.shotDurationStrategy !== 'custom') return { ...spec, customShotSeconds: undefined }
  return spec
}

/** 把预览结果整理成 PUT film-spec 需要的确认凭据：只带 planHash 与起始段序号，分段内容由服务端重算。 */
export function buildConfirmedSegmentPlan(
  preview: ChapterFilmPlanPreviewDto,
  nextSegmentIndex = 0,
): ChapterFilmSegmentPlanDto {
  return {
    planHash: preview.planHash,
    singlePlanMaxClips: preview.singlePlanMaxClips,
    videoModelKey: preview.videoModelKey,
    durationOptions: preview.durationOptions,
    ...(preview.shotDurationStrategy ? { shotDurationStrategy: preview.shotDurationStrategy } : {}),
    ...(preview.customShotSeconds !== undefined ? { customShotSeconds: preview.customShotSeconds } : {}),
    nextSegmentIndex,
    segments: preview.segments.map((segment) => ({
      index: segment.index,
      targetDurationSeconds: segment.targetDurationSeconds,
      clipDurations: segment.clipDurations,
    })),
  }
}

export function formatDurationSeconds(seconds: number): string {
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? `${minutes} 分 ${rest} 秒` : `${rest} 秒`
}

export function formatClipDurations(durations: readonly number[], maxShown = 6): string {
  if (durations.length <= maxShown) return durations.map((duration) => `${duration}s`).join(' · ')
  const unique = [...new Set(durations)]
  if (unique.length === 1) return `${durations.length} 镜 × ${unique[0]}s`
  return `${durations.slice(0, maxShown).map((duration) => `${duration}s`).join(' · ')} · …（共 ${durations.length} 镜）`
}

export function formatCredits(credits: number | null): string {
  if (credits === null) return '按实际生成结算'
  return `约 ${Math.round(credits).toLocaleString('zh-CN')} 积分`
}

/** 派发词里的分段说明：小T 只执行当前段，但要知道整体计划。 */
export function buildSegmentDirective(
  spec: ChapterFilmSpec,
  plan: ChapterFilmSegmentPlanDto | null | undefined,
): string {
  if (!plan) return ''
  const current = plan.segments[plan.nextSegmentIndex]
  if (!current) return ''
  const rest = plan.segments.length - current.index
  return [
    `\n分段计划（用户已在超限确认弹窗确认；结构化事实，必须遵守）：共 ${plan.segments.length} 段，本次只执行第 ${current.index} 段。`,
    `本次 triggerPayload.targetDurationSeconds 必须等于 ${current.targetDurationSeconds}；逐镜参考时长 ${formatClipDurations(current.clipDurations)}（模型档位 ${plan.durationOptions.join('/')} 秒）。`,
    `不要把整段总时长一次性规划成单次执行；${rest > 0 ? `后续 ${rest} 段由用户在成片面板逐段继续，本次不要提前生成。` : '这是最后一段。'}`,
  ].join('\n')
}

export function isFilmPlanConfirmationRequired(error: unknown): error is Readonly<{ code: string; details?: { plan?: ChapterFilmPlanPreviewDto } }> {
  return Boolean(error)
    && typeof error === 'object'
    && (error as { code?: unknown }).code === 'chapter_film_plan_confirmation_required'
}

export function readSkillKeysFromStorage(): string[] {
  try {
    const raw = localStorage.getItem(FILM_SKILL_LOADOUT_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string' && key.trim().length > 0).slice(0, FILM_SKILL_KEYS_MAX) : []
  } catch {
    return []
  }
}

export function writeSkillKeysToStorage(keys: readonly string[]): void {
  try {
    if (keys.length === 0) localStorage.removeItem(FILM_SKILL_LOADOUT_STORAGE_KEY)
    else localStorage.setItem(FILM_SKILL_LOADOUT_STORAGE_KEY, JSON.stringify(keys))
  } catch {
    /* 隐私模式等存不进就算了 */
  }
}

export const LAST_FILM_SPEC_STORAGE_KEY = 'tc_chapter_film_spec_last'

type FilmSpecPrefs = Pick<ChapterFilmSpec, 'deliveryScope' | 'adaptationMode' | 'filmMode' | 'targetDurationSeconds' | 'shotDurationStrategy' | 'customShotSeconds'>

export function readLastFilmSpecPrefs(): Partial<FilmSpecPrefs> {
  try {
    const raw = localStorage.getItem(LAST_FILM_SPEC_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Partial<FilmSpecPrefs> : {}
  } catch {
    return {}
  }
}

/** Hub 上的紧凑控件只改默认档位：写入上次规格，规格弹窗打开时按它预填。 */
export function updateLastFilmSpecPrefs(patch: Partial<Pick<FilmSpecPrefs, 'filmMode' | 'shotDurationStrategy'>>): void {
  try {
    const current = readLastFilmSpecPrefs()
    const next: Partial<FilmSpecPrefs> = { ...current, ...patch }
    if (next.shotDurationStrategy === undefined) delete next.shotDurationStrategy
    if (next.shotDurationStrategy !== 'custom') delete next.customShotSeconds
    localStorage.setItem(LAST_FILM_SPEC_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式等存不进就算了 */
  }
}

/** 把服务端回读的章级规格还原成可再次派发的规格（分段续拍用；备注不回读）。 */
export function chapterFilmSpecFromDto(dto: ChapterFilmSpecDto | null | undefined): ChapterFilmSpec | null {
  if (!dto?.deliveryScope) return null
  return {
    deliveryScope: dto.deliveryScope,
    adaptationMode: dto.adaptationMode ?? 'faithful',
    notes: '',
    onlyVideoNodes: dto.onlyVideoNodes === true,
    ...(dto.filmMode ? { filmMode: dto.filmMode } : {}),
    ...(dto.deliveryScope === 'opening_duration' && dto.targetDurationSeconds ? { targetDurationSeconds: dto.targetDurationSeconds } : {}),
    ...(dto.deliveryScope === 'opening_duration' && dto.shotDurationStrategy
      ? { shotDurationStrategy: dto.shotDurationStrategy, ...(dto.customShotSeconds ? { customShotSeconds: dto.customShotSeconds } : {}) }
      : {}),
    ...(dto.skillKeys?.length ? { skillKeys: [...dto.skillKeys] } : {}),
  }
}
