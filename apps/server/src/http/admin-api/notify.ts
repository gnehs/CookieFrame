import { randomBytes } from 'node:crypto'
import { Hono } from 'hono'
import { z } from 'zod'
import { NotifyRequest } from '@cookieframe/shared'
import { fetchNotifyImage, NotifyImageError } from '../../notify/service'
import type { Services } from '../../services'
import { zv } from './validate'

export const ImageHosts = z.object({ hosts: z.array(z.string()) })
export const TestNotification = z.object({
  title: z.string().min(1).max(40),
  message: z.string().max(120).optional(),
  icon: z.string().max(40).optional(),
  imageUrl: z.string().url().optional(),
  durationSec: z.number().min(5).max(600).optional(),
  priority: z.enum(['normal', 'high']).optional(),
  devices: z.array(z.string()).optional(),
})

/** `https://Host:8123/path` and `host` both become `host:8123` / `host`. */
export function normalizeHost(raw: string): string {
  const t = raw.trim().toLowerCase()
  if (!t) return ''
  try {
    return new URL(t.includes('://') ? t : `http://${t}`).host
  } catch {
    return t
  }
}

export const TEST_TAG = 'admin-test'

/** The admin's view of §5.3: token, image host whitelist, and a test notification. */
export function notifyRoutes(s: Services) {
  const saveCookieFrame = async (patch: Record<string, unknown>) => s.settings.updateCookieFrame({ ...s.settings.cookieFrame, ...patch })
  const view = () => ({
    tokenSet: !!s.settings.cookieFrame.NotifyToken,
    token: s.settings.cookieFrame.NotifyToken,
    imageHosts: s.settings.cookieFrame.NotifyImageHosts,
    active: s.notifications.list().map((n) => ({ id: n.id, title: n.title, message: n.message ?? '', tag: n.tag ?? null, priority: n.priority, expiresAt: new Date(n.expiresAt).toISOString() })),
  })

  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', (c) => c.json(view()))
    .post('/Token', async (c) => {
      await saveCookieFrame({ NotifyToken: randomBytes(24).toString('base64url') })
      return c.json(view())
    })
    .delete('/Token', async (c) => {
      await saveCookieFrame({ NotifyToken: null })
      return c.json(view())
    })
    .put('/ImageHosts', zv('json', ImageHosts), async (c) => {
      const hosts = [...new Set(c.req.valid('json').hosts.map(normalizeHost).filter(Boolean))]
      await saveCookieFrame({ NotifyImageHosts: hosts })
      return c.json(view(), 200)
    })
    .post('/Test', zv('json', TestNotification), async (c) => {
      const parsed = NotifyRequest.safeParse({ ...c.req.valid('json'), tag: TEST_TAG })
      if (!parsed.success) return c.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, 400)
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
      return c.json({ id: n.id, expiresAt: new Date(n.expiresAt).toISOString(), imageError }, 200)
    })
    .delete('/Active/:tag', (c) => {
      s.notifications.removeTag(c.req.param('tag'))
      return c.json(view())
    })
}
