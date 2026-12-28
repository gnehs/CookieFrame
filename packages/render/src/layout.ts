import { platform } from '#platform'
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
import { CROP_ZOOMS, LAYOUT_WEIGHTS as LW, MAX_UPSCALE, MIN_CROP_KEEP, POP_OUT_MAX_WIDTH, SUBJECT } from './constants'
import { canvasToSource, designSize, growUp, hasRoomForPair, intersectArea, pairTarget, placementFor, roomAbove, sourceToCanvas, type Placement } from './geometry'
import { buildTube, fitHeight, tubeInk } from './tube'
import { bubbleInk, buildBubble } from './bubble'
import { inkShape, judgeOcclusion, planeAlpha, subjectShare, type InkShape } from './occlusion'
import { themeProps } from './props'
import { layerKey, renderRgba, toLayer } from './layer'
import { Lru } from './lru'

export interface LayoutInput {
  size: PixelSize
  rotation: DeviceSettings['rotation']
  theme: ThemeId
  options: ThemeOptions
  photo: PreparedPhoto
  /** Candidate for the second half of a side-by-side pair. */
  pairedPhoto?: PreparedPhoto | null
  timeZone?: string
}

/** Scoring grid: canvas px per cell. */
const GRID = 4
const MATTE_PROBE_LONG_SIDE = 512

interface MatteProbe {
  data: Uint8Array
  width: number
  height: number
}


/** Matte resampled for crop scoring: integral images of subject mass, whole and head band only. */
interface Subject {
  width: number
  height: number
  mask: Uint8Array
  mass: Float64Array
  head: Float64Array
  total: number
  headTotal: number
  box: NormRect
}

interface Probed {
  probe: MatteProbe
  subject: Subject | null
}

const probed = new WeakMap<Uint8Array, Promise<Probed>>()

function probeOf(matte: Uint8Array): Promise<Probed> {
  let hit = probed.get(matte)
  if (!hit) {
    hit = platform.matteProbe(matte, MATTE_PROBE_LONG_SIDE).then((probe) => ({ probe, subject: subjectOf(probe) }))
    hit.catch(() => probed.delete(matte))
    probed.set(matte, hit)
  }
  return hit
}

function subjectOf(m: MatteProbe): Subject | null {
  const { width: w, height: h, data } = m
  const mask = new Uint8Array(w * h)
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[y * w + x]! >= SUBJECT.alpha) {
        mask[y * w + x] = 1
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  const headEnd = y0 + Math.max(1, Math.round(SUBJECT.headDepth * (x1 - x0 + 1)))
  const mass = new Float64Array((w + 1) * (h + 1))
  const head = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    let headRow = 0
    for (let x = 0; x < w; x++) {
      const a = data[y * w + x]! / 255
      row += a
      if (y < headEnd) headRow += a
      const i = (y + 1) * (w + 1) + x + 1
      mass[i] = mass[i - w - 1]! + row
      head[i] = head[i - w - 1]! + headRow
    }
  }
  const total = mass[mass.length - 1]!
  if (total < SUBJECT.minMass * w * h) return null
  const box = { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }
  return { width: w, height: h, mask, mass, head, total, headTotal: head[head.length - 1]!, box }
}

function rectSum(sat: Float64Array, w: number, x0: number, y0: number, x1: number, y1: number) {
  const s = w + 1
  return sat[y1 * s + x1]! - sat[y0 * s + x1]! - sat[y1 * s + x0]! + sat[y0 * s + x0]!
}

/** Share of the subject's head band inside `box` of the source photo. */
function headUnder(s: Subject, box: NormRect): number {
  const at = (v: number, n: number) => Math.round(Math.max(0, Math.min(1, v)) * n)
  const [x0, x1] = [at(box.x, s.width), at(box.x + box.w, s.width)]
  const [y0, y1] = [at(box.y, s.height), at(box.y + box.h, s.height)]
  return rectSum(s.head, s.width, x0, y0, x1, y1) / s.headTotal
}

/** How a crop treats the subject: shares kept, edges newly slicing it, edges crowding it, no room above the head. */
function subjectFit(s: Subject, crop: NormRect) {
  const x0 = Math.round(crop.x * s.width)
  const x1 = Math.round((crop.x + crop.w) * s.width)
  const y0 = Math.round(crop.y * s.height)
  const y1 = Math.round((crop.y + crop.h) * s.height)
  const along = (fixed: number, from: number, to: number, vertical: boolean) => {
    let n = 0
    for (let i = from; i < to; i++) n += s.mask[vertical ? i * s.width + fixed : fixed * s.width + i]!
    return n / Math.max(1, to - from)
  }
  const { box } = s
  const px = 1 / s.width
  const py = 1 / s.height
  // A crop edge on the source edge, or parallel to a source edge the subject already runs off,
  // cuts nothing the photographer did not already cut.
  const edges = [
    { inside: x0 > 0, offSource: box.x < px, cut: () => along(x0, y0, y1, true), gap: (box.x - crop.x) / crop.w },
    { inside: x1 < s.width, offSource: box.x + box.w > 1 - px, cut: () => along(x1 - 1, y0, y1, true), gap: (crop.x + crop.w - box.x - box.w) / crop.w },
    { inside: y0 > 0, offSource: box.y < py, cut: () => along(y0, x0, x1, false), gap: (box.y - crop.y) / crop.h },
    { inside: y1 < s.height, offSource: box.y + box.h > 1 - py, cut: () => along(y1 - 1, x0, x1, false), gap: (crop.y + crop.h - box.y - box.h) / crop.h },
  ]
  let cut = 0
  let jam = 0
  for (const e of edges) {
    if (!e.inside || e.offSource) continue
    // The worst edge, not the sum: a subject wider than the crop is cut somewhere either way, and
    // two shallow side cuts around a centred subject beat one deep cut beside a flush edge.
    cut = Math.max(cut, e.cut())
    if (e.gap >= 0 && e.gap < SUBJECT.margin) jam += 1 - e.gap / SUBJECT.margin
  }
  const [, , top] = edges
  const tight = top!.inside && !top!.offSource ? Math.max(0, Math.min(1, 1 - top!.gap / SUBJECT.headroom)) : 0
  return {
    head: rectSum(s.head, s.width, x0, y0, x1, y1) / s.headTotal,
    body: rectSum(s.mass, s.width, x0, y0, x1, y1) / s.total,
    cut,
    jam,
    tight,
  }
}

/** Candidate crops for `aspect` (w/h in source px), or [] when §7.2 says show the whole photo. */
export function candidateCrops(source: PixelSize, target: Pick<Rect, 'w' | 'h'>): NormRect[] {
  const aspect = target.w / target.h
  const srcAspect = source.width / source.height
  const fullW = srcAspect > aspect ? source.height * aspect : source.width
  const fullH = fullW / aspect
  const kept = (fullW * fullH) / (source.width * source.height)
  const out: NormRect[] = []
  for (const z of CROP_ZOOMS) {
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

type Focus = (crop: NormRect) => { score: number; keeps: boolean }

/**
 * §7.2 focus: faces (named first) and the matte subject both count. `keeps` is false when the crop
 * cuts into a head or a named face, or loses too much of the subject; such crops are never used.
 */
function focusOf(meta: PhotoMeta, subject: Subject | null): Focus {
  const named = meta.faces.filter((f) => f.personName.trim())
  const faces = named.length ? named : meta.faces
  const kept = (box: NormRect, crop: NormRect) => intersectArea(box, crop) / (box.w * box.h)
  const cx = faces.reduce((s, f) => s + f.box.x + f.box.w / 2, 0) / faces.length
  return (crop) => {
    // Composition: faces pulled toward the crop's horizontal centre.
    const faceScore = faces.length
      ? faces.reduce((s, f) => s + kept(f.box, crop), 0) / faces.length -
        LW.faceOffCentre * Math.abs((cx - crop.x) / crop.w - 0.5)
      : null
    const namedKept = named.every((f) => kept(f.box, crop) >= SUBJECT.minHeadKept)
    if (!subject) {
      const dx = crop.x + crop.w / 2 - 0.5
      const dy = crop.y + crop.h / 2 - 0.5
      return { score: faceScore ?? 1 - Math.min(1, Math.hypot(dx, dy) / 0.5), keeps: namedKept }
    }
    const fit = subjectFit(subject, crop)
    const subjectScore =
      SUBJECT.head * fit.head + SUBJECT.body * fit.body - SUBJECT.cut * fit.cut - SUBJECT.jam * fit.jam - SUBJECT.tight * fit.tight
    return {
      score: faceScore === null ? subjectScore : SUBJECT.faceShare * faceScore + (1 - SUBJECT.faceShare) * subjectScore,
      keeps: namedKept && fit.head >= SUBJECT.minHeadKept && fit.body >= SUBJECT.minBodyKept,
    }
  }
}

/** Crops worth scoring, or [null] when none keeps the subject and the photo is shown whole. */
function viableCrops(source: PixelSize, target: Pick<Rect, 'w' | 'h'>, focus: Focus) {
  const out: { crop: NormRect | null; focus: number }[] = []
  for (const crop of candidateCrops(source, target)) {
    const f = focus(crop)
    if (f.keeps) out.push({ crop, focus: f.score })
  }
  return out.length ? out : [{ crop: null, focus: 1 }]
}

/**
 * The best crop that leaves the head above `rect`, or null when the photo does not lend itself:
 * the head touches the photo's own top edge, there is no room to move, or the subject is too wide.
 */
function popOutCrop(source: PixelSize, rect: Rect, rise: { min: number; max: number }, subject: Subject, focus: Focus): NormRect | null {
  const { box } = subject
  if (box.y * subject.height < 1) return null
  let best: { score: number; crop: NormRect | null } = { score: -Infinity, crop: null }
  for (const c of candidateCrops(source, rect)) {
    const px = rect.h / c.h
    const y = Math.min(box.y + (rise.max * rect.y) / px, 1 - c.h)
    if ((y - box.y) * px < rise.min * rect.y) continue
    const crop = { ...c, y }
    const row = Math.min(subject.height - 1, Math.round(y * subject.height)) * subject.width
    let across = 0
    for (let x = Math.round(c.x * subject.width); x < Math.round((c.x + c.w) * subject.width); x++) across += subject.mask[row + x]!
    if (across > POP_OUT_MAX_WIDTH * c.w * subject.width) continue
    const f = focus(growUp(crop, rect, roomAbove(crop, rect)))
    const score = LW.focus * f.score + LW.kept * c.w * c.h
    if (f.keeps && score > best.score) best = { score, crop }
  }
  return best.crop
}

/** Ink and matte resampled onto a coarse grid for scoring. */
function gridMatte(probe: MatteProbe, placement: Placement, rect: Rect, design: PixelSize) {
  const gw = Math.ceil(design.width / GRID)
  const gh = Math.ceil(design.height / GRID)
  const out = new Uint8Array(gw * gh)
  const { src, dst } = placement
  /** Probe column under each grid column, or -1 beside the photo. */
  const columns = Int32Array.from({ length: gw }, (_, gx) => {
    const x = gx * GRID + GRID / 2 - rect.x - dst.x
    return x < 0 || x >= dst.w ? -1 : Math.min(probe.width - 1, Math.floor((src.x + (x / dst.w) * src.w) * probe.width))
  })
  for (let gy = 0; gy < gh; gy++) {
    const y = gy * GRID + GRID / 2 - rect.y - dst.y
    if (y < 0 || y >= dst.h) continue
    const v = src.y + (y / dst.h) * src.h
    const row = Math.min(probe.height - 1, Math.floor(v * probe.height)) * probe.width
    for (let gx = 0; gx < gw; gx++) if (columns[gx]! >= 0) out[gy * gw + gx] = probe.data[row + columns[gx]!]!
  }
  return out
}

/** Shape on the scoring grid, and the box on the canvas, of text rendered to RGBA. */
function textInk(rgba: Uint8Array, design: PixelSize): FaceInk {
  const gw = Math.ceil(design.width / GRID)
  const gh = Math.ceil(design.height / GRID)
  const grid = new Uint8Array(gw * gh)
  for (let y = 0; y < design.height; y++) {
    const row = Math.floor(y / GRID) * gw
    for (let x = 0; x < design.width; x++) {
      const a = rgba[(y * design.width + x) * 4 + 3]!
      const g = row + ((x / GRID) | 0)
      if (a > grid[g]!) grid[g] = a
    }
  }
  return { shape: inkShape(planeAlpha(grid), gw, gh), box: inkBox(rgba, design) }
}

function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || !b) return a ?? b
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

function inkBox(rgba: Uint8Array, design: PixelSize): Rect | null {
  let x0 = design.width, y0 = design.height, x1 = -1, y1 = -1
  for (let y = 0; y < design.height; y += 2)
    for (let x = 0; x < design.width; x += 2)
      if (rgba[(y * design.width + x) * 4 + 3]! >= 128) {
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

/** One clock face: its ink on the scoring grid, and its box in canvas px. */
interface FaceInk {
  shape: InkShape
  box: Rect | null
}

interface ClockInk {
  faces: FaceInk[]
  box: Rect | null
}

const clockInk = (faces: FaceInk[]): ClockInk => ({ faces, box: faces.reduce<Rect | null>((box, f) => unionRect(box, f.box), null) })

/**
 * Clock faces depend on the device's settings and not on the photo, so from the second photo on they are
 * all here. Glass digits come in as many heights as subjects leave room for.
 */
const faceInks = new Lru<FaceInk | Promise<FaceInk>>(() => 600)

/** Stands for "there is a photo" where themes only ask whether one exists. */
const NO_PIXELS = { width: 0, height: 0, data: new Uint8Array(0) }

interface PairedHalf {
  assetId: string
  placement: Placement
  probe: MatteProbe | null
  faces: NormRect[]
}

/** The second photo cropped into the right half of `rect`; null when it is landscape or cannot fill it. */
async function pairedHalf(photo: PreparedPhoto, rect: Rect): Promise<PairedHalf | null> {
  const source = await platform.sizeOf(photo.source)
  const half = pairTarget(rect)
  const crop = source.height > source.width ? await chooseCrop(photo, half) : null
  if (!crop) return null
  return {
    assetId: photo.meta.assetId,
    placement: { src: crop, dst: { x: rect.w - half.w, y: 0, w: half.w, h: half.h } },
    probe: photo.matte ? (await probeOf(photo.matte)).probe : null,
    faces: photo.meta.faces.map((f) => f.box),
  }
}

/** Both mattes on one grid; the halves of a pair never overlap. */
function union(a: Uint8Array | null, b: Uint8Array | null): Uint8Array | null {
  return a && b ? a.map((v, i) => Math.max(v, b[i]!)) : (a ?? b)
}

/** §7.2 + §8.3: choose crop, side-by-side pairing and clock anchor for photo × device × theme. */
export async function computeLayout(input: LayoutInput): Promise<Layout> {
  const theme = themes[input.theme]
  const design = designSize(input.size, input.rotation)
  const rect = theme.photoRect(design, input.options)
  const fallback: Layout = { crop: null, pairedAssetId: null, clockAnchor: 'top-center', occlusionAllowed: false }
  if (!rect) return fallback

  const source = await platform.sizeOf(input.photo.source)
  const { probe: matte, subject } = input.photo.matte ? await probeOf(input.photo.matte) : { probe: null, subject: null }
  const focus = focusOf(input.photo.meta, subject)
  const rise = theme.popOut?.(input.options)
  const popped = rise && subject ? popOutCrop(source, rect, rise, subject, focus) : null
  if (popped) return { ...fallback, crop: popped, popOut: true }
  let target: Pick<Rect, 'w' | 'h'> = rect
  let crops = theme.photoFit === 'contain' ? [{ crop: null, focus: 1 }] : viableCrops(source, target, focus)
  let second: PairedHalf | null = null
  if (input.pairedPhoto && source.height > source.width && hasRoomForPair(input.theme, design, input.options)) {
    const half = pairTarget(rect)
    const halfCrops = viableCrops(source, half, focus)
    // Each photo must fill its half; otherwise the first is shown alone.
    if (halfCrops[0]!.crop) second = await pairedHalf(input.pairedPhoto, rect)
    if (second) {
      target = half
      crops = halfCrops
    }
  }
  const pairedAssetId = second?.assetId ?? null
  // Only themes whose clock minds the subject weigh it here; cropping uses the matte everywhere.
  const beside = !!theme.besideSubject
  const usesMatte = theme.needsMatte || beside
  const probe = usesMatte ? matte : null
  const secondProbe = usesMatte ? (second?.probe ?? null) : null
  const secondFaces = second?.faces.map((f) => sourceToCanvas(f, second.placement, rect)) ?? []
  const secondGrid = second && secondProbe ? gridMatte(secondProbe, second.placement, rect, design) : null

  const anchors: readonly ClockAnchor[] = !theme.clockAnchors.length
    ? ['top-center']
    : // The middle of a pair is the seam between the photos.
      second
      ? theme.clockAnchors.filter((a) => a !== 'top-center')
      : theme.clockAnchors
  const timeZone = input.timeZone ?? 'Asia/Taipei'

  const propsAt = ([h, m]: [number, number], clockAnchor: ClockAnchor) =>
    themeProps(
      { now: atLocalTime(timeZone, h, m), timeZone, options: input.options, weather: null, events: [], notification: null },
      design,
      { photo: null, photoRect: rect, meta: input.photo.meta, pairedMeta: null, clockAnchor },
    )
  const glass = theme.glassClock?.({ ...propsAt(SAMPLE_TIMES[0]!, 'top-center'), photo: NO_PIXELS }) != null

  const bubble = theme.bubbleClock != null

  // Solid clock ink does not depend on the crop: one per anchor and sample time.
  const inks = new Map<ClockAnchor, ClockInk>()
  if (!glass && (theme.clockAnchors.length || probe || secondProbe)) {
    for (const anchor of anchors) {
      const faces: FaceInk[] = []
      for (const time of SAMPLE_TIMES) {
        const props = propsAt(time, anchor)
        const spec = theme.bubbleClock?.(props)
        if (spec) {
          const key = JSON.stringify(['bubble', design, spec])
          faces.push(
            await faceInks.get(key, () => {
              const b = buildBubble(spec)
              const { ink, w, h, glyphs, box } = bubbleInk(b, design, 1 / GRID)
              return { shape: inkShape(planeAlpha(ink), w, h, glyphs, box), box: b.box }
            }),
          )
          continue
        }
        const layer = await toLayer(theme.behind(props))
        if (!layer) break
        faces.push(await faceInks.get(layerKey(layer, design), async () => textInk(await renderRgba(layer, design), design)))
      }
      if (faces.length) inks.set(anchor, clockInk(faces))
    }
  }
  const glassClocks = new Map(glass ? anchors.map((anchor) => [anchor, SAMPLE_TIMES.map((time) => theme.glassClock!({ ...propsAt(time, anchor), photo: NO_PIXELS })!)]) : [])
  /** Glass digits are as tall as the subject allows, so their ink differs per crop. */
  const glassInk = (anchor: ClockAnchor, matte: Uint8Array | null): ClockInk => {
    const [w, h] = [Math.ceil(design.width / GRID), Math.ceil(design.height / GRID)]
    const clocks = glassClocks.get(anchor)!
    // Digits do not change the height, but a 12-hour clock has times with one digit less.
    const heights = new Map<number, number>()
    for (const c of clocks) if (!heights.has(c.text.length)) heights.set(c.text.length, fitHeight(c, matte && { data: matte, w, h, scale: 1 / GRID }))
    return clockInk(
      clocks.map((clock) => {
        const height = heights.get(clock.text.length)!
        const key = JSON.stringify(['glass', design, clock, height])
        return faceInks.get(key, () => {
          const tube = buildTube(clock, height)
          const { ink, box } = tubeInk(tube, design, 1 / GRID)
          return { shape: inkShape(planeAlpha(ink), w, h, undefined, box), box: tube.box }
        }) as FaceInk
      }),
    )
  }

  let best = { score: -Infinity, layout: fallback }
  for (const { crop, focus } of crops) {
    const placement = placementFor(crop, source, target)
    const kept = crop ? crop.w * crop.h : 1
    const base = LW.focus * focus + LW.kept * kept
    const faces = [...input.photo.meta.faces.map((f) => sourceToCanvas(f.box, placement, rect)), ...secondFaces]
    const matteGrid = union(probe && gridMatte(probe, placement, rect, design), secondGrid)
    const share = matteGrid ? subjectShare(matteGrid) : 0
    for (const anchor of anchors) {
      const ink = glass ? glassInk(anchor, matteGrid) : inks.get(anchor)
      let score = base + (glass && anchor === 'top-center' ? LW.glassCentred : 0)
      let passRate = 0
      let subjectCovered = 0
      if (ink && matteGrid) {
        let sweet = 0
        for (const { shape } of ink.faces) {
          const v = judgeOcclusion(shape, matteGrid, share, glass || bubble || beside ? 0 : undefined)
          subjectCovered += v.stats.overall / ink.faces.length
          if (!v.ok) continue
          passRate += 1 / ink.faces.length
          sweet += (1 - Math.min(1, Math.abs(v.stats.overall - LW.sweetSpot) / LW.sweetSpot)) / ink.faces.length
        }
        if (!beside) score += bubble ? -LW.subjectUnderBubble * subjectCovered : LW.occlusionPass * passRate + LW.occlusionSweetSpot * sweet
      }
      // Minutes that fail put the clock on top, so faces and subject under it cost in proportion.
      // A clock beside the subject is on top at every minute.
      const onTop = beside ? 1 : 1 - passRate
      if (ink?.box && onTop > 0) {
        const covered = faces.reduce((s, f) => s + intersectArea(f, ink.box!) / Math.max(1, f.w * f.h), 0)
        score -= (LW.faceUnderClock * Math.min(1, covered) + LW.subjectUnderClock * subjectCovered) * onTop
        if (beside && subject) score -= LW.headUnderClock * headUnder(subject, canvasToSource(ink.box, placement, rect))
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
  const source = await platform.sizeOf(photo.source)
  const subject = photo.matte ? (await probeOf(photo.matte)).subject : null
  let best: { s: number; crop: NormRect | null } = { s: -Infinity, crop: null }
  for (const { crop, focus } of viableCrops(source, target, focusOf(photo.meta, subject))) {
    const s = LW.focus * focus + LW.kept * (crop ? crop.w * crop.h : 1)
    if (s > best.s) best = { s, crop }
  }
  return best.crop
}
