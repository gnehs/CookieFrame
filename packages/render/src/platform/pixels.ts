import type { PixelBox } from './crop'

/** Pure pixel work for the browser, matching what sharp (libvips) does on the server closely enough to preview it. */

/** Interleaved 8-bit pixels. */
export interface Pixels {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
  channels: number
}

type Kernel = { support: number; at: (x: number) => number }

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))
const LANCZOS3: Kernel = { support: 3, at: (x) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0) }
/** Catmull-Rom. */
export const CUBIC: Kernel = {
  support: 2,
  at: (v) => {
    const x = Math.abs(v)
    return x < 1 ? 1.5 * x ** 3 - 2.5 * x * x + 1 : x < 2 ? -0.5 * x ** 3 + 2.5 * x * x - 4 * x + 2 : 0
  },
}

/** Per output pixel: the first source pixel and `taps` weights. */
function weights(from: number, to: number, kernel: Kernel) {
  const scale = from / to
  const stretch = Math.max(1, scale)
  const reach = kernel.support * stretch
  const taps = Math.ceil(reach * 2) + 1
  const w = new Float32Array(to * taps)
  const start = new Int32Array(to)
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * scale - 0.5
    const first = Math.ceil(centre - reach)
    start[i] = first
    let sum = 0
    for (let t = 0; t < taps; t++) sum += w[i * taps + t] = kernel.at((first + t - centre) / stretch)
    for (let t = 0; t < taps; t++) w[i * taps + t]! /= sum
  }
  return { taps, w, start }
}

/** Stretches `box` of `src` to `w` × `h`, keeping its first three channels, or only the first. */
export function resize(src: Pixels, box: PixelBox, w: number, h: number, keep: 1 | 3, kernel?: Kernel): Uint8Array {
  const pick = (from: number, to: number) => kernel ?? (from > to ? LANCZOS3 : CUBIC)
  const across = weights(box.width, w, pick(box.width, w))
  const down = weights(box.height, h, pick(box.height, h))
  const mid = new Float32Array(w * box.height * keep)
  // One row at a time, with its ends repeated so that no weight reaches outside it.
  const before = Math.max(0, -across.start[0]!)
  const after = Math.max(0, across.start[w - 1]! + across.taps - box.width)
  const row = new Float32Array((before + box.width + after) * keep)
  const { taps, w: kx, start } = across
  for (let y = 0; y < box.height; y++) {
    const from = ((box.top + y) * src.width + box.left) * src.channels
    for (let x = -before, o = 0; x < box.width + after; x++) {
      const s = from + (x < 0 ? 0 : x >= box.width ? box.width - 1 : x) * src.channels
      for (let c = 0; c < keep; c++) row[o++] = src.data[s + c]!
    }
    let o = y * w * keep
    for (let x = 0, k = 0; x < w; x++) {
      let r = (start[x]! + before) * keep
      if (keep === 3) {
        let a = 0
        let b = 0
        let c = 0
        for (let t = 0; t < taps; t++, r += 3) {
          const f = kx[k++]!
          a += row[r]! * f
          b += row[r + 1]! * f
          c += row[r + 2]! * f
        }
        mid[o++] = a
        mid[o++] = b
        mid[o++] = c
      } else {
        let a = 0
        for (let t = 0; t < taps; t++) a += row[r++]! * kx[k++]!
        mid[o++] = a
      }
    }
  }
  const out = new Uint8ClampedArray(w * h * keep)
  const line = new Float32Array(w * keep)
  for (let y = 0; y < h; y++) {
    line.fill(0)
    for (let t = 0; t < down.taps; t++) {
      const k = down.w[y * down.taps + t]!
      if (k === 0) continue
      const m = Math.max(0, Math.min(box.height - 1, down.start[y]! + t)) * line.length
      for (let i = 0; i < line.length; i++) line[i]! += mid[m + i]! * k
    }
    out.set(line, y * line.length)
  }
  return new Uint8Array(out.buffer)
}

/** Every 2 × 2 pixels averaged into one. */
export function halve(src: Pixels): Pixels {
  const { data, channels: n } = src
  const width = src.width >> 1
  const height = src.height >> 1
  const out = new Uint8Array(width * height * n)
  const down = src.width * n
  for (let y = 0, o = 0; y < height; y++)
    for (let x = 0, i = y * 2 * down; x < width; x++, i += n)
      for (let c = 0; c < n; c++, i++) out[o++] = (data[i]! + data[i + n]! + data[i + down]! + data[i + down + n]! + 2) >> 2
  return { data: out, width, height, channels: n }
}

/** Gaussian blur of one float plane; small sigmas only, its cost grows with `sigma`. */
export function gaussian(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 3))
  const k = Float32Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)))
  const sum = k.reduce((a, b) => a + b, 0)
  k.forEach((v, i) => (k[i] = v / sum))
  const mid = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let i = -r; i <= r; i++) v += src[y * w + Math.max(0, Math.min(w - 1, x + i))]! * k[i + r]!
      mid[y * w + x] = v
    }
  for (let y = 0; y < h; y++)
    for (let i = -r; i <= r; i++) {
      const row = Math.max(0, Math.min(h - 1, y + i)) * w
      const f = k[i + r]!
      for (let x = 0; x < w; x++) out[y * w + x]! += mid[row + x]! * f
    }
  return out
}

const TO_LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
const toByte = (l: number) => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055)
const lab = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
const unlab = (f: number) => (f ** 3 > 0.008856 ? f ** 3 : (f - 16 / 116) / 7.787)
const luma = (r: number, g: number, b: number) => 0.2126 * TO_LINEAR[r]! + 0.7152 * TO_LINEAR[g]! + 0.0722 * TO_LINEAR[b]!

/** CIE L*, 0–100, of every RGB pixel. */
export function lightness(rgb: Uint8Array): Float32Array {
  const out = new Float32Array(rgb.length / 3)
  for (let i = 0; i < out.length; i++) out[i] = 116 * lab(luma(rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!)) - 16
  return out
}

/** Sets a pixel's L* in place, keeping its a* and b*. */
export function setLightness(rgb: Uint8Array, i: number, L: number): void {
  const [r, g, b] = [TO_LINEAR[rgb[i]!]!, TO_LINEAR[rgb[i + 1]!]!, TO_LINEAR[rgb[i + 2]!]!]
  const fy = lab(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const dx = lab((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505) - fy
  const dz = lab((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089) - fy
  const f = (Math.max(0, Math.min(100, L)) + 16) / 116
  const X = unlab(f + dx) * 0.9505
  const Y = unlab(f)
  const Z = unlab(f + dz) * 1.089
  const put = (o: number, v: number) => (rgb[o] = Math.max(0, Math.min(255, Math.round(toByte(Math.max(0, v))))))
  put(i, 3.2406 * X - 1.5372 * Y - 0.4986 * Z)
  put(i + 1, -0.9689 * X + 1.8758 * Y + 0.0415 * Z)
  put(i + 2, 0.0557 * X - 0.204 * Y + 1.057 * Z)
}

/** sharp's `sharpen({ sigma })` with its default thresholds: unsharp masking of L*. */
export function sharpen(rgb: Uint8Array, w: number, h: number, sigma: number): void {
  const L = lightness(rgb)
  const soft = gaussian(L, w, h, sigma)
  for (let i = 0; i < L.length; i++) {
    const d = L[i]! - soft[i]!
    const a = Math.abs(d)
    // Changes this small round away.
    if (a < 0.15) continue
    const gain = a <= 2 ? a : 2 + (a - 2) * 2
    setLightness(rgb, i * 3, L[i]! + (d > 0 ? Math.min(10, gain) : -Math.min(20, gain)))
  }
}
