import React from 'react'
import { IconMicrophone } from '@tabler/icons-react'
import { uploadServerAssetFile, type ServerAssetDto } from '../api/server'
import { LoginModal } from '../auth/LoginModal'
import { useAuth } from '../auth/store'
import { toast } from '../ui/toast'
import { CustomVoiceClonePicker } from '../ui/voice-catalog/CustomVoiceClonePicker'
import { useSeedAudioVoices, VoiceCatalogBrowser, VoiceUseInCanvasButton } from '../ui/voice-catalog/VoiceCatalogBrowser'
import {
  buildVoiceCanvasPrompt,
  buildVoiceCloneCanvasPrompt,
  EMPTY_VOICE_CATALOG_FILTERS,
  type VoiceCatalogFilters,
} from '../ui/voice-catalog/voiceCatalogModel'
import { PortalFooter } from './PortalFooter'
import { PortalHeader } from './PortalHeader'
import { useOpenCanvas } from './useOpenCanvas'
import './portal.css'
import './VoiceLibraryPage.css'

type Tab = 'catalog' | 'clone'

function readHostedUrl(asset: ServerAssetDto): string {
  const data = asset.data && typeof asset.data === 'object' && !Array.isArray(asset.data)
    ? (asset.data as Record<string, unknown>)
    : {}
  const url = typeof data.url === 'string' ? data.url.trim() : ''
  return /^https?:\/\//i.test(url) ? url : ''
}

function useDesktopBarSafeArea(): boolean {
  const [desktop, setDesktop] = React.useState(() => (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(min-width: 961px)').matches
  ))
  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(min-width: 961px)')
    const update = (): void => setDesktop(query.matches)
    update()
    query.addEventListener?.('change', update)
    return () => query.removeEventListener?.('change', update)
  }, [])
  return desktop
}

// 音色库：浏览/筛选/试听豆包在线音色，一键带进画布配音；或上传参考音频走声音克隆。
export default function VoiceLibraryPage(): JSX.Element {
  const token = useAuth((state) => state.token)
  const desktopBarSafeArea = useDesktopBarSafeArea()
  const [tab, setTab] = React.useState<Tab>('catalog')
  const [filters, setFilters] = React.useState<VoiceCatalogFilters>(EMPTY_VOICE_CATALOG_FILTERS)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const catalog = useSeedAudioVoices()
  const ttsUnavailable = catalog.ttsEnabled === false
  const { openCanvas } = useOpenCanvas({ onRequestLogin: () => setLoginOpen(true) })
  const requestLogin = React.useCallback((): void => setLoginOpen(true), [])

  return (
    <div className="voice-library-page">
      <PortalHeader active="voices" onRequestLogin={requestLogin} />
      <div className="tc-portal-scroll-area">
        <main className="voice-library">
          <header className="voice-library__bar" style={desktopBarSafeArea ? { paddingRight: 280 } : undefined}>
            <h1 className="voice-library__title">音色库</h1>
            <div className="voice-library__tabs" role="tablist" aria-label="音色来源">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'catalog'}
                className={`voice-library__tab${tab === 'catalog' ? ' is-active' : ''}`}
                onClick={() => setTab('catalog')}
              >
                在线音色
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'clone'}
                className={`voice-library__tab${tab === 'clone' ? ' is-active' : ''}`}
                onClick={() => setTab('clone')}
              >
                <IconMicrophone size={14} stroke={1.9} aria-hidden="true" />
                克隆我的声音
              </button>
            </div>
          </header>

          {ttsUnavailable ? (
            <div className="voice-library__state" role="status">
              <IconMicrophone size={16} stroke={1.6} aria-hidden="true" />
              <p>当前环境暂未接入语音合成引擎，仅可浏览音色参数</p>
            </div>
          ) : null}

          {!token ? (
            <div className="voice-library__state">
              <IconMicrophone size={30} stroke={1.5} aria-hidden="true" />
              <p>音色库对所有人开放试听；登录后可一键带进画布配音</p>
            </div>
          ) : null}

          {tab === 'catalog' ? (
            <VoiceCatalogBrowser
              voices={catalog.voices}
              loading={catalog.loading}
              filters={filters}
              onFiltersChange={setFilters}
              renderActions={(voice) => (
                <VoiceUseInCanvasButton
                  disabled={ttsUnavailable}
                  onClick={() => {
                    if (ttsUnavailable) return
                    void openCanvas(buildVoiceCanvasPrompt(voice), [], { name: `配音 · ${voice.name}` })
                  }}
                />
              )}
            />
          ) : (
            <section className="voice-library__clone" aria-label="克隆我的声音">
              <div className="voice-library__clone-copy">
                <h2>用你自己的声音配音</h2>
                <p>上传一段 10–45 秒的清晰人声，上传后带进画布作为音色克隆参考，音频节点运行时即可复刻你的音色。</p>
              </div>
              <CustomVoiceClonePicker
                onUpload={async (file) => {
                  const label = `克隆参考·${file.name}`
                  const uploaded = await uploadServerAssetFile(file, label, { taskKind: 'audio' })
                  const url = readHostedUrl(uploaded)
                  if (!url) throw new Error(`${label}上传结果缺少可用 URL`)
                  return { url, assetId: uploaded.id }
                }}
                onPicked={({ url, assetId, file }) => {
                  toast('参考音频已上传，正在打开画布', 'success')
                  void openCanvas(buildVoiceCloneCanvasPrompt(url, file.name, assetId), [], { name: `克隆配音 · ${file.name}` })
                }}
              />
            </section>
          )}
        </main>
        <PortalFooter />
      </div>
      <LoginModal opened={loginOpen} onClose={() => setLoginOpen(false)} />
    </div>
  )
}
