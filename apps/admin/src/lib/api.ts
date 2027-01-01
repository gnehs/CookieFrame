import { hc } from 'hono/client'
import { useSyncExternalStore } from 'react'
import type { AdminApi } from '../../../server/src/http/admin-api'

const TOKEN_KEY = 'cookieframe.adminToken'
const listeners = new Set<() => void>()

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
  for (const l of listeners) l()
}
export function useToken() {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    getToken,
  )
}

export const authHeaders = (): Record<string, string> => ({ authorization: `Bearer ${getToken() ?? ''}` })

export const client = hc<AdminApi>(location.origin, { headers: authHeaders })

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function failure(res: Response): Promise<ApiError> {
  if (res.status === 401) setToken(null)
  const text = await res.text().catch(() => '')
  let message = text
  try {
    const j = JSON.parse(text) as { error?: string; detail?: string; title?: string }
    message = j.error ?? j.detail ?? j.title ?? text
  } catch {}
  return new ApiError(message || `HTTP ${res.status}`, res.status)
}

type Json<R extends { json(): Promise<unknown> }> = Awaited<ReturnType<R['json']>>

/** Resolves a Hono RPC call to its success body; failures become ApiError (401 logs out). */
export async function ok<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(p: Promise<R>): Promise<Exclude<Json<R>, { error: string }>> {
  const res = await p
  if (!res.ok) throw await failure(res as unknown as Response)
  return (await res.json()) as Exclude<Json<R>, { error: string }>
}

export async function fetchBlob(path: string, init: RequestInit = {}): Promise<{ blob: Blob; headers: Headers }> {
  const res = await fetch(path, { ...init, headers: { ...authHeaders(), ...(init.headers as Record<string, string>) } })
  if (!res.ok) throw await failure(res)
  return { blob: await res.blob(), headers: res.headers }
}

async function plain<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { ...authHeaders(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw await failure(res)
  return (await res.json()) as T
}

/** ImmichFrame-compatible endpoints (§5.1) that the RPC type does not cover. */
export type AdminState = 'setup' | 'login' | 'disabled' | 'file'
export const legacy = {
  status: () => fetch('/api/Admin/Status').then((r) => r.json() as Promise<{ state: AdminState }>),
  setup: async (adminPassword: string) => {
    const res = await fetch('/api/Admin/Setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPassword }) })
    if (!res.ok) throw await failure(res)
  },
  getSettings: () => plain<ImmichFrameSettings>('GET', '/api/Admin/Settings'),
  putSettings: (s: ImmichFrameSettings) => plain<{ warnings: string[] }>('PUT', '/api/Admin/Settings', s),
}

export interface AccountDto {
  immichServerUrl: string
  apiKey: string
  apiKeyFile?: string | null
  showMemories: boolean
  showFavorites: boolean
  showArchived: boolean
  showVideos: boolean
  albums: string[]
  excludedAlbums: string[]
  people: string[]
  tags: string[]
  [k: string]: unknown
}
export interface ImmichFrameSettings {
  General: Record<string, unknown>
  Accounts: AccountDto[]
}

export async function downloadExport() {
  const { blob } = await fetchBlob('/api/Admin/System/Export')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'cookieframe-settings.json'
  a.click()
  URL.revokeObjectURL(a.href)
}

export const THEME_NAMES = {
  classic: '經典',
  lockscreen: '鎖定畫面',
  cover: '雜誌封面',
  gallery: '藝廊',
  agenda: '日程',
  cinema: '電影',
  bubble: '泡泡',
  words: '文字時鐘',
  calendar: '日曆',
  stamp: '郵票',
  desktop: '復古桌面',
  seasons: '歲時記',
  night: '夜間',
} as const

/** Immich API key permissions CookieFrame uses. */
export const PERMISSION_NAMES: Record<string, string> = {
  'asset.read': '讀取照片',
  'asset.statistics': '照片統計',
  'asset.view': '檢視縮圖',
  'asset.download': '下載原圖（選用）',
  'memory.read': '回憶',
  'face.read': '人臉位置',
  'album.read': '相簿清單',
  'person.read': '人物清單',
  'tag.read': '標籤清單',
}
