import { describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import { OCCLUSION } from '@cookieframe/render/constants'
import { checkOcclusion } from '@cookieframe/render/occlusion'
import { baseRequest, loadPhoto } from '../../test-fixtures/fixtures'
import { inspectFrame } from './index'

const W = 200
const H = 100

/** Four 30×60 "digits" and a small colon, like a clock face. */
function clockInk(): Uint8Array {
  const ink = new Uint8Array(W * H)
  const boxes = [
    [10, 20, 30, 60],
    [50, 20, 30, 60],
    [96, 35, 8, 8],
    [120, 20, 30, 60],
    [160, 20, 30, 60],
  ] as const
  for (const [x0, y0, w, h] of boxes) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) ink[y * W + x] = 255
  return ink
}

function matte(paint: (x: number, y: number) => number): Uint8Array {
  const m = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[y * W + x] = paint(x, y)
  return m
}

/** A body rising from the bottom edge: `top` is the row where it starts. */
const body = (x0: number, x1: number, top: number, value = 255) => (x: number, y: number) =>
  x >= x0 && x < x1 && y >= top ? value : 0

describe('checkOcclusion (synthetic matte)', () => {
  test('a subject covering the lower part of two digits passes', () => {
    const v = checkOcclusion(clockInk(), matte(body(60, 130, 62)), W, H)
    expect(v.ok).toBe(true)
    expect(v.stats.overall).toBeGreaterThan(OCCLUSION.overallMin)
    expect(v.stats.overall).toBeLessThan(OCCLUSION.overallMax)
  })

  test('no subject on the canvas fails on subject share', () => {
    const v = checkOcclusion(clockInk(), matte(() => 0), W, H)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reason).toContain('主體占畫面')
  })

  test('a subject filling the frame fails on subject share', () => {
    const v = checkOcclusion(clockInk(), matte(() => 255), W, H)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reason).toContain('超過 70%')
  })

  test('a subject beside the clock is too little occlusion to bother', () => {
    const v = checkOcclusion(clockInk(), matte(body(0, 8, 0)), W, H)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reason).toContain('低於')
  })

  test('one digit mostly hidden fails the per-digit rule', () => {
    const v = checkOcclusion(clockInk(), matte(body(48, 82, 30)), W, H)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reason).toContain('單一數字')
  })

  test('covering the upper half of a digit fails even when little is covered overall', () => {
    const m = matte((x, y) => (x >= 160 && x < 190 && y >= 20 && y < 38) || (y >= 90 && x < 40) ? 255 : 0)
    const v = checkOcclusion(clockInk(), m, W, H)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reason).toContain('上半部')
  })

  test('hair-like semi-transparent overlap fails', () => {
    const v = checkOcclusion(clockInk(), matte(body(60, 130, 62, 140)), W, H)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reason).toContain('半透明')
  })

  test('the colon is treated as punctuation, not a digit', () => {
    const v = checkOcclusion(clockInk(), matte(body(60, 130, 62)), W, H)
    expect(v.stats.glyphs).toBe(4)
  })
})

describe('per-minute occlusion through the pipeline', () => {
  test('a solid matte over the whole photo is rejected and the clock moves on top', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    const photo = await loadPhoto('person-landscape')
    const full = await sharp(new Uint8Array(3000 * 2000).fill(255), { raw: { width: 3000, height: 2000, channels: 1 } }).png().toBuffer()
    req.photo = { ...photo, meta: { ...photo.meta, assetId: 'full-matte' }, matte: new Uint8Array(full) }
    req.layout = { crop: null, pairedAssetId: null, clockAnchor: 'top-center', occlusionAllowed: true }
    const r = await inspectFrame(req)
    expect(r.occluded).toBe(false)
    expect(r.occlusionRejectReason).toContain('主體占畫面')
  })

  test('a layout that disallows occlusion keeps the clock on top', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    req.layout = { crop: null, pairedAssetId: null, clockAnchor: 'top-center', occlusionAllowed: false }
    const r = await inspectFrame(req)
    expect(r.occluded).toBe(false)
    expect(r.occlusionRejectReason).toBe('此版面的時鐘位置不適合遮擋')
  })
})
