import React, { useEffect, useState } from 'react'
import { Button, Group, Loader, Modal, NumberInput, SegmentedControl, Stack, Switch, Text, Textarea } from '@mantine/core'
import { previewChapterFilmPlan, type ChapterFilmPlanPreviewDto, type ChapterFilmSegmentPlanDto } from '../../../api/server'
import {
  FILM_MODE_OPTIONS,
  SHOT_DURATION_STRATEGY_OPTIONS,
  buildConfirmedSegmentPlan,
  filmModeLabel,
  normalizeChapterFilmSpec,
  readSkillKeysFromStorage,
  writeSkillKeysToStorage,
} from '../../film/chapterFilmSpec'
import { DurationOverflowConfirmModal } from '../../film/DurationOverflowConfirmModal'
import { FilmSkillLoadoutModal } from '../../film/FilmSkillLoadoutModal'

// 「本章成片」收集本章独有的交付范围与成片治理合同。
// 媒体规格由服务端按本轮显式输入、账号偏好和已装配工作流冻结。
// - 改编合同由用户显式选择：忠实原文，或保留主线锚点的创意扩写。
// - 成片模式 / 镜头时长策略 / 技能装配随 film-spec 冻结，受理时注入 trigger。
// - 开头片段目标时长超出单次规划上限时，先弹分段确认，确认后才交给 onConfirm。
// - 生成调度与依赖属于已装配的工作流。
// - 备注：自定义要求，原样拼进派发指令交给小T

export type ChapterFilmSpec = {
  deliveryScope: 'full_chapter' | 'opening_duration'
  targetDurationSeconds?: number
  adaptationMode: 'faithful' | 'creative'
  notes: string
  onlyVideoNodes?: boolean
  filmMode?: 'quick' | 'premium'
  shotDurationStrategy?: 'uniform' | 'fast_cut' | 'slow_narrative' | 'custom'
  customShotSeconds?: number
  skillKeys?: string[]
}

export const DEFAULT_CHAPTER_FILM_SPEC: ChapterFilmSpec = {
  deliveryScope: 'full_chapter',
  adaptationMode: 'faithful',
  filmMode: 'premium',
  notes: '',
}

export type ChapterFilmLaunchOptions = Readonly<{
  /** 用户在超限确认弹窗确认后由预览结果整理出的凭据；服务端据此放行并冻结分段计划。 */
  segmentPlan?: ChapterFilmSegmentPlanDto
}>

// 弹窗每次打开沿用用户上次确认的规格档位（备注除外——那是章级一次性要求）。
// chapters.film_spec 是服务端权威（estimate/commit_beats 合并用），这里只管 UI 预填。
const LAST_SPEC_STORAGE_KEY = 'tc_chapter_film_spec_last'

function readLastFilmSpec(): Partial<ChapterFilmSpec> | null {
  try {
    const raw = localStorage.getItem(LAST_SPEC_STORAGE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Record<string, unknown>
    const out: Partial<ChapterFilmSpec> = {}
    if (p.adaptationMode === 'faithful' || p.adaptationMode === 'creative') out.adaptationMode = p.adaptationMode
    if (p.filmMode === 'quick' || p.filmMode === 'premium') out.filmMode = p.filmMode
    if (p.deliveryScope === 'full_chapter' || p.deliveryScope === 'opening_duration') {
      out.deliveryScope = p.deliveryScope
      if (p.deliveryScope === 'opening_duration' && typeof p.targetDurationSeconds === 'number' && Number.isInteger(p.targetDurationSeconds) && p.targetDurationSeconds > 0) {
        out.targetDurationSeconds = p.targetDurationSeconds
      }
    }
    if (p.shotDurationStrategy === 'uniform' || p.shotDurationStrategy === 'fast_cut' || p.shotDurationStrategy === 'slow_narrative' || p.shotDurationStrategy === 'custom') {
      out.shotDurationStrategy = p.shotDurationStrategy
      if (typeof p.customShotSeconds === 'number' && Number.isInteger(p.customShotSeconds) && p.customShotSeconds > 0) {
        out.customShotSeconds = p.customShotSeconds
      }
    }
    return out
  } catch {
    return null
  }
}

function saveLastFilmSpec(spec: ChapterFilmSpec): void {
  try {
    const { notes: _notes, skillKeys: _skillKeys, ...rest } = spec
    localStorage.setItem(LAST_SPEC_STORAGE_KEY, JSON.stringify(rest))
  } catch {
    /* 隐私模式等存不进就算了 */
  }
}

type Props = {
  opened: boolean
  /** 用于提交前的分段预览；缺省时跳过预览，由服务端 PUT 返回 409 兜底。 */
  chapterId?: string | null
  projectId?: string | null
  onConfirm: (spec: ChapterFilmSpec, options?: ChapterFilmLaunchOptions) => void
  onCancel: () => void
}

export function ChapterFilmSpecModal({ opened, chapterId, projectId, onConfirm, onCancel }: Props) {
  const [deliveryScope, setDeliveryScope] = useState<ChapterFilmSpec['deliveryScope']>(
    DEFAULT_CHAPTER_FILM_SPEC.deliveryScope,
  )
  const [adaptationMode, setAdaptationMode] = useState<ChapterFilmSpec['adaptationMode']>(
    DEFAULT_CHAPTER_FILM_SPEC.adaptationMode,
  )
  const [filmMode, setFilmMode] = useState<NonNullable<ChapterFilmSpec['filmMode']>>(
    DEFAULT_CHAPTER_FILM_SPEC.filmMode!,
  )
  const [shotDurationStrategy, setShotDurationStrategy] = useState<ChapterFilmSpec['shotDurationStrategy']>(undefined)
  const [customShotSeconds, setCustomShotSeconds] = useState<number | string>(10)
  const [skillKeys, setSkillKeys] = useState<string[]>([])
  const [loadoutOpened, setLoadoutOpened] = useState(false)
  const [targetDurationSeconds, setTargetDurationSeconds] = useState<number | string>(60)
  const [onlyVideoNodes, setOnlyVideoNodes] = useState(false)
  const [notes, setNotes] = useState('')
  const [overflowPlan, setOverflowPlan] = useState<ChapterFilmPlanPreviewDto | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const duration = typeof targetDurationSeconds === 'number' ? targetDurationSeconds : Number(targetDurationSeconds)
  const customSeconds = typeof customShotSeconds === 'number' ? customShotSeconds : Number(customShotSeconds)
  const durationValid = Number.isInteger(duration) && duration >= 1 && duration <= 86400
  const customValid = shotDurationStrategy !== 'custom' || (Number.isInteger(customSeconds) && customSeconds >= 1 && customSeconds <= 86400)
  const opening = deliveryScope === 'opening_duration'

  useEffect(() => {
    if (opened) {
      const last = readLastFilmSpec()
      setDeliveryScope(last?.deliveryScope ?? DEFAULT_CHAPTER_FILM_SPEC.deliveryScope)
      setAdaptationMode(last?.adaptationMode ?? DEFAULT_CHAPTER_FILM_SPEC.adaptationMode)
      setFilmMode(last?.filmMode ?? DEFAULT_CHAPTER_FILM_SPEC.filmMode!)
      setTargetDurationSeconds(last?.targetDurationSeconds ?? 60)
      setShotDurationStrategy(last?.deliveryScope === 'opening_duration' ? last?.shotDurationStrategy : undefined)
      setCustomShotSeconds(last?.customShotSeconds ?? 10)
      setSkillKeys(readSkillKeysFromStorage())
      setNotes('')
      setOnlyVideoNodes(false)
      setOverflowPlan(null)
      setSubmitError('')
    }
  }, [opened])

  const buildSpec = (): ChapterFilmSpec => normalizeChapterFilmSpec({
    deliveryScope,
    adaptationMode,
    filmMode,
    ...(opening ? { targetDurationSeconds: duration } : {}),
    ...(opening && shotDurationStrategy ? { shotDurationStrategy } : {}),
    ...(opening && shotDurationStrategy === 'custom' ? { customShotSeconds: customSeconds } : {}),
    ...(skillKeys.length > 0 ? { skillKeys } : {}),
    notes: notes.trim(),
    onlyVideoNodes,
  })

  const submit = async (): Promise<void> => {
    if (!durationValid || !customValid) return
    const spec = buildSpec()
    setSubmitError('')
    // 开头片段先做分段预览：超限则弹分段确认，确认前不发任何写请求、不派发。
    if (spec.deliveryScope === 'opening_duration' && spec.targetDurationSeconds && chapterId) {
      setPreviewing(true)
      try {
        const preview = await previewChapterFilmPlan(chapterId, {
          deliveryScope: 'opening_duration',
          targetDurationSeconds: spec.targetDurationSeconds,
          ...(spec.shotDurationStrategy
            ? { shotDurationStrategy: spec.shotDurationStrategy, ...(spec.customShotSeconds !== undefined ? { customShotSeconds: spec.customShotSeconds } : {}) }
            : {}),
        })
        if (preview.overflow) {
          setOverflowPlan(preview)
          return
        }
        saveLastFilmSpec(spec)
        onConfirm(spec)
        return
      } catch (error: unknown) {
        setSubmitError(error instanceof Error ? error.message : String(error))
        return
      } finally {
        setPreviewing(false)
      }
    }
    saveLastFilmSpec(spec)
    onConfirm(spec)
  }

  const confirmOverflow = (): void => {
    if (!overflowPlan) return
    const spec = buildSpec()
    saveLastFilmSpec(spec)
    onConfirm(spec, { segmentPlan: buildConfirmedSegmentPlan(overflowPlan) })
  }

  return (
    <>
      <Modal
        className="chapter-film-spec-modal"
        opened={opened}
        onClose={onCancel}
        title="本章成片"
        size="lg"
        centered
      >
        <Stack gap="sm">
          <div className="chapter-film-spec-modal__div" style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--mantine-color-dark-6)' }}>
            <Text className="chapter-film-spec-modal__text" size="sm" fw={600}>{onlyVideoNodes ? '从当前章节到视频节点' : '从当前章节到最终视频'}</Text>
            <Text className="chapter-film-spec-modal__text" size="xs" c="dimmed" mt={4}>
              选择本次范围与改编方式。启动后可在画布查看实际执行步骤、生成结果与异常原因。
            </Text>
          </div>
          <div className="chapter-film-spec-mode">
            <Text size="sm" fw={500} mb={4}>
              成片模式
            </Text>
            <SegmentedControl
              className="chapter-film-spec-mode-control"
              fullWidth
              size="xs"
              value={filmMode}
              onChange={(value) => setFilmMode(value as NonNullable<ChapterFilmSpec['filmMode']>)}
              data={FILM_MODE_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
            />
            <Text size="xs" c={filmMode === 'quick' ? 'var(--tc-color-text-primary)' : 'dimmed'} mt={4}>
              {filmMode === 'quick'
                ? '保留导演规划与画质，跳过试读与终剪润色，出片更快。'
                : '完整链路：导演规划、试读校验、终剪润色与交付验收。'}
            </Text>
          </div>
          <div className="chapter-film-spec-scope">
            <Text size="sm" fw={500} mb={4}>
              交付范围
            </Text>
            <SegmentedControl
              className="chapter-film-spec-scope-control"
              fullWidth
              size="xs"
              value={deliveryScope}
              onChange={(value) => setDeliveryScope(value as ChapterFilmSpec['deliveryScope'])}
              data={[
                { value: 'full_chapter', label: '整章成片' },
                { value: 'opening_duration', label: '开头片段' },
              ]}
            />
            <Text size="xs" c={deliveryScope === 'opening_duration' ? 'var(--tc-color-text-primary)' : 'dimmed'} mt={4}>
              {deliveryScope === 'opening_duration'
                ? (onlyVideoNodes ? '从本章开头开始，为指定时长准备视频节点与完整提示词。' : '从本章开头开始，生成指定时长的片段并合成为一条视频。')
                : '以本章完整原文为来源，具体分段与本次生产上限由已装配工作流冻结。'}
            </Text>
            {deliveryScope === 'opening_duration' ? (
              <NumberInput
                className="chapter-film-spec-duration-input"
                label="目标时长（秒）"
                description="必须是正整数；例如 60 = 1 分钟，90 = 1 分 30 秒。超出单次规划上限会先弹出分段确认。"
                min={1}
                max={86400}
                allowDecimal={false}
                allowNegative={false}
                value={targetDurationSeconds}
                onChange={setTargetDurationSeconds}
                error={durationValid ? undefined : '请输入 1–86400 之间的整数秒数'}
                mt="xs"
              />
            ) : null}
          </div>
          {opening ? (
            <div className="chapter-film-spec-pacing">
              <Text size="sm" fw={500} mb={4}>
                镜头时长策略
              </Text>
              <SegmentedControl
                className="chapter-film-spec-pacing-control"
                aria-label="镜头时长策略"
                fullWidth
                size="xs"
                value={shotDurationStrategy ?? ''}
                onChange={(value) => setShotDurationStrategy(value ? (value as ChapterFilmSpec['shotDurationStrategy']) : undefined)}
                data={[
                  { value: '', label: '默认' },
                  ...SHOT_DURATION_STRATEGY_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
                ]}
              />
              {shotDurationStrategy === 'custom' ? (
                <NumberInput
                  className="chapter-film-spec-custom-shot-input"
                  label="每镜秒数"
                  min={1}
                  max={86400}
                  allowDecimal={false}
                  allowNegative={false}
                  value={customShotSeconds}
                  onChange={setCustomShotSeconds}
                  error={customValid ? undefined : '请输入 1–86400 之间的整数秒数'}
                  mt="xs"
                />
              ) : null}
            </div>
          ) : null}
          <Switch className="chapter-film-spec-modal__switch" label="只生成视频节点" checked={onlyVideoNodes}
          onChange={(event) => setOnlyVideoNodes(event.currentTarget.checked)}
          description="准备参考资产并填充视频提示词后完成；视频由你在节点上手动生成。" />
          <div className="chapter-film-spec-adaptation">
            <Text size="sm" fw={500} mb={4}>
              改编方式
            </Text>
            <SegmentedControl
              className="chapter-film-spec-adaptation-control"
              fullWidth
              size="xs"
              value={adaptationMode}
              onChange={(value) => setAdaptationMode(value as ChapterFilmSpec['adaptationMode'])}
              data={[
                { value: 'faithful', label: '忠实原文' },
                { value: 'creative', label: '创意改编' },
              ]}
            />
            <Text size="xs" c={adaptationMode === 'creative' ? 'var(--tc-color-text-primary)' : 'dimmed'} mt={4}>
              {adaptationMode === 'creative'
                ? '保留核心人物、关系、世界规则与主线结果；允许新增桥段、对白、冲突、反转、视觉包装与商业化表达，让平板原文变成更有戏的成片。'
                : '完整保留原文事实、因果与逐字台词，只把内容镜头化并补足可拍的动作承接。'}
            </Text>
          </div>
          <div className="chapter-film-spec-loadout">
            <Text size="sm" fw={500}>
              技能装配
            </Text>
            <Group gap="xs" mt={4}>
              <Button
                variant="default"
                size="xs"
                onClick={() => setLoadoutOpened(true)}
              >
                {skillKeys.length > 0 ? `已装配 ${skillKeys.length} 个技能` : '选择项目 / 全局技能'}
              </Button>
              {skillKeys.length > 0 ? (
                <Text size="xs" c="dimmed" lineClamp={1} style={{ maxWidth: 320 }}>
                  {skillKeys.join(' · ')}
                </Text>
              ) : null}
            </Group>
          </div>
          <Text className="chapter-film-spec-generation-preferences" size="xs" c="dimmed">
            模型、比例与分辨率由服务端结合本次明确要求、账号生成偏好和工作流配置冻结；不支持的规格会显示具体原因。
          </Text>
          <Text className="chapter-film-spec-faithful-source" size="xs" c="dimmed">
            {adaptationMode === 'creative'
            ? '创意模式仍会保留原文台词与主线锚点作为底稿；新增内容由小T在同一改编链内生成并记录，不会静默覆盖原文或既有资产。'
            : '忠实模式保留来源事实、台词与主线锚点；动作、神态和画面描述用于视觉生成。'}
          </Text>
        <div>
          <Text size="sm" fw={500} mb={4}>
            备注（可选）
          </Text>
          <Textarea
            size="xs"
            autosize
            minRows={2}
            maxRows={4}
            maxLength={500}
            placeholder="自定义要求，如「打斗戏加量」「风格往水墨武侠靠」「结尾留悬念」……随派发指令原样交给小T"
            value={notes}
            onChange={(e) => setNotes(e.currentTarget.value)}
          />
        </div>
        <Text size="xs" c="dimmed">
          交付目标：{opening && durationValid ? `${duration} 秒开头片段` : '当前章节成片'} · {filmModeLabel(filmMode)} · {onlyVideoNodes ? '视频节点与完整提示词，不自动生成视频。' : '最终合成视频。'}已生成素材会保留在项目中。
        </Text>
        {submitError ? (
          <Text className="tc-film-error" size="xs" role="alert">{submitError}</Text>
        ) : null}
        <Group className="chapter-film-spec-modal__actions" justify="flex-end" gap="xs">
          <Button variant="default" size="xs" onClick={onCancel}>
            取消
          </Button>
          <Button
            size="xs"
            className="tc-film-modal-cta"
            disabled={(opening && !durationValid) || !customValid}
            leftSection={previewing ? <Loader size={12} /> : undefined}
            onClick={() => { void submit() }}
          >
            {onlyVideoNodes ? '生成视频节点' : '开始成片'}
          </Button>
        </Group>
        </Stack>
      </Modal>

      <DurationOverflowConfirmModal
        opened={overflowPlan !== null}
        plan={overflowPlan}
        onCancel={() => setOverflowPlan(null)}
        onConfirm={() => { setOverflowPlan(null); confirmOverflow() }}
      />

      <FilmSkillLoadoutModal
        opened={loadoutOpened}
        projectId={projectId}
        selectedKeys={skillKeys}
        onClose={() => setLoadoutOpened(false)}
        onConfirm={(keys) => {
          setSkillKeys(keys)
          writeSkillKeysToStorage(keys)
          setLoadoutOpened(false)
        }}
      />
    </>
  )
}
