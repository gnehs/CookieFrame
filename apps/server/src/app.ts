import { Hono } from 'hono'
import { ImmichHttpError } from '@cookieframe/immich'
import type { Services } from './services'
import { adminCompatRoutes } from './http/admin'
import { compatRoutes } from './http/compat'
import { problem } from './http/dto'
import { frameRoutes } from './http/frame'
import { staticRoutes } from './http/static'

export function createApp(s: Services): Hono {
  const app = new Hono()
  app.route('/', compatRoutes(s))
  app.route('/', frameRoutes(s))
  app.route('/', adminCompatRoutes(s))
  app.route('/', staticRoutes(s.config))
  app.onError((e, c) => {
    if (e instanceof ImmichHttpError && e.status === 404) return c.json(problem(404, e.message), 404)
    console.error(`${c.req.method} ${c.req.path}: ${e.stack ?? e}`)
    return c.text(e.message, e instanceof ImmichHttpError ? 502 : 500)
  })
  return app
}
