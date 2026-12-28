import sharp from 'sharp'
import PQueue from 'p-queue'
import { eq } from 'drizzle-orm'
import { schema, type Db } from '../db'
import type { DiskCache } from '../cache/disk'
import { MODEL_EDGE, type MatteEngine, type MatteEngineStatus } from './matte-engine'

const MAX_EDGE = 2048
const MAX_RETRIES = 3

export function matteKey(checksum: string, edited: boolean, modelVersion: string): string {
  return `${checksum}|${edited ? 1 : 0}|${modelVersion}`
}

export interface MattingStatus extends MatteEngineStatus {
  enabled: boolean
  /** False while backing off after a failure. */
  available: boolean
  modelVersion: string
  lastError: string | null
  queued: number
}

export interface MattingOptions {
  enabled: () => boolean
  /** How long a render waits for its matte. The matte is still finished and cached for the next showing. */
  waitMs: number
  backoffMs?: number
}

/** Settles with the promise, or with null after `ms`. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)))
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Mattes (§8.1), keyed by checksum + edited + model version and shared by all devices. A failing
 * engine makes matting unavailable for a minute; callers then render without a matte (clock on top)
 * and the photo is tried again in the background.
 */
export class MattingService {
  private unavailableUntil = 0
  private lastError: string | null = null
  private disposed = false
  readonly queue = new PQueue({ concurrency: 1 })
  /** Queued or running, so that devices asking for the same photo share one run. */
  private jobs = new Map<string, Promise<Uint8Array | null>>()
  private retries = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(
    private readonly db: Db,
    private readonly cache: DiskCache,
    private readonly engine: MatteEngine,
    private readonly o: MattingOptions,
  ) {}

  get modelVersion(): string {
    return this.engine.modelVersion
  }

  status(): MattingStatus {
    return {
      ...this.engine.status(),
      enabled: this.o.enabled(),
      available: Date.now() >= this.unavailableUntil,
      modelVersion: this.modelVersion,
      lastError: this.lastError,
      queued: this.jobs.size + this.retries.size,
    }
  }

  /**
   * Matte for an already-oriented source image, resized to the source's pixel size.
   * Returns null when matting is off, unavailable or failed for this photo.
   */
  async matteFor(checksum: string, edited: boolean, source: Uint8Array): Promise<Uint8Array | null> {
    if (!this.o.enabled()) return null
    const meta = await sharp(source).metadata()
    const fit = (png: Uint8Array) => sharp(png).resize(meta.width, meta.height, { fit: 'fill' }).toColourspace('b-w').png({ compressionLevel: 2 }).toBuffer().then((b) => new Uint8Array(b))
    const key = matteKey(checksum, edited, this.modelVersion)
    const row = this.db.select().from(schema.mattes).where(eq(schema.mattes.key, key)).get()
    if (row?.status === 'failed') return null
    if (row?.status === 'ready' && row.path) {
      const png = await this.cache.get(row.path)
      if (png) return fit(png)
    }
    if (Date.now() < this.unavailableUntil) return null
    const png = await within(this.enqueue(checksum, edited, source), this.o.waitMs)
    return png ? fit(png) : null
  }

  /** Frees the model now instead of after the idle time, for when matting is switched off. */
  unload(): void {
    this.clearPending()
    this.engine.stop()
  }

  dispose(): void {
    this.disposed = true
    this.unload()
  }

  private clearPending(): void {
    for (const t of this.retries.values()) clearTimeout(t)
    this.retries.clear()
  }

  private enqueue(checksum: string, edited: boolean, source: Uint8Array, attempt = 0): Promise<Uint8Array | null> {
    const key = matteKey(checksum, edited, this.modelVersion)
    const running = this.jobs.get(key)
    if (running) return running
    clearTimeout(this.retries.get(key))
    this.retries.delete(key)
    const job = this.queue.add(() => this.process(checksum, edited, source, attempt)).finally(() => this.jobs.delete(key))
    this.jobs.set(key, job)
    return job
  }

  private retryLater(checksum: string, edited: boolean, source: Uint8Array, delayMs: number, attempt: number): void {
    if (attempt > MAX_RETRIES) return
    const timer = setTimeout(() => {
      this.unavailableUntil = 0
      this.enqueue(checksum, edited, source, attempt).catch(() => {})
    }, delayMs)
    timer.unref?.()
    this.retries.set(matteKey(checksum, edited, this.modelVersion), timer)
  }

  private get stopped(): boolean {
    return this.disposed || !this.o.enabled()
  }

  private async process(checksum: string, edited: boolean, source: Uint8Array, attempt: number): Promise<Uint8Array | null> {
    if (this.stopped || Date.now() < this.unavailableUntil) return null
    let rgb: Buffer
    let size: { width: number; height: number }
    try {
      const image = sharp(source)
      size = await image.metadata()
      rgb = await image.removeAlpha().toColourspace('srgb').resize(MODEL_EDGE, MODEL_EDGE, { fit: 'fill' }).raw().toBuffer()
    } catch (e) {
      this.record(checksum, edited, null, `cannot decode the image: ${(e as Error).message}`)
      return null
    }

    let grey: Uint8Array
    try {
      grey = await this.engine.run(rgb)
    } catch (e) {
      if (this.stopped) return null
      const delay = this.o.backoffMs ?? 60_000
      this.lastError = (e as Error).message
      this.unavailableUntil = Date.now() + delay
      this.retryLater(checksum, edited, source, delay, attempt + 1)
      return null
    }
    if (this.disposed) return null

    const scale = Math.min(1, MAX_EDGE / Math.max(size.width, size.height))
    const png = new Uint8Array(
      await sharp(grey, { raw: { width: MODEL_EDGE, height: MODEL_EDGE, channels: 1 } })
        .resize(Math.max(1, Math.round(size.width * scale)), Math.max(1, Math.round(size.height * scale)), { fit: 'fill' })
        .toColourspace('b-w')
        .png()
        .toBuffer(),
    )
    this.lastError = null
    this.unavailableUntil = 0
    const path = `mattes/${Bun.hash(matteKey(checksum, edited, this.modelVersion)).toString(16)}.png`
    await this.cache.put(path, png)
    if (!this.disposed) this.record(checksum, edited, path, null)
    return png
  }

  private record(checksum: string, edited: boolean, path: string | null, error: string | null): void {
    const row = {
      key: matteKey(checksum, edited, this.modelVersion),
      checksum,
      edited,
      modelVersion: this.modelVersion,
      path,
      status: (error ? 'failed' : 'ready') as 'failed' | 'ready',
      error,
      updatedAt: new Date(),
    }
    this.db.insert(schema.mattes).values(row).onConflictDoUpdate({ target: schema.mattes.key, set: row }).run()
  }
}
