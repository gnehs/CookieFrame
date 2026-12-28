import type { DeviceSettings, NormRect, PixelSize, ThemeId, ThemeOptions } from '@cookieframe/shared'
import { themes, type Rect } from '@cookieframe/themes'
import { MAX_UPSCALE, PAIR_GAP } from './constants'

/** Canvas the theme draws on: the device size, swapped when the panel is mounted sideways. */
export function designSize(size: PixelSize, rotation: DeviceSettings['rotation']): PixelSize {
  return rotation === 90 || rotation === 270 ? { width: size.height, height: size.width } : size
}

/** Whether `theme` has room on this canvas for two portraits side by side. */
export function hasRoomForPair(theme: ThemeId, canvas: PixelSize, options: ThemeOptions): boolean {
  const rect = themes[theme].pairsPortraits ? themes[theme].photoRect(canvas, options) : null
  return rect !== null && rect.w > rect.h
}

/** One half of a side-by-side pair: the first stands at the rect's left edge, the second at its right. */
export function pairTarget(rect: Pick<Rect, 'w' | 'h'>): Pick<Rect, 'w' | 'h'> {
  const gap = Math.round((PAIR_GAP * Math.min(rect.w, rect.h)) / 1000)
  return { w: Math.floor((rect.w - gap) / 2), h: rect.h }
}

/** Where the source photo lands inside the photo rect (rect-local px), and which part of it. */
export interface Placement {
  /** Source region, normalised. */
  src: NormRect
  /** Destination inside the rect, px. */
  dst: Rect
}

export function placementFor(
  crop: NormRect | null,
  source: PixelSize,
  rect: Pick<Rect, 'w' | 'h'>,
): Placement {
  if (crop) return { src: crop, dst: { x: 0, y: 0, w: rect.w, h: rect.h } }
  const s = Math.min(rect.w / source.width, rect.h / source.height, MAX_UPSCALE)
  const w = Math.round(source.width * s)
  const h = Math.round(source.height * s)
  return {
    src: { x: 0, y: 0, w: 1, h: 1 },
    dst: { x: Math.round((rect.w - w) / 2), y: Math.round((rect.h - h) / 2), w, h },
  }
}

/** A crop for `rect` grown upwards by `rise` canvas px, at the same scale. */
export function growUp(crop: NormRect, rect: Pick<Rect, 'h'>, rise: number): NormRect {
  const by = (rise * crop.h) / rect.h
  return { ...crop, y: crop.y - by, h: crop.h + by }
}

/** Room above `rect` that the photo still covers when `crop` fills the rect. */
export function roomAbove(crop: NormRect, rect: Rect): number {
  return Math.min(rect.y, Math.floor((crop.y * rect.h) / crop.h + 1e-6))
}

/** Maps a normalised source box to canvas px through a placement at `rect`. */
export function sourceToCanvas(box: NormRect, p: Placement, rect: Rect): Rect {
  const sx = p.dst.w / p.src.w
  const sy = p.dst.h / p.src.h
  return {
    x: rect.x + p.dst.x + (box.x - p.src.x) * sx,
    y: rect.y + p.dst.y + (box.y - p.src.y) * sy,
    w: box.w * sx,
    h: box.h * sy,
  }
}

/** The other way round: canvas px to a normalised source box, which may reach outside the photo. */
export function canvasToSource(box: Rect, p: Placement, rect: Rect): NormRect {
  const sx = p.src.w / p.dst.w
  const sy = p.src.h / p.dst.h
  return { x: p.src.x + (box.x - rect.x - p.dst.x) * sx, y: p.src.y + (box.y - rect.y - p.dst.y) * sy, w: box.w * sx, h: box.h * sy }
}

export function intersectArea(a: NormRect, b: NormRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
