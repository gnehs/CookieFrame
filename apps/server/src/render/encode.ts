import sharp from 'sharp'
import type { DeviceSettings, DitherMode, PanelCalibration, PixelSize } from '@cookieframe/shared'

const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64)

const DITHER_BITS: Record<Exclude<DitherMode, 'off'>, [number, number, number]> = {
  '6bit': [6, 6, 6],
  '565': [5, 6, 5],
}

/**
 * Per-channel LUTs for temperature, contrast and gamma. Temperature ±100 scales red up and blue
 * down by up to 12% (warmer when positive); gamma > 1 lifts midtones (out = in^(1/gamma)).
 */
function channelLuts(c: PanelCalibration): [Uint8Array, Uint8Array, Uint8Array] {
  const k = c.temperature / 100
  const gains = [1 + 0.12 * k, 1, 1 - 0.12 * k]
  return gains.map((gain) => {
    const lut = new Uint8Array(256)
    for (let v = 0; v < 256; v++) {
      let x = (v / 255) * gain
      x = (x - 0.5) * c.contrast + 0.5
      x = Math.min(1, Math.max(0, x)) ** (1 / c.gamma)
      lut[v] = Math.round(x * 255)
    }
    return lut
  }) as [Uint8Array, Uint8Array, Uint8Array]
}

function isIdentity(c: PanelCalibration) {
  return c.temperature === 0 && c.contrast === 1 && c.gamma === 1 && c.saturation === 1
}

/** Calibration then optional ordered dither, in place on straight RGBA (alpha ignored). */
export function calibrate(rgba: Uint8Array, size: PixelSize, c: PanelCalibration): void {
  if (!isIdentity(c)) {
    const [lr, lg, lb] = channelLuts(c)
    const s = c.saturation
    for (let i = 0; i < rgba.length; i += 4) {
      let r = lr[rgba[i]!]!
      let g = lg[rgba[i + 1]!]!
      let b = lb[rgba[i + 2]!]!
      if (s !== 1) {
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
        r = y + (r - y) * s
        g = y + (g - y) * s
        b = y + (b - y) * s
      }
      rgba[i] = r < 0 ? 0 : r > 255 ? 255 : r
      rgba[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g
      rgba[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b
    }
  }
  if (c.dither !== 'off') dither(rgba, size, DITHER_BITS[c.dither])
}

function dither(rgba: Uint8Array, size: PixelSize, bits: [number, number, number]) {
  const levels = bits.map((b) => (1 << b) - 1)
  for (let y = 0; y < size.height; y++) {
    const row = (y & 7) * 8
    for (let x = 0; x < size.width; x++) {
      const t = BAYER8[row + (x & 7)]!
      const i = (y * size.width + x) * 4
      for (let ch = 0; ch < 3; ch++) {
        const L = levels[ch]!
        const q = Math.min(L, Math.floor((rgba[i + ch]! / 255) * L + t))
        rgba[i + ch] = Math.round((q / L) * 255)
      }
    }
  }
}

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
      mozjpeg: true,
    })
    .toBuffer()
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}
