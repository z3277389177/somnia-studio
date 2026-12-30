import React from 'react'
import { IconAlertTriangle, IconCheck, IconLoader2, IconUpload, IconX } from '@tabler/icons-react'
import './CustomVoiceClonePicker.css'

export type VoiceCloneUploadResult = Readonly<{ url: string; assetId?: string }>

/** 豆包声音复刻对参考音频的建议区间；超出只提示，不拦截（由服务端最终判定）。 */
const RECOMMENDED_SECONDS = { min: 10, max: 45 }
const MAX_BYTES = 30 * 1024 * 1024

function formatSeconds(value: number): string {
  return `${value.toFixed(1)}s`
}

function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    const done = (duration: number | null) => {
      URL.revokeObjectURL(url)
      resolve(duration)
    }
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null)
    audio.onerror = () => done(null)
    audio.src = url
  })
}

/**
 * 上传参考音频走豆包声音复刻（in-audio）链路：选一段清晰人声，确认后交给 onUpload 托管，
 * 再由调用方把结果连到目标音频节点。本组件只负责选文件与校验，不关心画布。
 */
export function CustomVoiceClonePicker({
  onUpload,
  onPicked,
  onCancel,
  compact,
}: Readonly<{
  onUpload: (file: File) => Promise<VoiceCloneUploadResult>
  onPicked: (result: VoiceCloneUploadResult & { file: File }) => void
  onCancel?: () => void
  /** 画布弹层里的紧凑排布。 */
  compact?: boolean
}>): JSX.Element {
  const [file, setFile] = React.useState<File | null>(null)
  const [duration, setDuration] = React.useState<number | null>(null)
  const [error, setError] = React.useState('')
  const [uploading, setUploading] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const previewUrl = React.useMemo(() => (file ? URL.createObjectURL(file) : ''), [file])
  React.useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  const accept = (next: File | null | undefined) => {
    if (!next) return
    if (!next.type.startsWith('audio/')) {
      setError('请选择音频文件（MP3 / WAV / M4A 等）')
      return
    }
    if (next.size > MAX_BYTES) {
      setError('参考音频超过 30 MB，请压缩后重试')
      return
    }
    setError('')
    setFile(next)
    setDuration(null)
    void readDuration(next).then(setDuration)
  }

  const outOfRange = duration !== null && (duration < RECOMMENDED_SECONDS.min || duration > RECOMMENDED_SECONDS.max)

  const confirm = async () => {
    if (!file || uploading) return
    setUploading(true)
    try {
      const hosted = await onUpload(file)
      onPicked({ ...hosted, file })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '参考音频上传失败')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className={`voice-clone${compact ? ' voice-clone--compact' : ''}`}>
      {!file ? (
        <div
          className="voice-clone__drop"
          role="button"
          tabIndex={0}
          aria-label="选择或拖入参考音频"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click() }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            accept(event.dataTransfer.files?.[0])
          }}
        >
          <IconUpload size={22} stroke={1.6} aria-hidden="true" />
          <p className="voice-clone__drop-title">拖入或点击选择参考音频</p>
          <p className="voice-clone__drop-hint">建议 {RECOMMENDED_SECONDS.min}–{RECOMMENDED_SECONDS.max} 秒清晰人声，单人、无背景音乐效果最佳</p>
          <input
            ref={inputRef}
            type="file"
            accept="audio/*"
            className="voice-clone__file"
            onChange={(event) => accept(event.target.files?.[0])}
          />
        </div>
      ) : (
        <div className="voice-clone__picked">
          <div className="voice-clone__picked-head">
            <div className="voice-clone__picked-meta">
              <p className="voice-clone__picked-name" title={file.name}>{file.name}</p>
              <p className="voice-clone__picked-info">
                {(file.size / 1024 / 1024).toFixed(1)} MB{duration !== null ? ` · ${formatSeconds(duration)}` : ''}
              </p>
            </div>
            <button type="button" className="voice-clone__picked-remove" aria-label="移除参考音频" onClick={() => { setFile(null); setDuration(null); setError('') }}>
              <IconX size={14} stroke={2} aria-hidden="true" />
            </button>
          </div>
          <audio className="voice-clone__preview" src={previewUrl} controls />
          {outOfRange ? (
            <p className="voice-clone__warn" role="status">
              <IconAlertTriangle size={14} stroke={1.9} aria-hidden="true" />
              参考音频建议 {RECOMMENDED_SECONDS.min}–{RECOMMENDED_SECONDS.max} 秒，当前 {formatSeconds(duration!)}，克隆效果可能不稳定
            </p>
          ) : null}
        </div>
      )}

      {error ? <p className="voice-clone__error" role="alert">{error}</p> : null}

      <div className="voice-clone__actions">
        {onCancel ? (
          <button type="button" className="voice-clone__btn" disabled={uploading} onClick={onCancel}>取消</button>
        ) : null}
        <button type="button" className="voice-clone__btn voice-clone__btn--primary" disabled={!file || uploading} onClick={() => void confirm()}>
          {uploading ? <IconLoader2 className="voice-clone__spinner" size={14} stroke={2} aria-hidden="true" /> : <IconCheck size={14} stroke={2.2} aria-hidden="true" />}
          {uploading ? '上传中…' : '上传并用于克隆'}
        </button>
      </div>
    </div>
  )
}

export default CustomVoiceClonePicker
