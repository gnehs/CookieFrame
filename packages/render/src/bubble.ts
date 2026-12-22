import type { PixelSize } from '@cookieframe/shared'
import type { BubbleClock, Emphasis, Rect, RgbaImage } from '@cookieframe/themes'
import { blur } from './blur'
import { BUBBLE as B, BUBBLE_GLASS as G } from './constants'
import { pane, planesBehind } from './glass'
import type { Tones } from './palette'
import { tubeField, type Tube } from './tube'

/**
 * Fat round digits that lean into each other and light up where they overlap, with frosted dots for
 * the colon. Centre lines are in units of the centre line's height; the pen makes them fat.
 */
type Point = [number, number]
type Line = Point[]

const TURN = Math.PI / 180

/** Part of an oval, in degrees clockwise from the right; slightly squarer than an ellipse. */
function oval(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Line {
  const n = Math.ceil(Math.abs(to - from) / 9)
  const bow = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / B.squareness)
  return Array.from({ length: n + 1 }, (_, i): Point => {
    const t = (from + ((to - from) * i) / n) * TURN
    return [cx + rx * bow(Math.cos(t)), cy + ry * bow(Math.sin(t))]
  })
}

function bezier(p0: Point, p1: Point, p2: Point, p3: Point): Line {
  return Array.from({ length: 15 }, (_, i): Point => {
    const t = i / 14
    const u = 1 - t
    const at = (k: 0 | 1) => u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k]
    return [at(0), at(1)]
  })
}

const SIX: Line[] = [oval(0.32, 0.69, 0.32, 0.31, 0, 360), bezier([0.46, 0], [0.24, 0.17], [0, 0.4], [0, 0.69])]

const DIGITS: Record<string, Line[]> = {
  '0': [oval(0.33, 0.5, 0.33, 0.5, 0, 360)],
  '1': [[[0, 0.22], [0.3, 0], [0.3, 1]]],
  '2': [[...oval(0.31, 0.3, 0.3, 0.3, 172, 378), ...bezier([0.6, 0.39], [0.54, 0.55], [0.22, 0.79], [0, 1]), [0.62, 1]]],
  '3': [
    [...oval(0.3, 0.245, 0.29, 0.245, 178, 450), [0.24, 0.49]],
    [[0.24, 0.49], ...oval(0.31, 0.745, 0.33, 0.255, 270, 535)],
  ],
  '4': [[[0.5, 1], [0.5, 0], [0, 0.71], [0.68, 0.71]]],
  '5': [[[0.56, 0], [0.12, 0], [0.05, 0.47], ...oval(0.31, 0.68, 0.32, 0.32, 222, 528)]],
  '6': SIX,
  '7': [[[0, 0], [0.6, 0], [0.2, 1]]],
  '8': [oval(0.32, 0.235, 0.265, 0.235, 0, 360), oval(0.32, 0.735, 0.32, 0.265, 0, 360)],
  '9': SIX.map((l) => l.map(([x, y]): Point => [0.64 - x, 1 - y])),
}

export interface Bubble {
  /** Every other digit, so that digits on one layer never touch. */
  layers: [Tube, Tube]
  dots: Tube
  /** Columns each digit takes, for the occlusion rules. */
  glyphs: { x0: number; x1: number }[]
  box: Rect
}

/** How far a digit reaches to one side, row by row. */
function edge(lines: Line[], half: number, side: 1 | -1, rows: number, height: number): Float64Array {
  const out = new Float64Array(rows).fill(-Infinity)
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1]!, l[i]!]
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (height / rows)))
      for (let s = 0; s <= steps; s++) {
        const x = a[0] + ((b[0] - a[0]) * s) / steps
        const y = a[1] + ((b[1] - a[1]) * s) / steps
        for (let r = Math.max(0, Math.floor(((y - half) / height) * rows)); r < Math.min(rows, ((y + half) / height) * rows); r++) {
          const dy = ((r + 0.5) / rows) * height - y
          if (Math.abs(dy) < half) out[r] = Math.max(out[r]!, side * x + Math.sqrt(half * half - dy * dy))
        }
      }
    }
  return out
}

const ROWS = 72
/** Room above and below a digit, in digit heights, for what turning and shifting push out. */
const SPILL = 0.25

/** Two numbers from -1 to 1 that look random but are always the same for the same text. */
function scatter(text: string): [number, number] {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return ((h >>> 0) / 0xffffffff) * 2 - 1
  }
  return [next(), next()]
}

export function buildBubble(clock: BubbleClock): Bubble {
  const h = clock.height * B.digit
  const half = (h * B.pen) / 2
  const line = h - 2 * half
  const chars = [...clock.text]
  const digits = chars.filter((c) => c !== ':')
  const colonAfter = chars.indexOf(':') - 1

  const placed: Line[][] = []
  const glyphs: Bubble['glyphs'] = []
  let seam = 0
  let right: Float64Array | null = null
  let turn = 0
  digits.forEach((d, k) => {
    // Drawn from the time up to this digit, so the hour stays put while the minutes change.
    const [spin, shiftY] = scatter(digits.slice(0, k + 1).join(''))
    // Turned against its neighbour, or two digits could end up leaning the same way like italics.
    turn = k === 0 ? Math.sign(spin) || 1 : -turn
    const lean = turn * (B.leanMin + (B.leanMax - B.leanMin) * Math.abs(spin)) * TURN
    const shape = DIGITS[d]!
    const w = Math.max(...shape.flat().map((p) => p[0]))
    const middle = h * (0.5 + SPILL + B.drift * shiftY)
    const turned = shape.map((l) =>
      l.map(([x, y]): Point => {
        const [dx, dy] = [(x - w / 2) * line, (y - 0.5) * line]
        return [dx * Math.cos(lean) - dy * Math.sin(lean), middle + dx * Math.sin(lean) + dy * Math.cos(lean)]
      }),
    )
    const span = h * (1 + 2 * SPILL)
    const left = edge(turned, half, -1, ROWS, span)
    // Moved up to the digit before it until they overlap by the same depth, whatever their shapes.
    let shift = Math.max(...left)
    if (right) {
      const near = Math.max(...right.map((r, i) => r + left[i]!))
      const overlap = k - 1 === colonAfter ? B.colonOverlap : B.overlap
      shift = near - overlap * h
      if (k - 1 === colonAfter) seam = (Math.max(...right) + shift - Math.max(...left)) / 2
    }
    const lines = turned.map((l) => l.map(([x, y]): Point => [x + shift, y]))
    right = edge(lines, half, 1, ROWS, span)
    placed.push(lines)
    glyphs.push({ x0: shift - Math.max(...left), x1: Math.max(...right) })
  })

  const ys = placed.flat(2).map((p) => p[1])
  const top = Math.min(...ys) - half
  const height = Math.max(...ys) + half - top
  const width = Math.max(...glyphs.map((g) => g.x1))
  const { rect } = clock
  const x = clock.align === 'left' ? rect.x : rect.x + rect.w - width
  const y = clock.edge === 'top' ? rect.y : rect.y + rect.h - height
  const box: Rect = { x, y, w: width, h: height }
  const tube = (which: number): Tube => ({
    segments: placed
      .filter((_, k) => k % 2 === which)
      .flat()
      .flatMap((l) => l.slice(1).map((b, i) => ({ a: [l[i]![0] + x, l[i]![1] - top + y] as Point, b: [b[0] + x, b[1] - top + y] as Point, cutA: false, cutB: false }))),
    half,
    dots: [],
    cells: [],
    box,
  })
  const r = h * B.dot
  return {
    layers: [tube(0), tube(1)],
    dots: { segments: [], half: r, dots: B.dots.map((d) => ({ at: [x + seam + d.x * h, y + h * (SPILL + d.y) - top] as Point, r })), cells: [], box },
    glyphs: glyphs.map((g) => ({ x0: Math.floor(g.x0 + x), x1: Math.ceil(g.x1 + x) })),
    box,
  }
}

const cover = (depth: number, scale = 1) => Math.max(0, Math.min(1, depth * scale + 0.5))

/** Solid coverage of the whole clock on the canvas at `scale`, with its digits' columns. */
export function bubbleInk(b: Bubble, size: PixelSize, scale = 1) {
  const w = Math.ceil(size.width * scale)
  const h = Math.ceil(size.height * scale)
  const ink = new Uint8Array(w * h)
  for (const t of [...b.layers, b.dots]) {
    const f = tubeField(t, size, 1 / scale, scale)
    for (let y = 0; y < f.box.h; y++)
      for (let x = 0; x < f.box.w; x++) {
        const o = (y + f.box.y) * w + x + f.box.x
        ink[o] = Math.max(ink[o]!, Math.round(255 * cover(f.depth[y * f.box.w + x]!, scale)))
      }
  }
  const glyphs = b.glyphs.map((g) => ({ x0: Math.max(0, Math.floor(g.x0 * scale)), x1: Math.min(w, Math.ceil(g.x1 * scale)) }))
  return { ink, w, h, glyphs }
}

export interface BubbleInput {
  /** Opaque RGBA of everything behind the clock, full canvas; the dots blur it. */
  backdrop: Uint8Array
  bubble: Bubble
  tones: Tones
  size: PixelSize
  emphasis: Emphasis
}

export function renderBubble({ backdrop, bubble, tones, size, emphasis }: BubbleInput): { image: RgbaImage; box: Rect } {
  const tall = bubble.box.h
  const reach = Math.ceil(tall * B.shadowBlur * 3)
  const [a, b, dots] = [...bubble.layers, bubble.dots].map((t) => tubeField(t, size, reach))
  const { box } = a!
  const { w, h } = box
  const n = w * h

  // Straight colour of digits over the photo, and how much of it is digit.
  const under = [0, 1, 2].map(() => new Float32Array(n))
  const digit = new Float32Array(n)
  const colour = [0, 1, 2].map(() => new Float32Array(n))
  for (let i = 0; i < n; i++) {
    const s = ((((i / w) | 0) + box.y) * size.width + (i % w) + box.x) * 4
    const ca = cover(a!.depth[i]!)
    const cb = cover(b!.depth[i]!)
    const both = ca * cb
    const all = ca + cb - both
    digit[i] = all
    for (let c = 0; c < 3; c++) {
      const v = all ? ((ca - both) * tones.first[c]! + (cb - both) * tones.second[c]! + both * tones.overlap[c]!) / all : 0
      colour[c]![i] = v
      under[c]![i] = backdrop[s + c]! * (1 - all) + v * all
    }
  }
  const soft = under.map((p) => blur(p, w, h, tall * B.frost))
  const solid = digit.map((d, i) => Math.max(d, cover(dots!.depth[i]!)))
  const shade = blur(solid, w, h, tall * B.shadowBlur)

  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const dot = cover(dots!.depth[i]!)
    const on = solid[i]!
    const dark = shade[i]! * B.shadow[emphasis]
    const alpha = on + dark * (1 - on)
    if (alpha <= 0) continue
    for (let c = 0; c < 3; c++) {
      const frosted = soft[c]![i]! + (255 - soft[c]![i]!) * B.milk
      const v = colour[c]![i]! * (1 - dot) + frosted * dot
      data[i * 4 + c] = Math.round((v * on) / alpha)
    }
    data[i * 4 + 3] = Math.round(alpha * 255)
  }
  return { image: { width: w, height: h, data }, box }
}

/**
 * The same clock in coloured glass. Each layer is a pane over the one before it, so where digits
 * overlap the front one bends the edge of the digit behind.
 */
export function renderBubbleGlass(input: BubbleInput & { inFront: Uint8Array | null }): { image: RgbaImage; box: Rect } {
  const { backdrop, bubble, tones, size, emphasis, inFront } = input
  const thick = bubble.layers[0].half * 2
  const reach = Math.ceil(bubble.box.h * B.shadowBlur * 3)
  const parts = [...bubble.layers, bubble.dots]
  const fields = parts.map((t) => tubeField(t, size, reach))
  const { box } = fields[0]!
  const { w, h } = box
  const n = w * h
  const kind = tones.clear ? G.clear : G.digits
  let seen = planesBehind(backdrop, inFront, size, box, thick)
  const solid = new Float32Array(n)
  parts.forEach((part, k) => {
    const { depth } = fields[k]!
    const dots = part === bubble.dots
    const under = dots ? seen.map((p) => blur(p, w, h, bubble.box.h * B.frost)) : seen
    const face = pane(under, fields[k]!, dots ? [255, 255, 255] : k === 0 ? tones.first : tones.second, part.half * 2, dots ? G.dots : kind)
    // A line of shade outside each pane keeps it apart from the one behind.
    const line = Math.max(1, thick * G.outlineWidth)
    seen = seen.map((p, c) =>
      p.map((v, i) => {
        const a = cover(depth[i]!)
        const shade = solid[i]! * G.outline * Math.exp(-Math.max(0, -depth[i]!) / line)
        return v * (1 - shade) * (1 - a) + face[c]![i]! * a
      }),
    )
    for (let i = 0; i < n; i++) solid[i] = Math.max(solid[i]!, cover(depth[i]!))
  })
  const shade = blur(solid, w, h, bubble.box.h * B.shadowBlur)
  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const on = solid[i]!
    // Clear glass has no colour to stand out with, so a dark line runs round it.
    const away = Math.max(0, -Math.max(...fields.map((f) => f.depth[i]!)))
    const line = tones.clear ? G.clearOutline * Math.exp(-away / Math.max(1, thick * G.outlineWidth)) : 0
    const alpha = on + Math.min(1, shade[i]! * B.shadow[emphasis] + line) * (1 - on)
    if (alpha <= 0) continue
    // `seen` already holds the photo under a soft edge, so only the covered share is taken from it.
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round((seen[c]![i]! * on) / alpha)))
    data[i * 4 + 3] = Math.round(alpha * 255)
  }
  return { image: { width: w, height: h, data }, box }
}
