import { count, desc, eq, isNotNull } from 'drizzle-orm'
import { Hono } from 'hono'
import { schema } from '../../db'
import type { Services } from '../../services'

export function jobsSnapshot(s: Services) {
  const status = s.jobs.status()
  const analyzed = s.db.select({ n: count() }).from(schema.photos).where(isNotNull(schema.photos.analyzedAt)).get()?.n ?? 0
  const mattes = s.db.select({ status: schema.mattes.status, n: count() }).from(schema.mattes).where(eq(schema.mattes.modelVersion, s.matting.modelVersion)).groupBy(schema.mattes.status).all()
  const failed = s.db
    .select({ kind: schema.jobs.kind, key: schema.jobs.key, error: schema.jobs.error, attempts: schema.jobs.attempts, updatedAt: schema.jobs.updatedAt })
    .from(schema.jobs)
    .where(eq(schema.jobs.status, 'failed'))
    .orderBy(desc(schema.jobs.updatedAt))
    .limit(10)
    .all()
  return {
    paused: status.paused || s.matting.queue.isPaused,
    queue: { pending: status.pending, waiting: status.size },
    counts: status.counts,
    analyzed,
    mattes: { ready: mattes.find((m) => m.status === 'ready')?.n ?? 0, failed: mattes.find((m) => m.status === 'failed')?.n ?? 0 },
    matting: s.matting.status(),
    failed: failed.map((f) => ({ ...f, updatedAt: f.updatedAt.toISOString() })),
  }
}

/** §5.4 /api/Admin/Jobs: matting and filter-analysis progress. */
export function jobRoutes(s: Services) {
  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', (c) => c.json(jobsSnapshot(s)))
    .post('/Pause', (c) => {
      s.jobs.pause()
      s.matting.queue.pause()
      return c.json(jobsSnapshot(s))
    })
    .post('/Resume', (c) => {
      s.jobs.start()
      s.matting.queue.start()
      return c.json(jobsSnapshot(s))
    })
}
