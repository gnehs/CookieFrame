import sharp from 'sharp'
import type { PhotoExif, PhotoFace, PixelSize, PreparedPhoto } from '@cookieframe/shared'
import type { DiskCache } from '../cache/disk'
import type { Account } from '../library/accounts'
import type { PhotoAnalyzer } from '../library/filters'
import type { Candidate } from '../library/selector'
import { isVideo, type Asset, type Face } from '../library/types'
import { CROP_ZOOMS } from '@cookieframe/render/constants'
import type { MattingService } from './matting'
import { sharpestFrame } from './video'

/**
 * Decodes anything sharp reads, applies EXIF orientation, converts to sRGB (HDR gain maps keep their
 * SDR base). With `cover`, shrinks to the smallest size that still covers it; never crops or enlarges.
 */
export async function normalise(bytes: Uint8Array, cover?: PixelSize): Promise<Uint8Array> {
  let img = sharp(bytes).rotate()
  if (cover) img = img.resize(cover.width, cover.height, { fit: 'outside', withoutEnlargement: true })
  return new Uint8Array(await img.toColourspace('srgb').jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer())
}

/** Pixels a source needs so that the tightest crop still fills `canvas` without upscaling. */
function sourceSizeFor(canvas: PixelSize): PixelSize {
  const zoom = Math.min(...CROP_ZOOMS)
  return { width: Math.ceil(canvas.width / zoom), height: Math.ceil(canvas.height / zoom) }
}

/** Legacy endpoints and fallback frames: scale to fit inside `size`, never crop, never enlarge. */
export async function scaleInside(bytes: Uint8Array, size: PixelSize, quality = 85): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp(bytes).rotate().toColourspace('srgb').resize(size.width, size.height, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality }).toBuffer(),
  )
}

/** Fallback frame (§6.3): photo filling the screen, no clock or overlays. */
export async function coverFrame(bytes: Uint8Array | null, size: PixelSize, quality = 85): Promise<Uint8Array> {
  const img = bytes
    ? sharp(bytes).rotate().toColourspace('srgb').resize(size.width, size.height, { fit: 'cover', position: 'attention' })
    : sharp({ create: { width: size.width, height: size.height, channels: 3, background: '#000' } })
  return new Uint8Array(await img.jpeg({ quality }).toBuffer())
}

export function facesToMeta(faces: Face[]): PhotoFace[] {
  return faces
    .filter((f) => f.imageWidth > 0 && f.imageHeight > 0)
    .map((f) => ({
      box: {
        x: f.boundingBoxX1 / f.imageWidth,
        y: f.boundingBoxY1 / f.imageHeight,
        w: (f.boundingBoxX2 - f.boundingBoxX1) / f.imageWidth,
        h: (f.boundingBoxY2 - f.boundingBoxY1) / f.imageHeight,
      },
      personName: f.person?.name ?? '',
    }))
}

export function exifToMeta(a: Asset): PhotoExif {
  const e = a.exifInfo
  const camera = [e?.make, e?.model].filter(Boolean).join(' ')
  return {
    camera: camera.replace(/^(\S+) \1\b/i, '$1'),
    lens: e?.lensModel ?? '',
    fNumber: e?.fNumber ?? null,
    exposureTime: e?.exposureTime ?? '',
    iso: e?.iso ?? null,
    focalLength: e?.focalLength ?? null,
  }
}

function takenAt(a: Asset): Date | null {
  const s = a.exifInfo?.dateTimeOriginal ?? a.localDateTime
  const d = s ? new Date(s) : null
  return d && !Number.isNaN(d.getTime()) ? d : null
}

/** Steps 2–3 of §2.1: download the source once (cached on disk), matte it, collect metadata. */
export class PhotoPipeline {
  constructor(
    private readonly cache: DiskCache,
    private readonly matting: MattingService,
    private readonly analyzer: PhotoAnalyzer,
  ) {}

  private async cached(key: string, load: () => Promise<Uint8Array>): Promise<Uint8Array> {
    const hit = await this.cache.get(key)
    if (hit) return hit
    const bytes = await load()
    await this.cache.put(key, bytes)
    return bytes
  }

  /**
   * §4.4: preview first; fullsize only when the preview cannot cover the canvas without upscaling,
   * and then kept at the size this canvas needs. `canvas` is the frame's size after rotation.
   */
  async source(asset: Asset, account: Account, canvas: PixelSize | null): Promise<Uint8Array> {
    const tag = `${asset.id}-${asset.checksum.replace(/[^A-Za-z0-9]/g, '').slice(0, 16)}`
    if (isVideo(asset)) {
      return this.cached(`sources/${tag}-video.jpg`, async () => normalise(await sharpestFrame(await account.client.videoPlayback(asset.id, null))))
    }
    const preview = await this.cached(`sources/${tag}-preview.jpg`, async () => normalise((await account.client.fetchSource(asset, 'preview')).bytes))
    if (!canvas) return preview
    const meta = await sharp(preview).metadata()
    const scale = Math.max(canvas.width / (meta.width || 1), canvas.height / (meta.height || 1))
    if (scale <= 1) return preview
    const target = sourceSizeFor(canvas)
    try {
      return await this.cached(`sources/${tag}-${target.width}x${target.height}.jpg`, async () =>
        normalise((await account.client.fetchSource(asset, 'fullsize')).bytes, target),
      )
    } catch {
      return preview
    }
  }

  async prepare({ asset, account }: Candidate, canvas: PixelSize | null): Promise<PreparedPhoto> {
    const source = await this.source(asset, account, canvas)
    const meta = await sharp(source).metadata()
    const [faces, matte] = await Promise.all([
      account.client.getFaces(asset.id).catch(() => [] as Face[]),
      this.analyzer.row(asset.id)?.depthDisabled ? null : this.matting.matteFor(asset.checksum, !!asset.isEdited, source).catch(() => null),
    ])
    return {
      meta: {
        assetId: asset.id,
        width: meta.width ?? 0,
        height: meta.height ?? 0,
        takenAt: takenAt(asset),
        city: asset.exifInfo?.city ?? '',
        country: asset.exifInfo?.country ?? '',
        description: asset.exifInfo?.description ?? '',
        faces: facesToMeta(faces),
        exif: exifToMeta(asset),
      },
      source,
      matte,
    }
  }
}
