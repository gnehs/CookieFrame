import { Hono } from 'hono'
import type { Services } from '../../services'

export function cacheUsage(s: Services) {
  return { usedBytes: s.cache.usedBytes, fileCount: s.cache.fileCount, maxBytes: Math.round(s.settings.cookieFrame.Cache.MaxGB * 1024 ** 3) }
}

/** §5.4 /api/Admin/Cache */
export function cacheRoutes(s: Services) {
  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', (c) => c.json(cacheUsage(s)))
    .delete('/', (c) => {
      s.cache.clear()
      return c.json(cacheUsage(s))
    })
}
