import { existsSync } from 'node:fs'
import { join, normalize, resolve } from 'node:path'
import { Hono } from 'hono'
import type { ServerConfig } from '../config'

function serveFile(path: string, cache: string): Promise<Response | null> {
  const file = Bun.file(path)
  return file.exists().then((ok) => (ok ? new Response(file, { headers: { 'cache-control': cache } }) : null))
}

/** Frame page at `/` and the admin build at `/admin`; both public, since a browser page load carries no Bearer header. */
export function staticRoutes(config: ServerConfig): Hono {
  const app = new Hono()

  app.get('/', async (c) => (await serveFile(join(config.frameDir, 'index.html'), 'no-cache')) ?? c.text('Frame page not built', 404))
  app.get('/frame.js', async (c) => (await serveFile(join(config.frameDir, 'frame.js'), 'no-cache')) ?? c.notFound())

  app.get('/admin/*', async (c) => {
    if (!existsSync(config.adminDistDir)) return c.text('Admin UI not built', 404)
    const root = resolve(config.adminDistDir)
    const rel = decodeURIComponent(c.req.path.replace(/^\/admin\/?/, ''))
    const target = resolve(root, normalize(rel || 'index.html'))
    if (!target.startsWith(root)) return c.notFound()
    const asset = rel ? await serveFile(target, rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') : null
    // SPA fallback for client-side routes.
    return asset ?? (await serveFile(join(root, 'index.html'), 'no-cache')) ?? c.notFound()
  })
  app.get('/admin', (c) => c.redirect('/admin/'))

  return app
}
