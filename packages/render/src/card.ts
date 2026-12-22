import type { PixelSize } from '@cookieframe/shared'
import type { Clarity, Rect, RgbaImage } from '@cookieframe/themes'
import { blur } from './blur'
import { CARD_GLASS as C, GLASS } from './constants'
import { bilinear, cover, planesBehind } from './glass'
import { luminanceOf } from './tone'

type Rgb = [number, number, number]

const lumaOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Distance inwards from the edge of a rounded rectangle, and the direction that leads there. */
function inwards(x: number, y: number, r: Rect, radius: number): [depth: number, nx: number, ny: number] {
  const [px, py] = [x - r.x - r.w / 2, y - r.y - r.h / 2]
  const [qx, qy] = [Math.abs(px) - r.w / 2 + radius, Math.abs(py) - r.h / 2 + radius]
  const [sx, sy] = [-Math.sign(px), -Math.sign(py)]
  if (qx > 0 && qy > 0) {
    const d = Math.hypot(qx, qy)
    return [radius - d, (sx * qx) / d, (sy * qy) / d]
  }
  return qx > qy ? [radius - qx, sx, 0] : [radius - qy, 0, sy]
}

/** How much of the photo's light to let through for `text` to read on nearly all of the face. */
function dimming(faces: Rgb[], text: Rgb): number {
  const light = luminanceOf(text) + 0.05
  const bright = faces.map((c) => [luminanceOf(c), c] as const).sort((a, b) => a[0] - b[0])[Math.floor((faces.length - 1) * C.bright)]![1]
  let keep = 1
  while (keep > 0.2 && light / (luminanceOf(bright.map((v) => v * keep)) + 0.05) < C.contrast) keep -= 0.02
  return keep
}

export interface CardInput {
  /** Opaque RGBA of everything behind the card, full canvas. */
  backdrop: Uint8Array
  size: PixelSize
  rect: Rect
  radius: number
  /** Colour of the text that has to read on it, 0–255. */
  text: Rgb
  clarity: Clarity
}

/**
 * A card of the same glass as the clock: a flat face that shows the photo as it is or frosted, inside
 * a bevel that bends it, with light on two opposite corners. Returned with its shadow, for `box`.
 */
export function renderCard({ backdrop, size, rect, radius, text, clarity }: CardInput): { image: RgbaImage; box: Rect } {
  const reach = Math.ceil(radius * C.shadowBlur * 3)
  const x0 = Math.max(0, Math.floor(rect.x - reach))
  const y0 = Math.max(0, Math.floor(rect.y - reach))
  const box: Rect = { x: x0, y: y0, w: Math.min(size.width, Math.ceil(rect.x + rect.w + reach)) - x0, h: Math.min(size.height, Math.ceil(rect.y + rect.h + reach)) - y0 }
  const { w, h } = box
  const end = clarity.clear > 0 ? C.clear : C.frosted
  const t = Math.max(clarity.clear, clarity.frosted)
  const look = (k: keyof typeof C.middle) => C.middle[k] + (end[k] - C.middle[k]) * t
  const [frost, mix, saturate, veil] = [look('blur') * radius, look('mix'), look('saturate'), look('veil')]

  const sharp = planesBehind(backdrop, null, size, box, 0)
  const seen = frost > 0.3 ? sharp.map((p) => blur(p, w, h, frost)) : sharp
  const bevel = radius * C.bevel
  const rim = Math.max(GLASS.rimMinPx, radius * C.rim)
  const n = w * h
  const solid = new Float32Array(n)
  const lit = new Float32Array(n)
  const away = new Float32Array(n)
  const face = [0, 1, 2].map(() => new Float32Array(n))
  const faces: Rgb[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const [depth, nx, ny] = inwards(x + box.x + 0.5, y + box.y + 0.5, rect, radius)
      away[i] = Math.max(0, -depth)
      if (depth <= -0.5) continue
      solid[i] = cover(depth)
      const inside = Math.max(0, depth)
      const bend = radius * C.bend * Math.max(0, 1 - inside / bevel) ** 3
      const [r, g, b] = seen.map((p, c) => bilinear(p, w, h, x + nx * bend * GLASS.dispersion[c]!, y + ny * bend * GLASS.dispersion[c]!)) as Rgb
      const luma = lumaOf(r, g, b)
      const colour = [r, g, b].map((v, c) => {
        const vivid = Math.max(0, Math.min(255, luma + (v - luma) * saturate))
        const v2 = vivid + (C.tint[c]! - vivid) * mix
        return v2 + (255 - v2) * veil
      }) as Rgb
      for (let c = 0; c < 3; c++) face[c]![i] = colour[c]!
      if (x % 4 === 0 && y % 4 === 0 && inside > 0) faces.push(colour)
      // The light stands at the upper left; it also leaves through the corner across from it.
      const facing = Math.abs(nx * 0.55 + ny * 0.835)
      lit[i] = Math.exp(-(((inside - rim * 0.6) / rim) ** 2)) * (C.rimFlat + C.rimLit * facing ** 3)
    }

  const keep = dimming(faces, text)
  const shade = blur(solid, w, h, radius * C.shadowBlur)
  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const on = solid[i]!
    const alpha = on + Math.min(1, shade[i]! * C.shadow + C.outline * Math.exp(-away[i]! / rim)) * (1 - on)
    if (alpha <= 0) continue
    for (let c = 0; c < 3; c++) {
      const v = face[c]![i]! * keep
      data[i * 4 + c] = Math.round(((v + (255 - v) * lit[i]!) * on) / alpha)
    }
    data[i * 4 + 3] = Math.round(alpha * 255)
  }
  return { image: { width: w, height: h, data }, box }
}
