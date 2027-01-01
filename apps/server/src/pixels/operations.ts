import type { RenderRequest } from '@cookieframe/shared'
import type { FrameInspection } from '../render/index'
import { coverFrame, dHash, fitMatte, laplacianVariance, matteFromModel, modelInput, normalise, scaleInside, sizeOf, thumbhashPng } from './images'
import { loadRenderer, type RenderFn } from './renderer'

export type { RenderFn }

let renderer: Promise<RenderFn> | null = null

/**
 * Everything that touches pixels. The libraries behind it, the fonts and what they leave behind in
 * the allocator take hundreds of MB, so the server calls these through `ChildPixels` and imports
 * only their type from here.
 */
export const operations = {
  render: async (req: RenderRequest) => (await (renderer ??= loadRenderer()))(req),
  inspect: async (req: RenderRequest): Promise<FrameInspection> => (await import('../render/index')).inspectFrame(req),
  normalise,
  sizeOf,
  scaleInside,
  coverFrame,
  laplacianVariance,
  dHash,
  thumbhashPng,
  modelInput,
  matteFromModel,
  fitMatte,
}

export type Pixels = typeof operations
