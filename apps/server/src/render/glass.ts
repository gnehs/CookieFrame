import type { PixelSize } from '@cookieframe/shared'
import type { Emphasis, Rect, RgbaImage } from '@cookieframe/themes'
import { GLASS } from './constants'
import { luminanceOf } from './tone'
import { tubeField, type Tube } from './tube'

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

/** White needed over the photo for the tube to stand out, whatever the photo's brightness. */
function milkFor(planes: Float32Array[], depth: Float32Array, tint: number[]): number {
  const mean = [0, 0, 0]
  let n = 0
  for (let i = 0; i < depth.length; i++) {
    if (depth[i]! <= 0) continue
    n++
    for (let c = 0; c < 3; c++) mean[c]! += planes[c]![i]!
  }
  for (let c = 0; c < 3; c++) mean[c]! /= Math.max(1, n)
  const under = luminanceOf(mean)
  let milk: number = GLASS.milk
  for (; milk < GLASS.milkMax; milk += 0.02) {
    const face = luminanceOf(mean.map((v, c) => v + (tint[c]! - v) * milk))
    if ((Math.max(face, under) + 0.05) / (Math.min(face, under) + 0.05) >= GLASS.contrast) break
  }
  return milk
}

export interface GlassInput {
  /** Opaque RGBA of everything behind the glass, full canvas. */
  backdrop: Uint8Array
  tube: Tube
  /** Text colour, 0–255. */
  tint: [number, number, number]
  size: PixelSize
  /** Matte of a subject standing in front of the glass, full canvas; null when nothing does. */
  inFront: Uint8Array | null
  emphasis: Emphasis
}

/**
 * Draws the tube as clear glass: the photo shows through almost unchanged, only a narrow zone along
 * the edge bends it, and a hairline of light runs down the sides. Returns the glass with its
 * outline and shadow, to be drawn over the backdrop at `box`.
 */
export function renderGlass(input: GlassInput): { image: RgbaImage; box: Rect } {
  const { backdrop, tube, tint, size } = input
  const thick = tube.half * 2
  const reach = Math.max(4, thick * GLASS.reach)
  const { box, depth, nx, ny } = tubeField(tube, size, reach)
  const { w, h } = box

  let planes = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)]
  const covered = input.inFront ? new Float32Array(w * h) : null
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y + box.y) * size.width + x + box.x
      const i = y * w + x
      for (let c = 0; c < 3; c++) planes[c]![i] = backdrop[s * 4 + c]!
      if (covered) covered[i] = input.inFront![s]! / 255
    }
  if (covered) {
    // Grown a little, so the matte's soft edge does not leave a fringe of the subject behind.
    const grown = blur(covered, w, h, Math.max(1.5, thick * 0.15)).map((v) => Math.min(1, v * 4))
    planes = inpaint(planes, grown, w, h) as typeof planes
  }

  const milk = milkFor(planes, depth, tint)
  const milkEdge = milk + GLASS.milkEdge - GLASS.milk
  const rim = Math.max(GLASS.rimMinPx, thick * GLASS.rim)
  const zone = thick * GLASS.bendZone
  const outline = GLASS.outline[input.emphasis]
  const shadow = GLASS.shadow[input.emphasis]
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const d = depth[i]!
      if (d < -reach) continue
      const o = i * 4
      const a = Math.max(0, Math.min(1, d + 0.5))
      const away = Math.max(0, -d)
      const fade = Math.max(0, 1 - away / reach)
      const dark = Math.min(1, outline * Math.exp(-away / (rim * 1.3)) + shadow * fade * fade)
      if (a === 0) {
        data[o + 3] = Math.round(dark * 255)
        continue
      }
      const inside = Math.max(0, d)
      const edge = Math.max(0, 1 - inside / zone)
      const bend = thick * GLASS.bendReach * edge ** 3
      const side = Math.abs(nx[i]!)
      const line = Math.exp(-(((inside - rim * 0.6) / rim) ** 2))
      const lit = line * (GLASS.rimFlat + (GLASS.rimSide - GLASS.rimFlat) * side ** 1.5)
      const veil = milk + (milkEdge - milk) * edge
      const out = a + dark * (1 - a)
      for (let c = 0; c < 3; c++) {
        const far = bend * GLASS.dispersion[c]!
        let v = bilinear(planes[c]!, w, h, x + nx[i]! * far, y + ny[i]! * far)
        v += (tint[c]! - v) * veil
        v += (255 - v) * lit
        data[o + c] = Math.max(0, Math.min(255, Math.round((v * a) / out)))
      }
      data[o + 3] = Math.round(out * 255)
    }
  return { image: { width: w, height: h, data }, box }
}
