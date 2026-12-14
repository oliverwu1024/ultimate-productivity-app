const TOKEN_KEY = 'ultiq_jwt' // same key as the old dashboard, so sessions carry over

// Dev goes through the Vite proxy (vite.config.ts); prod hits the API directly.
export const API_BASE: string =
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? '/api' : 'https://api.ultiqapp.com')

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const auth = {
  token: (): string | null => {
    try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
  },
  setToken: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

function onUnauthorized() {
  auth.clear()
  if (window.location.pathname !== '/login') window.location.href = '/login'
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = auth.token()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let resp: Response
  try {
    resp = await fetch(API_BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    throw new ApiError(0, e instanceof Error ? e.message : String(e))
  }

  if (!resp.ok) {
    let message = resp.statusText
    try {
      const j = await resp.json()
      message = j.error ?? j.message ?? message
    } catch { /* non-JSON body */ }
    if (resp.status === 401) onUnauthorized()
    throw new ApiError(resp.status, message)
  }
  // Some endpoints answer 200 with an empty body.
  const text = await resp.text()
  return (text ? JSON.parse(text) : undefined) as T
}

/** Authenticated GET of a binary resource as an object URL (caller revokes). */
export async function fetchBlobUrl(path: string, type: string): Promise<string> {
  const token = auth.token()
  const resp = await fetch(API_BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!resp.ok) throw new ApiError(resp.status, resp.statusText)
  const blob = new Blob([await resp.arrayBuffer()], { type })
  return URL.createObjectURL(blob)
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T = void>(path: string) => request<T>('DELETE', path),
}
