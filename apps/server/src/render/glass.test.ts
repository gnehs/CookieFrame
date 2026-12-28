import { describe, expect, test } from 'bun:test'
import { clarityOf, type GlassClock } from '@cookieframe/themes'
import { glassField, renderGlass } from '@cookieframe/render/glass'
import { buildTube, fitHeight, tubeInk } from '@cookieframe/render/tube'

const size = { width: 900, height: 600 }
const clock: GlassClock = {
  text: '10:01',
  rect: { x: 50, y: 40, w: 800, h: 560 },
  align: 'center',
  edge: 'top',
  digitWidth: 150,
  height: { min: 200, max: 450 },
  color: '#ffffff',
}
type Rgb = [number, number, number]

function paint(at: (x: number, y: number) => Rgb): Uint8Array {
  const out = new Uint8Array(size.width * size.height * 4)
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++) out.set([...at(x, y), 255], (y * size.width + x) * 4)
  return out
}

const tube = buildTube(clock, 300)
/** Left side of the 0 in "10": an upright tube, sampled halfway down. */
const zero = tube.cells[1]!
const middle = Math.round(zero.x + tube.half)
const row = Math.round(zero.y + 150)

function render(backdrop: Uint8Array, inFront: Uint8Array | null = null, glassClarity = 0.5) {
  const g = renderGlass({ backdrop, tube, field: glassField(tube, size), tint: [255, 255, 255], size, inFront, emphasis: 'none', clarity: clarityOf({ glassClarity }) })
  return (x: number, y: number) => {
    const o = ((y - g.box.y) * g.box.w + x - g.box.x) * 4
    return [...g.image.data.subarray(o, o + 4)] as [number, number, number, number]
  }
}

describe('glass clock material', () => {
  test('the tube stands out from dark, mid and bright photos', () => {
    for (const v of [12, 60, 120]) expect(render(paint(() => [v, v, v]))(middle, row)[0]).toBeGreaterThan(v * 1.2)
  })

  test('upright edges catch the light, level ones barely', () => {
    const at = render(paint(() => [40, 40, 40]))
    const brightest = (px: number[][]) => Math.max(...px.map((p) => p[0]!))
    const across = [0, 1, 2, 3].map((k) => at(Math.round(zero.x) + k, row))
    const top = [0, 1, 2, 3].map((k) => at(Math.round(zero.x + zero.w / 2), Math.round(zero.y) + k))
    expect(brightest(across)).toBeGreaterThan(brightest(top) + 60)
  })

  test('the middle is clear and the edge shows a displaced part of the photo', () => {
    // Red up to just past the tube, blue beyond.
    const at = render(paint((x) => (x < zero.x + zero.w * 0.2 ? [200, 0, 0] : [0, 0, 200])))
    const [mr, , mb] = at(middle, row)
    expect(mr).toBeGreaterThan(mb)
    const [er, , eb] = at(Math.round(zero.x) + 1, row)
    expect(eb).toBeGreaterThan(er)
  })

  test('frosted glass covers more of the photo, clear glass almost none in the middle', () => {
    const middleOf = (clarity: number) => render(paint(() => [60, 60, 60]), null, clarity)(middle, row)[0]
    expect(middleOf(1)).toBeLessThan(72)
    expect(middleOf(0.5)).toBeGreaterThan(middleOf(1) + 15)
    expect(middleOf(0)).toBeGreaterThan(middleOf(0.5) + 30)
  })

  test('a subject in front of the glass is not refracted into it', () => {
    const subject = (x: number) => x >= zero.x + zero.w * 0.2
    const backdrop = paint((x) => (subject(x) ? [0, 220, 0] : [90, 90, 90]))
    const matte = new Uint8Array(size.width * size.height).map((_, i) => (subject(i % size.width) ? 255 : 0))
    const cast = ([r, g]: number[]) => g! - r!
    const x = Math.round(zero.x) + 1
    expect(cast(render(backdrop)(x, row))).toBeGreaterThan(20)
    expect(Math.abs(cast(render(backdrop, matte)(x, row)))).toBeLessThan(10)
  })
})

describe('glass clock shape', () => {
  test('every digit fills its cell and leaves its neighbours alone', () => {
    for (const d of '0123456789') {
      const t = buildTube({ ...clock, text: d }, 300)
      const { ink } = tubeInk(t, size)
      let [x0, y0, x1, y1] = [size.width, size.height, 0, 0]
      ink.forEach((v, i) => {
        if (v < 128) return
        const [x, y] = [i % size.width, Math.floor(i / size.width)]
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      })
      const c = t.cells[0]!
      for (const [got, want] of [[x0, c.x], [x1 + 1, c.x + c.w], [y0, c.y], [y1 + 1, c.y + c.h]] as const)
        expect(Math.abs(got - want)).toBeLessThanOrEqual(8)
    }
  })

  const matteBelow = (y: number) => ({
    data: new Uint8Array(size.width * size.height).map((_, i) => (i / size.width >= y ? 255 : 0)),
    w: size.width,
    h: size.height,
    scale: 1,
  })

  test('digits reach down to the subject, and no further than a small overlap', () => {
    const tall = fitHeight(clock, matteBelow(600))
    const shorter = fitHeight(clock, matteBelow(340))
    expect(tall).toBe(450)
    expect(shorter).toBeGreaterThan(300)
    expect(shorter).toBeLessThan(380)
    expect(fitHeight(clock, matteBelow(60))).toBe(200)
  })

  test('the height does not change with the digits shown', () => {
    const m = matteBelow(340)
    expect(fitHeight({ ...clock, text: '11:11' }, m)).toBe(fitHeight({ ...clock, text: '20:48' }, m))
  })
})

describe('glass clock at the bottom edge', () => {
  const bottom: GlassClock = { ...clock, edge: 'bottom', rect: { x: 50, y: 0, w: 800, h: 560 } }

  test('keeps its foot in place and grows up until it meets the subject', () => {
    const matte = new Uint8Array(size.width * size.height)
    matte.fill(255, 0, size.width * 250)
    const height = fitHeight(bottom, { data: matte, w: size.width, h: size.height, scale: 1 })
    expect(height).toBeGreaterThan(300)
    expect(height).toBeLessThan(bottom.height.max)
    const { box } = buildTube(bottom, height)
    expect(box.y + box.h).toBe(560)
  })
})
