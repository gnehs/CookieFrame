import type { Emphasis, Rect } from '@cookieframe/themes'
import { CONTRAST } from './constants'

const LIN = new Float32Array(256).map((_, v) => {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

function luminance(px: Uint8Array, i: number): number {
  return 0.2126 * LIN[px[i]!]! + 0.7152 * LIN[px[i + 1]!]! + 0.0722 * LIN[px[i + 2]!]!
}

/** Relative luminance of one 0–255 sRGB colour. */
export function luminanceOf(rgb: number[]): number {
  return 0.2126 * LIN[Math.round(rgb[0]!)]! + 0.7152 * LIN[Math.round(rgb[1]!)]! + 0.0722 * LIN[Math.round(rgb[2]!)]!
}

/** Text whose contrast is measured: RGBA over the whole canvas, or coverage in one colour, with everything inside `box`. */
export type InkLayer = { rgba: Uint8Array; box: Rect } | { ink: Uint8Array; rgb: [number, number, number]; box: Rect }

/**
 * How much help text needs to read over `base`: compares the ink's own colour with the pixels
 * under its glyphs (WCAG contrast), one step more when the background is busy.
 */
export function measureEmphasis(base: Uint8Array, layer: InkLayer | null, width: number): Emphasis {
  if (!layer) return 'none'
  let n = 0
  let inkL = 0
  let bgL = 0
  let bgL2 = 0
  const add = (l: number, i: number) => {
    const b = luminance(base, i)
    inkL += l
    bgL += b
    bgL2 += b * b
    n++
  }
  const { box } = layer
  for (let y = box.y; y < box.y + box.h; y++) {
    const from = y * width + box.x
    // Every other pixel is plenty.
    let p = from + (from & 1)
    if ('rgba' in layer) {
      const { rgba } = layer
      for (; p < from + box.w; p += 2) if (rgba[p * 4 + 3]! >= 200) add(luminance(rgba, p * 4), p * 4)
    } else {
      const { ink, rgb } = layer
      const l = luminanceOf(rgb)
      for (; p < from + box.w; p += 2) if (ink[p]! >= 200) add(l, p * 4)
    }
  }
  if (n === 0) return 'none'
  inkL /= n
  bgL /= n
  const std = Math.sqrt(Math.max(0, bgL2 / n - bgL * bgL))
  const ratio = (Math.max(inkL, bgL) + 0.05) / (Math.min(inkL, bgL) + 0.05)
  let level = ratio >= CONTRAST.plain ? 0 : ratio >= CONTRAST.soft ? 1 : 2
  if (std > CONTRAST.busyStd) level = Math.min(2, level + 1)
  return (['none', 'soft', 'strong'] as const)[level]!
}
