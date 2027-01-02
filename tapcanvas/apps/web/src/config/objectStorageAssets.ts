export type WebObjectStorageProvider = 'local' | 'tos' | 'r2'

type CloudObjectStorageProvider = Exclude<WebObjectStorageProvider, 'local'>
type ObjectStoragePublicBases = Record<CloudObjectStorageProvider, string>

function requireProvider(value: string | undefined): WebObjectStorageProvider {
  const provider = value?.trim().toLowerCase()
  if (provider === 'local' || provider === 'tos' || provider === 'r2') return provider
  throw new Error('VITE_OBJECT_STORAGE_PROVIDER must be one of local, tos or r2')
}

function parsePublicBase(value: string | undefined, envKey: string, required: boolean): string {
  const normalized = value?.trim().replace(/\/+$/, '') ?? ''
  if (!normalized) {
    if (required) throw new Error(`${envKey} is required`)
    return ''
  }
  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    throw new Error(`${envKey} must be an absolute URL`)
  }
  if (parsed.protocol !== 'https:') throw new Error(`${envKey} must use https`)
  return normalized
}

export function buildObjectStorageAssetUrl(input: {
  provider: CloudObjectStorageProvider
  publicBases: ObjectStoragePublicBases
  key: string
}): string {
  const key = input.key.trim().replace(/^\/+/, '')
  if (!key) throw new Error('Object storage asset key is required')
  const providerKey = input.provider === 'tos' ? `tapcanvas/legacy/${key}` : key
  return `${input.publicBases[input.provider]}/${providerKey}`
}

export const OBJECT_STORAGE_PROVIDER = requireProvider(
  import.meta.env.VITE_OBJECT_STORAGE_PROVIDER,
)

// local 模式没有云存储，公开域名可省略；填写了仍按 https 校验，用于识别切到 local 之前持久化的云存储地址。
const requireCloudPublicBases = OBJECT_STORAGE_PROVIDER !== 'local'

export const OBJECT_STORAGE_PUBLIC_BASES: ObjectStoragePublicBases = {
  tos: parsePublicBase(import.meta.env.VITE_TOS_PUBLIC_BASE_URL, 'VITE_TOS_PUBLIC_BASE_URL', requireCloudPublicBases),
  r2: parsePublicBase(import.meta.env.VITE_R2_PUBLIC_BASE_URL, 'VITE_R2_PUBLIC_BASE_URL', requireCloudPublicBases),
}

export const OBJECT_STORAGE_HOSTS = new Set(
  Object.values(OBJECT_STORAGE_PUBLIC_BASES)
    .filter(Boolean)
    .map((base) => new URL(base).hostname.toLowerCase()),
)
