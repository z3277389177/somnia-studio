import React from 'react'
import { Button, Checkbox, Group, Loader, Modal, ScrollArea, Stack, Text } from '@mantine/core'
import { getCapabilityBay } from '../../api/server'
import { useProjectRoleSkillConfigStore } from '../../ui/chat/roleSkillConfigStore'
import { SkillLogo } from '../../ui/skills/SkillLogo'
import { FILM_SKILL_KEYS_MAX } from './chapterFilmSpec'

export type FilmSkillOption = Readonly<{
  key: string
  name: string
  description: string
  logoUrl: string | null
  scope: 'project' | 'global'
  /** 项目技能所属的角色名（如「编剧」）。 */
  roleName?: string
}>

/** 把能力湾技能与项目角色技能合并成可装配列表：项目技能优先、同 key 去重、只保留用户未停用的全局技能。 */
export type FilmSkillBayItem = Readonly<Omit<FilmSkillOption, 'scope' | 'roleName'> & { enabled: boolean }>

export function mergeFilmSkillOptions(input: Readonly<{
  baySkills: readonly FilmSkillBayItem[]
  projectAssignments: readonly { roleName: string; skillKey?: string; skillName?: string; skillId?: string }[]
}>): FilmSkillOption[] {
  const byKey = new Map<string, FilmSkillOption>()
  for (const assignment of input.projectAssignments) {
    const key = assignment.skillKey?.trim()
    if (!key || byKey.has(key)) continue
    byKey.set(key, {
      key,
      name: assignment.skillName?.trim() || key,
      description: '',
      logoUrl: null,
      scope: 'project',
      roleName: assignment.roleName,
    })
  }
  for (const skill of input.baySkills) {
    if (!skill.enabled || byKey.has(skill.key)) continue
    const { enabled: _enabled, ...rest } = skill
    byKey.set(skill.key, { ...rest, scope: 'global' })
  }
  return [...byKey.values()]
}

type Props = Readonly<{
  opened: boolean
  projectId?: string | null
  selectedKeys: readonly string[]
  onClose: () => void
  onConfirm: (skillKeys: string[]) => void
}>

/**
 * 成片技能装配：成片前选择当前项目 / 全局技能，确认后随派发以 requiredSkills 透传给小T。
 * 数据复用能力湾（全局技能启停）与项目角色技能配置（项目级装配），不另建配置源。
 */
export function FilmSkillLoadoutModal({ opened, projectId, selectedKeys, onClose, onConfirm }: Props) {
  const [baySkills, setBaySkills] = React.useState<FilmSkillBayItem[]>([])
  const [bayError, setBayError] = React.useState('')
  const [draft, setDraft] = React.useState<string[]>([...selectedKeys])
  const projectAssignments = useProjectRoleSkillConfigStore((state) => (
    projectId ? state.byProjectId[projectId] : undefined
  ))
  const projectLoading = useProjectRoleSkillConfigStore((state) => Boolean(projectId && state.loadingProjectIds[projectId]))

  React.useEffect(() => {
    if (!opened) return
    setDraft([...selectedKeys])
    setBayError('')
    let cancelled = false
    void (async () => {
      try {
        const bay = await getCapabilityBay(projectId ?? undefined)
        if (cancelled) return
        setBaySkills(bay.skills.map((skill) => ({
          key: skill.key,
          name: skill.name,
          description: skill.description ?? '',
          logoUrl: skill.logoUrl,
          enabled: skill.enabled && !skill.disabledReason,
        })))
      } catch (error: unknown) {
        if (!cancelled) setBayError(error instanceof Error ? error.message : String(error))
      }
    })()
    if (projectId) void useProjectRoleSkillConfigStore.getState().ensureLoaded(projectId).catch(() => undefined)
    return () => { cancelled = true }
  }, [opened, projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  const options = mergeFilmSkillOptions({
    baySkills,
    projectAssignments: Object.values(projectAssignments?.assignments ?? {}),
  })
  const projectOptions = options.filter((option) => option.scope === 'project')
  const globalOptions = options.filter((option) => option.scope === 'global')
  const selectedKnown = draft.filter((key) => options.some((option) => option.key === key))
  const toggle = (key: string) => {
    setDraft((current) => (
      current.includes(key)
        ? current.filter((item) => item !== key)
        : current.length >= FILM_SKILL_KEYS_MAX ? current : [...current, key]
    ))
  }

  const renderGroup = (title: string, items: readonly FilmSkillOption[]) => (
    <div className="tc-film-loadout__group">
      <Text className="tc-film-loadout__group-title" size="xs" fw={600}>{title}</Text>
      {items.length === 0 ? (
        <Text size="xs" c="dimmed">{title === '项目技能' ? '本项目尚未为团队角色配置技能' : '暂无可用技能'}</Text>
      ) : items.map((option) => (
        <Checkbox
          key={option.key}
          className="tc-film-loadout__item"
          size="xs"
          checked={draft.includes(option.key)}
          onChange={() => toggle(option.key)}
          label={(
            <span className="tc-film-loadout__label">
              <SkillLogo skill={{ id: option.key, key: option.key, name: option.name, logoUrl: option.logoUrl }} className="tc-film-loadout__logo" />
              <span className="tc-film-loadout__name">
                {option.roleName ? `${option.roleName} · ` : ''}{option.name}
                {option.description ? <span className="tc-film-loadout__desc">{option.description}</span> : null}
              </span>
            </span>
          )}
        />
      ))}
    </div>
  )

  return (
    <Modal
      className="tc-film-loadout"
      opened={opened}
      onClose={onClose}
      title="成片技能装配"
      size="sm"
      centered
    >
      <Stack gap="sm">
        {bayError ? <Text className="tc-film-error" size="xs">{bayError}</Text> : null}
        <ScrollArea.Autosize mah={360} type="auto" offsetScrollbars>
          <Stack gap="sm">
            {projectLoading && projectOptions.length === 0 ? <Loader size="xs" /> : renderGroup('项目技能', projectOptions)}
            {baySkills.length === 0 && !bayError ? <Loader size="xs" /> : renderGroup('全局技能', globalOptions)}
          </Stack>
        </ScrollArea.Autosize>
        <Group justify="space-between" align="center">
          <Text size="xs" c="dimmed">已装配 {selectedKnown.length} / {FILM_SKILL_KEYS_MAX}</Text>
          <Group gap="xs">
            <Button variant="default" size="xs" onClick={onClose}>取消</Button>
            <Button className="tc-film-modal-cta" size="xs" onClick={() => onConfirm(selectedKnown)}>保存装配</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  )
}
