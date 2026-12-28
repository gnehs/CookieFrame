import type { Rect } from '@cookieframe/themes'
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

/** Where a text's ink is, digit by digit: all the gate below needs to know of it, whatever stands in front. */
export interface InkShape {
  glyphs: {
    /** Canvas positions of the ink, row by row. */
    at: Uint32Array
    /** How many of them, from the start, are in the digit's upper half. */
    top: number
  }[]
}

/** Alpha of one pixel per `step` bytes, starting at byte `offset`: 1 and 0 for a plane, 4 and 3 for RGBA. */
interface Alpha {
  data: Uint8Array
  step: 1 | 4
  offset: 0 | 3
}
export const planeAlpha = (data: Uint8Array): Alpha => ({ data, step: 1, offset: 0 })
export const rgbaAlpha = (data: Uint8Array): Alpha => ({ data, step: 4, offset: 3 })

/** Splits ink into glyphs by empty columns; digits of a clock face never touch. */
function segments(inked: Uint8Array): Segment[] {
  const out: Segment[] = []
  let start = -1
  for (let x = 0; x <= inked.length; x++) {
    const on = inked[x] === 1
    if (on && start < 0) start = x
    if (!on && start >= 0) {
      out.push({ x0: start, x1: x })
      start = -1
    }
  }
  return out
}

/** `glyphs` says where each digit is when they touch; `within` bounds the ink when that is known. */
export function inkShape({ data, step, offset }: Alpha, width: number, height: number, glyphs?: Segment[], within: Rect = { x: 0, y: 0, w: width, h: height }): InkShape {
  let at = new Uint32Array(1 << 14)
  let n = 0
  const inked = new Uint8Array(width)
  for (let y = within.y; y < within.y + within.h; y++) {
    const row = y * width
    for (let x = within.x; x < within.x + within.w; x++) {
      if (data[(row + x) * step + offset]! < OCCLUSION.glyphAlpha) continue
      if (n === at.length) {
        const more = new Uint32Array(n * 2)
        more.set(at)
        at = more
      }
      at[n++] = row + x
      inked[x] = 1
    }
  }
  return {
    glyphs: (glyphs ?? segments(inked)).map(({ x0, x1 }) => {
      const mine = new Uint32Array(n)
      let count = 0
      for (let k = 0; k < n; k++) {
        const x = at[k]! % width
        if (x >= x0 && x < x1) mine[count++] = at[k]!
      }
      const own = mine.slice(0, count)
      if (!own.length) return { at: own, top: 0 }
      const mid = (Math.floor(own[0]! / width) + Math.floor(own[own.length - 1]! / width)) / 2
      let top = 0
      while (top < own.length && Math.floor(own[top]! / width) < mid) top++
      return { at: own, top }
    }),
  }
}

/** Share of the canvas that `matte` calls subject. */
export function subjectShare(matte: Uint8Array): number {
  let n = 0
  for (let i = 0; i < matte.length; i++) if (matte[i]! >= OCCLUSION.subjectAlpha) n++
  return n / matte.length
}

/**
 * §8.2 gate: may the subject cover this text? `matte` is the subject matte placed on the ink's canvas, one
 * byte per pixel, and `subject` its `subjectShare`. `overallMin` is the overlap below which covering is
 * not worth it.
 */
export function judgeOcclusion(ink: InkShape, matte: Uint8Array, subject: number, overallMin: number = OCCLUSION.overallMin): OcclusionVerdict {
  const O = OCCLUSION
  const stats: OcclusionStats = { subject, overall: 0, worstGlyph: 0, worstTopHalf: 0, semi: 0, glyphs: 0 }

  let inkPx = 0
  let covered = 0
  let overlap = 0
  let semi = 0
  const counts = ink.glyphs.map(({ at, top }) => {
    let all = 0
    let above = 0
    for (let k = 0; k < at.length; k++) {
      const m = matte[at[k]!]!
      if (m <= O.semiLow) continue
      overlap++
      if (m < O.semiHigh) semi++
      if (m < O.subjectAlpha) continue
      all++
      if (k < top) above++
    }
    inkPx += at.length
    covered += all
    return { all, above }
  })

  const largest = Math.max(0, ...ink.glyphs.map((g) => g.at.length))
  ink.glyphs.forEach(({ at, top }, k) => {
    if (at.length < largest * O.punctuationRatio) return
    stats.glyphs++
    stats.worstGlyph = Math.max(stats.worstGlyph, counts[k]!.all / at.length)
    if (top > 0) stats.worstTopHalf = Math.max(stats.worstTopHalf, counts[k]!.above / top)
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

/** `judgeOcclusion` for ink given as one byte per pixel, on its own. */
export function checkOcclusion(ink: Uint8Array, matte: Uint8Array, width: number, height: number): OcclusionVerdict {
  return judgeOcclusion(inkShape(planeAlpha(ink), width, height), matte, subjectShare(matte))
}
