import { Hono } from 'hono'
import { z } from 'zod'
import { CookieFrameSettings } from '@cookieframe/shared'
import { findPlaces, type FoundPlace } from '../../providers/open-meteo'
import type { Services } from '../../services'
import { zv } from './validate'

export function weatherRoutes(s: Services) {
  const view = async () => {
    const now = await s.weather.forRender()
    return { ...s.settings.cookieFrame.Weather, source: s.weather.source, now }
  }
  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', async (c) => c.json(await view()))
    .put('/', zv('json', CookieFrameSettings.shape.Weather.removeDefault()), async (c) => {
      try {
        await s.settings.updateCookieFrame({ ...s.settings.cookieFrame, Weather: c.req.valid('json') })
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400)
      }
      return c.json(await view(), 200)
    })
    .get('/Places', zv('query', z.object({ q: z.string() })), async (c) => {
      try {
        return c.json({ places: await findPlaces(c.req.valid('query').q, s.fetch) }, 200)
      } catch {
        return c.json({ places: [] as FoundPlace[], error: '連不上 Open-Meteo，請稍後再試。' }, 500)
      }
    })
}
