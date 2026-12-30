/** 平行托管实例的 Muse 预览只展示图片和测量尺寸，像素编辑仍走受控的素材代理。 */
export function imagePreviewOrigin(src: string, location = window.location): 'anonymous' | undefined {
  try {
    const url = new URL(src, location.href)
    if (url.origin !== location.origin && url.hostname === location.hostname
      && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
      && url.pathname.startsWith('/assets/muse/')) return undefined
  } catch {
    // 无效 URL 由原有的加载错误处理路径报告。
  }
  return 'anonymous'
}
