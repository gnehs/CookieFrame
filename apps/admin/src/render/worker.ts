import { composeFrame, computeLayout } from '@cookieframe/render'
import { start } from '@cookieframe/render/browser'
import type { Layout, PixelSize } from '@cookieframe/shared'
import type { FromWorker, Job, Look, Scene, ToWorker } from './protocol'

/** Runs the server's renderer in the browser, one frame at a time, always the newest job first come. */

/** While something is dragged, frames are drawn at this size and keep the crop they had, so the photo holds still. */
const DRAFT_EDGE = 560
/** A full frame faster than this needs no draft before it. */
const SMOOTH_MS = 70
/** A pause this long ends a drag; a full frame started sooner would hold up the next draft. */
const REST_MS = 140

const pending = new Map<string, Job & { draft: boolean }>()
const layouts = new Map<string, Promise<Layout>>()
/** The stage's last full frame, whose layout its drafts borrow. */
let settled: { look: Look; layout: Promise<Layout> | null } | null = null
let scene: (Scene & { id: number }) | null = null
/** How long the last full frame took once its layout was known. */
let fullMs = 0
let busy = false
let refine: ReturnType<typeof setTimeout> | undefined

const post = (m: FromWorker, transfer: Transferable[] = []) => self.postMessage(m, { transfer })
/** Lets newer messages in between two frames. */
const breathe = () => new Promise<void>((r) => setTimeout(r))

function shrink({ width, height }: PixelSize, edge: number): PixelSize {
  const k = Math.min(1, edge / Math.max(width, height))
  return { width: Math.max(2, Math.round(width * k)), height: Math.max(2, Math.round(height * k)) }
}

/** Colour, glass and calibration do not move anything, so they reuse the layout. */
function layoutKey(look: Look): string {
  const { color: _c, glassClarity: _g, ...shape } = look.options
  return JSON.stringify([look.theme, shape, look.rotation, look.size])
}

/** Whether a layout made for one still fits the other's photo and clock. */
const sameShape = (a: Look, b: Look) =>
  a.theme === b.theme && a.options.clockStyle === b.options.clockStyle && a.options.popOut === b.options.popOut && a.rotation === b.rotation && a.size.width === b.size.width && a.size.height === b.size.height

function layoutFor(s: Scene, look: Look): Promise<Layout> | null {
  if (!s.photo) return null
  const key = layoutKey(look)
  let hit = layouts.get(key)
  if (!hit) {
    hit = computeLayout({ ...look, photo: s.photo, pairedPhoto: s.pairedPhoto, timeZone: s.timeZone })
    layouts.set(key, hit)
    if (layouts.size > 60) layouts.delete(layouts.keys().next().value!)
  }
  return hit
}

async function draw(s: Scene, look: Look, layout: Promise<Layout> | null): Promise<Omit<Extract<FromWorker, { type: 'drawn' }>, 'type' | 'slot' | 'sceneId'>> {
  const { image, layout: used, occlusionRejectReason } = await composeFrame({
    ...s,
    ...look,
    layout: await layout,
    now: new Date(),
    notification: null,
    identify: null,
  })
  let bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(image.data as Uint8Array<ArrayBuffer>), image.width, image.height))
  if (look.rotation) {
    const canvas = new OffscreenCanvas(look.size.width, look.size.height)
    const ctx = canvas.getContext('2d')!
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((look.rotation * Math.PI) / 180)
    ctx.drawImage(bitmap, -image.width / 2, -image.height / 2)
    bitmap = canvas.transferToImageBitmap()
  }
  return { bitmap, hasMatte: !!s.photo?.matte, reason: occlusionRejectReason, poppedOut: !!used?.popOut }
}

async function run() {
  if (busy) return
  busy = true
  while (scene && pending.size) {
    const s = scene
    // The stage is what is being looked at; thumbnails wait for it.
    const job = pending.get('stage') ?? pending.values().next().value!
    pending.delete(job.slot)
    const full = { ...job.look, size: shrink(job.look.size, job.edge) }
    const known = layouts.has(layoutKey(full))
    const draft = job.draft && job.edge > DRAFT_EDGE && (!known || fullMs > SMOOTH_MS)
    const look = draft ? { ...full, size: shrink(full.size, DRAFT_EDGE) } : full
    const layout = draft && settled && sameShape(settled.look, full) ? settled.layout : layoutFor(s, look)
    if (job.slot === 'stage' && !draft) settled = { look: full, layout }
    const t0 = performance.now()
    try {
      const drawn = await draw(s, look, layout)
      post({ type: 'drawn', slot: job.slot, sceneId: s.id, ...drawn }, [drawn.bitmap])
    } catch (e) {
      post({ type: 'error', slot: job.slot, sceneId: s.id, message: e instanceof Error ? e.message : String(e) })
    }
    if (job.slot === 'stage' && !draft && known) fullMs = performance.now() - t0
    await breathe()
    if (draft) refine = setTimeout(() => (pending.set(job.slot, { ...job, draft: false }), void run()), REST_MS)
  }
  busy = false
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') {
    try {
      await start(data.fonts)
      post({ type: 'ready' })
    } catch (e) {
      post({ type: 'failed', message: e instanceof Error ? e.message : String(e) })
    }
    return
  }
  if (data.type === 'scene' || data.job.slot === 'stage') clearTimeout(refine)
  if (data.type === 'scene') {
    scene = { ...data.scene, id: data.id }
    pending.clear()
    layouts.clear()
    settled = null
  } else pending.set(data.job.slot, { ...data.job, draft: true })
  void run()
}
