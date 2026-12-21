import type { RenderRequest, RenderResult } from '@cookieframe/shared'
import { coverFrame } from '../photos/pipeline'

/** A variable specifier keeps typecheck independent of whether src/render exists yet. */
const RENDER_MODULE = '../render/index'

export type RenderFn = (req: RenderRequest) => Promise<RenderResult>

/**
 * The only import of src/render (owned by the render module). Loaded lazily so tests inject a fake
 * and a missing or broken render module degrades to photo-only frames instead of a crash.
 */
export async function loadRenderer(log: (m: string) => void = console.error): Promise<RenderFn> {
  try {
    const mod = (await import(RENDER_MODULE)) as { renderFrame: RenderFn }
    if (typeof mod.renderFrame === 'function') return mod.renderFrame
    log('src/render does not export renderFrame; using photo-only frames')
  } catch (e) {
    log(`src/render failed to load (${(e as Error).message}); using photo-only frames`)
  }
  return photoOnlyRenderer
}

/** Degraded renderer: the photo filling the screen, no clock. */
export const photoOnlyRenderer: RenderFn = async (req) => ({
  jpeg: await coverFrame(req.photo?.source ?? null, req.size, req.calibration.jpegQuality),
  layout: req.layout,
  occlusionRejectReason: 'renderer unavailable',
})
