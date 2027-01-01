import sharp from 'sharp'
import { thumbHashToRGBA } from 'thumbhash'
import type { PixelSize } from '@cookieframe/shared'
import { MODEL_EDGE } from '../photos/matte-engine'

/** Longest edge a matte is kept at. */
const MATTE_MAX_EDGE = 2048

/**
 * Decodes anything sharp reads, applies EXIF orientation, converts to sRGB (HDR gain maps keep their
 * SDR base). With `cover`, shrinks to the smallest size that still covers it; never crops or enlarges.
 */
export async function normalise(bytes: Uint8Array, cover?: PixelSize): Promise<Uint8Array> {
  let img = sharp(bytes).rotate()
  if (cover) img = img.resize(cover.width, cover.height, { fit: 'outside', withoutEnlargement: true })
  return new Uint8Array(await img.toColourspace('srgb').jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer())
}

/** Size as stored; for images `normalise` made that is also how they are shown. */
export async function sizeOf(image: Uint8Array): Promise<PixelSize> {
  const { width, height } = await sharp(image).metadata()
  return { width, height }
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

/** ImmichFrame's ImageHelper: thumbhash → PNG bytes. */
export async function thumbhashPng(b64: string): Promise<Uint8Array> {
  const { w, h, rgba } = thumbHashToRGBA(Buffer.from(b64, 'base64'))
  return new Uint8Array(await sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } }).png().toBuffer())
}

/** The square RGB picture the matting model takes, and the size to bring its answer back to. */
export async function modelInput(source: Uint8Array): Promise<{ rgb: Uint8Array; size: PixelSize }> {
  const image = sharp(source)
  const { width, height } = await image.metadata()
  const rgb = await image.removeAlpha().toColourspace('srgb').resize(MODEL_EDGE, MODEL_EDGE, { fit: 'fill' }).raw().toBuffer()
  return { rgb: new Uint8Array(rgb), size: { width, height } }
}

/** The model's grey square as the PNG kept on disk, in the proportions of its photo. */
export async function matteFromModel(grey: Uint8Array, { width, height }: PixelSize): Promise<Uint8Array> {
  const scale = Math.min(1, MATTE_MAX_EDGE / Math.max(width, height))
  return new Uint8Array(
    await sharp(grey, { raw: { width: MODEL_EDGE, height: MODEL_EDGE, channels: 1 } })
      .resize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), { fit: 'fill' })
      .toColourspace('b-w')
      .png()
      .toBuffer(),
  )
}

/** A kept matte stretched over its photo. */
export async function fitMatte(png: Uint8Array, { width, height }: PixelSize): Promise<Uint8Array> {
  return new Uint8Array(await sharp(png).resize(width, height, { fit: 'fill' }).toColourspace('b-w').png({ compressionLevel: 2 }).toBuffer())
}
