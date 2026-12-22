import type { NormRect } from '@cookieframe/shared'
import wasm, { init, Renderer } from 'takumi-js/wasm'
import { blur } from '../blur'
import { BACKDROP } from '../constants'
import { cropBox } from './crop'
import { CUBIC, gaussian, halve, lightness, resize, setLightness, sharpen, type Pixels } from './pixels'
import type { Platform } from './types'

export { FONTS } from '../fonts'

const renderer = Promise.withResolvers<Renderer>()

/** Must be called once with the files of `FONTS`; nothing is drawn before that. */
export async function start(fonts: { name: string; data: ArrayBuffer }[]): Promise<void> {
  await init({ module_or_path: await wasm })
  const r = new Renderer()
  for (const f of fonts) await r.registerFont(f)
  renderer.resolve(r)
}

const decoded = new WeakMap<Uint8Array, Promise<Pixels>>()

/** Decoded once per source: every edit crops the same few photos again. */
function decode(src: Uint8Array): Promise<Pixels> {
  let hit = decoded.get(src)
  if (!hit) {
    hit = (async () => {
      const bitmap = await createImageBitmap(new Blob([src as Uint8Array<ArrayBuffer>]))
      const { width, height } = bitmap
      const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bitmap, 0, 0)
      bitmap.close()
      return { data: ctx.getImageData(0, 0, width, height).data, width, height, channels: 4 }
    })()
    decoded.set(src, hit)
  }
  return hit
}

const halves = new WeakMap<Pixels, Pixels>()

/** The smallest halving of `img` that still has a pixel for each one wanted, as sharp does when it opens a JPEG. */
function atLeast(img: Pixels, crop: NormRect | null, w: number, h: number): Pixels {
  let p = img
  while (((crop?.w ?? 1) * p.width) / 2 >= w && ((crop?.h ?? 1) * p.height) / 2 >= h) {
    let half = halves.get(p)
    if (!half) halves.set(p, (half = halve(p)))
    p = half
  }
  return p
}

const whole = (p: Pixels) => cropBox(null, p.width, p.height)

export const platform: Platform = {
  // The stage at two sizes and a thumbnail per theme.
  canvasCacheSize: 16,
  async sizeOf(src) {
    const { width, height } = await decode(src)
    return { width, height }
  },
  async photo(src, { crop, w, h, sharpenSigma }) {
    const img = atLeast(await decode(src), crop, w, h)
    const rgb = resize(img, cropBox(crop, img.width, img.height), w, h, 3)
    if (sharpenSigma > 0) sharpen(rgb, w, h, sharpenSigma)
    return rgb
  },
  async matte(src, { crop, w, h }) {
    const img = atLeast(await decode(src), crop, w, h)
    return resize(img, cropBox(crop, img.width, img.height), w, h, 1, CUBIC)
  },
  async matteProbe(src, edge) {
    const img = await decode(src)
    const k = edge / Math.max(img.width, img.height)
    const width = Math.max(1, Math.round(img.width * k))
    const height = Math.max(1, Math.round(img.height * k))
    return { data: resize(img, whole(img), width, height, 1), width, height }
  },
  async backdrop(src, w, h) {
    const img = await decode(src)
    const sw = Math.max(8, Math.round(w / BACKDROP.downscale))
    const sh = Math.max(8, Math.round(h / BACKDROP.downscale))
    const k = Math.min(img.width / sw, img.height / sh)
    const [cw, ch] = [Math.round(sw * k), Math.round(sh * k)]
    const box = { left: (img.width - cw) >> 1, top: (img.height - ch) >> 1, width: cw, height: ch }
    const small = resize(img, box, sw, sh, 3)
    for (let c = 0; c < 3; c++) {
      const plane = Float32Array.from({ length: sw * sh }, (_, i) => small[i * 3 + c]!)
      gaussian(plane, sw, sh, BACKDROP.blurSigma).forEach((v, i) => (small[i * 3 + c] = Math.round(v)))
    }
    lightness(small).forEach((L, i) => setLightness(small, i * 3, L * BACKDROP.brightness))
    const pixels = { data: small, width: sw, height: sh, channels: 3 }
    return resize(pixels, whole(pixels), w, h, 3, CUBIC)
  },
  async blurAlpha(alpha, { width, height }, sigma) {
    return Uint8Array.from(gaussian(Float32Array.from(alpha), width, height, sigma), Math.round)
  },
  async blurRgba(rgba, { width, height }, sigma) {
    const n = width * height
    const out = new Uint8Array(n * 4)
    const plane = (c: number) => {
      const p = new Float32Array(n)
      for (let i = 0; i < n; i++) p[i] = c === 3 ? rgba[i * 4 + 3]! : (rgba[i * 4 + c]! * rgba[i * 4 + 3]!) / 255
      return blur(p, width, height, sigma)
    }
    const alpha = plane(3)
    for (let i = 0; i < n; i++) out[i * 4 + 3] = Math.round(alpha[i]!)
    for (let c = 0; c < 3; c++) {
      const p = plane(c)
      for (let i = 0; i < n; i++) if (alpha[i]! > 0.5) out[i * 4 + c] = Math.max(0, Math.min(255, Math.round((p[i]! * 255) / alpha[i]!)))
    }
    return out
  },
  async heights(node, css, size) {
    const r = await renderer.promise
    return (await r.measure(node, { width: size.width, height: size.height, css, lang: 'zh-TW' })).children.map((c) => c.height)
  },
  async draw(node, css, size) {
    const r = await renderer.promise
    return r.render(node, { width: size.width, height: size.height, format: 'raw', css, lang: 'zh-TW' })
  },
}
