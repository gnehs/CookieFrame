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
  if (base) for (let i = 0, j = 0; i < W * H; i++, j += 3) rgba.set([base[j]!, base[j + 1]!, base[j + 2]!, 255], i * 4)

  for (const p of placements) {
    const size = p.src === spec.photo.source ? main : await platform.sizeOf(p.src)
    const [rgb, m] = await Promise.all([
      platform.photo(p.src, { crop: p.crop, w: p.dw, h: p.dh, sharpenSigma: sigma }),
      p.matte ? platform.matte(p.matte, { over: size, crop: p.crop, w: p.dw, h: p.dh }) : null,
    ])
    for (let y = 0; y < p.dh; y++) {
      for (let x = 0; x < p.dw; x++) {
        const s = y * p.dw + x
        const d = (p.dy + y) * W + p.dx + x
        rgba[d * 4] = rgb[s * 3]!
        rgba[d * 4 + 1] = rgb[s * 3 + 1]!
        rgba[d * 4 + 2] = rgb[s * 3 + 2]!
        rgba[d * 4 + 3] = 255
        if (matte && m) matte[d] = m[s]!
      }
    }
  }

  const image = { width: W, height: H, data: rgba }
  return { image, matte, subject: matte ? await cutOut(image, matte) : null }
}

/** Weighted colour estimate: blur(I·w) / blur(w), which a blur weighted by alpha computes directly. */
function weightedBlur(img: RgbaImage, weight: (m: number) => number, matte: Uint8Array): Promise<Uint8Array> {
  const buf = new Uint8Array(img.data)
  for (let i = 0; i < matte.length; i++) buf[i * 4 + 3] = weight(matte[i]!)
  return platform.blurRgba(buf, img, MATTE_EDGE.colourSigma)
}

/**
 * §17 hair edges: the photo's edge pixels hold background colour mixed in. Solve
 * I = a·F + (1−a)·B for F with B estimated from nearby pure background, and lean on a
 * blurred pure-foreground estimate where `a` is too small to divide by.
 */
async function cutOut(img: RgbaImage, matte: Uint8Array): Promise<RgbaImage> {
  const E = MATTE_EDGE
  const { width, height } = img
  const feathered = await platform.blurAlpha(matte, img, Math.max(0.3, E.featherSigma))
  const [fgEst, bgEst] = await Promise.all([
    weightedBlur(img, (m) => (m >= E.solid ? 255 : 0), matte),
    weightedBlur(img, (m) => (m <= E.clear ? 255 : 0), matte),
  ])
  const out = new Uint8Array(width * height * 4)
  for (let i = 0; i < matte.length; i++) {
    const m = matte[i]!
    const o = i * 4
    const fa = feathered[i]!
    out[o + 3] = fa
    if (fa === 0) continue
    if (m >= E.solid || m === 0) {
      out[o] = img.data[o]!
      out[o + 1] = img.data[o + 1]!
      out[o + 2] = img.data[o + 2]!
      continue
    }
    const a = m / 255
    const hasBg = bgEst[o + 3]! > 8
    const hasFg = fgEst[o + 3]! > 8
    const t = Math.min(1, Math.max(0, (a - 0.15) / 0.6))
    for (let c = 0; c < 3; c++) {
      const I = img.data[o + c]!
      const solved = hasBg ? (I - (1 - a) * bgEst[o + c]!) / Math.max(a, 0.2) : I
      const est = hasFg ? fgEst[o + c]! : solved
      const v = est + (solved - est) * t
      out[o + c] = v < 0 ? 0 : v > 255 ? 255 : v
    }
  }
  return { width, height, data: out }
}
