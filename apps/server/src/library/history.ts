import { and, desc, eq, lt } from 'drizzle-orm'
import { schema, type Db } from '../db'

export const NO_REPEAT = 200
const KEEP_ROWS = 1_000

/** §10.2: the last 200 photos are not repeated; with a small library the window shrinks to half of it. */
export function noRepeatWindow(libraryCount: number): number {
  return Math.max(0, Math.min(NO_REPEAT, Math.floor(libraryCount / 2)))
}

export class History {
  constructor(private readonly db: Db) {}

  recent(deviceId: string, n: number): string[] {
    if (n <= 0) return []
    return this.db
      .select({ assetId: schema.history.assetId })
      .from(schema.history)
      .where(eq(schema.history.deviceId, deviceId))
      .orderBy(desc(schema.history.id))
      .limit(n)
      .all()
      .map((r) => r.assetId)
  }

  add(deviceId: string, assetId: string, at = new Date()): void {
    const { id } = this.db.insert(schema.history).values({ deviceId, assetId, shownAt: at }).returning({ id: schema.history.id }).get()
    if (id % 100 !== 0) return
    const cutoff = this.db
      .select({ id: schema.history.id })
      .from(schema.history)
      .where(eq(schema.history.deviceId, deviceId))
      .orderBy(desc(schema.history.id))
      .limit(1)
      .offset(KEEP_ROWS)
      .get()
    if (cutoff) this.db.delete(schema.history).where(and(eq(schema.history.deviceId, deviceId), lt(schema.history.id, cutoff.id + 1))).run()
  }
}
