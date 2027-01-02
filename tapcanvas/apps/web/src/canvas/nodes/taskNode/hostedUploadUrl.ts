import { HOSTED_IMAGE_HOSTS } from '../../../domain/resource-runtime/services/imageUrlTransform'

const API_STORAGE_PROXY_UPLOAD_PATTERN = /^\/assets\/storage\/uploads\/user\/[A-Za-z0-9_-]+\/\d{8}\/[0-9a-fA-F-]+\.[A-Za-z0-9]+$/
// 免对象存储时资产由 API 同源提供：本地盘 /assets/local、号池媒体代理 /assets/muse、云存储读代理 /assets/storage。
const HOSTED_ASSET_PATH_PATTERN = /^\/assets\/(?:storage|local|muse)\//

function parseUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    // 站内根路径（/assets/muse/*）补当前站点 origin，绝对地址原样解析。
    return new URL(trimmed, trimmed.startsWith('/') ? globalThis.location?.origin : undefined)
  } catch {
    return null
  }
}

export function isTapCanvasHostedUploadUrl(rawUrl: string): boolean {
  const parsed = parseUrl(rawUrl)
  if (!parsed) return false
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false

  const pathname = parsed.pathname.replace(/\/{2,}/g, '/')
  if (API_STORAGE_PROXY_UPLOAD_PATTERN.test(pathname)) return true
  if (HOSTED_ASSET_PATH_PATTERN.test(pathname)) return true
  if (parsed.origin === globalThis.location?.origin) return true

  return HOSTED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())
}
