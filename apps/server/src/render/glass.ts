import type { PixelSize } from '@cookieframe/shared'
import type { Emphasis, Rect, RgbaImage } from '@cookieframe/themes'
import { GLASS } from './constants'
import { luminanceOf } from './tone'

/** Three box passes over one float plane; close enough to a Gaussian and independent of radius. */
function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) / 2 - 0.5))
  const span = 2 * r + 1
  let a = src
  let b = new Float32Array(src.length)
  const pass = (from: Float32Array, to: Float32Array, lines: number, len: number, line: number, step: number) => {
    for (let l = 0; l < lines; l++) {
      const o = l * line
      let sum = from[o]! * r
      for (let i = 0; i <= r; i++) sum += from[o + Math.min(i, len - 1) * step]!
      for (let i = 0; i < len; i++) {
        to[o + i * step] = sum / span
        sum += from[o + Math.min(i + r + 1, len - 1) * step]! - from[o + Math.max(i - r, 0) * step]!
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    pass(a, b, h, w, w, 1)
    const out = k === 0 ? new Float32Array(src.length) : a
    pass(b, out, w, h, 1, w)
    a = out
  }
  return a
}

/** Distance in px from each inside pixel to the nearest outside one (Felzenszwalb & Huttenlocher). */
function distanceInside(alpha: Float32Array, w: number, h: number): Float32Array {
  const INF = 1e12
  const n = Math.max(w, h)
  const d = new Float64Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = alpha[i]! >= 0.5 ? INF : 0
  const f = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const line = (o: number, step: number, len: number) => {
    for (let i = 0; i < len; i++) f[i] = d[o + i * step]!
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < len; q++) {
      let s: number
      do {
        const p = v[k]!
        s = (f[q]! + q * q - f[p]! - p * p) / (2 * (q - p))
      } while (s <= z[k]! && k-- > 0)
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < len; q++) {
      while (z[k + 1]! < q) k++
      const p = v[k]!
      d[o + q * step] = (q - p) * (q - p) + f[p]!
    }
  }
  for (let x = 0; x < w; x++) line(x, w, h)
  for (let y = 0; y < h; y++) line(y * w, 1, w)
  return Float32Array.from(d, Math.sqrt)
}

/**
 * Fills covered pixels from their surroundings (push-pull pyramid). Glass behind the subject must
 * not refract the subject itself, or a smear of it shows beside its outline.
 */
function inpaint(planes: Float32Array[], covered: Float32Array, w: number, h: number): Float32Array[] {
  const weight = covered.map((c) => 1 - c)
  const fill = (vals: Float32Array[], wt: Float32Array, w: number, h: number): Float32Array[] => {
    if (w <= 2 || h <= 2) return vals
    const w2 = Math.ceil(w / 2)
    const h2 = Math.ceil(h / 2)
    const down = vals.map(() => new Float32Array(w2 * h2))
    const dw = new Float32Array(w2 * h2)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        const j = (y >> 1) * w2 + (x >> 1)
        dw[j]! += wt[i]!
        vals.forEach((v, c) => (down[c]![j]! += v[i]! * wt[i]!))
      }
    for (let j = 0; j < dw.length; j++) {
      if (dw[j]! > 0) for (const p of down) p[j]! /= dw[j]!
      dw[j] = Math.min(1, dw[j]!)
    }
    const up = fill(down, dw, w2, h2)
    return vals.map((v, c) => {
      const out = new Float32Array(v.length)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x
          out[i] = v[i]! * wt[i]! + bilinear(up[c]!, w2, h2, x / 2 - 0.25, y / 2 - 0.25) * (1 - wt[i]!)
        }
      return out
    })
  }
  return fill(planes, weight, w, h)
}

function bilinear(p: Float32Array, w: number, h: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(w - 1.001, x))
  const cy = Math.max(0, Math.min(h - 1.001, y))
  const x0 = cx | 0
  const y0 = cy | 0
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const fx = cx - x0
  const fy = cy - y0
  return (
    (p[y0 * w + x0]! * (1 - fx) + p[y0 * w + x1]! * fx) * (1 - fy) + (p[y1 * w + x0]! * (1 - fx) + p[y1 * w + x1]! * fx) * fy
  )
}

/** Standard deviation of one channel under the digits. */
function spread(plane: Float32Array, alpha: Float32Array): number {
  let n = 0
  let sum = 0
  let sq = 0
  for (let i = 0; i < alpha.length; i += 7) {
    if (alpha[i]! < 0.5) continue
    n++
    sum += plane[i]!
    sq += plane[i]! ** 2
  }
  return n ? Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) : 0
}

interface Face {
  gain: number
  tint: number
}

/** The least brightening that makes the glass face stand out from the photo around it. */
function faceFor(planes: Float32Array[], alpha: Float32Array, tint: [number, number, number]): Face {
  const mean = [0, 0, 0]
  let n = 0
  for (let i = 0; i < alpha.length; i += 7) {
    if (alpha[i]! < 0.5) continue
    n++
    for (let c = 0; c < 3; c++) mean[c]! += planes[c]![i]!
  }
  for (let c = 0; c < 3; c++) mean[c]! /= Math.max(1, n)
  const under = luminanceOf(mean)
  const face: Face = { gain: GLASS.gain.min, tint: GLASS.tint.min }
  const enough = () => {
    const l = luminanceOf(mean.map((v, c) => faceColour(v, tint[c]!, face)))
    return (Math.max(l, under) + 0.05) / (Math.min(l, under) + 0.05) >= GLASS.contrast
  }
  while (!enough() && face.gain < GLASS.gain.max) face.gain += 0.04
  while (!enough() && face.tint < GLASS.tint.max) face.tint += 0.02
  return face
}

function faceColour(v: number, tint: number, face: Face): number {
  // Highlights roll off instead of clipping, so clouds and snow keep their shape.
  const lit = 255 * (1 - (1 - v / 255) ** face.gain)
  return lit + (tint - lit) * face.tint
}

export interface GlassInput {
  /** Opaque RGBA of everything behind the glass, full canvas. */
  backdrop: Uint8Array
  /** RGBA of the solid glyphs, full canvas; its alpha is the glass shape and its colour the tint. */
  glyphs: Uint8Array
  size: PixelSize
  /** Matte of a subject standing in front of the glass, full canvas; null when nothing does. */
  inFront: Uint8Array | null
  emphasis: Emphasis
}

/**
 * Turns solid glyphs into liquid glass: a slab with rounded edges that bends the photo behind it
 * (Snell, one index per colour channel), slightly frosted, with a lit rim and a soft shadow.
 * Returns only the glass and its shadow, to be drawn over the backdrop at `box`.
 */
export function renderGlass(input: GlassInput): { image: RgbaImage; box: Rect } | null {
  const { backdrop, glyphs, size } = input
  let x0 = size.width
  let y0 = size.height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++) {
      if (glyphs[(y * size.width + x) * 4 + 3]! < 8) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      y1 = y
    }
  if (x1 < 0) return null

  // Every length scales with the glyph height, so the look is the same on any panel.
  const em = y1 - y0 + 1
  const pad = Math.ceil(em * GLASS.pad)
  x0 = Math.max(0, x0 - pad)
  y0 = Math.max(0, y0 - pad)
  const w = Math.min(size.width, x1 + pad + 1) - x0
  const h = Math.min(size.height, y1 + pad + 1) - y0

  const alpha = new Float32Array(w * h)
  let planes = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)]
  const covered = input.inFront ? new Float32Array(w * h) : null
  let tint: [number, number, number] = [255, 255, 255]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y + y0) * size.width + x + x0
      const i = y * w + x
      alpha[i] = glyphs[s * 4 + 3]! / 255
      if (alpha[i] === 1) tint = [glyphs[s * 4]!, glyphs[s * 4 + 1]!, glyphs[s * 4 + 2]!]
      for (let c = 0; c < 3; c++) planes[c]![i] = backdrop[s * 4 + c]!
      if (covered) covered[i] = input.inFront![s]! / 255
    }
  if (covered) {
    // Grown a little, so the matte's soft edge does not leave a fringe of the subject behind.
    const grown = blur(covered, w, h, em * 0.012).map((v) => Math.min(1, v * 4))
    planes = inpaint(planes, grown, w, h) as typeof planes
  }
  const { min, max, busyStd } = GLASS.frost
  const frost = min + (max - min) * Math.min(1, spread(planes[1]!, alpha) / busyStd)
  planes = planes.map((p) => blur(p, w, h, Math.max(0.6, em * frost))) as typeof planes

  const bevel = em * GLASS.bevel
  const dist = distanceInside(alpha, w, h)
  const profile = dist.map((d) => {
    const t = Math.min(1, d / bevel)
    return bevel * Math.sqrt(1 - (1 - t) ** 2)
  })
  // Rounds the crease where two bevels meet in the middle of a stroke.
  const height = blur(profile, w, h, em * GLASS.smooth)
  const shadow = blur(alpha, w, h, em * GLASS.shadowBlur)
  const drop = Math.round(em * GLASS.shadowDrop)

  const face = faceFor(planes, alpha, tint)
  const dark = GLASS.shadow[input.emphasis]
  const rim = Math.max(1.2, em * GLASS.rim)
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const o = i * 4
      const a = alpha[i]!
      const sh = dark * (y >= drop ? shadow[i - drop * w]! : 0)
      if (a === 0) {
        data[o + 3] = Math.round(sh * 255)
        continue
      }
      const gx = (height[i + (x < w - 1 ? 1 : 0)]! - height[i - (x > 0 ? 1 : 0)]!) / 2
      const gy = (height[i + (y < h - 1 ? w : 0)]! - height[i - (y > 0 ? w : 0)]!) / 2
      const slope = Math.hypot(gx, gy)
      const nx = slope > 1e-4 ? gx / slope : 0
      const ny = slope > 1e-4 ? gy / slope : 0
      const incidence = Math.atan(slope)
      const depth = height[i]! + bevel * GLASS.thickness

      // Lit from the upper left, with the weaker glow glass shows on the opposite edge.
      const facing = nx * GLASS.light[0] + ny * GLASS.light[1]
      const edge = Math.exp(-dist[i]! / rim)
      const spec = edge * (GLASS.rimBase + GLASS.rimLit * Math.max(0, facing) ** 2 + GLASS.rimBack * Math.max(0, -facing) ** 3)
      const lean = Math.min(1, slope)
      const shade = 1 - GLASS.innerShade * Math.max(0, -facing) * lean
      const sheen = GLASS.sheen * Math.max(0, facing) * lean

      const rgb = [0, 0, 0]
      let grey = 0
      for (let c = 0; c < 3; c++) {
        const bend = depth * Math.tan(incidence - Math.asin(Math.sin(incidence) / GLASS.index[c]!))
        rgb[c] = bilinear(planes[c]!, w, h, x + nx * bend, y + ny * bend)
        grey += rgb[c]! / 3
      }
      // Glyph edges are anti-aliased over the shadow, so both share one straight-alpha pixel.
      const out = a + sh * (1 - a)
      for (let c = 0; c < 3; c++) {
        const colour = Math.max(0, Math.min(255, grey + (rgb[c]! - grey) * GLASS.saturation))
        let v = faceColour(colour, tint[c]!, face) * shade
        v += (255 - v) * Math.min(1, spec + sheen)
        data[o + c] = Math.max(0, Math.min(255, Math.round((v * a) / out)))
      }
      data[o + 3] = Math.round(out * 255)
    }
  return { image: { width: w, height: h, data }, box: { x: x0, y: y0, w, h } }
}
