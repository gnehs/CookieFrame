import { Hono, type Context } from 'hono'
import sharp from 'sharp'
import { thumbHashToRGBA } from 'thumbhash'
import type { Services } from '../services'
import { renderSize } from '../devices/service'
import { isVideo } from '../library/types'
import { sendAssetRequested } from '../notify/webhook'
import { scaleInside } from '../photos/pipeline'
import { formatCsDate } from '../time'
import { frameAuth } from './auth'
import { albumDto, assetDto, CLIENT_SETTINGS_FIELDS, faceDto, problem } from './dto'

const camel = (k: string) => k[0]!.toLowerCase() + k.slice(1)

/** ImmichFrame's ImageHelper: thumbhash → PNG bytes. */
export async function thumbhashPng(b64: string | null | undefined): Promise<Uint8Array> {
  if (!b64) return new Uint8Array()
  const { w, h, rgba } = thumbHashToRGBA(Buffer.from(b64, 'base64'))
  return new Uint8Array(await sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } }).png().toBuffer())
}

/** §5.1 ImmichFrame-compatible endpoints. Paths, parameters and response fields unchanged. */
export function compatRoutes(s: Services): Hono {
  const app = new Hono()
  const auth = frameAuth(s.settings)
  const notFound = (c: Context, detail: string) => c.json(problem(404, detail), 404, { 'content-type': 'application/problem+json' })

  /** Scaled to the reporting device, never cropped and without a clock. Unknown devices get the preview as is. */
  async function scaledImage(clientIdentifier: string, id: string): Promise<{ bytes: Uint8Array; type: string } | null> {
    const account = await s.accounts.forAsset(id)
    if (!account) return null
    const asset = await account.client.getAsset(id)
    const fetched = await account.client.fetchSource(asset, 'preview')
    const device = s.devices.find(clientIdentifier)
    const size = device && renderSize(device)
    if (!size) return { bytes: fetched.bytes, type: fetched.contentType }
    return { bytes: await scaleInside(fetched.bytes, size, device!.settings.calibration.jpegQuality), type: 'image/jpeg' }
  }

  app.get('/api/Asset', auth, async (c) => {
    const batch = await s.selector.batch()
    for (const { asset } of batch) if (!s.analyzer.isAnalyzed(asset.id)) s.jobs.enqueue('analyze', asset.id, { assetId: asset.id })
    return c.json(batch.map(({ asset, account }) => assetDto(asset, account.url)))
  })

  app.get('/api/Asset/RandomImageAndInfo', auth, async (c) => {
    const clientIdentifier = c.req.query('clientIdentifier') ?? ''
    const general = s.settings.current.General
    let picked = null
    for (let i = 0; i < 10 && !picked; i++) {
      const cand = (await s.selector.pickNext(`legacy:${clientIdentifier}`, { maxDraws: 5 }))
      if (cand && !isVideo(cand.asset)) picked = cand
    }
    if (!picked) return notFound(c, 'No image asset was found')
    const { asset } = picked
    s.history.add(`legacy:${clientIdentifier}`, asset.id)
    const img = await scaledImage(clientIdentifier, asset.id)
    sendAssetRequested(general.Webhook, asset.id, clientIdentifier)
    const fmt = (general.PhotoDateFormat ?? 'MM/dd/yyyy').replace(/''/g, "\\'")
    // Immich's localDateTime is wall-clock time encoded as UTC.
    const photoDate = formatCsDate(new Date(asset.localDateTime), fmt, general.Language, 'UTC')
    const exif = asset.exifInfo
    const location = (general.ImageLocationFormat ?? 'City,State,Country')
      .replace('City', exif?.city ?? '')
      .replace('State', exif?.state ?? '')
      .replace('Country', exif?.country ?? '')
      .split(',')
      .filter((x) => x.trim())
      .join(',')
    return c.json({
      randomImageBase64: Buffer.from(img?.bytes ?? new Uint8Array()).toString('base64'),
      thumbHashImageBase64: Buffer.from(await thumbhashPng(asset.thumbhash)).toString('base64'),
      photoDate,
      imageLocation: location,
    })
  })

  app.get('/api/Asset/:id/AssetInfo', auth, async (c) => {
    const id = c.req.param('id')
    const account = await s.accounts.forAsset(id)
    if (!account) return notFound(c, `Asset ${id} was not found`)
    return c.json(assetDto(await account.client.getAsset(id), account.url))
  })

  app.get('/api/Asset/:id/AssetFaces', auth, async (c) => {
    const id = c.req.param('id')
    const account = await s.accounts.forAsset(id)
    if (!account) return notFound(c, `Asset ${id} was not found`)
    return c.json((await account.client.getFaces(id)).map(faceDto))
  })

  app.get('/api/Asset/:id/AlbumInfo', auth, async (c) => {
    const id = c.req.param('id')
    const account = await s.accounts.forAsset(id)
    if (!account) return notFound(c, `Asset ${id} was not found`)
    // Contract gap: ImmichClient has no "albums containing this asset" call (GET /albums?assetId=).
    return c.json([] as ReturnType<typeof albumDto>[])
  })

  const assetHandler = (defaultType: 'image' | null) => async (c: Context) => {
    const id = c.req.param('id')!
    const clientIdentifier = c.req.query('clientIdentifier') ?? ''
    const range = c.req.header('range') ?? null
    const account = await s.accounts.forAsset(id)
    if (!account) return notFound(c, `Asset ${id} was not found`)
    const hint = (c.req.query('assetType') ?? defaultType ?? '').toLowerCase()
    const video = hint ? hint === 'video' : isVideo(await account.client.getAsset(id))
    if (!range) sendAssetRequested(s.settings.current.General.Webhook, id, clientIdentifier)
    if (video) {
      const upstream = await account.client.videoPlayback(id, range)
      if (upstream.status === 416) return c.body(null, 416)
      const headers = new Headers({ 'accept-ranges': 'bytes', 'content-type': upstream.headers.get('content-type') ?? 'video/mp4' })
      for (const h of ['content-range', 'content-length']) {
        const v = upstream.headers.get(h)
        if (v) headers.set(h, v)
      }
      if (upstream.status !== 206) headers.set('content-disposition', `attachment; filename="${id}.mp4"`)
      return new Response(upstream.body, { status: upstream.status === 206 ? 206 : upstream.ok ? 200 : upstream.status, headers })
    }
    const img = await scaledImage(clientIdentifier, id)
    if (!img) return notFound(c, `Asset ${id} was not found`)
    const ext = img.type === 'image/webp' ? 'webp' : 'jpeg'
    return c.body(img.bytes as Uint8Array<ArrayBuffer>, 200, {
      'content-type': img.type,
      'accept-ranges': 'bytes',
      'content-disposition': `attachment; filename="${id}.${ext}"`,
    })
  }
  app.get('/api/Asset/:id/Asset', auth, assetHandler(null))
  app.get('/api/Asset/:id/Image', auth, assetHandler('image'))

  /** §5.1: same fields; low-power devices get fixed values. No auth, so nothing sensitive in here. */
  app.get('/api/Config', (c) => {
    const g = s.settings.current.General as unknown as Record<string, unknown>
    const dto: Record<string, unknown> = Object.fromEntries(CLIENT_SETTINGS_FIELDS.map((k) => [camel(k), g[k]]))
    const device = s.devices.find(c.req.query('clientIdentifier') ?? '')
    if (device?.settings.lowPower) Object.assign(dto, { imageZoom: false, imagePan: false, showProgressBar: false, transitionDuration: 0, style: 'none' })
    return c.json(dto)
  })

  app.get('/api/Config/Version', (c) => c.text(s.config.version))

  app.get('/api/Weather', auth, async (c) => {
    const w = await s.weather.get()
    return w ? c.json(w) : c.body(null, 204)
  })

  app.get('/api/Calendar', auth, async (c) => c.json(await s.calendar.legacy()))

  return app
}
