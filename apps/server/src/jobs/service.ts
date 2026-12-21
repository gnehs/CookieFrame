import PQueue from 'p-queue'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { schema, type Db } from '../db'

type Kind = (typeof schema.jobs.$inferSelect)['kind']
export type JobHandler = (payload: unknown) => Promise<void>

const MAX_ATTEMPTS = 3

/**
 * Background work on p-queue with state in the `jobs` table. Enqueueing is idempotent per
 * (kind, key); rows left queued or running by a crash are picked up again on boot.
 */
export class JobService {
  readonly queue = new PQueue({ concurrency: 2 })
  private handlers = new Map<Kind, JobHandler>()
  private stopped = false

  constructor(private readonly db: Db) {}

  register(kind: Kind, handler: JobHandler): void {
    this.handlers.set(kind, handler)
  }

  enqueue(kind: Kind, key: string, payload: unknown, priority = 0): void {
    const now = new Date()
    const existing = this.db.select().from(schema.jobs).where(and(eq(schema.jobs.kind, kind), eq(schema.jobs.key, key))).get()
    if (existing && existing.status !== 'failed') return
    if (existing && existing.attempts >= MAX_ATTEMPTS) return
    this.db
      .insert(schema.jobs)
      .values({ kind, key, payloadJson: JSON.stringify(payload), status: 'queued', createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: [schema.jobs.kind, schema.jobs.key], set: { status: 'queued', payloadJson: JSON.stringify(payload), updatedAt: now } })
      .run()
    this.schedule(kind, key, payload, priority)
  }

  private schedule(kind: Kind, key: string, payload: unknown, priority: number): void {
    void this.queue.add(async () => {
      const handler = this.handlers.get(kind)
      if (!handler || this.stopped) return
      const where = and(eq(schema.jobs.kind, kind), eq(schema.jobs.key, key))
      this.db.update(schema.jobs).set({ status: 'running', attempts: sql`${schema.jobs.attempts} + 1`, updatedAt: new Date() }).where(where).run()
      try {
        await handler(payload)
        if (this.stopped) return
        this.db.update(schema.jobs).set({ status: 'done', error: null, updatedAt: new Date() }).where(where).run()
      } catch (e) {
        if (this.stopped) return
        this.db.update(schema.jobs).set({ status: 'failed', error: (e as Error).message, updatedAt: new Date() }).where(where).run()
      }
    }, { priority })
  }

  /** Re-queue work interrupted by a restart. */
  resume(): void {
    for (const j of this.db.select().from(schema.jobs).where(inArray(schema.jobs.status, ['queued', 'running'])).all()) {
      this.schedule(j.kind, j.key, JSON.parse(j.payloadJson), 0)
    }
  }

  /** Before the database closes: queued work is dropped, running work stops touching the table. */
  stop(): void {
    this.stopped = true
    this.queue.clear()
  }

  pause(): void {
    this.queue.pause()
  }
  start(): void {
    this.queue.start()
  }

  status() {
    const counts = this.db
      .select({ kind: schema.jobs.kind, status: schema.jobs.status, n: sql<number>`count(*)` })
      .from(schema.jobs)
      .groupBy(schema.jobs.kind, schema.jobs.status)
      .all()
    return { paused: this.queue.isPaused, pending: this.queue.pending, size: this.queue.size, counts }
  }

  /** Drops finished rows older than a day. */
  prune(): void {
    this.db.delete(schema.jobs).where(and(eq(schema.jobs.status, 'done'), lt(schema.jobs.updatedAt, new Date(Date.now() - 86400_000)))).run()
  }
}
