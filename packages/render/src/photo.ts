import { platform } from '#platform'
import type { NormRect, PanelCalibration, PreparedPhoto } from '@cookieframe/shared'
import type { Rect, RgbaImage } from '@cookieframe/themes'
import { MATTE_EDGE, MAX_UPSCALE, SHARPEN_SIGMA } from './constants'
import { pairTarget } from './geometry'

/** Photo pixels for the theme's photo rect, plus the subject matte and cut-out on the same grid. */
export interface PhotoCanvas {
  image: RgbaImage
  /** Gray matte, one byte per pixel of `image`; null when no matte was available or wanted. */
  matte: Uint8Array | null
  /** `image` with alpha = feathered matte and edge colours decontaminated. */
  subject: RgbaImage | null
}

export interface CanvasSpec {
  photo: PreparedPhoto
  paired: PreparedPhoto | null
  pairedCrop: NormRect | null
  rect: Pick<Rect, 'w' | 'h'>
  fit: 'cover' | 'contain'
  crop: NormRect | null
  sharpen: PanelCalibration['sharpen']
  wantMatte: boolean
}

interface Placement {
  src: Uint8Array
  matte: Uint8Array | null
  crop: NormRect | null
  dx: number
  dy: number
  dw: number
  dh: number
}

export function containBox(sw: number, sh: number, rw: number, rh: number) {
  const s = Math.min(rw / sw, rh / sh, MAX_UPSCALE)
  const dw = Math.max(1, Math.round(sw * s))
  const dh = Math.max(1, Math.round(sh * s))
  return { dw, dh, dx: Math.round((rw - dw) / 2), dy: Math.round((rh - dh) / 2) }
}

/** Copies `w` × `h` RGB pixels into RGBA `width` px wide, opaque. */
function paste(rgb: Uint8Array, w: number, h: number, rgba: Uint8Array, width: number, dx: number, dy: number) {
  for (let y = 0; y < h; y++) {
    let s = y * w * 3
    let d = ((dy + y) * width + dx) * 4
    for (const end = d + w * 4; d < end; d += 4, s += 3) {
      rgba[d] = rgb[s]!
      rgba[d + 1] = rgb[s + 1]!
      rgba[d + 2] = rgb[s + 2]!
      rgba[d + 3] = 255
    }
  }
}

export async function buildPhotoCanvas(spec: CanvasSpec): Promise<PhotoCanvas> {
  const sigma = SHARPEN_SIGMA[spec.sharpen]
  const main = await platform.sizeOf(spec.photo.source)
  const matteOf = (p: PreparedPhoto) => (spec.wantMatte ? p.matte : null)
  const matteSrc = matteOf(spec.photo)
  let W = spec.rect.w
  let H = spec.rect.h
  let base: Uint8Array | null = null
  const placements: Placement[] = []

  if (spec.paired) {
    const { w: half } = pairTarget(spec.rect)
    placements.push({ src: spec.photo.source, matte: matteSrc, crop: spec.crop, dx: 0, dy: 0, dw: half, dh: H })
    placements.push({ src: spec.paired.source, matte: matteOf(spec.paired), crop: spec.pairedCrop, dx: W - half, dy: 0, dw: half, dh: H })
    base = new Uint8Array(W * H * 3).fill(12)
  } else if (spec.fit === 'contain') {
    const b = containBox(main.width, main.height, W, H)
    W = b.dw
    H = b.dh
    placements.push({ src: spec.photo.source, matte: matteSrc, crop: null, dx: 0, dy: 0, dw: W, dh: H })
  } else if (spec.crop) {
    placements.push({ src: spec.photo.source, matte: matteSrc, crop: spec.crop, dx: 0, dy: 0, dw: W, dh: H })
  } else {
    const b = containBox(main.width, main.height, W, H)
    base = await platform.backdrop(spec.photo.source, W, H)
    placements.push({ src: spec.photo.source, matte: matteSrc, ...b, crop: null })
  }

  const rgba = new Uint8Array(W * H * 4)
  const matte = placements.some((p) => p.matte) ? new Uint8Array(W * H) : null
  if (base) paste(base, W, H, rgba, W, 0, 0)

  for (const p of placements) {
    const size = p.src === spec.photo.source ? main : await platform.sizeOf(p.src)
    const [rgb, m] = await Promise.all([
      platform.photo(p.src, { crop: p.crop, w: p.dw, h: p.dh, sharpenSigma: sigma }),
      p.matte ? platform.matte(p.matte, { over: size, crop: p.crop, w: p.dw, h: p.dh }) : null,
    ])
    paste(rgb, p.dw, p.dh, rgba, W, p.dx, p.dy)
    if (matte && m) for (let y = 0; y < p.dh; y++) matte.set(m.subarray(y * p.dw, (y + 1) * p.dw), (p.dy + y) * W + p.dx)
  }

  const image = { width: W, height: H, data: rgba }
  return { image, matte, subject: matte ? await cutOut(image, matte) : null }
}

/** Pixels around the matte's edge that a blur of `colourSigma` can see. */
const EDGE_MARGIN = Math.ceil(MATTE_EDGE.colourSigma * 5)

/** The part of the picture around soft matte pixels, or null when there are none. */
function softPart(matte: Uint8Array, w: number, h: number): Rect | null {
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const m = matte[y * w + x]!
      if (m === 0 || m >= MATTE_EDGE.solid) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      y1 = y
    }
  if (x1 < 0) return null
  const x = Math.max(0, x0 - EDGE_MARGIN)
  const y = Math.max(0, y0 - EDGE_MARGIN)
  return { x, y, w: Math.min(w, x1 + 1 + EDGE_MARGIN) - x, h: Math.min(h, y1 + 1 + EDGE_MARGIN) - y }
}

/**
 * §17 hair edges: the photo's edge pixels hold background colour mixed in. Solve
 * I = a·F + (1−a)·B for F with B estimated from nearby pure background, and lean on a
 * blurred pure-foreground estimate where `a` is too small to divide by.
 */
async function cutOut(img: RgbaImage, matte: Uint8Array): Promise<RgbaImage> {
  const E = MATTE_EDGE
  const { width, height } = img
  const out = new Uint8Array(img.data)
  const part = softPart(matte, width, height)
  /** Weighted colour estimate: blur(I·w) / blur(w), which a blur weighted by alpha computes directly. */
  const estimate = ({ x, y, w, h }: Rect, counts: (m: number) => boolean) => {
    const buf = new Uint8Array(w * h * 4)
    for (let r = 0; r < h; r++) {
      const from = (y + r) * width + x
      buf.set(img.data.subarray(from * 4, (from + w) * 4), r * w * 4)
      for (let c = 0; c < w; c++) buf[(r * w + c) * 4 + 3] = counts(matte[from + c]!) ? 255 : 0
    }
    return platform.blurRgba(buf, { width: w, height: h }, E.colourSigma)
  }
  const [feathered, fgEst, bgEst] = await Promise.all([
    platform.blurAlpha(matte, img, Math.max(0.3, E.featherSigma)),
    part && estimate(part, (m) => m >= E.solid),
    part && estimate(part, (m) => m <= E.clear),
  ])
  for (let i = 0; i < matte.length; i++) {
    const fa = feathered[i]!
    const o = i * 4
    out[o + 3] = fa
    if (fa === 0) out[o] = out[o + 1] = out[o + 2] = 0
  }
  if (!part || !fgEst || !bgEst) return { width, height, data: out }
  for (let y = 0; y < part.h; y++)
    for (let x = 0; x < part.w; x++) {
      const i = (y + part.y) * width + x + part.x
      const m = matte[i]!
      if (feathered[i] === 0 || m >= E.solid || m === 0) continue
      const o = i * 4
      const e = (y * part.w + x) * 4
      const a = m / 255
      const hasBg = bgEst[e + 3]! > 8
      const hasFg = fgEst[e + 3]! > 8
      const t = Math.min(1, Math.max(0, (a - 0.15) / 0.6))
      for (let c = 0; c < 3; c++) {
        const I = img.data[o + c]!
        const solved = hasBg ? (I - (1 - a) * bgEst[e + c]!) / Math.max(a, 0.2) : I
        const est = hasFg ? fgEst[e + c]! : solved
        const v = est + (solved - est) * t
        out[o + c] = v < 0 ? 0 : v > 255 ? 255 : v
      }
    }
  return { width, height, data: out }
}
