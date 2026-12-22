import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import type { PhotoMeta, PixelSize, PreparedPhoto, ThemeId } from '@cookieframe/shared'
import { useEffect, useRef, useState } from 'react'
import { fetchBlob, THEME_NAMES } from '@/lib/api'
import { requestDraw, setScene, useEngine, useSlot } from '@/render/engine'
import type { Look, Scene } from '@/render/protocol'

const STAGE_EDGE = 1280
const THUMBNAIL_EDGE = 320
export const thumbnailSlot = (theme: ThemeId) => `theme-${theme}`
const THEMES = Object.keys(THEME_NAMES) as ThemeId[]

const post = (path: string, body: object, signal: AbortSignal) =>
  fetchBlob(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })

type Wire<T> = { [K in keyof T]: T[K] extends Date | null ? (T[K] extends Date ? string : string | null) : T[K] }

async function fetchScene(body: object, signal: AbortSignal): Promise<{ assetId: string | null; scene: Scene }> {
  const { blob, headers } = await post('/api/Admin/Preview/Scene', body, signal)
  const form = await new Response(blob, { headers: { 'content-type': headers.get('content-type')! } }).formData()
  const json = JSON.parse(String(form.get('scene'))) as Pick<Scene, 'timeZone' | 'weather'> & {
    assetId: string | null
    events: Wire<Scene['events'][number]>[]
    photo: Wire<PhotoMeta> | null
    pairedPhoto: Wire<PhotoMeta> | null
  }
  const bytes = async (name: string) => {
    const part = form.get(name)
    return part instanceof Blob ? new Uint8Array(await part.arrayBuffer()) : null
  }
  const photo = async (name: 'photo' | 'pairedPhoto'): Promise<PreparedPhoto | null> => {
    const meta = json[name]
    const source = await bytes(name)
    if (!meta || !source) return null
    return { meta: { ...meta, takenAt: meta.takenAt === null ? null : new Date(meta.takenAt) }, source, matte: await bytes(`${name}Matte`) }
  }
  return {
    assetId: json.assetId,
    scene: {
      timeZone: json.timeZone,
      weather: json.weather,
      events: json.events.map((e) => ({ ...e, start: new Date(e.start), end: new Date(e.end) })),
      photo: await photo('photo'),
      pairedPhoto: await photo('pairedPhoto'),
    },
  }
}

const fit = ({ width, height }: PixelSize, edge: number): PixelSize => {
  const k = Math.min(1, edge / Math.max(width, height))
  return { width: Math.round(width * k), height: Math.round(height * k) }
}

/** Re-renders when the minute changes, as the clock on the frame does. */
function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const t = setTimeout(() => setMinute(Math.floor(Date.now() / 60_000)), 60_050 - (Date.now() % 60_000))
    return () => clearTimeout(t)
  }, [minute])
  return minute
}

export interface Preview {
  /** Whether the browser draws. Until it can, `url` is the server's own picture. */
  live: boolean
  url: string | undefined
  thumbnails: Partial<Record<ThemeId, string>>
  busy: boolean
  error: unknown
  /** Null until something was drawn. `reason`: why the clock is on top; empty when the subject covers it. */
  subject: { hasMatte: boolean; reason: string; poppedOut: boolean } | null
}

/**
 * The frame with the draft's settings, drawn by the same renderer as on the server, in this browser.
 * Every edit redraws it at once. `shuffle` counts the times another photo was asked for.
 */
export function usePreview(deviceId: string, look: Look | null, shuffle: number): Preview {
  const engine = useEngine()
  const minute = useMinute()
  const kept = useRef<{ look: Look | null; shuffle: number; assetId: string | null }>({ look, shuffle: -1, assetId: null })
  // While a size field holds something that cannot be drawn, the last good frame stays.
  if (look) kept.current.look = look
  const shown = kept.current.look
  const canvas = shown && fit(shown.rotation % 180 ? { width: shown.size.height, height: shown.size.width } : shown.size, STAGE_EDGE)

  const scene = useQuery({
    queryKey: ['scene', deviceId, shuffle, canvas?.width, canvas?.height],
    enabled: !!canvas,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      // Turning the frame needs the photo in another size, not another photo.
      const assetId = kept.current.shuffle === shuffle ? (kept.current.assetId ?? undefined) : undefined
      const got = await fetchScene({ deviceId, assetId, another: shuffle > 0, ...canvas }, signal)
      kept.current = { ...kept.current, shuffle, assetId: got.assetId }
      return got
    },
  })
  const live = engine === 'ready'
  const data = scene.data
  useEffect(() => {
    if (live && data) setScene(data.scene)
  }, [live, data])

  const key = JSON.stringify(shown)
  useEffect(() => {
    if (live && data && key !== 'null') requestDraw({ slot: 'stage', look: JSON.parse(key) as Look, edge: STAGE_EDGE })
  }, [live, data, key, minute])
  // Thumbnails show the frame's own options too, but not its theme, and may lag behind a drag.
  const small = JSON.stringify(shown && { ...shown, theme: undefined })
  useEffect(() => {
    if (!live || !data || small === 'null') return
    const t = setTimeout(() => {
      for (const theme of THEMES) requestDraw({ slot: thumbnailSlot(theme), look: { ...(JSON.parse(small) as Look), theme }, edge: THUMBNAIL_EDGE })
    }, 250)
    return () => clearTimeout(t)
  }, [live, data, small, minute])

  const server = useServerPreview(live ? null : shown, deviceId, data?.assetId ?? null)
  const thumbnails = useServerThumbnails(engine === 'failed', deviceId, data?.assetId ?? null)
  const stage = useSlot('stage')
  const drawn = stage && 'bitmap' in stage ? stage : null
  return {
    live: live && !!drawn,
    url: server.data?.url,
    thumbnails,
    busy: scene.isFetching || server.isFetching || (live && !stage),
    error: scene.error ?? (stage && 'error' in stage ? stage.error : null) ?? server.error,
    subject: drawn ? { hasMatte: drawn.hasMatte, reason: drawn.reason ?? '', poppedOut: drawn.poppedOut } : (server.data ?? null),
  }
}

async function serverDraw(body: object, signal: AbortSignal) {
  const { blob, headers } = await post('/api/Admin/Preview', body, signal)
  return { url: URL.createObjectURL(blob), hasMatte: headers.get('x-has-matte') === '1', reason: decodeURIComponent(headers.get('x-occlusion-reason') ?? ''), poppedOut: headers.get('x-pop-out') === '1' }
}

/** The server's picture, for the seconds the browser's renderer takes to load, and when it cannot run. */
function useServerPreview(look: Look | null, deviceId: string, assetId: string | null) {
  return useQuery({
    queryKey: ['preview', deviceId, assetId, look],
    enabled: !!look && !!assetId,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      // Dragging a slider passes through many values; only the one it rests on is worth a request.
      await new Promise((r) => setTimeout(r, 300))
      signal.throwIfAborted()
      const { size, ...rest } = look!
      return serverDraw({ deviceId, assetId, maxEdge: STAGE_EDGE, ...size, ...rest }, signal)
    },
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

function useServerThumbnails(enabled: boolean, deviceId: string, assetId: string | null): Partial<Record<ThemeId, string>> {
  return useQueries({
    queries: THEMES.map((theme) => ({
      queryKey: ['preview', 'thumbnail', deviceId, theme, assetId],
      enabled: enabled && !!assetId,
      retry: false,
      staleTime: Infinity,
      queryFn: ({ signal }: { signal: AbortSignal }) => inTurn(signal, () => serverDraw({ deviceId, theme, assetId, maxEdge: THUMBNAIL_EDGE }, signal)),
    })),
    combine: (results) => Object.fromEntries(THEMES.map((t, i) => [t, results[i]!.data?.url])),
  })
}
