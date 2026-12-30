export class ApiError extends Error {
  status: number
  code?: string
  details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE || '/api').trim().replace(/\/+$/, '')

export function resolveUrl(path: string, query?: Record<string, string | number | boolean | null | undefined>): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const base = API_BASE === '/api' && normalizedPath.startsWith('/api/')
    ? normalizedPath
    : `${API_BASE}${normalizedPath}`

  if (!query) return base
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue
    params.set(k, String(v))
  }
  const qs = params.toString()
  return qs ? `${base}${base.includes('?') ? '&' : '?'}${qs}` : base
}

let refreshInFlight: Promise<boolean> | null = null

async function tryRefreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = fetch(resolveUrl('/auth/refresh'), {
    method: 'POST',
    credentials: 'include',
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null
    })
  return refreshInFlight
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | boolean | null | undefined>
  body?: unknown
  headers?: Record<string, string>
  skipRefresh?: boolean
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, headers: extraHeaders, skipRefresh = false } = options
  const url = resolveUrl(path, query)

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(extraHeaders || {}),
  }
  let payload: BodyInit | undefined
  if (body !== undefined) {
    if (body instanceof FormData) {
      payload = body
    } else {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }
  }

  let res = await fetch(url, {
    method,
    headers,
    body: payload,
    credentials: 'include',
  })

  if (res.status === 401 && !skipRefresh && !path.startsWith('/auth/')) {
    const refreshed = await tryRefreshSession()
    if (refreshed) {
      res = await fetch(url, {
        method,
        headers,
        body: payload,
        credentials: 'include',
      })
    }
  }

  if (res.status === 204) {
    return undefined as T
  }

  const contentType = res.headers.get('content-type') || ''
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : await res.text().catch(() => '')

  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && ('error' in data || 'message' in data || 'detail' in data)
        ? String((data as Record<string, unknown>).error || (data as Record<string, unknown>).message || (data as Record<string, unknown>).detail)
        : typeof data === 'string' && data.trim()
          ? data.trim()
          : `请求失败 (${res.status})`)
    const code = data && typeof data === 'object' && 'code' in data
      ? String((data as Record<string, unknown>).code)
      : undefined
    throw new ApiError(msg, res.status, code, data)
  }

  return data as T
}
