import type { NormRect, PixelSize } from '@cookieframe/shared'
import type { TakumiNode } from '../layer'

/**
 * What the renderer needs from its host. `#platform` resolves to sharp and native Takumi on the
 * server, and to canvas decoding and Takumi's WASM build in the browser. Everything else is shared.
 * Pixels are 8-bit sRGB, rows top to bottom, without padding.
 */
export interface Platform {
  /** How many prepared photos to keep; each costs about 10 bytes per canvas pixel. */
  canvasCacheSize: number
  /** Size of an encoded image once its EXIF orientation is applied. */
  sizeOf(src: Uint8Array): Promise<PixelSize>
  /** Upright RGB of `crop` (all of it when null) stretched to `w` × `h`, then sharpened. */
  photo(src: Uint8Array, o: { crop: NormRect | null; w: number; h: number; sharpenSigma: number }): Promise<Uint8Array>
  /** One byte per pixel of `crop` of a matte that lies over a photo of size `over`. */
  matte(src: Uint8Array, o: { over: PixelSize; crop: NormRect | null; w: number; h: number }): Promise<Uint8Array>
  /** The whole matte, fitted inside a square of `edge` px. */
  matteProbe(src: Uint8Array, edge: number): Promise<{ data: Uint8Array; width: number; height: number }>
  /** RGB of the photo covering `w` × `h`, blurred and darkened to stand behind a photo shown whole. */
  backdrop(src: Uint8Array, w: number, h: number): Promise<Uint8Array>
  blurAlpha(alpha: Uint8Array, size: PixelSize, sigma: number): Promise<Uint8Array>
  /** Blurs straight-alpha RGBA weighted by its alpha. */
  blurRgba(rgba: Uint8Array, size: PixelSize, sigma: number): Promise<Uint8Array>
  /** Heights of the nodes directly inside a tree's root, once laid out. */
  heights(node: TakumiNode, css: string[], size: PixelSize): Promise<number[]>
  /** Straight-alpha RGBA of a node tree. */
  draw(node: TakumiNode, css: string[], size: PixelSize): Promise<Uint8Array>
}
