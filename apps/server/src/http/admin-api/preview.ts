import { Hono } from 'hono'
import type { Services } from '../../services'
import { buildRenderRequest, PreviewBody, PreviewError } from './render-request'
import { jpegResponse, zv } from './validate'

/** §5.4 /api/Admin/Preview: always the server's own output (§12), never a browser re-draw. */
export function previewRoutes(s: Services) {
  return new Hono().use('*', s.adminAuth.middleware()).post('/', zv('json', PreviewBody), async (c) => {
    try {
      const { req, assetId } = await buildRenderRequest(s, c.req.valid('json'))
      const result = await s.render(req)
      return jpegResponse(result.jpeg, {
        'x-asset-id': assetId ?? '',
        'x-theme': req.theme,
        'x-render-size': `${req.size.width}x${req.size.height}`,
        'x-has-matte': req.photo?.matte ? '1' : '0',
        'x-occlusion-reason': encodeURIComponent(result.occlusionRejectReason ?? ''),
      })
    } catch (e) {
      if (e instanceof PreviewError) return c.json({ error: e.message }, e.status)
      throw e
    }
  })
}
