import sharp from 'sharp'
import { and, eq, gte, isNotNull, lte, ne } from 'drizzle-orm'
import type { CookieFrameSettings } from '@cookieframe/shared'
import { schema, type Db } from '../db'
import type { Account } from './accounts'
import type { Asset } from './types'

/** §10.2 thresholds, all 待調. */
export const THRESHOLDS = {
  /** Laplacian variance of the ~256px thumbnail below which a photo counts as blurry. */
  blurVariance: 40,
  burstWindowMs: 3_000,
  /** Max differing bits of the 64-bit dHash for two shots to count as the same burst. */
  burstHamming: 10,
  documentChars: 120,
  documentCoverage: 0.18,
  documentMinCharsForCoverage: 30,
}

const SCREENSHOT_NAME = /screenshot|screen[ _-]?shot|scr_|螢幕截圖|截圖|スクリーンショット|屏幕截图/i
const PHONE_SHORT_SIDES = new Set([640, 720, 750, 828, 1080, 1125, 1170, 1179, 1206, 1242, 1284, 1290, 1320, 1440, 1536, 1620, 1640, 1668, 2048])

/** No camera info, and a screenshot-like name, PNG source, or an exact phone/tablet screen size. */
export function looksLikeScreenshot(a: Asset): boolean {
  const exif = a.exifInfo
  if (exif?.make || exif?.model || exif?.lensModel || exif?.fNumber) return false
  if (SCREENSHOT_NAME.test(a.originalFileName ?? '')) return true
  if ((a.originalMimeType ?? '').toLowerCase() === 'image/png') return true
  const w = exif?.exifImageWidth ?? a.width
  const h = exif?.exifImageHeight ?? a.height
  if (!w || !h) return false
  const short = Math.min(w, h)
  const ratio = Math.max(w, h) / short
  return PHONE_SHORT_SIDES.has(short) && ratio >= 1.3 && ratio <= 2.4 && (ratio > 1.7 || short >= 1536)
}

export interface OcrBox {
  text: string
  box: [number, number, number, number]
}

/** Lots of OCR text, or text covering a large share of the frame. Boxes may be normalised or in pixels. */
export function looksLikeDocument(ocr: OcrBox[], width: number | null, height: number | null): boolean {
  if (ocr.length === 0) return false
  const chars = ocr.reduce((n, o) => n + o.text.replace(/\s/g, '').length, 0)
  if (chars >= THRESHOLDS.documentChars) return true
  const pixels = ocr.some((o) => o.box.some((v) => v > 1.5))
  const sx = pixels ? width || 1 : 1
  const sy = pixels ? height || 1 : 1
  const area = ocr.reduce((s, o) => s + Math.max(0, (o.box[2] - o.box[0]) / sx) * Math.max(0, (o.box[3] - o.box[1]) / sy), 0)
  return chars >= THRESHOLDS.documentMinCharsForCoverage && Math.min(area, 1) >= THRESHOLDS.documentCoverage
}

/** Variance of the 4-neighbour Laplacian over a greyscale image, ~256 px long edge. */
export async function laplacianVariance(image: Uint8Array): Promise<number> {
  const { data, info } = await sharp(image).rotate().greyscale().resize(256, 256, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = info
  let sum = 0
  let sumSq = 0
  let n = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const v = data[i - w]! + data[i + w]! + data[i - 1]! + data[i + 1]! - 4 * data[i]!
      sum += v
      sumSq += v * v
      n++
    }
  }
  if (n === 0) return 0
  const mean = sum / n
  return sumSq / n - mean * mean
}

/** 64-bit difference hash as 16 hex chars. */
export async function dHash(image: Uint8Array): Promise<string> {
  const data = await sharp(image).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
  let bits = 0n
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (data[y * 9 + x]! > data[y * 9 + x + 1]! ? 1n : 0n)
  return bits.toString(16).padStart(16, '0')
}

export function hamming(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`)
  let n = 0
  while (x) {
    n += Number(x & 1n)
    x >>= 1n
  }
  return n
}

export type FilterReason = 'hidden' | 'screenshot' | 'document' | 'blurry' | 'burst'
export type Verdict = { allowed: true } | { allowed: false; reason: FilterReason }

type PhotoRow = typeof schema.photos.$inferSelect

/** Pure decision over a stored analysis. Favorites and manual 'allow' bypass every filter (§10.2). */
export function verdictFor(row: PhotoRow | undefined, isFavorite: boolean, filters: CookieFrameSettings['Filters']): Verdict {
  if (row?.manual === 'hide') return { allowed: false, reason: 'hidden' }
  if (!row || isFavorite || row.manual === 'allow') return { allowed: true }
  if (filters.Screenshots && row.screenshot) return { allowed: false, reason: 'screenshot' }
  if (filters.Documents && row.document) return { allowed: false, reason: 'document' }
  if (filters.Blurry && row.blurScore !== null && row.blurScore < THRESHOLDS.blurVariance) return { allowed: false, reason: 'blurry' }
  if (filters.Bursts && row.burstOf) return { allowed: false, reason: 'burst' }
  return { allowed: true }
}

function takenAt(a: Asset): Date | null {
  const s = a.exifInfo?.dateTimeOriginal ?? a.localDateTime
  const d = s ? new Date(s) : null
  return d && !Number.isNaN(d.getTime()) ? d : null
}

/** Analyses each photo once and stores the raw measurements, so filters can be toggled later. */
export class PhotoAnalyzer {
  private inflight = new Map<string, Promise<PhotoRow>>()

  constructor(
    private readonly db: Db,
    private readonly filters: () => CookieFrameSettings['Filters'],
  ) {}

  row(assetId: string): PhotoRow | undefined {
    return this.db.select().from(schema.photos).where(eq(schema.photos.assetId, assetId)).get()
  }

  verdict(asset: Asset): Verdict {
    return verdictFor(this.row(asset.id), asset.isFavorite, this.filters())
  }

  isAnalyzed(assetId: string): boolean {
    return !!this.row(assetId)?.analyzedAt
  }

  /** Idempotent: a photo already analysed is returned from the table. */
  analyze(asset: Asset, account: Account): Promise<PhotoRow> {
    const existing = this.row(asset.id)
    if (existing?.analyzedAt) return Promise.resolve(existing)
    let p = this.inflight.get(asset.id)
    if (!p) {
      p = this.run(asset, account).finally(() => this.inflight.delete(asset.id))
      this.inflight.set(asset.id, p)
    }
    return p
  }

  private async run(asset: Asset, account: Account): Promise<PhotoRow> {
    const screenshot = looksLikeScreenshot(asset)
    let document = false
    let blurScore: number | null = null
    let hash: string | null = null
    const readText = async () => {
      const ocr = await account.client.getAssetOcr(asset.id)
      document = looksLikeDocument(ocr, asset.exifInfo?.exifImageWidth ?? asset.width, asset.exifInfo?.exifImageHeight ?? asset.height)
    }
    const look = async () => {
      const thumb = await account.client.thumbnail(asset.id, 'thumbnail')
      blurScore = await laplacianVariance(thumb.bytes)
      hash = await dHash(thumb.bytes)
    }
    // Either may fail, and the photo is then judged without it.
    await Promise.allSettled([readText(), look()])
    const taken = takenAt(asset)
    const row: PhotoRow = {
      assetId: asset.id,
      accountUrl: account.url,
      checksum: asset.checksum,
      isFavorite: asset.isFavorite,
      takenAt: taken,
      screenshot,
      document,
      blurScore,
      dhash: hash,
      burstOf: null,
      manual: this.row(asset.id)?.manual ?? null,
      depthDisabled: this.row(asset.id)?.depthDisabled ?? false,
      analyzedAt: new Date(),
    }
    if (taken && hash) row.burstOf = this.resolveBurst(row, taken, hash)
    this.db
      .insert(schema.photos)
      .values(row)
      .onConflictDoUpdate({ target: schema.photos.assetId, set: { ...row, manual: undefined, depthDisabled: undefined } })
      .run()
    return this.row(asset.id)!
  }

  /** Bursts: within 3 s and a near dHash; only the sharpest shot of the group stays visible. */
  private resolveBurst(row: PhotoRow, taken: Date, hash: string): string | null {
    const t = taken.getTime()
    const neighbours = this.db
      .select()
      .from(schema.photos)
      .where(
        and(
          eq(schema.photos.accountUrl, row.accountUrl),
          ne(schema.photos.assetId, row.assetId),
          isNotNull(schema.photos.dhash),
          gte(schema.photos.takenAt, new Date(t - THRESHOLDS.burstWindowMs)),
          lte(schema.photos.takenAt, new Date(t + THRESHOLDS.burstWindowMs)),
        ),
      )
      .all()
      .filter((n) => hamming(n.dhash!, hash) <= THRESHOLDS.burstHamming)
    if (neighbours.length === 0) return null
    const group = [...neighbours, row]
    const best = group.reduce((a, b) => ((b.blurScore ?? 0) > (a.blurScore ?? 0) ? b : a))
    for (const n of neighbours) {
      const burstOf = n.assetId === best.assetId ? null : best.assetId
      if (n.burstOf !== burstOf) this.db.update(schema.photos).set({ burstOf }).where(eq(schema.photos.assetId, n.assetId)).run()
    }
    return best.assetId === row.assetId ? null : best.assetId
  }
}
