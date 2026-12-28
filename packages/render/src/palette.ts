import type { PixelSize } from '@cookieframe/shared'
import type { Rect } from '@cookieframe/themes'
import { fromLch, oklab } from './color'
import { BUBBLE_COLOUR as K } from './constants'

export type Rgb = [number, number, number]

/** Two tones of one hue for neighbouring digits, and the lighter one where they overlap. */
export interface Tones {
  first: Rgb
  second: Rgb
  overlap: Rgb
  /** Glass without a colour of its own. */
  clear: boolean
}

const BINS = 24
const STEP = 6

/** Shortest way round between two hues, 0 … π. */
const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

interface Hue {
  hue: number
  chroma: number
  /** Share of the photo's colourfulness. */
  share: number
}

const known = new WeakMap<Uint8Array, Hue[]>()

/** The photo's main hues, worked out once per picture. */
function huesOf(pixels: Uint8Array, size: PixelSize): Hue[] {
  let hit = known.get(pixels)
  if (!hit) known.set(pixels, (hit = hues(pixels, size)))
  return hit
}

/** Dull pixels say little about its colour, so they hardly count. */
function hues(pixels: Uint8Array, size: PixelSize): Hue[] {
  const bins = Array.from({ length: BINS }, () => ({ weight: 0, a: 0, b: 0, c: 0 }))
  let total = 0
  let seen = 0
  for (let y = 0; y < size.height; y += STEP)
    for (let x = 0; x < size.width; x += STEP) {
      const i = (y * size.width + x) * 4
      const [L, a, b] = oklab(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)
      const c = Math.hypot(a, b)
      seen++
      if (c < K.dull || L < 0.15) continue
      const bin = bins[Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * BINS) % BINS]!
      const w = c * c
      bin.weight += w
      bin.a += a * w
      bin.b += b * w
      bin.c += c * w
      total += w
    }
  if (total < seen * K.dull * K.dull) return []
  const around = (k: number) => [-1, 0, 1].map((d) => bins[(k + d + BINS) % BINS]!)
  const mass = bins.map((_, k) => around(k).reduce((s, b) => s + b.weight, 0))
  return bins.flatMap((_, k) => {
    if (mass[k]! < total * K.minShare || mass[k]! < mass[(k + 1) % BINS]! || mass[k]! <= mass[(k + BINS - 1) % BINS]!) return []
    const sum = (f: 'a' | 'b' | 'c') => around(k).reduce((s, b) => s + b[f], 0)
    return [{ hue: Math.atan2(sum('b'), sum('a')), chroma: sum('c') / mass[k]!, share: mass[k]! / total }]
  })
}

function behind(pixels: Uint8Array, size: PixelSize, r: Rect) {
  const sum = [0, 0, 0]
  let n = 0
  for (let y = Math.max(0, Math.round(r.y)); y < Math.min(size.height, r.y + r.h); y += STEP)
    for (let x = Math.max(0, Math.round(r.x)); x < Math.min(size.width, r.x + r.w); x += STEP) {
      const i = (y * size.width + x) * 4
      oklab(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!).forEach((v, k) => (sum[k]! += v))
      n++
    }
  const [L, a, b] = sum.map((v) => v / Math.max(1, n)) as Rgb
  return { L, hue: Math.atan2(b, a), chroma: Math.hypot(a, b) }
}

/**
 * Colours for a clock standing in `region` of the picture: a hue the photo has plenty of, but not the
 * one right behind the clock, at a lightness that stands out there. A `color` fixes the hue. Glass lets
 * the photo through, so its tones are lighter and it needs a hue further from what is behind.
 * `pixels` must not change afterwards.
 */
export function tonesFor(pixels: Uint8Array, size: PixelSize, region: Rect, color: string, glass = false): Tones {
  const under = behind(pixels, size, region)
  let pick: Pick<Hue, 'hue' | 'chroma'> = { hue: K.greyHue, chroma: K.greyChroma }
  if (color !== 'photo') {
    const rgb = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as Rgb
    const [, a, b] = oklab(...rgb)
    if (glass && Math.hypot(a, b) < K.dull) return { first: rgb, second: rgb, overlap: rgb, clear: true }
    pick = { hue: Math.atan2(b, a), chroma: Math.hypot(a, b) }
  } else {
    const clash = Math.min(1, under.chroma / 0.08)
    let best = -Infinity
    for (const h of huesOf(pixels, size)) {
      const score = Math.sqrt(h.share) + (glass ? K.glassContrast : K.contrast) * clash * (apart(h.hue, under.hue) / Math.PI)
      if (score > best) (best = score), (pick = { hue: h.hue, chroma: Math.max(K.minChroma, Math.min(K.maxChroma, h.chroma * K.vivid)) })
    }
  }
  const tone = (L: number) => fromLch(L, pick.chroma, pick.hue)
  if (glass) {
    const [first, second] = under.L > K.brightBehind ? K.glassOnBright : K.glassOnDark
    return { first: tone(first), second: tone(second), overlap: tone(second), clear: false }
  }
  const low = under.L > K.brightBehind ? K.onBright : Math.max(K.onDark, Math.min(K.onDarkMax, under.L + K.lift))
  return { first: tone(low), second: tone(low + K.step), overlap: tone(Math.min(0.95, low + K.step * 1.75)), clear: false }
}
