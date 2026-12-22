import type { NormRect } from '@cookieframe/shared'

export interface PixelBox {
  left: number
  top: number
  width: number
  height: number
}

/** The source pixels a normalised crop covers; at least one, never outside. */
export function cropBox(crop: NormRect | null, w: number, h: number): PixelBox {
  if (!crop) return { left: 0, top: 0, width: w, height: h }
  const left = Math.max(0, Math.min(w - 1, Math.round(crop.x * w)))
  const top = Math.max(0, Math.min(h - 1, Math.round(crop.y * h)))
  return {
    left,
    top,
    width: Math.max(1, Math.min(w - left, Math.round(crop.w * w))),
    height: Math.max(1, Math.min(h - top, Math.round(crop.h * h))),
  }
}
