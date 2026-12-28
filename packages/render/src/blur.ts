import type { Rect } from '@cookieframe/themes'

/** Box radius whose three passes come closest to a Gaussian of `sigma`. */
const radiusOf = (sigma: number) => Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) / 2 - 0.5))

function alongRows(from: Float32Array, to: Float32Array, w: number, h: number, r: number) {
  const span = 2 * r + 1
  const last = w - 1
  for (let y = 0; y < h; y++) {
    const o = y * w
    let sum = from[o]! * r
    for (let i = 0; i <= r; i++) sum += from[o + Math.min(i, last)]!
    for (let x = 0; x < w; x++) {
      to[o + x] = sum / span
      const add = x + r + 1
      const drop = x - r
      sum += from[o + (add < last ? add : last)]! - from[o + (drop > 0 ? drop : 0)]!
    }
  }
}

/** All columns side by side, so memory is read in order. */
function alongColumns(from: Float32Array, to: Float32Array, w: number, h: number, r: number) {
  const span = 2 * r + 1
  const last = h - 1
  const sum = new Float64Array(w)
  for (let x = 0; x < w; x++) sum[x] = from[x]! * r
  for (let i = 0; i <= r; i++) {
    const o = Math.min(i, last) * w
    for (let x = 0; x < w; x++) sum[x]! += from[o + x]!
  }
  for (let y = 0; y < h; y++) {
    const o = y * w
    const add = Math.min(y + r + 1, last) * w
    const drop = Math.max(y - r, 0) * w
    for (let x = 0; x < w; x++) {
      const s = sum[x]!
      to[o + x] = s / span
      sum[x] = s + (from[add + x]! - from[drop + x]!)
    }
  }
}

/** Three box passes over one float plane; close enough to a Gaussian and independent of radius. */
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = radiusOf(sigma)
  const across = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let k = 0; k < 3; k++) {
    alongRows(k === 0 ? src : out, across, w, h, r)
    alongColumns(across, out, w, h, r)
  }
  return out
}

/** `blur` where only the pixels of `need` are used afterwards; the rest of the plane is left at 0. */
export function blurWithin(src: Float32Array, w: number, h: number, sigma: number, need: Rect): Float32Array {
  const out = new Float32Array(src.length)
  const margin = 3 * radiusOf(sigma) + 1
  const x0 = Math.max(0, need.x - margin)
  const y0 = Math.max(0, need.y - margin)
  const cw = Math.min(w, need.x + need.w + margin) - x0
  const ch = Math.min(h, need.y + need.h + margin) - y0
  if (cw <= 0 || ch <= 0) return out
  const part = new Float32Array(cw * ch)
  for (let y = 0; y < ch; y++) part.set(src.subarray((y + y0) * w + x0, (y + y0) * w + x0 + cw), y * cw)
  const soft = blur(part, cw, ch, sigma)
  for (let y = 0; y < ch; y++) out.set(soft.subarray(y * cw, (y + 1) * cw), (y + y0) * w + x0)
  return out
}
