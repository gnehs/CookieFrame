import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { gaussian, lightness, resize, sharpen } from '@cookieframe/render/platform/pixels'
import { platform } from '@cookieframe/render/platform/server'
import sharp from 'sharp'

/** The admin page previews with these; the frames get sharp's. They may differ by rounding, not by eye. */
const source = new Uint8Array(await Bun.file(join(import.meta.dir, '../../test-fixtures/person-landscape.jpg')).arrayBuffer())
const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const image = { data: new Uint8Array(data), width: info.width, height: info.height, channels: 4 }
const whole = { left: 0, top: 0, width: info.width, height: info.height }

function meanDiff(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length)
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!)
  return sum / a.length
}

describe('browser pixel work matches sharp', () => {
  test.each([
    ['shrinking', 640, 400, 1],
    // libvips samples half a source pixel to the side when it enlarges; on film grain that is all of this.
    ['enlarging', 3600, 2400, 3],
  ])('%s', async (_, w, h, limit) => {
    const want = await platform.photo(source, { crop: null, w, h, sharpenSigma: 0 })
    expect(meanDiff(resize(image, whole, w, h, 3), want)).toBeLessThan(limit)
  })

  test('sharpening', async () => {
    const [w, h] = [640, 400]
    const plain = await platform.photo(source, { crop: null, w, h, sharpenSigma: 0 })
    const want = await platform.photo(source, { crop: null, w, h, sharpenSigma: 0.9 })
    const got = new Uint8Array(plain)
    sharpen(got, w, h, 0.9)
    expect(meanDiff(got, want)).toBeLessThan(1)
    expect(meanDiff(got, want)).toBeLessThan(meanDiff(plain, want))
  })

  test('blurring', async () => {
    const [w, h] = [320, 200]
    const alpha = Uint8Array.from(lightness(await platform.photo(source, { crop: null, w, h, sharpenSigma: 0 })), Math.round)
    const want = await platform.blurAlpha(alpha, { width: w, height: h }, 0.6)
    expect(meanDiff(Uint8Array.from(gaussian(Float32Array.from(alpha), w, h, 0.6), Math.round), want)).toBeLessThan(1)
  })
})
