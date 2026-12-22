import { join } from 'node:path'
import { Renderer } from 'takumi-js/node'
import { fromJsx } from 'takumi-js/helpers/jsx'
import type { PixelSize } from '@cookieframe/shared'
import type { ThemeNode } from '@cookieframe/themes'

export const FONT_DIR = join(import.meta.dir, '..', '..', 'assets', 'fonts')
/** Latin letters and digits come from Inter; everything it lacks falls through to Noto Sans TC. */
const FONTS = [
  { name: 'Inter', file: 'Inter-VF.ttf' },
  { name: 'Noto Sans TC', file: 'NotoSansTC-VF.ttf' },
]

type TakumiNode = Awaited<ReturnType<typeof fromJsx>>['node']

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
export async function renderRgba(layer: Layer, size: PixelSize): Promise<Uint8Array> {
  const r = await getRenderer()
  const buf = await r.render(layer.node, {
    width: size.width,
    height: size.height,
    format: 'raw',
    css: layer.css,
    lang: 'zh-TW',
  })
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}
