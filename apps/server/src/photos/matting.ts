import sharp from 'sharp'
import PQueue from 'p-queue'
import { and, desc, eq } from 'drizzle-orm'
import { schema, type Db } from '../db'
import type { DiskCache } from '../cache/disk'

const MAX_EDGE = 2048
const UNAVAILABLE_BACKOFF_MS = 60_000
const DEFAULT_RETRY_AFTER_S = 30
const MAX_OOM_RETRIES = 3

/** Retry-After as delta-seconds or an HTTP date; falls back to 30 s. */
export function retryAfterMs(header: string | null, now = Date.now()): number {
  if (header) {
    const s = Number(header)
    if (Number.isFinite(s) && s >= 0) return s * 1000
    const at = Date.parse(header)
    if (!Number.isNaN(at)) return Math.max(0, at - now)
  }
  return DEFAULT_RETRY_AFTER_S * 1000
}

export function matteKey(checksum: string, edited: boolean, modelVersion: string): string {
  return `${checksum}|${edited ? 1 : 0}|${modelVersion}`
}

export interface MattingStatus {
  available: boolean
  modelVersion: string | null
  lastError: string | null
  queued: number
}

/**
 * Client for apps/matting (§8.1). Mattes are keyed by checksum + edited + model version and shared
 * by all devices. Timeouts and errors make matting unavailable for a minute; callers then render
 * without a matte (clock on top).
 */
export class MattingService {
  private modelVersion: string | null = null
  private unavailableUntil = 0
  private lastError: string | null = null
  readonly queue = new PQueue({ concurrency: 1 })
  /** Photos the service answered 503 (out of GPU memory) for, waiting to be sent again. */
  private requeued = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(
    private readonly db: Db,
    private readonly cache: DiskCache,
    private readonly url: () => string,
    private readonly timeoutMs: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  status(): MattingStatus {
    return {
      available: Date.now() >= this.unavailableUntil,
      modelVersion: this.modelVersion,
      lastError: this.lastError,
      queued: this.queue.size + this.queue.pending + this.requeued.size,
    }
  }

  private fail(message: string): null {
    this.lastError = message
    this.unavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS
    return null
  }

  private stored(checksum: string, edited: boolean): typeof schema.mattes.$inferSelect | undefined {
    const byKey = this.modelVersion
      ? this.db.select().from(schema.mattes).where(eq(schema.mattes.key, matteKey(checksum, edited, this.modelVersion))).get()
      : undefined
    if (byKey) return byKey
    // Model version unknown (service down): any ready matte of this photo beats none.
    if (this.modelVersion) return undefined
    return this.db
      .select()
      .from(schema.mattes)
      .where(and(eq(schema.mattes.checksum, checksum), eq(schema.mattes.edited, edited), eq(schema.mattes.status, 'ready')))
      .orderBy(desc(schema.mattes.updatedAt))
      .get()
  }

  private async refreshModelVersion(): Promise<void> {
    if (this.modelVersion) return
    try {
      const r = await this.fetchImpl(`${this.url().replace(/\/+$/, '')}/healthz`, { signal: AbortSignal.timeout(3_000) })
      if (r.ok) this.modelVersion = ((await r.json()) as { modelVersion?: string }).modelVersion ?? null
    } catch {}
  }

  /**
   * Matte for an already-oriented source image, resized to the source's pixel size.
   * Returns null when matting is unavailable or failed for this photo.
   */
  async matteFor(checksum: string, edited: boolean, source: Uint8Array): Promise<Uint8Array | null> {
    await this.refreshModelVersion()
    const meta = await sharp(source).metadata()
    const fit = (png: Uint8Array) => sharp(png).resize(meta.width, meta.height, { fit: 'fill' }).toColourspace('b-w').png().toBuffer().then((b) => new Uint8Array(b))
    const row = this.stored(checksum, edited)
    if (row?.status === 'failed') return null
    if (row?.status === 'ready' && row.path) {
      const png = await this.cache.get(row.path)
      if (png) return fit(png)
    }
    if (Date.now() < this.unavailableUntil) return null
    const png = await this.queue.add(() => this.request(checksum, edited, source))
    return png ? fit(png) : null
  }

  /**
   * §8.1: the service already retried once after clearing its cache, so a 503 means "put it back in
   * the queue". The caller renders without a matte now; the retry fills the cache for the next showing.
   */
  private requeue(checksum: string, edited: boolean, source: Uint8Array, delayMs: number, attempt: number): void {
    const key = `${checksum}|${edited ? 1 : 0}`
    if (this.requeued.has(key) || attempt > MAX_OOM_RETRIES) return
    const timer = setTimeout(() => {
      this.requeued.delete(key)
      void this.queue.add(() => this.request(checksum, edited, source, attempt))
    }, delayMs)
    timer.unref?.()
    this.requeued.set(key, timer)
  }

  dispose(): void {
    for (const t of this.requeued.values()) clearTimeout(t)
    this.requeued.clear()
    this.queue.clear()
  }

  private async request(checksum: string, edited: boolean, source: Uint8Array, attempt = 0): Promise<Uint8Array | null> {
    const input = await sharp(source).resize(MAX_EDGE, MAX_EDGE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer()
    let res: Response
    try {
      res = await this.fetchImpl(`${this.url().replace(/\/+$/, '')}/v1/matte`, {
        method: 'POST',
        headers: { 'content-type': 'image/jpeg' },
        body: input,
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch (e) {
      return this.fail(`matting request failed: ${(e as Error).message}`)
    }
    if (res.status === 415 || res.status === 422 || res.status === 413) {
      const error = `matting rejected the image (${res.status})`
      if (this.modelVersion) this.record(checksum, edited, this.modelVersion, null, error)
      return null
    }
    if (res.status === 503) {
      await res.body?.cancel().catch(() => {})
      const delay = retryAfterMs(res.headers.get('retry-after'))
      this.lastError = 'matting is out of GPU memory (503)'
      this.unavailableUntil = Date.now() + delay
      this.requeue(checksum, edited, source, delay, attempt + 1)
      return null
    }
    if (!res.ok) return this.fail(`matting answered ${res.status}`)
    const png = new Uint8Array(await res.arrayBuffer())
    const version = res.headers.get('x-model-version') ?? this.modelVersion ?? 'unknown'
    this.modelVersion = version
    this.lastError = null
    const path = `mattes/${Bun.hash(matteKey(checksum, edited, version)).toString(16)}.png`
    await this.cache.put(path, png)
    this.record(checksum, edited, version, path, null)
    return png
  }

  private record(checksum: string, edited: boolean, modelVersion: string, path: string | null, error: string | null): void {
    const row = {
      key: matteKey(checksum, edited, modelVersion),
      checksum,
      edited,
      modelVersion,
      path,
      status: (error ? 'failed' : 'ready') as 'failed' | 'ready',
      error,
      updatedAt: new Date(),
    }
    this.db.insert(schema.mattes).values(row).onConflictDoUpdate({ target: schema.mattes.key, set: row }).run()
  }
}
