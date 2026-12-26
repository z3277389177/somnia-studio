import React from 'react'
import { uploadServerAssetFile } from '../api/server'
import { toast } from '../ui/toast'
import { extractUploadedAssetUrl } from './homeComposerModel'

const MAX_REFERENCES = 4
const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic',
}

export function asReferenceImage(file: File): File | null {
  if (file.type.startsWith('image/')) {
    if (file.name.trim()) return file
    const ext = file.type.split('/')[1]?.split(';')[0]?.replace('jpeg', 'jpg') || 'png'
    return new File([file], `剪贴板图片.${ext}`, { type: file.type, lastModified: file.lastModified })
  }
  if (file.type && file.type !== 'application/octet-stream') return null
  const extension = file.name.split('.').pop()?.toLowerCase()
  const type = extension && IMAGE_TYPES[extension]
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : null
}

export function readPastedReferenceImages(clipboard: DataTransfer): File[] {
  // 截图通常出现在 items，复制图片文件也可能只出现在 files。
  const readFromItems = Array.from(clipboard.items)
    .filter((item) => item.kind === 'file')
    .flatMap((item) => {
      const file = item.getAsFile()
      const image = file && asReferenceImage(file)
      return image ? [image] : []
    })
  return readFromItems.length > 0 ? readFromItems : Array.from(clipboard.files).flatMap((file) => {
    const image = asReferenceImage(file)
    return image ? [image] : []
  })
}

type Reference = {
  id: string
  name: string
  preview: string
  status: 'uploading' | 'ready' | 'failed'
  url?: string
  error?: string
}

export function useHomeReferences(authenticated: boolean, onRequestLogin: () => void) {
  const [references, setReferences] = React.useState<Reference[]>([])
  const [notice, setNotice] = React.useState('')
  const current = React.useRef<Reference[]>([])
  const active = React.useRef(false)

  React.useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      for (const item of current.current) URL.revokeObjectURL(item.preview)
      current.current = []
    }
  }, [])

  function update(items: Reference[]) {
    current.current = items
    setReferences(items)
  }

  async function uploadReferenceFiles(files: FileList | readonly File[]): Promise<void> {
    const images = Array.from(files).map(asReferenceImage).filter((file): file is File => file !== null)
    if (!images.length) {
      setNotice('请选择图片格式的参考图')
      return
    }
    if (!authenticated) {
      toast('登录后可上传参考图', 'info')
      onRequestLogin()
      return
    }
    const available = MAX_REFERENCES - current.current.length
    setNotice(images.length > available ? '最多添加 4 张参考图' : '')
    const batch = images.slice(0, available).map((file) => ({
      file,
      reference: { id: crypto.randomUUID(), name: file.name, preview: URL.createObjectURL(file), status: 'uploading' as const },
    }))
    if (!batch.length) return
    update([...current.current, ...batch.map(({ reference }) => reference)])
    for (const { file, reference } of batch) {
      if (!active.current) return
      try {
        const asset = await uploadServerAssetFile(file, `首页参考图-${file.name}`, { taskKind: 'home_reference_image' })
        const url = extractUploadedAssetUrl(asset.data)
        if (!url) throw new Error('上传服务未返回可访问的图片地址')
        if (active.current) update(current.current.map((item) => item.id === reference.id ? { ...item, url, status: 'ready' } : item))
      } catch (error: unknown) {
        const message = error instanceof Error && error.message ? error.message : '上传失败'
        if (active.current) update(current.current.map((item) => item.id === reference.id ? { ...item, error: message, status: 'failed' } : item))
      }
    }
  }

  function removeReferences(ids: readonly string[]) {
    const removed = current.current.filter((item) => ids.includes(item.id))
    for (const item of removed) URL.revokeObjectURL(item.preview)
    update(current.current.filter((item) => !ids.includes(item.id)))
    setNotice('')
  }

  // 「编辑后重发」时把某条消息已上传的参考图原样放回输入框。
  function restoreReferences(urls: readonly string[]) {
    removeReferences(current.current.map((item) => item.id))
    update(urls.slice(0, MAX_REFERENCES).map((url, index) => ({
      id: crypto.randomUUID(), name: `参考图 ${index + 1}`, preview: url, url, status: 'ready' as const,
    })))
  }

  return {
    references,
    notice,
    uploadReferenceFiles,
    removeReferences,
    restoreReferences,
    getCurrent: () => current.current,
    uploading: references.some((item) => item.status === 'uploading'),
    failed: references.some((item) => item.status === 'failed'),
  }
}
