import React from 'react'
import {
  IconLayoutGridAdd,
  IconLoader2,
  IconMicrophone,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconSearch,
  IconX,
} from '@tabler/icons-react'
import { fetchSeedAudioVoiceCatalog, type SeedAudioVoice } from '../../canvas/nodes/seedAudioVoiceService'
import {
  filterVoices,
  hasActiveVoiceFilters,
  inferVoiceGender,
  inferVoiceStyles,
  listVoiceScenes,
  voiceGenderLabel,
  voiceStyleLabel,
  VOICE_STYLES,
  type VoiceCatalogFilters,
} from './voiceCatalogModel'
import './VoiceCatalogBrowser.css'

export type { SeedAudioVoice, VoiceCatalogFilters }

/** 目录只拉一次（服务层自带 30min 缓存与静态回落）；页面与画布弹层共用。 */
export function useSeedAudioVoices(): Readonly<{
  voices: SeedAudioVoice[]
  loading: boolean
  ttsEnabled: boolean
  reload: () => void
}> {
  const [voices, setVoices] = React.useState<SeedAudioVoice[]>([])
  const [ttsEnabled, setTtsEnabled] = React.useState(true)
  const [loading, setLoading] = React.useState(true)
  const [token, setToken] = React.useState(0)
  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    void fetchSeedAudioVoiceCatalog()
      .then((catalog) => {
        if (cancelled) return
        setVoices(catalog.voices)
        setTtsEnabled(catalog.ttsEnabled)
      })
      .catch(() => {
        if (cancelled) return
        setVoices([])
        setTtsEnabled(false)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token])
  return {
    voices,
    loading,
    ttsEnabled,
    reload: React.useCallback(() => setToken((n) => n + 1), []),
  }
}

/** 单个共享 <audio> 轮流试听，切歌即停上一条。 */
export function useVoicePreview(): Readonly<{
  playingId: string
  play: (voice: SeedAudioVoice) => void
  stop: () => void
}> {
  const [playingId, setPlayingId] = React.useState('')
  const audioRef = React.useRef<HTMLAudioElement | null>(null)

  const stop = React.useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      try { audio.currentTime = 0 } catch { /* 流式音频未就绪时忽略 */ }
    }
    setPlayingId('')
  }, [])

  const play = React.useCallback((voice: SeedAudioVoice) => {
    if (!voice.trialUrl) return
    if (!audioRef.current) {
      const el = new Audio()
      el.preload = 'none'
      el.onended = () => setPlayingId('')
      el.onerror = () => setPlayingId('')
      audioRef.current = el
    }
    const audio = audioRef.current
    if (audio.src !== voice.trialUrl) audio.src = voice.trialUrl
    try { audio.currentTime = 0 } catch { /* 忽略 */ }
    void audio.play().then(() => setPlayingId(voice.id)).catch(() => setPlayingId(''))
  }, [])

  React.useEffect(() => () => {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.src = ''
    }
  }, [])

  return { playingId, play, stop }
}

type Chip = Readonly<{ key: string; label: string; count?: number }>

function ChipRow({ label, chips, value, onChange }: Readonly<{
  label: string
  chips: readonly Chip[]
  value: string
  onChange: (next: string) => void
}>): JSX.Element {
  return (
    <div className="voice-catalog__filter-row">
      <span className="voice-catalog__filter-label">{label}</span>
      <div className="voice-catalog__chips" role="group" aria-label={label}>
        {chips.map((chip) => (
          <button
            key={chip.key || 'all'}
            type="button"
            className={`voice-catalog__chip${value === chip.key ? ' is-active' : ''}`}
            aria-pressed={value === chip.key}
            onClick={() => onChange(chip.key)}
          >
            {chip.label}
            {chip.count !== undefined ? <span className="voice-catalog__chip-count">{chip.count}</span> : null}
          </button>
        ))}
      </div>
    </div>
  )
}

function VoiceAvatar({ voice }: Readonly<{ voice: SeedAudioVoice }>): JSX.Element {
  const [broken, setBroken] = React.useState(false)
  const gender = inferVoiceGender(voice)
  if (voice.avatar && !broken) {
    return <img className="voice-card__avatar" src={voice.avatar} alt="" loading="lazy" onError={() => setBroken(true)} />
  }
  return (
    <span className={`voice-card__avatar voice-card__avatar--fallback${gender ? ` is-${gender}` : ''}`} aria-hidden="true">
      {(voice.name || '?').slice(0, 1)}
    </span>
  )
}

export function VoiceCard({ voice, selected, playing, onSelect, onPlay, actions }: Readonly<{
  voice: SeedAudioVoice
  selected: boolean
  playing: boolean
  onSelect?: (voice: SeedAudioVoice) => void
  onPlay: (voice: SeedAudioVoice) => void
  actions?: React.ReactNode
}>): JSX.Element {
  const gender = inferVoiceGender(voice)
  const styles = inferVoiceStyles(voice)
  const meta = [voiceGenderLabel(gender), voice.age, voice.scene].filter(Boolean).join(' · ')
  const canTrial = Boolean(voice.trialUrl)
  const name = (
    <span className="voice-card__name">
      <VoiceAvatar voice={voice} />
      <span className="voice-card__name-text">{voice.name}</span>
    </span>
  )
  return (
    <article
      className={`voice-card${selected ? ' is-selected' : ''}${playing ? ' is-playing' : ''}`}
      data-voice-id={voice.id}
    >
      <div className="voice-card__head">
        {onSelect ? (
          <button type="button" className="voice-card__select" onClick={() => onSelect(voice)} title={`选用音色 ${voice.name}`}>
            {name}
          </button>
        ) : name}
        <button
          type="button"
          className={`voice-card__trial${canTrial ? '' : ' is-disabled'}`}
          disabled={!canTrial}
          aria-label={playing ? `暂停试听 ${voice.name}` : `试听 ${voice.name}`}
          title={canTrial ? (playing ? '暂停' : '试听') : '该音色暂无试听'}
          onClick={(event) => {
            event.stopPropagation()
            onPlay(voice)
          }}
        >
          {playing ? <IconPlayerPauseFilled size={14} /> : <IconPlayerPlayFilled size={14} />}
        </button>
      </div>
      {meta ? <p className="voice-card__meta">{meta}</p> : null}
      {styles.length ? (
        <div className="voice-card__styles">
          {styles.map((style) => <span key={style} className="voice-card__style">{voiceStyleLabel(style)}</span>)}
        </div>
      ) : null}
      {voice.description ? <p className="voice-card__desc" title={voice.description}>{voice.description}</p> : null}
      <div className="voice-card__foot">
        <code className="voice-card__id" title={voice.id}>{voice.id}</code>
        {actions ? <div className="voice-card__actions">{actions}</div> : null}
      </div>
    </article>
  )
}

export function VoiceCatalogBrowser({
  voices,
  loading,
  filters,
  onFiltersChange,
  selectedId,
  onSelect,
  renderActions,
  toolbar,
  emptyHint,
}: Readonly<{
  voices: readonly SeedAudioVoice[]
  loading?: boolean
  filters: VoiceCatalogFilters
  onFiltersChange: (next: VoiceCatalogFilters) => void
  selectedId?: string
  /** 传入后卡片名称可点击直接选用（画布音频节点弹层）。 */
  onSelect?: (voice: SeedAudioVoice) => void
  /** 卡片右下角的附加操作（门户页：去画布配音）。 */
  renderActions?: (voice: SeedAudioVoice) => React.ReactNode
  /** 筛选栏右侧扩展（门户页：克隆我的声音入口）。 */
  toolbar?: React.ReactNode
  emptyHint?: React.ReactNode
}>): JSX.Element {
  const { playingId, play, stop } = useVoicePreview()
  const scenes = React.useMemo(() => listVoiceScenes(voices), [voices])
  const visible = React.useMemo(() => filterVoices(voices, filters), [voices, filters])
  const filtered = hasActiveVoiceFilters(filters)
  const togglePlay = (voice: SeedAudioVoice) => {
    if (playingId === voice.id) stop()
    else play(voice)
  }
  const patch = (partial: Partial<VoiceCatalogFilters>) => {
    stop()
    onFiltersChange({ ...filters, ...partial })
  }
  const sceneChips: Chip[] = [
    { key: '', label: '全部场景' },
    ...scenes.map((scene) => ({ key: scene, label: scene })),
  ]
  const genderChips: Chip[] = [
    { key: '', label: '全部' },
    { key: 'female', label: '女声' },
    { key: 'male', label: '男声' },
  ]
  const styleChips: Chip[] = [
    { key: '', label: '全部' },
    ...VOICE_STYLES.map((style) => ({ key: style.key, label: style.label })),
  ]

  return (
    <div className="voice-catalog">
      <div className="voice-catalog__filters">
        <label className="voice-catalog__search">
          <IconSearch size={15} stroke={1.8} aria-hidden="true" />
          <input
            className="voice-catalog__search-input"
            aria-label="搜索音色"
            placeholder="搜索音色名称、场景或 ID"
            value={filters.keyword}
            onChange={(event) => patch({ keyword: event.target.value })}
          />
          {filters.keyword ? (
            <button type="button" className="voice-catalog__search-clear" aria-label="清空搜索" onClick={() => patch({ keyword: '' })}>
              <IconX size={13} stroke={2} aria-hidden="true" />
            </button>
          ) : null}
        </label>
        <ChipRow label="场景" chips={sceneChips} value={filters.scene} onChange={(scene) => patch({ scene })} />
        <ChipRow label="性别" chips={genderChips} value={filters.gender} onChange={(gender) => patch({ gender: gender as VoiceCatalogFilters['gender'] })} />
        <ChipRow label="风格" chips={styleChips} value={filters.style} onChange={(style) => patch({ style })} />
        {toolbar ? <div className="voice-catalog__toolbar">{toolbar}</div> : null}
      </div>

      <div className="voice-catalog__summary">
        <span>{loading ? '正在读取音色库…' : `${visible.length} 个音色${filtered ? `（共 ${voices.length} 个）` : ''}`}</span>
        {filtered ? (
          <button type="button" className="voice-catalog__reset" onClick={() => onFiltersChange({ scene: '', gender: '', style: '', keyword: '' })}>
            清除筛选
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="voice-catalog__state" role="status">
          <IconLoader2 className="voice-catalog__spinner" size={18} stroke={1.8} aria-hidden="true" />
          <span>正在加载音色库…</span>
        </div>
      ) : visible.length === 0 ? (
        <div className="voice-catalog__state">
          <IconMicrophone size={28} stroke={1.5} aria-hidden="true" />
          <span>{voices.length === 0 ? '音色库暂不可用，请稍后刷新' : '没有匹配的音色'}</span>
          {emptyHint}
          {filtered ? (
            <button type="button" className="voice-catalog__state-action" onClick={() => onFiltersChange({ scene: '', gender: '', style: '', keyword: '' })}>
              查看全部
            </button>
          ) : null}
        </div>
      ) : (
        <div className="voice-catalog__grid">
          {visible.map((voice) => (
            <VoiceCard
              key={voice.id}
              voice={voice}
              selected={Boolean(selectedId) && selectedId === voice.id}
              playing={playingId === voice.id}
              onSelect={onSelect}
              onPlay={togglePlay}
              actions={renderActions?.(voice)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function VoiceUseInCanvasButton({ onClick, title = '去画布配音', disabled = false }: Readonly<{
  onClick: () => void
  title?: string
  disabled?: boolean
}>): JSX.Element {
  return (
    <button
      type="button"
      className="voice-card__use"
      disabled={disabled}
      style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
      onClick={(event) => {
        event.stopPropagation()
        if (!disabled) onClick()
      }}
      title={title}
    >
      <IconLayoutGridAdd size={14} stroke={1.9} aria-hidden="true" />
      {title}
    </button>
  )
}

export default VoiceCatalogBrowser
