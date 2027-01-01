import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SeedAudioVoice } from '../../canvas/nodes/seedAudioVoiceService'
import { EMPTY_VOICE_CATALOG_FILTERS } from './voiceCatalogModel'
import { VoiceCatalogBrowser } from './VoiceCatalogBrowser'

vi.mock('../../canvas/nodes/seedAudioVoiceService', () => ({
  fetchSeedAudioVoices: vi.fn(),
  fetchSeedAudioVoiceCatalog: vi.fn(),
}))

function voice(id: string, name: string, scene: string, extra: Partial<SeedAudioVoice> = {}): SeedAudioVoice {
  return { id, name, scene, avatar: '', trialUrl: '', gender: '', age: '', description: '', ...extra }
}

const voices: SeedAudioVoice[] = [
  voice('zh_female_cancan_uranus_bigtts', '知性灿灿', '角色扮演', { trialUrl: 'https://cdn.example.invalid/a.mp3' }),
  voice('zh_male_aojiaobazong_uranus_bigtts', '傲娇霸总', '通用场景'),
  voice('en_male_tim_uranus_bigtts', 'Tim', '多语种', { gender: '男', age: '青年' }),
]

class FakeAudio {
  static instances: FakeAudio[] = []
  src = ''
  preload = ''
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  play = vi.fn(async () => undefined)
  pause = vi.fn()
  constructor() { FakeAudio.instances.push(this) }
}

beforeEach(() => {
  FakeAudio.instances = []
  ;(globalThis as unknown as { Audio: typeof FakeAudio }).Audio = FakeAudio
})

afterEach(() => {
  delete (globalThis as unknown as { Audio?: unknown }).Audio
})

function renderBrowser(overrides: Partial<ComponentProps<typeof VoiceCatalogBrowser>> = {}) {
  const onSelect = vi.fn()
  const onFiltersChange = vi.fn()
  const utils = render(
    <VoiceCatalogBrowser
      voices={voices}
      filters={EMPTY_VOICE_CATALOG_FILTERS}
      onFiltersChange={onFiltersChange}
      onSelect={onSelect}
      {...overrides}
    />,
  )
  return { ...utils, onSelect, onFiltersChange }
}

describe('VoiceCatalogBrowser', () => {
  it('渲染全部音色、场景芯片与计数', () => {
    renderBrowser()
    expect(screen.getByText('3 个音色')).toBeInTheDocument()
    const cards = document.querySelectorAll('.voice-card')
    expect(cards).toHaveLength(3)
    const sceneGroup = screen.getByRole('group', { name: '场景' })
    expect(within(sceneGroup).getAllByRole('button').map((b) => b.textContent)).toEqual(['全部场景', '角色扮演', '通用场景', '多语种'])
    expect(screen.getByRole('button', { name: /试听 知性灿灿/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /试听 傲娇霸总/ })).toBeDisabled()
  })

  it('点击卡片名称直接选用该音色', async () => {
    const { onSelect } = renderBrowser()
    fireEvent.click(screen.getByRole('button', { name: '傲娇霸总' }))
    expect(onSelect).toHaveBeenCalledWith(voices[1])
  })

  it('点筛选芯片 / 输入关键词时用合并后的筛选条件回调', () => {
    const { onFiltersChange } = renderBrowser()
    fireEvent.click(screen.getByRole('button', { name: '男声' }))
    expect(onFiltersChange).toHaveBeenCalledWith({ ...EMPTY_VOICE_CATALOG_FILTERS, gender: 'male' })

    fireEvent.change(screen.getByRole('textbox', { name: '搜索音色' }), { target: { value: 'tim' } })
    expect(onFiltersChange).toHaveBeenLastCalledWith({ ...EMPTY_VOICE_CATALOG_FILTERS, keyword: 'tim' })
  })

  it('受控筛选下只显示匹配的音色，空结果给出查看全部', () => {
    const { onFiltersChange } = renderBrowser({ filters: { ...EMPTY_VOICE_CATALOG_FILTERS, keyword: '不存在' } })
    expect(screen.getByText('没有匹配的音色')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看全部' }))
    expect(onFiltersChange).toHaveBeenCalledWith(EMPTY_VOICE_CATALOG_FILTERS)
  })

  it('试听用同一个 Audio 轮流播放，再点一次暂停', async () => {
    renderBrowser({ selectedId: voices[0].id })
    fireEvent.click(screen.getByRole('button', { name: /试听 知性灿灿/ }))
    expect(FakeAudio.instances).toHaveLength(1)
    expect(FakeAudio.instances[0].src).toBe('https://cdn.example.invalid/a.mp3')
    expect(FakeAudio.instances[0].play).toHaveBeenCalledTimes(1)
    const pauseButton = await screen.findByRole('button', { name: /暂停试听 知性灿灿/ })
    expect(document.querySelector('.voice-card.is-playing')).not.toBeNull()
    fireEvent.click(pauseButton)
    expect(FakeAudio.instances[0].pause).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: /试听 知性灿灿/ })).toBeInTheDocument()
  })

  it('附加操作会渲染到卡片底部', () => {
    renderBrowser({ renderActions: (v) => <button type="button">去画布 · {v.name}</button> })
    expect(screen.getByRole('button', { name: '去画布 · Tim' })).toBeInTheDocument()
  })
})
