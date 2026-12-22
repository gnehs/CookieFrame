import { Hono } from 'hono'
import type { Services } from '../../services'
import { cacheRoutes } from './cache'
import { deviceRoutes } from './devices'
import { jobRoutes } from './jobs'
import { libraryRoutes } from './library'
import { notifyRoutes } from './notify'
import { overviewRoutes } from './overview'
import { photoRoutes } from './photos'
import { previewRoutes } from './preview'
import { systemRoutes } from './system'
import { weatherRoutes } from './weather'

/**
 * §5.4 admin API, all Bearer-protected by the shared AdminAuth. The chained type is what the
 * admin SPA's Hono RPC client (`hc<AdminApi>`) is generated from.
 */
export function adminApiRoutes(s: Services) {
  return new Hono()
    .route('/api/Admin/Overview', overviewRoutes(s))
    .route('/api/Admin/Devices', deviceRoutes(s))
    .route('/api/Admin/Library', libraryRoutes(s))
    .route('/api/Admin/Preview', previewRoutes(s))
    .route('/api/Admin/Photos', photoRoutes(s))
    .route('/api/Admin/Jobs', jobRoutes(s))
    .route('/api/Admin/Cache', cacheRoutes(s))
    .route('/api/Admin/Notify', notifyRoutes(s))
    .route('/api/Admin/System', systemRoutes(s))
    .route('/api/Admin/Weather', weatherRoutes(s))
}

export type AdminApi = ReturnType<typeof adminApiRoutes>
