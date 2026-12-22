import { describe, expect, test } from 'bun:test'
import { renderGlass } from './glass'

const size = { width: 300, height: 200 }
type Rgb = [number, number, number]

function paint(at: (x: number, y: number) => [...Rgb, number]): Uint8Array {
  const out = new Uint8Array(size.width * size.height * 4)
  for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) out.set(at(x, y), (y * size.width + x) * 4)
  return out
}

/** One upright bar standing in for a digit: x 130–170, y 40–160. */
const bar = paint((x, y) => [255, 255, 255, x >= 130 && x < 170 && y >= 40 && y < 160 ? 255 : 0])

function pixel(glass: NonNullable<ReturnType<typeof renderGlass>>, x: number, y: number) {
  const o = ((y - glass.box.y) * glass.box.w + x - glass.box.x) * 4
  return [...glass.image.data.subarray(o, o + 4)] as [number, number, number, number]
}

const render = (backdrop: Uint8Array, inFront: Uint8Array | null = null) =>
  renderGlass({ backdrop, glyphs: bar, size, inFront, emphasis: 'none' })!

describe('liquid glass', () => {
  test('the face stays readable on dark, mid and bright photos', () => {
    for (const v of [12, 60, 110]) {
      const [r] = pixel(render(paint(() => [v, v, v, 255])), 150, 100)
      expect(r).toBeGreaterThan(v * 1.25)
    }
  })

  test('the photo shows through, bent near the edge', () => {
    // Red left of x=140, blue right of it. Straight through, x=134 would be red.
    const g = render(paint((x) => (x < 140 ? [200, 0, 0, 255] : [0, 0, 200, 255])))
    const edge = pixel(g, 134, 100)
    expect(edge[2]).toBeGreaterThan(edge[0])
  })

  test('a subject in front of the glass is not refracted into it', () => {
    const green = (x: number) => x >= 143
    const backdrop = paint((x) => (green(x) ? [0, 220, 0, 255] : [90, 90, 90, 255]))
    const matte = new Uint8Array(size.width * size.height).map((_, i) => (green(i % size.width) ? 255 : 0))
    const cast = (p: number[]) => p[1]! - p[0]!
    expect(cast(pixel(render(backdrop), 134, 100))).toBeGreaterThan(40)
    expect(Math.abs(cast(pixel(render(backdrop, matte), 134, 100)))).toBeLessThan(15)
  })

  test('nothing is drawn away from the digits', () => {
    const g = render(paint(() => [80, 80, 80, 255]))
    expect(pixel(g, g.box.x, g.box.y)[3]).toBe(0)
  })

  test('no digits, no glass', () => {
    const blank = new Uint8Array(size.width * size.height * 4)
    expect(renderGlass({ backdrop: blank, glyphs: blank, size, inFront: null, emphasis: 'none' })).toBeNull()
  })
})
