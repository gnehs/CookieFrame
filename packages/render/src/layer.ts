import { platform } from '#platform'
import { fromJsx } from 'takumi-js/helpers/jsx'
import type { PixelSize } from '@cookieframe/shared'
import type { ThemeNode } from '@cookieframe/themes'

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

/** Heights of the nodes directly inside the layer's root. */
export const heightsOf = (layer: Layer, size: PixelSize): Promise<number[]> => platform.heights(layer.node, layer.css, size)
