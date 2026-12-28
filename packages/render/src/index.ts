import { platform } from '#platform'
import { container, image } from 'takumi-js/helpers'
import type { Layout, NormRect, PixelSize, RenderRequest } from '@cookieframe/shared'
import { approvalScreen, clarityOf, identifyOverlay, infoOverlay, NOTIFICATION_TEXT, notificationCard, notificationRadius, themes, type Rect, type RgbaImage, type Theme, type ThemeProps } from '@cookieframe/themes'
import { bubbleInk, buildBubble, drawnFields, renderBubble, renderBubbleGlass } from './bubble'
import { calibrate } from './calibrate'
import { renderCard } from './card'
import { designSize, growUp, pairTarget, roomAbove, unionRect } from './geometry'
import { glassField, renderGlass } from './glass'
import { chooseCrop, computeLayout } from './layout'
import { inkShape, judgeOcclusion, planeAlpha, rgbaAlpha, subjectShare, type OcclusionStats, type Segment } from './occlusion'
import { buildPhotoCanvas, type PhotoCanvas } from './photo'
import { themeProps } from './props'
import { heightsOf, layerKey, renderKept, renderRgba, toLayer, type Layer } from './layer'
import { Lru } from './lru'
import { tonesFor } from './palette'
import { measureEmphasis } from './tone'
import { buildTube, fitHeight, inkOf, type Ink } from './tube'
import { renderFlatIcon, renderGlassIcon } from './weather-icon'

export { computeLayout, type LayoutInput } from './layout'
export { designSize } from './geometry'
export { checkOcclusion, type OcclusionStats, type OcclusionVerdict } from './occlusion'
export * as RENDER_CONSTANTS from './constants'

interface PreparedCanvas extends PhotoCanvas {
  /** Where `image` sits on the design canvas. */
  box: Rect
  /** Matte placed on the full design canvas, for the per-minute occlusion check. */
  designMatte: Uint8Array | null
  /** Share of the canvas the subject takes. */
  subjectShare: number
  popOut: ThemeProps['popOut']
}

/** Text-layer alpha above which the cut-out is drawn over it. */
const INK_MASK_MIN = 2
const canvases = new Lru<Promise<PreparedCanvas>>(() => platform.canvasCacheSize)

/** The second photo, when this layout shows it. */
function pairedPhoto(req: RenderRequest, layout: Layout | null) {
  return layout?.pairedAssetId && req.pairedPhoto?.meta.assetId === layout.pairedAssetId ? req.pairedPhoto : null
}

/** The photo with the subject's head above it. Both come from one resize, so they meet without a seam. */
async function poppedCanvas(req: RenderRequest, crop: NormRect, rect: Rect): Promise<PreparedCanvas> {
  const rise = roomAbove(crop, rect)
  const { image, subject } = await buildPhotoCanvas({
    photo: req.photo!,
    paired: null,
    pairedCrop: null,
    rect: { w: rect.w, h: rect.h + rise },
    fit: 'cover',
    crop: growUp(crop, rect, rise),
    sharpen: req.calibration.sharpen,
    wantMatte: true,
  })
  const split = rise * rect.w * 4
  return {
    image: { width: rect.w, height: rect.h, data: image.data.slice(split) },
    matte: null,
    subject: null,
    box: rect,
    designMatte: null,
    subjectShare: 0,
    popOut: { photo: { width: rect.w, height: rise, data: subject!.data.slice(0, split) }, rect: { x: rect.x, y: rect.y - rise, w: rect.w, h: rise } },
  }
}

/** Photo work (decode, crop, resize, matte, cut-out) only changes with photo × layout × device. */
function preparedCanvas(req: RenderRequest, theme: Theme, layout: Layout, rect: Rect, design: PixelSize) {
  const paired = pairedPhoto(req, layout)
  const wantMatte = theme.needsMatte && (req.photo!.matte !== null || !!paired?.matte)
  const popOut = !!layout.popOut && layout.crop !== null && req.photo!.matte !== null
  const key = JSON.stringify([
    req.photo!.meta.assetId,
    paired?.meta.assetId ?? null,
    design,
    rect,
    theme.photoFit,
    layout.crop,
    req.calibration.sharpen,
    wantMatte,
    popOut,
  ])
  return canvases.get(key, async () => {
    if (popOut) return poppedCanvas(req, layout.crop!, rect)
    const canvas = await buildPhotoCanvas({
      photo: req.photo!,
      paired,
      pairedCrop: paired ? await chooseCrop(paired, pairTarget(rect)) : null,
      rect,
      fit: paired ? 'cover' : theme.photoFit,
      crop: layout.crop,
      sharpen: req.calibration.sharpen,
      wantMatte,
    })
    const box: Rect = {
      x: rect.x + Math.round((rect.w - canvas.image.width) / 2),
      y: rect.y + Math.round((rect.h - canvas.image.height) / 2),
      w: canvas.image.width,
      h: canvas.image.height,
    }
    let designMatte: Uint8Array | null = null
    if (canvas.matte) {
      designMatte = new Uint8Array(design.width * design.height)
      const x0 = Math.max(0, box.x)
      const x1 = Math.min(design.width, box.x + box.w)
      for (let y = Math.max(0, box.y); y < Math.min(design.height, box.y + box.h); y++) {
        const row = (y - box.y) * box.w - box.x
        designMatte.set(canvas.matte.subarray(row + x0, row + x1), y * design.width + x0)
      }
    }
    return { ...canvas, box, designMatte, subjectShare: designMatte ? subjectShare(designMatte) : 0, popOut: null }
  })
}

function fill(node: Layer['node'], size: PixelSize) {
  return container({
    style: { position: 'absolute', left: 0, top: 0, width: size.width, height: size.height, display: 'flex' },
    children: [node],
  })
}

/** Something drawn: its pixels, and where on the canvas they are. */
interface Placed {
  image: RgbaImage
  box: Rect
}

/** The part of an image that has pixels with more than `INK_MASK_MIN` alpha; null when none has. */
function inkedPart({ width: w, height: h, data }: RgbaImage): Rect | null {
  // Whole pixels at a time, as most of a text layer is empty.
  const px = data.byteOffset % 4 ? new Uint32Array(data.slice().buffer) : new Uint32Array(data.buffer, data.byteOffset, w * h)
  const on = (i: number) => data[i * 4 + 3]! > INK_MASK_MIN
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 0; y < h; y++) {
    const row = y * w
    let x = 0
    while (x < w && (px[row + x] === 0 || !on(row + x))) x++
    if (x === w) continue
    if (x < x0) x0 = x
    x = w - 1
    while (x > x1 && (px[row + x] === 0 || !on(row + x))) x--
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    y1 = y
  }
  return y1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Text drawn over the whole canvas, and the part of it that has any. */
interface TextInk {
  rgba: Uint8Array
  box: Rect
}

const textInks = new WeakMap<Uint8Array, TextInk>()

/** `rgba` must not change afterwards. */
function textInk(rgba: Uint8Array, design: PixelSize): TextInk {
  let hit = textInks.get(rgba)
  if (!hit) textInks.set(rgba, (hit = { rgba, box: inkedPart({ ...design, data: rgba }) ?? { x: 0, y: 0, w: 0, h: 0 } }))
  return hit
}

/**
 * The cut-out limited to where `covered` drew anything, shadow included, all of it inside `inked`. Elsewhere the photo
 * already shows the subject; stacking the cut-out there would apply its edge pixels twice and
 * leave a dark rim around hair. The mask is binary so glyph anti-aliasing cannot ghost through.
 */
function maskedSubject(subject: RgbaImage, box: Rect, covered: Placed, inked: Rect): Placed | null {
  const x = Math.max(box.x, inked.x)
  const y = Math.max(box.y, inked.y)
  const w = Math.min(box.x + box.w, inked.x + inked.w) - x
  const h = Math.min(box.y + box.h, inked.y + inked.h) - y
  if (w <= 0 || h <= 0) return null
  const data = new Uint8Array(w * h * 4)
  const over = covered.image.data
  for (let r = 0; r < h; r++) {
    const from = ((y + r - box.y) * box.w + x - box.x) * 4
    const to = r * w * 4
    data.set(subject.data.subarray(from, from + w * 4), to)
    const mask = ((y + r - covered.box.y) * covered.box.w + x - covered.box.x) * 4 + 3
    for (let i = 0; i < w * 4; i += 4) if (over[mask + i]! <= INK_MASK_MIN) data[to + i + 3] = 0
  }
  return { image: { width: w, height: h, data }, box: { x, y, w, h } }
}

/** Alpha of `drawn` united with `under`, which covers the canvas. */
function onCanvas({ image, box }: Placed, under: Uint8Array, design: PixelSize): Uint8Array {
  const out = new Uint8Array(under)
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) {
      const o = ((y + box.y) * design.width + x + box.x) * 4 + 3
      out[o] = Math.max(out[o]!, image.data[(y * box.w + x) * 4 + 3]!)
    }
  return out
}

interface OcclusionOutcome {
  reason: string | null
  stats: OcclusionStats | null
}

function occlusion(theme: Theme, layout: Layout | null, canvas: PreparedCanvas | null, ink: DrawnClock | TextInk | null, design: PixelSize): OcclusionOutcome {
  const no = (reason: string): OcclusionOutcome => ({ reason, stats: null })
  if (!ink) return no('此主題沒有可遮擋的文字')
  if (!theme.needsMatte) return no('此主題不使用景深遮擋')
  if (!canvas?.designMatte || !canvas.subject) return no('沒有去背遮罩')
  if (!layout?.occlusionAllowed) return no('此版面的時鐘位置不適合遮擋')
  const solid = 'rgba' in ink
  const shape = solid
    ? inkShape(rgbaAlpha(ink.rgba), design.width, design.height, undefined, ink.box)
    : inkShape(planeAlpha(ink.ink), design.width, design.height, ink.glyphs, ink.box)
  const v = judgeOcclusion(shape, canvas.designMatte, canvas.subjectShare, solid ? undefined : 0)
  if (v.stats.overall === 0 && v.ok) return { reason: '人物沒有碰到時鐘', stats: v.stats }
  return { reason: v.ok ? null : v.reason, stats: v.stats }
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** A clock the pipeline draws itself, between the text behind the subject and the subject. */
interface DrawnClock extends Ink {
  rgb: [number, number, number]
  glyphs?: Segment[]
  draw(o: { backdrop: Uint8Array; inFront: Uint8Array | null; emphasis: ThemeProps['emphasis']['behind'] }): Placed
}

function drawnClock(theme: Theme, props: ThemeProps, base: Uint8Array, matte: Uint8Array | null): DrawnClock | null {
  const size = props.size
  const clarity = clarityOf(props.options)
  const glass = theme.glassClock?.(props)
  if (glass) {
    const tint = rgbOf(glass.color)
    const tube = buildTube(glass, fitHeight(glass, matte && { data: matte, w: size.width, h: size.height, scale: 1 }))
    const field = glassField(tube, size)
    return { ...inkOf([field], size), rgb: tint, draw: (o) => renderGlass({ ...o, tube, field, tint, size, clarity }) }
  }
  const spec = theme.bubbleClock?.(props)
  if (!spec) return null
  const bubble = buildBubble(spec)
  const fields = drawnFields(bubble, size, spec.glass)
  // Colours come from where the widest time would stand, so they hold from minute to minute.
  const tones = tonesFor(base, size, buildBubble({ ...spec, text: '00:00' }).box, spec.color, spec.glass)
  return {
    ...bubbleInk(bubble, size, 1, fields),
    rgb: tones.first,
    draw: (o) => (spec.glass ? renderBubbleGlass({ ...o, bubble, fields, tones, size, clarity }) : renderBubble({ ...o, bubble, fields, tones, size })),
  }
}

interface FramePlan {
  theme: Theme
  design: PixelSize
  layout: Layout | null
  canvas: PreparedCanvas | null
  /** Background layer rendered to RGBA. */
  base: Uint8Array
  /** Final theme props: emphasis measured, text order decided. */
  props: ThemeProps
  clock: DrawnClock | null
  /** The text behind the subject as it was before anything was measured; null when `clock` takes its place. */
  behind: (TextInk & { key: string }) | null
  occlusion: OcclusionOutcome
}

/** Everything up to the final composite: layout, photo canvas, probes, occlusion verdict. */
async function planFrame(req: RenderRequest): Promise<FramePlan> {
  const theme = themes[req.theme]
  const design = designSize(req.size, req.rotation)
  const rect = theme.photoRect(design, req.options)

  let layout = req.layout
  if (!layout && req.photo && rect) {
    layout = await computeLayout({
      size: req.size,
      rotation: req.rotation,
      theme: req.theme,
      options: req.options,
      photo: req.photo,
      pairedPhoto: req.pairedPhoto,
      timeZone: req.timeZone,
    })
  }
  const canvas = req.photo && rect && layout ? await preparedCanvas(req, theme, layout, rect, design) : null

  const probe = themeProps(req, design, {
    photo: canvas?.image ?? null,
    photoRect: canvas?.box ?? rect,
    popOut: canvas?.popOut ?? null,
    meta: req.photo?.meta ?? null,
    pairedMeta: pairedPhoto(req, layout)?.meta ?? null,
    clockAnchor: layout?.clockAnchor ?? 'top-center',
  })
  const [baseLayer, behindLayer, frontLayer] = await Promise.all([
    toLayer(theme.background(probe)),
    toLayer(theme.behind(probe)),
    toLayer(theme.front(probe)),
  ])
  const base = baseLayer ? await renderKept(baseLayer, design) : new Uint8Array(design.width * design.height * 4)
  const clock = drawnClock(theme, probe, base, canvas?.designMatte ?? null)
  const [behindInk, frontInk] = await Promise.all([
    !clock && behindLayer ? renderRgba(behindLayer, design).then((px) => textInk(px, design)) : null,
    frontLayer ? renderKept(frontLayer, design).then((px) => textInk(px, design)) : null,
  ])
  const verdict = occlusion(theme, layout, canvas, clock ?? behindInk, design)
  const props: ThemeProps = {
    ...probe,
    textOnTop: verdict.reason !== null,
    emphasis: {
      behind: measureEmphasis(base, clock ?? behindInk, design.width),
      front: measureEmphasis(base, frontInk, design.width),
    },
  }
  const behind = behindInk && { ...behindInk, key: layerKey(behindLayer!, design) }
  return { theme, design, layout, canvas, base, props, clock, behind, occlusion: verdict }
}

export interface FrameInspection {
  layout: Layout | null
  /** Whether the subject covers the behind-subject text this minute. */
  occluded: boolean
  occlusionRejectReason: string | null
  /** §8.2 measurements; null when the check did not run (no matte, theme without behind text…). */
  occlusionStats: OcclusionStats | null
  emphasis: ThemeProps['emphasis']
}

/** The depth-inspector view of a frame without compositing or encoding it. */
export async function inspectFrame(req: RenderRequest): Promise<FrameInspection> {
  const plan = await planFrame(req)
  return {
    layout: plan.layout,
    occluded: plan.occlusion.reason === null,
    occlusionRejectReason: plan.occlusion.reason,
    occlusionStats: plan.occlusion.stats,
    emphasis: plan.props.emphasis,
  }
}

export interface ComposedFrame {
  /** Finished pixels, upright; the panel's rotation is still to be applied. */
  image: RgbaImage
  layout: Layout | null
  occlusionRejectReason: string | null
}

/**
 * One frame: photo → behind-subject text → subject cut-out → front text, then calibration and
 * dither. Pure with respect to the request apart from an in-memory photo cache.
 */
export async function composeFrame(req: RenderRequest): Promise<ComposedFrame> {
  if (req.awaitingApproval) {
    const design = designSize(req.size, req.rotation)
    const screen = await toLayer(approvalScreen(design, req.awaitingApproval))
    return { image: finish(req, design, await renderRgba(screen!, design)), layout: null, occlusionRejectReason: null }
  }
  const { theme, design, layout, canvas, base, props, clock, behind: probed, occlusion: verdict } = await planFrame(req)
  const occluded = verdict.reason === null
  const notice = props.notification ? theme.notification?.(props) : undefined
  const [behind, front, card, info, identify] = await Promise.all([
    toLayer(theme.behind(props)),
    toLayer(theme.front(props)),
    notice ? toLayer(notificationCard(props, notice)) : null,
    req.showInfo && req.photo ? toLayer(infoOverlay({ size: design, options: req.options, timeZone: req.timeZone, meta: req.photo.meta, clockEdge: layout?.clockAnchor.startsWith('bottom') ? 'bottom' : 'top' })) : null,
    req.identify ? toLayer(identifyOverlay(design, req.identify.name)) : null,
  ])

  const whole: Rect = { x: 0, y: 0, w: design.width, h: design.height }
  let children: Layer['node'][] = []
  let css: string[] = []
  const place = ({ image: src, box }: Placed) =>
    children.push(fill(image({ src, style: { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h } }), design))
  const add = (layer: Layer | null) => {
    if (!layer) return
    children.push(fill(layer.node, design))
    css.push(...layer.css)
  }
  const start = (data: Uint8Array) => {
    children = [fill(image({ src: { ...design, data } }), design)]
    css = []
    return data
  }
  const stack = (): Layer => ({ node: container({ style: { display: 'flex', position: 'relative', width: design.width, height: design.height }, children }), css })
  /** What is there so far, for glass to show. Drawing goes on over that picture, not over its layers again. */
  const flatten = async () => (children.length > 1 ? start(await renderRgba(stack(), design)) : base)
  start(base)

  add(behind)
  let covered: (Placed & { inked: Rect }) | null = null
  if (behind && occluded) {
    // Unless the measurements changed how it looks, it has been drawn already.
    const ink = probed?.key === layerKey(behind, design) ? probed : textInk(await renderRgba(behind, design), design)
    covered = { image: { ...design, data: ink.rgba }, box: whole, inked: ink.box }
  }
  if (clock) {
    const drawn = clock.draw({ backdrop: await flatten(), inFront: occluded ? canvas!.designMatte : null, emphasis: props.emphasis.behind })
    place(drawn)
    if (occluded) covered = covered ? { image: { ...design, data: onCanvas(drawn, covered.image.data, design) }, box: whole, inked: unionRect(covered.inked, drawn.box) } : { ...drawn, inked: drawn.box }
  }
  const cover = covered && canvas?.subject && maskedSubject(canvas.subject, canvas.box, covered, covered.inked)
  if (cover) place(cover)
  add(front)
  const icon = theme.weatherIcon?.(props)
  if (icon) {
    const o = { icon, size: design, emphasis: props.emphasis.front }
    place(icon.glass ? renderGlassIcon({ ...o, clarity: clarityOf(props.options), backdrop: await flatten() }) : renderFlatIcon(o))
  }
  if (notice && card) {
    if (!notice.dim) {
      const [h = 0] = await heightsOf(card, design)
      const rect: Rect = { x: notice.x, y: notice.edge === 'top' ? notice.offset : design.height - notice.offset - h, w: notice.w, h }
      place(
        renderCard({
          backdrop: await flatten(),
          size: design,
          rect,
          radius: Math.min(notificationRadius(props), h / 2),
          text: rgbOf(NOTIFICATION_TEXT.message),
          clarity: clarityOf(props.options),
        }),
      )
    }
    add(card)
  }
  add(info)
  add(identify)
  return { image: finish(req, design, await renderRgba(stack(), design)), layout, occlusionRejectReason: verdict.reason }
}

function finish(req: RenderRequest, design: PixelSize, rgba: Uint8Array): RgbaImage {
  calibrate(rgba, design, req.calibration)
  return { ...design, data: rgba }
}
