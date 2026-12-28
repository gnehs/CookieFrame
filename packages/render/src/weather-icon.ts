import type { PixelSize } from '@cookieframe/shared'
import type { Clarity, Emphasis, Rect, RgbaImage, WeatherIcon, WeatherKind } from '@cookieframe/themes'
import { blur } from './blur'
import { WEATHER_ICON as K } from './constants'
import { atClarity, cover, planesBehind, renderPanes } from './glass'
import { Lru } from './lru'
import type { TubeField } from './tube'

/**
 * Weather symbols, in the same glass as the bubble clock or in flat colour. Each symbol is a few parts
 * from back to front, and each part is one smooth body given by its distance inwards from the surface.
 */
type Shape = (x: number, y: number) => number

type Material = keyof typeof K.materials
type Part = [material: Material, shape: Shape]

const line = (ax: number, ay: number, bx: number, by: number, r: number): Shape => {
  const [dx, dy] = [bx - ax, by - ay]
  const len2 = dx * dx + dy * dy
  return (x, y) => {
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    const [ex, ey] = [x - ax - dx * t, y - ay - dy * t]
    return r - Math.sqrt(ex * ex + ey * ey)
  }
}
const disc = (x: number, y: number, r: number) => line(x, y, x, y, r)

/** Joins shapes into one; `melt` rounds the crease where they meet. */
const join = (shapes: Shape[], melt = 0): Shape => (x, y) =>
  shapes.reduce((d, s) => {
    const e = s(x, y)
    const near = melt ? Math.max(0, melt - Math.abs(d - e)) / melt : 0
    return Math.max(d, e) + (near * near * melt) / 4
  }, -1e6)

/** Straight-edged outline with its corners rounded by `r`. */
const polygon = (points: [number, number][], r: number): Shape => {
  const sides = points.map((p, i) => [p, points[(i + 1) % points.length]!] as const)
  const edges = sides.map(([a, b]) => line(...a, ...b, 0))
  return (x, y) => {
    let inside = false
    for (const [[ax, ay], [bx, by]] of sides) if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside
    const away = -Math.max(...edges.map((e) => e(x, y)))
    return r + (inside ? away : -away)
  }
}

/** `rays` counts them clockwise from the lower left, so a cloud at the lower right can do without the last three. */
const sun = (x: number, y: number, r: number, rays: 5 | 8): Part => [
  'sun',
  join([
    disc(x, y, r),
    ...Array.from({ length: rays }, (_, i) => {
      const [c, s] = [Math.cos(((i + 3) * Math.PI) / 4) * r, Math.sin(((i + 3) * Math.PI) / 4) * r]
      return line(x + c * 1.52, y + s * 1.52, x + c * 1.74, y + s * 1.74, r * 0.2)
    }),
  ]),
]

/** Crescent open to the upper right. */
const moon = (x: number, y: number, r: number): Part => {
  const [body, bite] = [disc(x, y, r), disc(x + r * 0.52, y - r * 0.42, r * 0.8)]
  const melt = r * 0.16
  return [
    'moon',
    (px, py) => {
      const [a, b] = [body(px, py), -bite(px, py)]
      const near = Math.max(0, melt - Math.abs(a - b)) / melt
      return Math.min(a, b) - (near * near * melt) / 4
    },
  ]
}

/** Cloud `w` wide around `x`, standing on `y`. */
const cloud = (x: number, y: number, w: number, material: Material = 'cloud'): Part => {
  const puff = (dx: number, dy: number, r: number) => disc(x + dx * w, y - dy * w, r * w)
  const base = line(x - w * 0.3, y - w * 0.2, x + w * 0.3, y - w * 0.2, w * 0.2)
  const outline = join([base, puff(-0.17, 0.34, 0.185), puff(0.1, 0.39, 0.255)], w * 0.07)
  // Discs within the outline fill it where the puffs meet, or their edges would show as creases.
  return [material, join([outline, puff(-0.18, 0.24, 0.21), puff(-0.04, 0.26, 0.235), puff(0.13, 0.26, 0.24)])]
}

const fall = (x: number, y: number, length: number, r: number): Shape => line(x + length * 0.2, y, x - length * 0.2, y + length, r)

const flake = (x: number, y: number, r: number): Shape =>
  join([0, 1, 2].map((i) => {
    const [c, s] = [Math.cos((i * Math.PI) / 3 + Math.PI / 6) * r, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * r]
    return line(x - c, y - s, x + c, y + s, r * 0.3)
  }))

const over = cloud(0.5, 0.64, 0.88)

/** In a unit square. */
const SYMBOLS: Record<WeatherKind, Part[]> = {
  'clear-day': [sun(0.5, 0.5, 0.255, 8)],
  'clear-night': [moon(0.48, 0.52, 0.39)],
  'fair-day': [sun(0.43, 0.45, 0.23, 5), cloud(0.64, 0.88, 0.68)],
  'fair-night': [moon(0.41, 0.44, 0.35), cloud(0.64, 0.88, 0.68)],
  'partly-day': [sun(0.36, 0.38, 0.185, 5), cloud(0.55, 0.89, 0.84)],
  'partly-night': [moon(0.34, 0.35, 0.27), cloud(0.55, 0.89, 0.84)],
  overcast: [cloud(0.69, 0.6, 0.58, 'far'), cloud(0.45, 0.87, 0.86)],
  drizzle: [['rain', join([[0.3, 0.75], [0.53, 0.75], [0.76, 0.75], [0.4, 0.9], [0.63, 0.9]].map(([x, y]) => fall(x!, y!, 0.045, 0.043)))], over],
  rain: [['rain', join([0.28, 0.52, 0.76].map((x) => fall(x, 0.765, 0.16, 0.05)))], over],
  thunder: [over, ['bolt', polygon([[0.58, 0.45], [0.36, 0.76], [0.5, 0.76], [0.44, 0.96], [0.68, 0.65], [0.54, 0.65]], 0.035)]],
  snow: [['snow', join([flake(0.25, 0.8, 0.09), flake(0.51, 0.87, 0.09), flake(0.77, 0.8, 0.09)])], over],
  fog: [cloud(0.5, 0.6, 0.82), ['fog', join([line(0.16, 0.735, 0.72, 0.735, 0.05), line(0.3, 0.9, 0.86, 0.9, 0.05)])]],
}

function field(shape: Shape, at: Rect, box: Rect): TubeField {
  const { w, h } = box
  const depth = new Float32Array(w * h)
  const nx = new Float32Array(w * h)
  const ny = new Float32Array(w * h)
  const unit = at.h
  const step = 0.5 / unit
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const px = (x + box.x + 0.5 - at.x) / unit
      const py = (y + box.y + 0.5 - at.y) / unit
      const d = shape(px, py) * unit
      depth[i] = d
      // Nothing outside the shape asks which way it lies.
      if (d <= -0.5) continue
      const dx = shape(px + step, py) - shape(px - step, py)
      const dy = shape(px, py + step) - shape(px, py - step)
      const len = Math.hypot(dx, dy)
      if (len > 1e-9) {
        nx[i] = dx / len
        ny[i] = dy / len
      }
    }
  return { box, depth, nx, ny }
}

interface PartField {
  material: Material
  field: TubeField
}

/** The same symbol stands in the same place for hours, and its shape is most of the work. */
const shapes = new Lru<PartField[]>(() => 8)

const fieldsOf = ({ rect, kind }: WeatherIcon, box: Rect) =>
  shapes.get(JSON.stringify([kind, rect, box]), () => SYMBOLS[kind].map(([material, shape]) => ({ material, field: field(shape, rect, box) })))

interface Drawing {
  icon: WeatherIcon
  size: PixelSize
  emphasis: Emphasis
}

function boxOf({ icon: { rect }, size }: Drawing): Rect {
  const reach = Math.ceil(rect.h * K.shadowBlur * 3)
  const x = Math.max(0, Math.floor(rect.x - reach))
  const y = Math.max(0, Math.floor(rect.y - reach))
  return { x, y, w: Math.min(size.width, Math.ceil(rect.x + rect.w + reach)) - x, h: Math.min(size.height, Math.ceil(rect.y + rect.h + reach)) - y }
}

/** Draws the symbol in glass over `backdrop`, the opaque RGBA of the whole canvas. */
export function renderGlassIcon(o: Drawing & { backdrop: Uint8Array; clarity: Clarity }): { image: RgbaImage; box: Rect } {
  const { rect } = o.icon
  const box = boxOf(o)
  return renderPanes({
    seen: planesBehind(o.backdrop, null, o.size, box, 0),
    panes: fieldsOf(o.icon, box).map(({ material, field }) => {
      const m = K.materials[material]
      const thick = m.thick * rect.h
      return { field, tint: [...m.tint], thick, ...atClarity(m.glass, o.clarity, thick, m.frost * rect.h) }
    }),
    line: Math.max(1, rect.h * K.outlineWidth),
    between: K.between,
    around: K.around,
    shadow: { blur: rect.h * K.shadowBlur, strength: K.shadow[o.emphasis] },
  })
}

/** Draws the same symbol in flat colours, with the soft shadow that text has. */
export function renderFlatIcon(o: Drawing): { image: RgbaImage; box: Rect } {
  const { rect } = o.icon
  const box = boxOf(o)
  const n = box.w * box.h
  const solid = new Float32Array(n)
  // Premultiplied, so soft edges of one part over another mix without a dark seam.
  const colour = [0, 1, 2].map(() => new Float32Array(n))
  for (const { material, field } of fieldsOf(o.icon, box)) {
    const { flat } = K.materials[material]
    const { depth } = field
    for (let i = 0; i < n; i++) {
      const a = cover(depth[i]!)
      for (let c = 0; c < 3; c++) colour[c]![i] = colour[c]![i]! * (1 - a) + flat[c]! * a
      solid[i] = solid[i]! * (1 - a) + a
    }
  }
  const shade = blur(solid, box.w, box.h, rect.h * K.shadowBlur)
  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const alpha = solid[i]! + shade[i]! * K.shadow[o.emphasis] * (1 - solid[i]!)
    if (alpha <= 0) continue
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(colour[c]![i]! / alpha)
    data[i * 4 + 3] = Math.round(alpha * 255)
  }
  return { image: { width: box.w, height: box.h, data }, box }
}
