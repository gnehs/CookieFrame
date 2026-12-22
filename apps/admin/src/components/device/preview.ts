import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import type { ThemeId } from '@cookieframe/shared'
import { fetchBlob, THEME_NAMES } from '@/lib/api'

export interface Preview {
  url: string
  assetId: string | null
  hasMatte: boolean
  /** Why the clock is on top of the subject; empty when the subject covers it. */
  reason: string
}

async function draw(body: object, assetId: string | null, signal: AbortSignal): Promise<Preview> {
  const { blob, headers } = await fetchBlob('/api/Admin/Preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, assetId: assetId ?? undefined }),
    signal,
  })
  return { url: URL.createObjectURL(blob), assetId: headers.get('x-asset-id') || null, hasMatte: headers.get('x-has-matte') === '1', reason: decodeURIComponent(headers.get('x-occlusion-reason') ?? '') }
}

/** The server's own picture of the draft, never a browser re-draw. `nonce` asks for another one with the same settings. */
export function usePreview(body: object | null, assetId: string | null, nonce: number) {
  return useQuery({
    queryKey: ['preview', body, assetId, nonce],
    enabled: !!body,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
    queryFn: ({ signal }) => draw(body!, assetId, signal),
  })
}

// One at a time: seven renders at once would hold up the frames themselves on a small server.
let queue: Promise<unknown> = Promise.resolve()
const inTurn = <T,>(signal: AbortSignal, f: () => Promise<T>): Promise<T> => {
  const run = queue.then(() => {
    signal.throwIfAborted()
    return f()
  })
  queue = run.catch(() => {})
  return run
}

const THEMES = Object.keys(THEME_NAMES) as ThemeId[]

/** The same photo in every theme, for picking one by eye. */
export function useThemeThumbnails(deviceId: string, assetId: string | null): Partial<Record<ThemeId, string>> {
  return useQueries({
    queries: THEMES.map((theme) => ({
      queryKey: ['preview', 'thumbnail', deviceId, theme, assetId],
      enabled: !!assetId,
      placeholderData: keepPreviousData,
      retry: false,
      staleTime: Infinity,
      queryFn: ({ signal }: { signal: AbortSignal }) => inTurn(signal, () => draw({ deviceId, theme, maxEdge: 320 }, assetId, signal)),
    })),
    combine: (results) => Object.fromEntries(THEMES.map((t, i) => [t, results[i]!.data?.url])),
  })
}
