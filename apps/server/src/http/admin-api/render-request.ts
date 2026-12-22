import { DeviceSettings, PanelCalibration, ThemeId, ThemeOptions, toDeviceId, type PixelSize, type RenderRequest } from '@cookieframe/shared'
import { z } from 'zod'
import { renderSize } from '../../devices/service'
import type { Candidate } from '../../library/selector'
import { designSize, hasRoomForPair } from '../../render/geometry'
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

/**
 * The RenderRequest the scheduler would build for this device, with the admin's overrides on top.
 * The photo is the explicit one, else what the device shows now, else a fresh pick.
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

  const shown = device ? s.scheduler.status(device.id) : null
  const shownId = shown?.assetId
  const candidate = body.assetId
    ? await candidateFor(s, body.assetId)
    : shownId
      ? await candidateFor(s, shownId).catch(() => null)
      : await s.selector.pickNext('admin-preview', { maxDraws: 10 }).catch(() => null)

  const theme = body.theme ?? settings.theme
  const options = body.options ?? settings.themeOptions
  const canvas = designSize(size, rotation)
  const photo = candidate ? await s.pipeline.prepare(candidate, canvas) : null
  const pairedId = candidate?.asset.id === shownId && hasRoomForPair(theme, canvas, options) ? shown?.pairedAssetId : null
  const paired = pairedId ? await candidateFor(s, pairedId).catch(() => null) : null
  const pairedPhoto = paired ? await s.pipeline.prepare(paired, canvas).catch(() => null) : null
  if (body.matte === false) for (const p of [photo, pairedPhoto]) if (p) p.matte = null

  const at = body.at ? new Date(body.at) : new Date()
  const [weather, events] = await Promise.all([s.weather.forRender().catch(() => null), s.calendar.forRender().catch(() => [])])
  return {
    assetId: candidate?.asset.id ?? null,
    req: {
      size,
      rotation,
      theme,
      options,
      calibration: body.calibration ?? settings.calibration,
      now: at,
      timeZone: s.config.timeZone,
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
