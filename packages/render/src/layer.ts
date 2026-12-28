import { platform } from '#platform'
import { fromJsx } from 'takumi-js/helpers/jsx'
import type { PixelSize } from '@cookieframe/shared'
import type { ThemeNode } from '@cookieframe/themes'
import { Lru } from './lru'

export type TakumiNode = Awaited<ReturnType<typeof fromJsx>>['node']

export interface Layer {
  node: TakumiNode
  css: string[]
}

export async function toLayer(el: ThemeNode): Promise<Layer | null> {
  if (!el) return null
  const { node, css } = await fromJsx(el)
  return { node, css }
}

/** Renders a node tree to straight-alpha RGBA, `width * height * 4` bytes. */
export const renderRgba = (layer: Layer, size: PixelSize): Promise<Uint8Array> => platform.draw(layer.node, layer.css, size)

const imageIds = new WeakMap<object, number>()
let images = 0
function imageId(pixels: object): number {
  let id = imageIds.get(pixels)
  if (id === undefined) imageIds.set(pixels, (id = ++images))
  return id
}

/** Equal for layers that draw the same pixels; pictures in them count as the same only when they are one buffer. */
export const layerKey = (layer: Layer, size: PixelSize) =>
  JSON.stringify([size.width, size.height, layer.css, layer.node], (_, v: unknown) => (ArrayBuffer.isView(v) ? imageId(v) : v))

const drawn = new Lru<Promise<Uint8Array>>(() => platform.canvasCacheSize)

/** `renderRgba` for layers likely to come back next minute. The pixels are shared: do not write to them. */
export const renderKept = (layer: Layer, size: PixelSize): Promise<Uint8Array> => drawn.get(layerKey(layer, size), () => renderRgba(layer, size))

/** Heights of the nodes directly inside the layer's root. */
export const heightsOf = (layer: Layer, size: PixelSize): Promise<number[]> => platform.heights(layer.node, layer.css, size)
