import sharp from 'sharp'
import type { DeviceSettings, PixelSize } from '@cookieframe/shared'

export interface EncodeOptions {
  rotation: DeviceSettings['rotation']
  quality: number
  /** Dither or test patterns: keep fine detail with q ≥ 95 and no chroma subsampling. */
  preserveDetail: boolean
}

/** sRGB baseline JPEG with no metadata, rotated clockwise for the panel's mounting. */
export async function encodeJpeg(rgba: Uint8Array, size: PixelSize, o: EncodeOptions): Promise<Uint8Array> {
  let img = sharp(rgba, { raw: { width: size.width, height: size.height, channels: 4 } }).removeAlpha()
  if (o.rotation !== 0) img = img.rotate(o.rotation)
  const buf = await img
    .toColourspace('srgb')
    .jpeg({
      quality: o.preserveDetail ? Math.max(95, o.quality) : o.quality,
      chromaSubsampling: o.preserveDetail ? '4:4:4' : '4:2:0',
      // mozjpeg's own table without its search: about ten times faster for a file a third larger.
      quantisationTable: 3,
      optimiseCoding: true,
    })
    .toBuffer()
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}
