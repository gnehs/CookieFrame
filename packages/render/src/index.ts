import { platform } from '#platform'
import { container, image } from 'takumi-js/helpers'
import type { Layout, NormRect, PixelSize, RenderRequest } from '@cookieframe/shared'
import { approvalScreen, clarityOf, identifyOverlay, infoOverlay, NOTIFICATION_TEXT, notificationCard, notificationRadius, themes, type Rect, type RgbaImage, type Theme, type ThemeProps } from '@cookieframe/themes'
import { bubbleInk, buildBubble, renderBubble, renderBubbleGlass } from './bubble'
import { calibrate } from './calibrate'
import { renderCard } from './card'
import { designSize, growUp, pairTarget, roomAbove } from './geometry'
import { renderGlass } from './glass'
import { chooseCrop, computeLayout } from './layout'
import { alphaOf, checkOcclusion, type OcclusionStats, type Segment } from './occlusion'
import { buildPhotoCanvas, type PhotoCanvas } from './photo'
import { themeProps } from './props'
import { heightsOf, renderRgba, toLayer, type Layer } from './layer'
import { tonesFor } from './palette'
import { measureEmphasis } from './tone'
import { buildTube, fitHeight, tubeInk } from './tube'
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
  popOut: ThemeProps['popOut']
}

/** Text-layer alpha above which the cut-out is drawn over it. */
const INK_MASK_MIN = 2
const canvasCache = new Map<string, Promise<PreparedCanvas>>()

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
  let hit = canvasCache.get(key)
  if (hit) {
    canvasCache.delete(key)
    canvasCache.set(key, hit)
    return hit
  }
  hit = (async () => {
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
      for (let y = 0; y < box.h; y++) {
        const dy = box.y + y
        if (dy < 0 || dy >= design.height) continue
        for (let x = 0; x < box.w; x++) {
          const dx = box.x + x
          if (dx >= 0 && dx < design.width) designMatte[dy * design.width + dx] = canvas.matte[y * box.w + x]!
        }
      }
    }
    return { ...canvas, box, designMatte, popOut: null }
  })()
  hit.catch(() => canvasCache.delete(key))
  canvasCache.set(key, hit)
  while (canvasCache.size > platform.canvasCacheSize) canvasCache.delete(canvasCache.keys().next().value!)
  return hit
}

function fill(node: Layer['node'], size: PixelSize) {
  return container({
    style: { position: 'absolute', left: 0, top: 0, width: size.width, height: size.height, display: 'flex' },
    children: [node],
  })
}

/**
 * The cut-out limited to where behind-text drew anything, shadow included. Elsewhere the photo
 * already shows the subject; stacking the cut-out there would apply its edge pixels twice and
 * leave a dark rim around hair. The mask is binary so glyph anti-aliasing cannot ghost through.
 */
function maskedSubject(subject: RgbaImage, box: Rect, ink: Uint8Array, design: PixelSize): RgbaImage {
  const data = new Uint8Array(subject.data)
  for (let y = 0; y < box.h; y++) {
    const dy = box.y + y
    for (let x = 0; x < box.w; x++) {
      const i = (y * box.w + x) * 4 + 3
      const dx = box.x + x
      const inside = dy >= 0 && dy < design.height && dx >= 0 && dx < design.width
      if (!inside || ink[(dy * design.width + dx) * 4 + 3]! <= INK_MASK_MIN) data[i] = 0
    }
  }
  return { width: subject.width, height: subject.height, data }
}

/** One-colour RGBA from an alpha channel, for the contrast probe. */
function solid(alpha: Uint8Array, rgb: [number, number, number]): Uint8Array {
  const out = new Uint8Array(alpha.length * 4)
  for (let i = 0; i < alpha.length; i++) if (alpha[i]) out.set([...rgb, alpha[i]!], i * 4)
  return out
}

/** Alpha of a placed image united with `under`, as full-canvas RGBA for `maskedSubject`. */
function onCanvas(img: RgbaImage, box: Rect, design: PixelSize, under: Uint8Array | null): Uint8Array {
  const out = under ? new Uint8Array(under) : new Uint8Array(design.width * design.height * 4)
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) {
      const o = ((y + box.y) * design.width + x + box.x) * 4 + 3
      out[o] = Math.max(out[o]!, img.data[(y * box.w + x) * 4 + 3]!)
    }
  return out
}

function stackOf(design: PixelSize, children: Layer['node'][], layers: (Layer | null)[]): Layer {
  return {
    node: container({
      style: { display: 'flex', position: 'relative', width: design.width, height: design.height },
      children: [...children],
    }),
    css: layers.flatMap((l) => l?.css ?? []),
  }
}

interface OcclusionOutcome {
  reason: string | null
  stats: OcclusionStats | null
}

function occlusion(
  theme: Theme,
  layout: Layout | null,
  canvas: PreparedCanvas | null,
  ink: Uint8Array | null,
  design: PixelSize,
  clock: DrawnClock | null,
): OcclusionOutcome {
  const no = (reason: string): OcclusionOutcome => ({ reason, stats: null })
  if (!ink) return no('此主題沒有可遮擋的文字')
  if (!theme.needsMatte) return no('此主題不使用景深遮擋')
  if (!canvas?.designMatte || !canvas.subject) return no('沒有去背遮罩')
  if (!layout?.occlusionAllowed) return no('此版面的時鐘位置不適合遮擋')
  const v = checkOcclusion(alphaOf(ink), canvas.designMatte, design.width, design.height, clock?.overallMin, clock?.glyphs)
  if (v.stats.overall === 0 && v.ok) return { reason: '人物沒有碰到時鐘', stats: v.stats }
  return { reason: v.ok ? null : v.reason, stats: v.stats }
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** A clock the pipeline draws itself, between the text behind the subject and the subject. */
interface DrawnClock {
  /** Its shape in its own colour, full canvas. */
  ink: Uint8Array
  overallMin?: number
  glyphs?: Segment[]
  draw(o: { backdrop: Uint8Array; inFront: Uint8Array | null; emphasis: ThemeProps['emphasis']['behind'] }): { image: RgbaImage; box: Rect }
}

function drawnClock(theme: Theme, props: ThemeProps, base: Uint8Array, matte: Uint8Array | null): DrawnClock | null {
  const size = props.size
  const clarity = clarityOf(props.options)
  const glass = theme.glassClock?.(props)
  if (glass) {
    const tint = rgbOf(glass.color)
    const tube = buildTube(glass, fitHeight(glass, matte && { data: matte, w: size.width, h: size.height, scale: 1 }))
    return { ink: solid(tubeInk(tube, size).ink, tint), overallMin: 0, draw: (o) => renderGlass({ ...o, tube, tint, size, clarity }) }
  }
  const spec = theme.bubbleClock?.(props)
  if (!spec) return null
  const bubble = buildBubble(spec)
  // Colours come from where the widest time would stand, so they hold from minute to minute.
  const tones = tonesFor(base, size, buildBubble({ ...spec, text: '00:00' }).box, spec.color, spec.glass)
  const { ink, glyphs } = bubbleInk(bubble, size)
  return { ink: solid(ink, tones.first), overallMin: 0, glyphs, draw: (o) => spec.glass ? renderBubbleGlass({ ...o, bubble, tones, size, clarity }) : renderBubble({ ...o, bubble, tones, size }) }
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
  const base = baseLayer ? await renderRgba(baseLayer, design) : new Uint8Array(design.width * design.height * 4)
  const clock = drawnClock(theme, probe, base, canvas?.designMatte ?? null)
  const [behindInk, frontInk] = await Promise.all([
    clock ? clock.ink : behindLayer ? renderRgba(behindLayer, design) : null,
    frontLayer ? renderRgba(frontLayer, design) : null,
  ])
  const verdict = occlusion(theme, layout, canvas, behindInk, design, clock)
  const props: ThemeProps = {
    ...probe,
    textOnTop: verdict.reason !== null,
    emphasis: { behind: measureEmphasis(base, behindInk), front: measureEmphasis(base, frontInk) },
  }
  return { theme, design, layout, canvas, base, props, clock, occlusion: verdict }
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
  const { theme, design, layout, canvas, base, props, clock, occlusion: verdict } = await planFrame(req)
  const occluded = verdict.reason === null
  const notice = props.notification ? theme.notification?.(props) : undefined
  const [behind, front, card, info, identify] = await Promise.all([
    toLayer(theme.behind(props)),
    toLayer(theme.front(props)),
    notice ? toLayer(notificationCard(props, notice)) : null,
    req.showInfo && req.photo ? toLayer(infoOverlay({ size: design, options: req.options, timeZone: req.timeZone, meta: req.photo.meta, clockEdge: layout?.clockAnchor.startsWith('bottom') ? 'bottom' : 'top' })) : null,
    req.identify ? toLayer(identifyOverlay(design, req.identify.name)) : null,
  ])

  const children = [fill(image({ src: { width: design.width, height: design.height, data: base } }), design)]
  const place = (src: RgbaImage, box: Rect) =>
    children.push(
      fill(image({ src, style: { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h } }), design),
    )
  if (behind) children.push(fill(behind.node, design))
  const ink = behind && occluded ? await renderRgba(behind, design) : null
  let clockInk: Uint8Array | null = null
  if (clock) {
    const drawn = clock.draw({
      backdrop: behind ? await renderRgba(stackOf(design, children, [behind]), design) : base,
      inFront: occluded ? canvas!.designMatte : null,
      emphasis: props.emphasis.behind,
    })
    place(drawn.image, drawn.box)
    if (occluded) clockInk = onCanvas(drawn.image, drawn.box, design, ink)
  }
  const covered = clockInk ?? ink
  if (covered && canvas?.subject) place(maskedSubject(canvas.subject, canvas.box, covered, design), canvas.box)
  if (front) children.push(fill(front.node, design))
  const icon = theme.weatherIcon?.(props)
  if (icon) {
    const o = { icon, size: design, emphasis: props.emphasis.front }
    const drawn = icon.glass ? renderGlassIcon({ ...o, clarity: clarityOf(props.options), backdrop: await renderRgba(stackOf(design, children, [behind, front]), design) }) : renderFlatIcon(o)
    place(drawn.image, drawn.box)
  }
  if (notice && card) {
    if (!notice.dim) {
      const [h = 0] = await heightsOf(card, design)
      const rect: Rect = { x: notice.x, y: notice.edge === 'top' ? notice.offset : design.height - notice.offset - h, w: notice.w, h }
      const glass = renderCard({
        backdrop: await renderRgba(stackOf(design, children, [behind, front]), design),
        size: design,
        rect,
        radius: Math.min(notificationRadius(props), h / 2),
        text: rgbOf(NOTIFICATION_TEXT.message),
        clarity: clarityOf(props.options),
      })
      place(glass.image, glass.box)
    }
    children.push(fill(card.node, design))
  }
  if (info) children.push(fill(info.node, design))
  if (identify) children.push(fill(identify.node, design))

  const stack = stackOf(design, children, [behind, front, card, info, identify])
  return { image: finish(req, design, await renderRgba(stack, design)), layout, occlusionRejectReason: verdict.reason }
}

function finish(req: RenderRequest, design: PixelSize, rgba: Uint8Array): RgbaImage {
  calibrate(rgba, design, req.calibration)
  return { ...design, data: rgba }
}
