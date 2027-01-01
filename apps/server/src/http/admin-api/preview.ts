import { join } from 'node:path'
import { FONTS } from '@cookieframe/render/fonts'
import { FONT_DIR } from '@cookieframe/render/platform/font-dir'
import { toDeviceId, type PreparedPhoto } from '@cookieframe/shared'
import { Hono } from 'hono'
import type { Services } from '../../services'
import { buildRenderRequest, loadScene, PreviewBody, PreviewError, SceneBody } from './render-request'
import { jpegResponse, zv } from './validate'

/**
 * §5.4 /api/Admin/Preview. `POST /` is the server's own output. `Scene` and `Fonts` hand the admin
 * page what it needs to run the same renderer itself, so edits show without a round trip.
 */
export function previewRoutes(s: Services) {
  return new Hono()
    .use('*', s.adminAuth.middleware())
    .onError((e, c) => {
      if (e instanceof PreviewError) return c.json({ error: e.message }, e.status)
      throw e
    })
    .post('/', zv('json', PreviewBody), async (c) => {
      const { req, assetId } = await buildRenderRequest(s, c.req.valid('json'))
      const result = await s.render(req)
      return jpegResponse(result.jpeg, {
        'x-asset-id': assetId ?? '',
        'x-theme': req.theme,
        'x-render-size': `${req.size.width}x${req.size.height}`,
        'x-has-matte': req.photo?.matte ? '1' : '0',
        'x-pop-out': result.layout?.popOut ? '1' : '0',
        'x-occlusion-reason': encodeURIComponent(result.occlusionRejectReason ?? ''),
      })
    })
    /** Multipart: `scene` as JSON, and the encoded bytes of each photo and matte there is. */
    .post('/Scene', zv('json', SceneBody), async (c) => {
      const { deviceId, assetId, another, width, height } = c.req.valid('json')
      const device = s.devices.get(toDeviceId(deviceId))
      if (!device) throw new PreviewError('Unknown device', 404)
      const { photo, pairedPhoto, ...scene } = await loadScene(s, { device, assetId, another, canvas: { width, height }, pair: true })
      const form = new FormData()
      form.set('scene', JSON.stringify({ ...scene, photo: photo?.meta ?? null, pairedPhoto: pairedPhoto?.meta ?? null }))
      const attach = (name: string, p: PreparedPhoto | null) => {
        if (!p) return
        form.set(name, new Blob([p.source as Uint8Array<ArrayBuffer>]))
        if (p.matte) form.set(`${name}Matte`, new Blob([p.matte as Uint8Array<ArrayBuffer>]))
      }
      attach('photo', photo)
      attach('pairedPhoto', pairedPhoto)
      return new Response(form, { headers: { 'cache-control': 'no-store' } })
    })
    .get('/Fonts/:file', async (c) => {
      const font = FONTS.find((f) => f.file === c.req.param('file'))
      if (!font) return c.notFound()
      const file = Bun.file(join(FONT_DIR, font.file))
      const etag = `"${file.size}-${file.lastModified}"`
      const headers = { etag, 'cache-control': 'private, max-age=604800', 'content-type': 'font/ttf' }
      return c.req.header('if-none-match') === etag ? new Response(null, { status: 304, headers }) : new Response(file, { headers })
    })
}
