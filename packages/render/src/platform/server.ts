import { join } from 'node:path'
import sharp from 'sharp'
import { Renderer } from 'takumi-js/node'
import type { PixelSize } from '@cookieframe/shared'
import { BACKDROP } from '../constants'
import { FONTS } from '../fonts'
import { cropBox } from './crop'
import type { Platform } from './types'

export const FONT_DIR = join(import.meta.dir, '..', '..', '..', '..', 'apps', 'server', 'assets', 'fonts')

let renderer: Promise<Renderer> | null = null

/** One renderer per process; the variable fonts are parsed once. */
function getRenderer(): Promise<Renderer> {
  renderer ??= (async () => {
    const r = new Renderer()
    for (const { name, file } of FONTS) {
      await r.registerFont({ name, data: await Bun.file(join(FONT_DIR, file)).arrayBuffer() })
    }
    return r
  })()
  return renderer
}

/** Remembers what was worked out from an encoded image for as long as its bytes are around. */
function perImage<T>(make: (src: Uint8Array) => Promise<T>) {
  const known = new WeakMap<Uint8Array, Promise<T>>()
  return (src: Uint8Array): Promise<T> => {
    let hit = known.get(src)
    if (!hit) {
      hit = make(src)
      hit.catch(() => known.delete(src))
      known.set(src, hit)
    }
    return hit
  }
}

const sizeOf = perImage(async (src): Promise<PixelSize> => {
  const m = await sharp(src).metadata()
  const swap = (m.orientation ?? 1) >= 5
  return { width: swap ? m.height! : m.width!, height: swap ? m.width! : m.height! }
})

export const platform: Platform = {
  canvasCacheSize: 6,
  sizeOf,
  async photo(src, { crop, w, h, sharpenSigma }) {
    let img = sharp(src).rotate()
    if (crop) {
      const size = await sizeOf(src)
      img = img.extract(cropBox(crop, size.width, size.height))
    }
    img = img.resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).toColourspace('srgb')
    if (sharpenSigma > 0) img = img.sharpen({ sigma: sharpenSigma })
    return img.removeAlpha().raw().toBuffer()
  },
  async matte(src, { over, crop, w, h }) {
    let img = sharp(src).greyscale()
    const m = await img.metadata()
    if (m.width !== over.width || m.height !== over.height) {
      const { data, info } = await img.resize(over.width, over.height, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
      img = sharp(data, { raw: info }).greyscale()
    }
    if (crop) img = img.extract(cropBox(crop, over.width, over.height))
    return img.resize(w, h, { fit: 'fill', kernel: 'cubic' }).extractChannel(0).raw().toBuffer()
  },
  async matteProbe(src, edge) {
    const { data, info } = await sharp(src)
      .greyscale()
      .resize(edge, edge, { fit: 'inside' })
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
    return { data: new Uint8Array(data), width: info.width, height: info.height }
  },
  async backdrop(src, w, h) {
    const small = await sharp(src)
      .rotate()
      .resize(Math.max(8, Math.round(w / BACKDROP.downscale)), Math.max(8, Math.round(h / BACKDROP.downscale)), { fit: 'cover' })
      .blur(BACKDROP.blurSigma)
      .modulate({ brightness: BACKDROP.brightness })
      .toBuffer()
    return sharp(small).resize(w, h, { fit: 'fill', kernel: 'cubic' }).removeAlpha().toColourspace('srgb').raw().toBuffer()
  },
  blurAlpha: (alpha, { width, height }, sigma) =>
    sharp(alpha, { raw: { width, height, channels: 1 } })
      .blur(sigma)
      .extractChannel(0)
      .raw()
      .toBuffer(),
  blurRgba: (rgba, { width, height }, sigma) =>
    sharp(rgba, { raw: { width, height, channels: 4 } })
      .blur(sigma)
      .raw()
      .toBuffer(),
  async heights(node, css, size) {
    const r = await getRenderer()
    return (await r.measure(node, { width: size.width, height: size.height, css, lang: 'zh-TW' })).children.map((c) => c.height)
  },
  async draw(node, css, size) {
    const r = await getRenderer()
    const buf = await r.render(node, { width: size.width, height: size.height, format: 'raw', css, lang: 'zh-TW' })
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  },
}
