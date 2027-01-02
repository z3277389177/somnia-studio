function normalizeBase(value: string | undefined): string {
  return (value || '').trim().replace(/\/+$/, '')
}

/** 门户基址：优先 VITE_PORTAL_BASE_URL，开发态回退本地 5175，生产态回退当前站点 origin。 */
export function resolvePortalBaseUrl(): string {
  const configured = normalizeBase(import.meta.env.VITE_PORTAL_BASE_URL)
  if (configured) return configured
  if (import.meta.env.DEV) return 'http://localhost:5175'
  return window.location.origin
}

export function isPortalBaseUrlConfigured(): boolean {
  return Boolean(normalizeBase(import.meta.env.VITE_PORTAL_BASE_URL))
}
