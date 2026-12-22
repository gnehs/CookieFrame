import { OCCLUSION } from './constants'

export interface OcclusionStats {
  /** Subject share of the canvas. */
  subject: number
  /** Covered share of all clock ink. */
  overall: number
  /** Worst covered share of a single digit. */
  worstGlyph: number
  /** Worst covered share of a digit's upper half. */
  worstTopHalf: number
  /** Semi-transparent share of the overlap. */
  semi: number
  glyphs: number
}

export type OcclusionVerdict = { ok: true; stats: OcclusionStats } | { ok: false; reason: string; stats: OcclusionStats }

const pct = (v: number) => `${Math.round(v * 100)}%`

/** Columns one digit takes. */
export interface Segment {
  x0: number
  x1: number
}

/** Splits ink into glyphs by empty columns; digits of a clock face never touch. */
function segments(ink: Uint8Array, width: number, height: number): Segment[] {
  const cols = new Uint32Array(width)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) if (ink[row + x]! >= OCCLUSION.glyphAlpha) cols[x]!++
  }
  const out: Segment[] = []
  let start = -1
  for (let x = 0; x <= width; x++) {
    const on = x < width && cols[x]! > 0
    if (on && start < 0) start = x
    if (!on && start >= 0) {
      out.push({ x0: start, x1: x })
      start = -1
    }
  }
  return out
}

/**
 * §8.2 gate: may the subject cover this text? `ink` is the text layer's alpha rendered alone and
 * `matte` the subject matte placed on the same canvas, both one byte per pixel. `overallMin` is the
 * overlap below which covering is not worth it. `glyphs` says where each digit is when they touch.
 */
export function checkOcclusion(ink: Uint8Array, matte: Uint8Array, width: number, height: number, overallMin: number = OCCLUSION.overallMin, glyphs?: Segment[]): OcclusionVerdict {
  const O = OCCLUSION
  let subjectPx = 0
  for (let i = 0; i < matte.length; i++) if (matte[i]! >= O.subjectAlpha) subjectPx++
  const stats: OcclusionStats = {
    subject: subjectPx / matte.length,
    overall: 0,
    worstGlyph: 0,
    worstTopHalf: 0,
    semi: 0,
    glyphs: 0,
  }

  let inkPx = 0
  let covered = 0
  let overlap = 0
  let semi = 0
  const segs = glyphs ?? segments(ink, width, height)
  const segInk = segs.map(() => 0)
  const segCovered = segs.map(() => 0)
  const segTop = segs.map(() => 0)
  const segTopCovered = segs.map(() => 0)

  segs.forEach((s, k) => {
    let y0 = height
    let y1 = -1
    for (let y = 0; y < height; y++) {
      const row = y * width
      for (let x = s.x0; x < s.x1; x++) {
        if (ink[row + x]! >= O.glyphAlpha) {
          if (y < y0) y0 = y
          y1 = y
          break
        }
      }
    }
    const mid = (y0 + y1) / 2
    for (let y = y0; y <= y1; y++) {
      const row = y * width
      for (let x = s.x0; x < s.x1; x++) {
        const i = row + x
        if (ink[i]! < O.glyphAlpha) continue
        const m = matte[i]!
        segInk[k]!++
        if (y < mid) segTop[k]!++
        if (m > O.semiLow) {
          overlap++
          if (m < O.semiHigh) semi++
        }
        if (m >= O.subjectAlpha) {
          segCovered[k]!++
          if (y < mid) segTopCovered[k]!++
        }
      }
    }
    inkPx += segInk[k]!
    covered += segCovered[k]!
  })

  const largest = Math.max(0, ...segInk)
  segs.forEach((_, k) => {
    if (segInk[k]! < largest * O.punctuationRatio) return
    stats.glyphs++
    stats.worstGlyph = Math.max(stats.worstGlyph, segCovered[k]! / segInk[k]!)
    if (segTop[k]! > 0) stats.worstTopHalf = Math.max(stats.worstTopHalf, segTopCovered[k]! / segTop[k]!)
  })
  stats.overall = inkPx > 0 ? covered / inkPx : 0
  stats.semi = overlap > 0 ? semi / overlap : 0

  const fail = (reason: string): OcclusionVerdict => ({ ok: false, reason, stats })
  if (inkPx === 0) return fail('沒有可遮擋的文字')
  if (stats.subject < O.subjectMin) return fail(`主體占畫面 ${pct(stats.subject)}，低於 ${pct(O.subjectMin)}`)
  if (stats.subject > O.subjectMax) return fail(`主體占畫面 ${pct(stats.subject)}，超過 ${pct(O.subjectMax)}`)
  if (stats.overall < overallMin) return fail(`時鐘被遮 ${pct(stats.overall)}，低於 ${pct(overallMin)}`)
  if (stats.overall > O.overallMax) return fail(`時鐘被遮 ${pct(stats.overall)}，超過 ${pct(O.overallMax)}`)
  if (stats.worstGlyph > O.perGlyphMax) return fail(`單一數字被遮 ${pct(stats.worstGlyph)}，超過 ${pct(O.perGlyphMax)}`)
  if (stats.worstTopHalf > O.glyphTopHalfMax)
    return fail(`數字上半部被遮 ${pct(stats.worstTopHalf)}，超過 ${pct(O.glyphTopHalfMax)}`)
  if (stats.semi > O.semiTransparentMax) return fail(`重疊區半透明像素 ${pct(stats.semi)}，超過 ${pct(O.semiTransparentMax)}`)
  return { ok: true, stats }
}

/** Alpha channel of an RGBA buffer. */
export function alphaOf(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length / 4)
  for (let i = 0, j = 3; i < out.length; i++, j += 4) out[i] = rgba[j]!
  return out
}
