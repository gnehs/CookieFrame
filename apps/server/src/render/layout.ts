import sharp from 'sharp'
import type {
  ClockAnchor,
  DeviceSettings,
  Layout,
  NormRect,
  PhotoMeta,
  PixelSize,
  PreparedPhoto,
  ThemeId,
  ThemeOptions,
} from '@cookieframe/shared'
import { themes, zonedParts, type Rect } from '@cookieframe/themes'
import { LAYOUT_WEIGHTS as LW, MAX_UPSCALE, MIN_CROP_KEEP, PAIR_GAP } from './constants'
import { designSize, intersectArea, placementFor, sourceToCanvas, type Placement } from './geometry'
import { alphaOf, checkOcclusion } from './occlusion'
import { themeProps } from './props'
import { renderRgba, toLayer } from './takumi'

export interface LayoutInput {
  size: PixelSize
  rotation: DeviceSettings['rotation']
  theme: ThemeId
  options: ThemeOptions
  photo: PreparedPhoto
  /** Candidate for the second half of a side-by-side pair (classic, landscape canvas). */
  pairedPhoto?: PreparedPhoto | null
  timeZone?: string
}

const ANCHORS: ClockAnchor[] = ['top-center', 'top-left', 'top-right']
/** Scoring grid: canvas px per cell. */
const GRID = 4
const MATTE_PROBE_LONG_SIDE = 512

async function orientedSize(src: Uint8Array): Promise<PixelSize> {
  const m = await sharp(src).metadata()
  const swap = (m.orientation ?? 1) >= 5
  return { width: swap ? m.height! : m.width!, height: swap ? m.width! : m.height! }
}

interface MatteProbe {
  data: Uint8Array
  width: number
  height: number
}

async function matteProbe(matte: Uint8Array): Promise<MatteProbe> {
  const { data, info } = await sharp(matte)
    .greyscale()
    .resize(MATTE_PROBE_LONG_SIDE, MATTE_PROBE_LONG_SIDE, { fit: 'inside' })
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data: new Uint8Array(data), width: info.width, height: info.height }
}

function matteBox(m: MatteProbe): NormRect | null {
  let x0 = m.width, y0 = m.height, x1 = -1, y1 = -1
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++)
      if (m.data[y * m.width + x]! >= 128) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  return { x: x0 / m.width, y: y0 / m.height, w: (x1 - x0 + 1) / m.width, h: (y1 - y0 + 1) / m.height }
}

/** Candidate crops for `aspect` (w/h in source px), or [] when §7.2 says show the whole photo. */
export function candidateCrops(source: PixelSize, target: Pick<Rect, 'w' | 'h'>): NormRect[] {
  const aspect = target.w / target.h
  const srcAspect = source.width / source.height
  const fullW = srcAspect > aspect ? source.height * aspect : source.width
  const fullH = fullW / aspect
  const kept = (fullW * fullH) / (source.width * source.height)
  const out: NormRect[] = []
  for (const z of [1, 0.85, 0.72]) {
    const cw = fullW * z
    const ch = fullH * z
    if (kept * z * z < MIN_CROP_KEEP || target.w / cw > MAX_UPSCALE) continue
    const nx = cw < source.width - 1 ? 11 : 1
    const ny = ch < source.height - 1 ? (z === 1 ? 11 : 5) : 1
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const x = nx === 1 ? (source.width - cw) / 2 : ((source.width - cw) * i) / (nx - 1)
        const y = ny === 1 ? (source.height - ch) / 2 : ((source.height - ch) * j) / (ny - 1)
        out.push({ x: x / source.width, y: y / source.height, w: cw / source.width, h: ch / source.height })
      }
  }
  return out
}

/** §7.2 focus priority: named faces, then any faces, then the matte subject, then the centre. */
function focusScore(meta: PhotoMeta, probe: MatteProbe | null, subject: NormRect | null) {
  const named = meta.faces.filter((f) => f.personName.trim())
  const faces = named.length ? named : meta.faces
  if (faces.length) {
    const cx = faces.reduce((s, f) => s + f.box.x + f.box.w / 2, 0) / faces.length
    return (crop: NormRect) => {
      let s = 0
      for (const f of faces) s += intersectArea(f.box, crop) / (f.box.w * f.box.h)
      // Composition: faces pulled toward the crop's horizontal centre.
      const off = Math.abs((cx - crop.x) / crop.w - 0.5)
      return s / faces.length - LW.faceOffCentre * off
    }
  }
  if (probe && subject) {
    return (crop: NormRect) => intersectArea(subject, crop) / (subject.w * subject.h)
  }
  return (crop: NormRect) => {
    const dx = crop.x + crop.w / 2 - 0.5
    const dy = crop.y + crop.h / 2 - 0.5
    return 1 - Math.min(1, Math.hypot(dx, dy) / 0.5)
  }
}

/** Ink and matte resampled onto a coarse grid for scoring. */
function gridMatte(probe: MatteProbe, placement: Placement, rect: Rect, design: PixelSize) {
  const gw = Math.ceil(design.width / GRID)
  const gh = Math.ceil(design.height / GRID)
  const out = new Uint8Array(gw * gh)
  const { src, dst } = placement
  for (let gy = 0; gy < gh; gy++) {
    const y = gy * GRID + GRID / 2 - rect.y - dst.y
    if (y < 0 || y >= dst.h) continue
    const v = src.y + (y / dst.h) * src.h
    const py = Math.min(probe.height - 1, Math.floor(v * probe.height))
    for (let gx = 0; gx < gw; gx++) {
      const x = gx * GRID + GRID / 2 - rect.x - dst.x
      if (x < 0 || x >= dst.w) continue
      const u = src.x + (x / dst.w) * src.w
      const px = Math.min(probe.width - 1, Math.floor(u * probe.width))
      out[gy * gw + gx] = probe.data[py * probe.width + px]!
    }
  }
  return out
}

function gridInk(alpha: Uint8Array, design: PixelSize) {
  const gw = Math.ceil(design.width / GRID)
  const gh = Math.ceil(design.height / GRID)
  const out = new Uint8Array(gw * gh)
  for (let y = 0; y < design.height; y++)
    for (let x = 0; x < design.width; x++) {
      const a = alpha[y * design.width + x]!
      const g = Math.floor(y / GRID) * gw + Math.floor(x / GRID)
      if (a > out[g]!) out[g] = a
    }
  return { ink: out, gw, gh }
}

function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || !b) return a ?? b
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

function inkBox(alpha: Uint8Array, design: PixelSize): Rect | null {
  let x0 = design.width, y0 = design.height, x1 = -1, y1 = -1
  for (let y = 0; y < design.height; y += 2)
    for (let x = 0; x < design.width; x += 2)
      if (alpha[y * design.width + x]! >= 128) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

function atLocalTime(timeZone: string, hour: number, minute: number): Date {
  const probe = new Date('2026-01-01T12:00:00Z')
  const p = zonedParts(probe, timeZone)
  return new Date(probe.getTime() + (hour * 60 + minute - (p.hour * 60 + p.minute)) * 60_000)
}

/**
 * Clock faces the layout must survive. The position is fixed per photo while digits change every
 * minute (§8.3), so occlusion is scored over narrow (1), wide (0, 8) and mixed digit shapes.
 */
const SAMPLE_TIMES: [number, number][] = [
  [10, 8],
  [11, 11],
  [20, 48],
  [23, 59],
  [16, 37],
]

/** §7.2 + §8.3: choose crop, side-by-side pairing and clock anchor for photo × device × theme. */
export async function computeLayout(input: LayoutInput): Promise<Layout> {
  const theme = themes[input.theme]
  const design = designSize(input.size, input.rotation)
  const rect = theme.photoRect(design, input.options)
  const fallback: Layout = { crop: null, pairedAssetId: null, clockAnchor: 'top-center', occlusionAllowed: false }
  if (!rect) return fallback

  const source = await orientedSize(input.photo.source)
  let target: Pick<Rect, 'w' | 'h'> = rect
  let pairedAssetId: string | null = null
  const paired = input.pairedPhoto
  if (theme.id === 'classic' && paired && rect.w > rect.h && source.height > source.width) {
    const ps = await orientedSize(paired.source)
    if (ps.height > ps.width) {
      pairedAssetId = paired.meta.assetId
      target = pairTarget(rect)
    }
  }

  const useMatte = theme.needsMatte && input.photo.matte !== null && !pairedAssetId
  const probe = useMatte ? await matteProbe(input.photo.matte!) : null
  const subject = probe ? matteBox(probe) : null
  const focus = focusScore(input.photo.meta, probe, subject)

  const crops: (NormRect | null)[] =
    theme.photoFit === 'contain' ? [null] : candidateCrops(source, target)
  if (crops.length === 0) crops.push(null)

  const anchors = theme.usesClockAnchor ? ANCHORS : (['top-center'] as ClockAnchor[])
  const timeZone = input.timeZone ?? process.env.TZ ?? 'Asia/Taipei'

  // Clock ink per anchor and sample time does not depend on the crop: render each once.
  const inks = new Map<ClockAnchor, { grids: ReturnType<typeof gridInk>[]; box: Rect | null }>()
  if (theme.usesClockAnchor || useMatte) {
    for (const anchor of anchors) {
      const grids: ReturnType<typeof gridInk>[] = []
      let box: Rect | null = null
      for (const [h, m] of SAMPLE_TIMES) {
        const req = { now: atLocalTime(timeZone, h, m), timeZone, options: input.options, weather: null, events: [], notification: null }
        const layer = await toLayer(
          theme.behind(themeProps(req, design, { photo: null, photoRect: rect, meta: input.photo.meta, clockAnchor: anchor })),
        )
        if (!layer) break
        const alpha = alphaOf(await renderRgba(layer, design))
        grids.push(gridInk(alpha, design))
        box = unionRect(box, inkBox(alpha, design))
      }
      if (grids.length) inks.set(anchor, { grids, box })
    }
  }

  let best = { score: -Infinity, layout: fallback }
  for (const crop of crops) {
    const placement = placementFor(crop, source, target)
    const kept = crop ? crop.w * crop.h : 1
    const base = LW.focus * (crop ? focus(crop) : 1) + LW.kept * kept
    const faces = input.photo.meta.faces.map((f) => sourceToCanvas(f.box, placement, rect))
    const matteGrid = probe ? gridMatte(probe, placement, rect, design) : null
    for (const anchor of anchors) {
      const ink = inks.get(anchor)
      let score = base
      let passRate = 0
      if (ink && matteGrid) {
        let sweet = 0
        for (const g of ink.grids) {
          const v = checkOcclusion(g.ink, matteGrid, g.gw, g.gh)
          if (!v.ok) continue
          passRate += 1 / ink.grids.length
          sweet += (1 - Math.min(1, Math.abs(v.stats.overall - LW.sweetSpot) / LW.sweetSpot)) / ink.grids.length
        }
        score += LW.occlusionPass * passRate + LW.occlusionSweetSpot * sweet
      }
      // Minutes that fail put the clock on top, so faces under it cost in proportion.
      if (ink?.box && passRate < 1) {
        const covered = faces.reduce((s, f) => s + intersectArea(f, ink.box!) / Math.max(1, f.w * f.h), 0)
        score -= LW.faceUnderClock * Math.min(1, covered) * (1 - passRate)
      }
      const allowed = passRate >= LW.minPassRate
      if (score > best.score)
        best = { score, layout: { crop, pairedAssetId, clockAnchor: anchor, occlusionAllowed: allowed } }
    }
  }
  return best.layout
}

/** Best crop by focus alone (no clock), e.g. for the second photo of a pair. Null = show whole. */
export async function chooseCrop(photo: PreparedPhoto, target: Pick<Rect, 'w' | 'h'>): Promise<NormRect | null> {
  const source = await orientedSize(photo.source)
  const focus = focusScore(photo.meta, null, null)
  let best: { s: number; crop: NormRect | null } = { s: -Infinity, crop: null }
  for (const crop of candidateCrops(source, target)) {
    const s = LW.focus * focus(crop) + LW.kept * crop.w * crop.h
    if (s > best.s) best = { s, crop }
  }
  return best.crop
}

export function pairTarget(rect: Pick<Rect, 'w' | 'h'>): Pick<Rect, 'w' | 'h'> {
  const gap = Math.round((PAIR_GAP * Math.min(rect.w, rect.h)) / 1000)
  return { w: Math.floor((rect.w - gap) / 2), h: rect.h }
}
