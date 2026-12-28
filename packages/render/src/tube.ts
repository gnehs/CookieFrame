import type { PixelSize } from '@cookieframe/shared'
import type { GlassClock, Rect } from '@cookieframe/themes'
import { TUBE } from './constants'

/**
 * Digits drawn as one bent glass tube. A font cannot do this: the tube keeps its thickness while the
 * digits stretch to the height the photo leaves free, and shading needs the distance to its centre line.
 */
type Point = [number, number]

interface Segment {
  a: Point
  b: Point
  /** Free ends are cut square; bends stay round. */
  cutA: boolean
  cutB: boolean
}

export interface Tube {
  segments: Segment[]
  /** Half the tube's thickness. */
  half: number
  dots: { at: Point; r: number }[]
  /** One box per digit, in canvas px. */
  cells: Rect[]
  box: Rect
}

const ARC_STEPS = 24

/** Quarter of a superellipse from `from` to `to`, leaving `from` vertically when `vertical`. */
function quarter(from: Point, to: Point, vertical: boolean): Point[] {
  const e = 2 / TUBE.squareness
  const out: Point[] = []
  for (let i = 1; i <= ARC_STEPS; i++) {
    const t = (i / ARC_STEPS) * (Math.PI / 2)
    const near = 1 - Math.cos(t) ** e
    const far = Math.sin(t) ** e
    out.push([from[0] + (to[0] - from[0]) * (vertical ? near : far), from[1] + (to[1] - from[1]) * (vertical ? far : near)])
  }
  return out
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point): Point[] {
  const out: Point[] = []
  for (let i = 0; i <= ARC_STEPS * 2; i++) {
    const t = i / (ARC_STEPS * 2)
    const u = 1 - t
    const at = (k: 0 | 1) => u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k]
    out.push([at(0), at(1)])
  }
  return out
}

/**
 * Centre lines of one digit in a `w` × `h` box; a path whose ends meet is closed. Strokes that meet at
 * a corner are one path, so the tube bends there instead of showing where two pieces overlap.
 */
function strokes(digit: string, w: number, h: number): Point[][] {
  const c = w / 2
  const r = Math.min(w * TUBE.bend, h * 0.2)
  const up = (x: number, y: number, to: Point) => quarter([x, y], to, true)
  const loop = (y0: number, y1: number): Point[] => [
    [0, y0 + r],
    ...up(0, y0 + r, [c, y0]),
    ...quarter([c, y0], [w, y0 + r], false),
    ...up(w, y1 - r, [c, y1]),
    ...quarter([c, y1], [0, y1 - r], false),
    [0, y0 + r],
  ]
  const nine: Point[][] = [
    loop(0, h * 0.66),
    [[w, r], ...up(w, h - r, [c, h]), ...quarter([c, h], [0, h - r], false), [0, h * 0.79]],
  ]
  const hook: Point[] = [[0, Math.max(r, h * 0.27)], ...up(0, r, [c, 0]), ...quarter([c, 0], [w, r], false)]
  const tail: Point[] = [...up(w, h - r, [c, h]), ...quarter([c, h], [0, h - r], false), [0, Math.min(h - r, h * 0.76)]]
  switch (digit) {
    case '0':
      return [loop(0, h)]
    case '1':
      return [[[0, h * 0.13], [w, 0], [w, h]]]
    case '2': {
      const curve = cubic([w, h * 0.3], [w, h * 0.55], [w * 0.3, h * 0.72], [0, h])
      return [[...hook, ...curve, [w, h]]]
    }
    case '3': {
      const m = h * 0.47
      return [
        [...hook, ...up(w, m - r, [c * 0.8, m])],
        [[c * 0.8, m], ...quarter([c * 0.8, m], [w, m + r], false), ...tail],
      ]
    }
    case '4':
      return [[[w * 0.75, h], [w * 0.75, 0], [0, h * 0.8], [w, h * 0.8]]]
    case '5': {
      const m = h * 0.37
      const foot = m + r * 0.46
      const bowl = cubic([0, foot], [c * 0.2, m + r * 0.16], [c * 0.5, m], [c, m])
      return [[[w * 0.94, 0], [0, 0], ...bowl, ...quarter([c, m], [w, m + r], false), ...tail]]
    }
    case '6':
      return nine.map((s) => s.map(([x, y]): Point => [w - x, h - y]))
    case '7':
      return [[[0, 0], [w, 0], [w * 0.28, h]]]
    case '8':
      return [loop(0, h * 0.47), loop(h * 0.47, h)]
    default:
      return nine
  }
}

const ADVANCE: Record<string, number> = { '1': 0.5 }

/** Lays the clock out at `height`, aligned inside `clock.rect`. */
export function buildTube(clock: GlassClock, height: number): Tube {
  const W = clock.digitWidth
  const s = W * TUBE.stroke
  const gap = W * TUBE.gap
  const colon = s * TUBE.dot
  const widths = [...clock.text].map((ch) => (ch === ':' ? colon : W * (ADVANCE[ch] ?? 1)))
  const total = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1)
  const { rect } = clock
  const top = clock.edge === 'top' ? rect.y : rect.y + rect.h - height
  let x = clock.align === 'left' ? rect.x : clock.align === 'right' ? rect.x + rect.w - total : rect.x + (rect.w - total) / 2
  const tube: Tube = { segments: [], half: s / 2, dots: [], cells: [], box: { x, y: top, w: total, h: height } }
  ;[...clock.text].forEach((ch, k) => {
    const w = widths[k]!
    if (ch === ':') {
      for (const y of TUBE.dots) tube.dots.push({ at: [x + w / 2, top + height * y], r: colon / 2 })
    } else {
      tube.cells.push({ x, y: top, w, h: height })
      const at = ([px, py]: Point): Point => [x + s / 2 + px, top + s / 2 + py]
      for (const [n, line] of strokes(ch, w - s, height - s).entries()) {
        const pts = line.filter((p, i) => i === 0 || Math.hypot(p[0] - line[i - 1]![0], p[1] - line[i - 1]![1]) > 0.01)
        const first = pts[0]!
        const last = pts[pts.length - 1]!
        const closed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.5
        // The tail of 6 and 9 starts inside the loop, where a square end would poke out.
        const joins = n > 0 && '69'.includes(ch)
        for (let i = 1; i < pts.length; i++) {
          tube.segments.push({ a: at(pts[i - 1]!), b: at(pts[i]!), cutA: i === 1 && !closed && !joins, cutB: i === pts.length - 1 && !closed })
        }
      }
    }
    x += w + gap
  })
  return tube
}

export interface TubeField {
  box: Rect
  /** Distance inwards from the tube's surface, negative outside, per pixel of `box`. */
  depth: Float32Array
  /** Unit vector from the surface towards the centre line. */
  nx: Float32Array
  ny: Float32Array
}

/**
 * Rasterises the tube with `reach` px of the outside around it; `scale` shrinks canvas px. Depths are
 * worked out up to `known` px outside the tube, and further out they are just very low. Past `enough`
 * px inside, any depth above that will do.
 */
export function tubeField(tube: Tube, size: PixelSize, reach: number, scale = 1, known = reach, enough = Infinity): TubeField {
  const x0 = Math.max(0, Math.floor((tube.box.x - reach) * scale))
  const y0 = Math.max(0, Math.floor((tube.box.y - reach) * scale))
  const x1 = Math.min(Math.ceil(size.width * scale), Math.ceil((tube.box.x + tube.box.w + reach) * scale))
  const y1 = Math.min(Math.ceil(size.height * scale), Math.ceil((tube.box.y + tube.box.h + reach) * scale))
  const w = Math.max(1, x1 - x0)
  const h = Math.max(1, y1 - y0)
  const depth = new Float32Array(w * h).fill(-1e6)
  const nx = new Float32Array(w * h)
  const ny = new Float32Array(w * h)
  const first = (lo: number, o: number) => Math.max(0, Math.floor(lo * scale - o))
  const last = (hi: number, o: number, n: number) => Math.min(n - 1, Math.ceil(hi * scale - o))

  /** A piece with round ends. */
  const round = (a: Point, b: Point, half: number) => {
    const m = half + known
    const [ax, ay] = a
    const [left, right] = [Math.min(ax, b[0]), Math.max(ax, b[0])]
    const [top, bottom] = [Math.min(ay, b[1]), Math.max(ay, b[1])]
    const len = Math.hypot(b[0] - ax, b[1] - ay)
    const tx = len ? (b[0] - ax) / len : 1
    const ty = len ? (b[1] - ay) / len : 0
    const yb = last(bottom + m, y0, h)
    for (let y = first(top - m, y0); y <= yb; y++) {
      const cy = (y + y0 + 0.5) / scale
      const py = cy - ay
      // On this row the piece is at least `off` away, so it reaches only this far sideways.
      const off = cy < top ? top - cy : cy > bottom ? cy - bottom : 0
      if (off > m) continue
      const side = Math.sqrt(m * m - off * off)
      const xb = last(right + side, x0, w)
      const row = y * w
      for (let x = first(left - side, x0); x <= xb; x++) {
        const had = depth[row + x]!
        if (had >= enough) continue
        const px = (x + x0 + 0.5) / scale - ax
        const along = px * tx + py * ty
        const t = along < 0 ? 0 : along > len ? len : along
        const ex = tx * t - px
        const ey = ty * t - py
        const r2 = ex * ex + ey * ey
        // Most pixels are nearer to a piece drawn before; comparing squares spares them the root.
        const near = half - had
        if (r2 >= near * near) continue
        const r = Math.sqrt(r2)
        depth[row + x] = half - r
        nx[row + x] = r ? ex / r : 0
        ny[row + x] = r ? ey / r : 0
      }
    }
  }

  /** A piece with a square end, which sits half a tube past the last point so corners of the box are filled. */
  const cut = ({ a, b, cutA, cutB }: Segment, half: number) => {
    const m = half + known
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const tx = len ? (b[0] - a[0]) / len : 1
    const ty = len ? (b[1] - a[1]) / len : 0
    const xa = first(Math.min(a[0], b[0]) - m, x0)
    const xb = last(Math.max(a[0], b[0]) + m, x0, w)
    const yb = last(Math.max(a[1], b[1]) + m, y0, h)
    for (let y = first(Math.min(a[1], b[1]) - m, y0); y <= yb; y++) {
      const py = (y + y0 + 0.5) / scale - a[1]
      for (let x = xa; x <= xb; x++) {
        const px = (x + x0 + 0.5) / scale - a[0]
        const along = px * tx + py * ty
        const side = px * -ty + py * tx
        let dx: number
        let dy: number
        let d: number
        const overA = -along
        const overB = along - len
        const atA = cutA && overA > overB
        const over = atA ? overA : cutB ? overB : -1
        if (over > 0) {
          const e = half - over
          const k = half - Math.abs(side)
          if (e < k) {
            const s = atA ? 1 : -1
            d = e
            dx = tx * s
            dy = ty * s
          } else {
            d = k
            dx = ty * Math.sign(side)
            dy = -tx * Math.sign(side)
          }
          if (e < 0 && k < 0) d = -Math.sqrt(e * e + k * k)
        } else {
          const t = along < 0 ? 0 : along > len ? len : along
          const ex = tx * t - px
          const ey = ty * t - py
          const r = Math.sqrt(ex * ex + ey * ey)
          d = half - r
          dx = r ? ex / r : 0
          dy = r ? ey / r : 0
        }
        const i = y * w + x
        if (d > depth[i]!) {
          depth[i] = d
          nx[i] = dx
          ny[i] = dy
        }
      }
    }
  }

  for (const s of tube.segments) s.cutA || s.cutB ? cut(s, tube.half) : round(s.a, s.b, tube.half)
  for (const { at, r } of tube.dots) round(at, at, r)
  return { box: { x: x0, y: y0, w, h }, depth, nx, ny }
}

/** Solid coverage of tubes on the full canvas at `scale`, one byte per pixel, and the part of it they lie in. */
export interface Ink {
  ink: Uint8Array
  w: number
  h: number
  box: Rect
}

/** The fields must share one box. */
export function inkOf(fields: TubeField[], size: PixelSize, scale = 1): Ink {
  const w = Math.ceil(size.width * scale)
  const h = Math.ceil(size.height * scale)
  const ink = new Uint8Array(w * h)
  const { box } = fields[0]!
  for (const { depth } of fields)
    for (let y = 0; y < box.h; y++) {
      const o = (y + box.y) * w + box.x
      for (let x = 0; x < box.w; x++) {
        const d = depth[y * box.w + x]! * scale + 0.5
        if (d <= 0) continue
        const v = d >= 1 ? 255 : Math.round(255 * d)
        if (v > ink[o + x]!) ink[o + x] = v
      }
    }
  return { ink, w, h, box }
}

export const tubeInk = (tube: Tube, size: PixelSize, scale = 1): Ink => inkOf([tubeField(tube, size, 1 / scale, scale)], size, scale)

/**
 * Tallest clock the photo leaves room for: digits grow away from their edge until the subject would hide too much of
 * them. Uses the digits' boxes rather than their shapes, so the height holds from minute to minute.
 * `matte` covers the canvas at `scale`.
 */
export function fitHeight(clock: GlassClock, matte: { data: Uint8Array; w: number; h: number; scale: number } | null): number {
  const { min, max } = clock.height
  if (!matte) return min + (max - min) * TUBE.withoutMatte
  const cells = buildTube({ ...clock, text: clock.text.replace(/\d/g, '0') }, max).cells
  const rows = cells.map((c) => {
    const x0 = Math.max(0, Math.floor(c.x * matte.scale))
    const x1 = Math.min(matte.w, Math.ceil((c.x + c.w) * matte.scale))
    return (y: number) => {
      let n = 0
      for (let x = x0; x < x1; x++) if (matte.data[y * matte.w + x]! >= 128) n++
      return n / Math.max(1, x1 - x0)
    }
  })
  const down = clock.edge === 'top'
  const start = down ? Math.floor(clock.rect.y * matte.scale) : Math.min(matte.h, Math.ceil((clock.rect.y + clock.rect.h) * matte.scale))
  const room = down ? matte.h - start : start
  const covered = cells.map(() => 0)
  let best = min
  for (let n = 1; n <= room; n++) {
    const y = down ? start + n - 1 : start - n
    const height = n / matte.scale
    if (height > max) break
    let sum = 0
    let worst = 0
    rows.forEach((row, k) => {
      covered[k]! += row(y)
      const share = covered[k]! / n
      sum += share / rows.length
      worst = Math.max(worst, share)
    })
    if (height >= min && worst <= TUBE.coveredDigit && sum <= TUBE.coveredAll) best = height
  }
  return best
}
