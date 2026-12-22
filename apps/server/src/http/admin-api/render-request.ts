import { DeviceSettings, PanelCalibration, ThemeId, ThemeOptions, toDeviceId, type PixelSize, type CalendarEvent, type PreparedPhoto, type RenderRequest, type WeatherInfo } from '@cookieframe/shared'
import { z } from 'zod'
import { renderSize, type Device } from '../../devices/service'
import type { Candidate } from '../../library/selector'
import { designSize, hasRoomForPair } from '@cookieframe/render/geometry'
import type { Services } from '../../services'

const DEFAULT_SIZE: PixelSize = { width: 1920, height: 1080 }

export const PreviewBody = z.object({
  deviceId: z.string().optional(),
  assetId: z.string().optional(),
  theme: ThemeId.optional(),
  options: ThemeOptions.optional(),
  calibration: PanelCalibration.optional(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  width: z.number().int().positive().max(8000).optional(),
  height: z.number().int().positive().max(8000).optional(),
  /** Shrinks the output so live previews stay fast; layout is proportional. */
  maxEdge: z.number().int().min(200).max(4000).optional(),
  at: z.string().datetime({ offset: true }).optional(),
  matte: z.boolean().optional(),
})
export type PreviewBody = z.infer<typeof PreviewBody>

export class PreviewError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 400,
  ) {
    super(message)
  }
}

export async function candidateFor(s: Services, assetId: string): Promise<Candidate> {
  const account = await s.accounts.forAsset(assetId)
  if (!account) throw new PreviewError(`No account owns asset ${assetId}`, 404)
  return { asset: await account.client.getAsset(assetId), account }
}

export const SceneBody = z.object({
  deviceId: z.string(),
  assetId: z.string().optional(),
  /** Pick another photo instead of the one the device shows. */
  another: z.boolean().default(false),
  /** Canvas the photo has to fill, after rotation. */
  width: z.number().int().positive().max(8000),
  height: z.number().int().positive().max(8000),
})

/** Everything in a frame that does not come from the device's settings. */
export interface Scene {
  assetId: string | null
  photo: PreparedPhoto | null
  /** The second portrait the device shows beside `photo`, if any. */
  pairedPhoto: PreparedPhoto | null
  timeZone: string
  weather: WeatherInfo | null
  events: CalendarEvent[]
}

/** The photo is the explicit one, else what the device shows now, else a fresh pick. */
export async function loadScene(
  s: Services,
  o: { device: Device | null; assetId?: string; another?: boolean; canvas: PixelSize; pair: boolean },
): Promise<Scene> {
  const shown = o.device ? s.scheduler.status(o.device.id) : null
  const pick = () => s.selector.pickNext('admin-preview', { maxDraws: 10 }).catch(() => null)
  const candidate = o.assetId
    ? await candidateFor(s, o.assetId)
    : shown?.assetId && !o.another
      ? await candidateFor(s, shown.assetId).catch(() => null)
      : await pick()
  const photo = candidate ? await s.pipeline.prepare(candidate, o.canvas) : null
  const pairedId = o.pair && candidate?.asset.id === shown?.assetId ? shown?.pairedAssetId : null
  const paired = pairedId ? await candidateFor(s, pairedId).catch(() => null) : null
  const [pairedPhoto, weather, events] = await Promise.all([
    paired ? s.pipeline.prepare(paired, o.canvas).catch(() => null) : null,
    s.weather.forRender().catch(() => null),
    s.calendar.forRender().catch(() => []),
  ])
  return { assetId: candidate?.asset.id ?? null, photo, pairedPhoto, timeZone: s.config.timeZone, weather, events }
}

/**
 * The RenderRequest the scheduler would build for this device, with the admin's overrides on top.
 */
export async function buildRenderRequest(s: Services, body: PreviewBody): Promise<{ req: RenderRequest; assetId: string | null }> {
  const device = body.deviceId ? s.devices.get(toDeviceId(body.deviceId)) : (s.devices.list()[0] ?? null)
  if (body.deviceId && !device) throw new PreviewError('Unknown device', 404)
  const settings = device?.settings ?? DeviceSettings.parse({})
  let size = (device && renderSize(device)) ?? DEFAULT_SIZE
  if (body.width && body.height) size = { width: body.width, height: body.height }
  const rotation = body.rotation ?? settings.rotation
  if (body.maxEdge) {
    const k = body.maxEdge / Math.max(size.width, size.height)
    if (k < 1) size = { width: Math.max(2, Math.round(size.width * k)), height: Math.max(2, Math.round(size.height * k)) }
  }

  const theme = body.theme ?? settings.theme
  const options = body.options ?? settings.themeOptions
  const canvas = designSize(size, rotation)
  const { assetId, photo, pairedPhoto, timeZone, weather, events } = await loadScene(s, { device, assetId: body.assetId, canvas, pair: hasRoomForPair(theme, canvas, options) })
  if (body.matte === false) for (const p of [photo, pairedPhoto]) if (p) p.matte = null

  const at = body.at ? new Date(body.at) : new Date()
  return {
    assetId,
    req: {
      size,
      rotation,
      theme,
      options,
      calibration: body.calibration ?? settings.calibration,
      now: at,
      timeZone,
      photo,
      pairedPhoto,
      layout: null,
      weather,
      events,
      notification: null,
      identify: null,
    },
  }
}
