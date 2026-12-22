import type { RenderRequest } from '@cookieframe/shared'

/** The part of a frame the server knows and the settings do not. */
export type Scene = Pick<RenderRequest, 'photo' | 'pairedPhoto' | 'timeZone' | 'weather' | 'events'>
/** The part the editor changes. */
export type Look = Pick<RenderRequest, 'theme' | 'options' | 'calibration' | 'rotation' | 'size'>

/** `slot` names a place on the page; a newer job for it replaces one that has not started. */
export interface Job {
  slot: string
  look: Look
  /** Longest side to draw at. */
  edge: number
}

export type ToWorker =
  | { type: 'start'; fonts: { name: string; data: ArrayBuffer }[] }
  | { type: 'scene'; id: number; scene: Scene }
  | { type: 'draw'; job: Job }

export interface Drawn {
  slot: string
  sceneId: number
  bitmap: ImageBitmap
  hasMatte: boolean
  /** Why the clock is on top of the subject; null when the subject covers it. */
  reason: string | null
  /** Whether the head rises out of the picture. */
  poppedOut: boolean
}

export type FromWorker = { type: 'ready' } | { type: 'failed'; message: string } | ({ type: 'drawn' } & Drawn) | { type: 'error'; slot: string; sceneId: number; message: string }
