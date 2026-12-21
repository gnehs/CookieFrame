export class ImmichHttpError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    message?: string,
  ) {
    super(message ?? `Immich ${method} ${path} 回應 ${status}`)
    this.name = 'ImmichHttpError'
  }
}

const MAX_REDIRECTS = 5

export interface Http {
  /** Returns the final non-redirect response, without checking status. */
  raw(method: string, path: string, init?: { query?: Record<string, string | undefined>; body?: unknown; headers?: Record<string, string> }): Promise<Response>
  json<T>(method: string, path: string, init?: { query?: Record<string, string | undefined>; body?: unknown }): Promise<T>
}

export function createHttp(apiBase: string, apiKey: string, fetchImpl: typeof fetch): Http {
  const base = new URL(apiBase)

  async function raw(
    method: string,
    path: string,
    init: { query?: Record<string, string | undefined>; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    let url = new URL(base.href.replace(/\/+$/, '') + path)
    for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined) url.searchParams.set(k, v)
    const headers: Record<string, string> = { 'x-api-key': apiKey, accept: '*/*', ...init.headers }
    let body: string | undefined
    if (init.body !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(init.body)
    }
    for (let hop = 0; ; hop++) {
      const res = await fetchImpl(url.href, { method, headers, body, redirect: 'manual' })
      if (res.status < 300 || res.status >= 400) return res
      const loc = res.headers.get('location')
      await res.body?.cancel().catch(() => {})
      if (!loc) throw new ImmichHttpError(res.status, method, path, `Immich 轉址缺少 Location (${path})`)
      if (hop >= MAX_REDIRECTS) throw new ImmichHttpError(res.status, method, path, `Immich 轉址次數過多 (${path})`)
      const next = new URL(loc, url)
      if (next.host !== base.host || next.protocol !== base.protocol) {
        throw new ImmichHttpError(res.status, method, path, `拒絕跟隨跨主機轉址：${next.host}`)
      }
      url = next
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        method = method === 'HEAD' ? 'HEAD' : 'GET'
        body = undefined
        delete headers['content-type']
      }
    }
  }

  async function json<T>(method: string, path: string, init?: { query?: Record<string, string | undefined>; body?: unknown }): Promise<T> {
    const res = await raw(method, path, init)
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      throw new ImmichHttpError(res.status, method, path)
    }
    return (await res.json()) as T
  }

  return { raw, json }
}
