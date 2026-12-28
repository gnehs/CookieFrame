import type { PixelSize } from '@cookieframe/shared'
import type { Clarity, Emphasis, Rect, RgbaImage } from '@cookieframe/themes'
import { blur, blurWithin } from './blur'
import { CLARITY, GLASS } from './constants'
import { luminanceOf } from './tone'
import { tubeField, type Tube, type TubeField } from './tube'

/**
 * Fills covered pixels from their surroundings (push-pull pyramid). Glass behind the subject must
 * not refract the subject itself, or a smear of it shows beside its outline.
 */
function inpaint(planes: Float32Array[], covered: Float32Array, w: number, h: number): Float32Array[] {
  const fill = (vals: Float32Array[], wt: Float32Array, w: number, h: number): Float32Array[] => {
    if (w <= 2 || h <= 2) return vals
    const w2 = Math.ceil(w / 2)
    const h2 = Math.ceil(h / 2)
    const dw = new Float32Array(w2 * h2)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) dw[(y >> 1) * w2 + (x >> 1)]! += wt[y * w + x]!
    const down = vals.map((v) => {
      const p = new Float32Array(w2 * h2)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) p[(y >> 1) * w2 + (x >> 1)]! += v[y * w + x]! * wt[y * w + x]!
      for (let j = 0; j < p.length; j++) if (dw[j]! > 0) p[j]! /= dw[j]!
      return p
    })
    for (let j = 0; j < dw.length; j++) dw[j] = Math.min(1, dw[j]!)
    // Pixels with full weight keep their value; only the others look at the coarser level.
    if (!wt.some((v) => v < 1)) return vals
    const up = fill(down, dw, w2, h2)
    return vals.map((v, c) => {
      const out = v.slice()
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x
          if (wt[i]! < 1) out[i] = v[i]! * wt[i]! + bilinear(up[c]!, w2, h2, x / 2 - 0.25, y / 2 - 0.25) * (1 - wt[i]!)
        }
      return out
    })
  }
  const weight = new Float32Array(covered.length)
  for (let i = 0; i < weight.length; i++) weight[i] = 1 - covered[i]!
  return fill(planes, weight, w, h)
}

export function bilinear(p: Float32Array, w: number, h: number, x: number, y: number): number {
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

/** What makes one kind of glass differ from another; lengths are shares of the tube's thickness. */
export interface Glass {
  milk: number
  milkEdge: number
  milkMax: number
  contrast: number
  bendZone: number
  bendReach: number
  rim: number
}

/** This glass, and the blur behind it in px, once made more transparent or more matt. */
export function atClarity(glass: Glass, { clear, frosted }: Clarity, thick: number, frost = 0): { glass: Glass; frost: number } {
  const mix = (from: number, to: number, t: number) => from + (to - from) * t
  const milk = mix(glass.milk * mix(1, CLARITY.clearMilk, clear), Math.max(glass.milk, CLARITY.frostedMilk), frosted)
  return {
    glass: {
      ...glass,
      milk,
      milkEdge: Math.max(glass.milkEdge, milk),
      milkMax: mix(mix(glass.milkMax, milk, clear), Math.max(glass.milkMax, CLARITY.frostedMilkMax), frosted),
    },
    frost: mix(frost * (1 - clear), Math.max(frost, thick * CLARITY.frostedBlur), frosted),
  }
}

/** Tint needed over the photo for the tube to stand out, whatever the photo's brightness. */
function milkFor(planes: Float32Array[], depth: Float32Array, tint: number[], glass: Glass): number {
  const mean = [0, 0, 0]
  let n = 0
  for (let i = 0; i < depth.length; i++) {
    if (depth[i]! <= 0) continue
    n++
    for (let c = 0; c < 3; c++) mean[c]! += planes[c]![i]!
  }
  for (let c = 0; c < 3; c++) mean[c]! /= Math.max(1, n)
  const under = luminanceOf(mean)
  let milk = glass.milk
  for (; milk < glass.milkMax; milk += 0.02) {
    const face = luminanceOf(mean.map((v, c) => v + (tint[c]! - v) * milk))
    if ((Math.max(face, under) + 0.05) / (Math.min(face, under) + 0.05) >= glass.contrast) break
  }
  return milk
}

/** The pixels of `box` as float planes, with the subject standing in front filled in from around it. */
export function planesBehind(backdrop: Uint8Array, inFront: Uint8Array | null, size: PixelSize, box: Rect, thick: number): Float32Array[] {
  const { w, h } = box
  const planes = [0, 1, 2].map((c) => {
    const plane = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const s = ((y + box.y) * size.width + box.x) * 4 + c
      for (let x = 0; x < w; x++) plane[y * w + x] = backdrop[s + x * 4]!
    }
    return plane
  })
  if (!inFront) return planes
  const covered = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const s = (y + box.y) * size.width + box.x
    for (let x = 0; x < w; x++) covered[y * w + x] = inFront[s + x]! / 255
  }
  // Grown a little, so the matte's soft edge does not leave a fringe of the subject behind.
  const grown = blur(covered, w, h, Math.max(1.5, thick * 0.15))
  for (let i = 0; i < grown.length; i++) grown[i] = Math.min(1, grown[i]! * 4)
  return inpaint(planes, grown, w, h)
}

/** Share of a pixel that a surface at this depth covers. */
export const cover = (depth: number, scale = 1) => Math.max(0, Math.min(1, depth * scale + 0.5))

/** Widths of a line drawn with `exp(-distance / width)` after which nothing of it is left to see. */
export const FAINT = 16

/** The part of a field's box that its shape covers, in px of that box. */
export function insideOf({ box: { w, h }, depth }: TubeField): Rect {
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (depth[y * w + x]! <= -0.5) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      y1 = y
    }
  return x1 < 0 ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** What the pane shows of `planes` behind it, blurred by `frost`, as far as the glass can look sideways. */
function frosted(planes: Float32Array[], field: TubeField, thick: number, glass: Glass, frost: number): Float32Array[] {
  const { x, y, w, h } = insideOf(field)
  const far = Math.ceil(thick * glass.bendReach * Math.max(...GLASS.dispersion)) + 2
  return planes.map((p) => blurWithin(p, field.box.w, field.box.h, frost, { x: x - far, y: y - far, w: w + 2 * far, h: h + 2 * far }))
}

/** Colour of the glass where the tube is, seen over `behind`; pixels outside it are left at 0. */
function pane(behind: Float32Array[], field: TubeField, tint: number[], thick: number, glass: Glass, frost: number): Float32Array[] {
  const planes = frost ? frosted(behind, field, thick, glass, frost) : behind
  const { box, depth, nx, ny } = field
  const { w, h } = box
  const milk = milkFor(planes, depth, tint, glass)
  const milkEdge = milk + glass.milkEdge - glass.milk
  const rim = Math.max(GLASS.rimMinPx, thick * glass.rim)
  const zone = thick * glass.bendZone
  const out = planes.map((p) => new Float32Array(p.length))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (depth[i]! <= -0.5) continue
      const inside = Math.max(0, depth[i]!)
      const edge = Math.max(0, 1 - inside / zone)
      const bend = thick * glass.bendReach * edge ** 3
      const line = Math.exp(-(((inside - rim * 0.6) / rim) ** 2))
      const lit = line * (GLASS.rimFlat + (GLASS.rimSide - GLASS.rimFlat) * Math.abs(nx[i]!) ** 1.5)
      const veil = milk + (milkEdge - milk) * edge
      for (let c = 0; c < 3; c++) {
        const far = bend * GLASS.dispersion[c]!
        let v = far ? bilinear(planes[c]!, w, h, x + nx[i]! * far, y + ny[i]! * far) : planes[c]![i]!
        v += (tint[c]! - v) * veil
        out[c]![i] = v + (255 - v) * lit
      }
    }
  return out
}

export interface Pane {
  field: TubeField
  tint: number[]
  thick: number
  glass: Glass
  /** Blur of what is behind the pane, in px. */
  frost?: number
}

/**
 * Panes of glass from back to front, each over what the ones before it show. All fields cover the
 * same box, whose pixels are `seen`; the panes are drawn into it.
 */
export function renderPanes(o: {
  seen: Float32Array[]
  panes: Pane[]
  /** Width of the dark line outside a pane, and its strength over the panes behind and over the photo. */
  line: number
  between: number
  around: number
  shadow: { blur: number; strength: number }
}): { image: RgbaImage; box: Rect } {
  const { box } = o.panes[0]!.field
  const { w, h } = box
  const n = w * h
  const { seen } = o
  const [r, g, b] = seen as [Float32Array, Float32Array, Float32Array]
  const solid = new Float32Array(n)
  /** Least distance to any pane, 0 inside. */
  const away = new Float32Array(n).fill(1e6)
  for (const { field, tint, thick, glass, frost } of o.panes) {
    const { depth } = field
    const face = pane(seen, field, tint, thick, glass, frost ?? 0)
    // A line of shade outside each pane keeps it apart from the one behind.
    for (let i = 0; i < n; i++) {
      const d = depth[i]!
      if (o.around) away[i] = Math.min(away[i]!, Math.max(0, -d))
      const a = cover(d)
      const under = solid[i]!
      if (a === 0 && under === 0) continue
      const shade = under && under * o.between * Math.exp(-Math.max(0, -d) / o.line)
      r[i] = r[i]! * (1 - shade) * (1 - a) + face[0]![i]! * a
      g[i] = g[i]! * (1 - shade) * (1 - a) + face[1]![i]! * a
      b[i] = b[i]! * (1 - shade) * (1 - a) + face[2]![i]! * a
      if (a > under) solid[i] = a
    }
  }
  const shade = blur(solid, w, h, o.shadow.blur)
  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const on = solid[i]!
    const line = o.around && o.around * Math.exp(-away[i]! / o.line)
    const alpha = on + Math.min(1, shade[i]! * o.shadow.strength + line) * (1 - on)
    if (alpha <= 0) continue
    // `seen` already holds the photo under a soft edge, so only the covered share is taken from it.
    if (on > 0) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round((seen[c]![i]! * on) / alpha)))
    data[i * 4 + 3] = Math.round(alpha * 255)
  }
  return { image: { width: w, height: h, data }, box }
}

export interface GlassInput {
  /** Opaque RGBA of everything behind the glass, full canvas. */
  backdrop: Uint8Array
  tube: Tube
  field: TubeField
  /** Text colour, 0–255. */
  tint: [number, number, number]
  size: PixelSize
  /** Matte of a subject standing in front of the glass, full canvas; null when nothing does. */
  inFront: Uint8Array | null
  emphasis: Emphasis
  clarity: Clarity
}

/** How far outside the tube its outline and shadow go. */
const glassReach = (tube: Tube) => Math.max(4, tube.half * 2 * GLASS.reach)

/** The tube with room for its outline and shadow. */
export const glassField = (tube: Tube, size: PixelSize) => tubeField(tube, size, glassReach(tube))

/**
 * Draws the tube as clear glass: the photo shows through almost unchanged, only a narrow zone along
 * the edge bends it, and a hairline of light runs down the sides. Returns the glass with its
 * outline and shadow, to be drawn over the backdrop at `box`.
 */
export function renderGlass(input: GlassInput): { image: RgbaImage; box: Rect } {
  const { backdrop, tube, field, tint, size } = input
  const thick = tube.half * 2
  const reach = glassReach(tube)
  const { box, depth } = field
  const { w, h } = box
  const { glass, frost } = atClarity(GLASS, input.clarity, thick)
  const behind = planesBehind(backdrop, input.inFront, size, box, thick)
  const face = pane(behind, field, tint, thick, glass, frost)
  const rim = Math.max(GLASS.rimMinPx, thick * GLASS.rim)
  const outline = GLASS.outline[input.emphasis]
  const shadow = GLASS.shadow[input.emphasis]
  const data = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const d = depth[i]!
    if (d < -reach) continue
    const a = Math.max(0, Math.min(1, d + 0.5))
    const away = Math.max(0, -d)
    const fade = Math.max(0, 1 - away / reach)
    const dark = Math.min(1, outline * Math.exp(-away / (rim * 1.3)) + shadow * fade * fade)
    const out = a + dark * (1 - a)
    if (a > 0) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round((face[c]![i]! * a) / out)))
    data[i * 4 + 3] = Math.round(out * 255)
  }
  return { image: { width: w, height: h, data }, box }
}
