import React from 'react'

// 缩略图与原图都加载失败时用的占位图：深色底 + 线框图标，替代浏览器裂图。
export const BROKEN_MEDIA_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice">'
  + '<rect width="640" height="480" fill="#0b0c0f"/>'
  + '<g fill="none" stroke="#3a3f4d" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">'
  + '<rect x="238" y="166" width="164" height="124" rx="16"/><circle cx="290" cy="208" r="14"/>'
  + '<path d="M252 276l46-50 38 38 26-26 34 42"/></g></svg>',
)}`

/** 按顺序尝试候选地址：加载失败就退到下一个，全部失败停在最后的占位图。 */
export function useMediaSource(
  ...candidates: ReadonlyArray<string | null | undefined>
): Readonly<{ source: string | undefined; onError: () => void }> {
  const [failed, setFailed] = React.useState<ReadonlySet<string>>(() => new Set<string>())
  const source = candidates.find((url): url is string => Boolean(url) && !failed.has(url as string))
  const onError = React.useCallback(() => {
    if (source) setFailed((current) => new Set(current).add(source))
  }, [source])
  return { source, onError }
}

/** <video> 的封面加载失败不会触发 error 事件：先试加载，失败就不设 poster，交给视频自己渲染首帧。 */
export function useVideoPoster(posterUrl: string | null | undefined): string | undefined {
  const { source, onError } = useMediaSource(posterUrl)
  React.useEffect(() => {
    if (!source) return
    const image = new Image()
    image.onerror = onError
    image.src = source
  }, [source, onError])
  return source
}
