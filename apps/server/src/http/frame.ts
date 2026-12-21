import { Hono } from 'hono'
import { CheckIn, FrameInput, NotifyRequest, toDeviceId } from '@cookieframe/shared'
import type { Services } from '../services'
import { fetchNotifyImage, NotifyImageError } from '../notify/service'
import { frameAuth, notifyAuth } from './auth'

async function jsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return undefined
  }
}

const jpeg = (bytes: Uint8Array, headers: Record<string, string> = {}) =>
  new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', ...headers } })

/** §5.2 device and frame endpoints, §5.3 notifications. */
export function frameRoutes(s: Services): Hono {
  const app = new Hono()
  const auth = frameAuth(s.settings)

  app.post('/api/Device/CheckIn', auth, async (c) => {
    const parsed = CheckIn.safeParse(await jsonBody(c.req.raw))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const device = s.devices.checkIn(parsed.data)
    s.scheduler.touch(device.id)
    return c.json({ id: device.id, name: device.settings.name })
  })

  app.get('/api/Frame/Next', auth, async (c) => {
    const clientIdentifier = c.req.query('clientIdentifier') ?? ''
    if (!toDeviceId(clientIdentifier)) return c.text('clientIdentifier is required', 400)
    const device = s.devices.ensure(clientIdentifier)
    s.devices.touch(device.id)
    const frame = await s.scheduler.waitNext(device.id, c.req.query('after') ?? '', c.req.raw.signal)
    if (!frame) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
    return jpeg(frame.jpeg, { 'x-frame-id': frame.id })
  })

  app.get('/api/Frame/Fallback', auth, async (c) => {
    const device = s.devices.find(c.req.query('clientIdentifier') ?? '')
    if (!device) return c.text('Unknown device', 404)
    return jpeg(await s.scheduler.fallback(device))
  })

  app.post('/api/Frame/Input', auth, async (c) => {
    const parsed = FrameInput.safeParse(await jsonBody(c.req.raw))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const device = s.devices.ensure(parsed.data.clientIdentifier)
    s.scheduler.input(device.id, parsed.data.kind)
    return c.body(null, 204)
  })

  const notify = notifyAuth(s.settings)

  app.post('/api/Notify', notify, async (c) => {
    const parsed = NotifyRequest.safeParse(await jsonBody(c.req.raw))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    let image: Uint8Array | null = null
    let imageError: string | null = null
    if (parsed.data.imageUrl) {
      try {
        image = await fetchNotifyImage(parsed.data.imageUrl, s.settings.cookieFrame.NotifyImageHosts, s.fetch)
      } catch (e) {
        if (e instanceof NotifyImageError && e.rejected) return c.json({ error: e.message }, 400)
        imageError = (e as Error).message
      }
    }
    const n = s.notifications.add(parsed.data, image)
    return c.json({ id: n.id, expiresAt: new Date(n.expiresAt).toISOString(), imageError })
  })

  app.delete('/api/Notify/:tag', notify, (c) => {
    const removed = s.notifications.removeTag(c.req.param('tag'))
    return removed ? c.body(null, 204) : c.text('No notification with that tag', 404)
  })

  return app
}
