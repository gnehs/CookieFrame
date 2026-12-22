import { describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import { ThemeOptions, type PhotoFace, type NormRect, type PreparedPhoto, type ThemeId } from '@cookieframe/shared'
import { chooseCrop, computeLayout } from '@cookieframe/render/layout'

/** Matte shapes in normalised source coordinates. */
type Shape = { circle: [cx: number, cy: number, r: number] } | { rect: NormRect }

const MATTE_LONG_SIDE = 300

async function syntheticPhoto(width: number, height: number, shapes: Shape[], faces: PhotoFace[] = []): Promise<PreparedPhoto> {
  const scale = MATTE_LONG_SIDE / Math.max(width, height)
  const mw = Math.round(width * scale)
  const mh = Math.round(height * scale)
  const alpha = new Uint8Array(mw * mh)
  for (let y = 0; y < mh; y++)
    for (let x = 0; x < mw; x++) {
      const u = (x + 0.5) / mw
      const v = (y + 0.5) / mh
      const inside = shapes.some((s) =>
        'circle' in s
          ? Math.hypot((u - s.circle[0]) * width, (v - s.circle[1]) * height) <= s.circle[2] * width
          : u >= s.rect.x && u < s.rect.x + s.rect.w && v >= s.rect.y && v < s.rect.y + s.rect.h,
      )
      if (inside) alpha[y * mw + x] = 255
    }
  const matte = await sharp(alpha, { raw: { width: mw, height: mh, channels: 1 } }).png().toBuffer()
  const source = await sharp({ create: { width, height, channels: 3, background: '#6a8caf' } }).jpeg().toBuffer()
  return {
    source: new Uint8Array(source),
    matte: new Uint8Array(matte),
    meta: { assetId: 'synthetic', width, height, takenAt: null, city: '', country: '', description: '', faces },
  }
}

/** A plush-like subject: round head on top of a body that runs off the source bottom. */
function figure(cx: number, headTop: number, headR: number, aspect: number): Shape[] {
  const headCy = headTop + headR * aspect
  return [
    { circle: [cx, headCy, headR] },
    { rect: { x: cx - headR * 1.4, y: headCy, w: headR * 2.8, h: 1 - headCy } },
  ]
}

function headBox(cx: number, headTop: number, headR: number, aspect: number): NormRect {
  return { x: cx - headR, y: headTop, w: headR * 2, h: headR * 2 * aspect }
}

function contains(crop: NormRect, box: NormRect) {
  const eps = 1e-6
  return (
    box.x >= crop.x - eps &&
    box.y >= crop.y - eps &&
    box.x + box.w <= crop.x + crop.w + eps &&
    box.y + box.h <= crop.y + crop.h + eps
  )
}

function layout(theme: ThemeId, size: { width: number; height: number }, photo: PreparedPhoto) {
  return computeLayout({ size, rotation: 0, theme, options: ThemeOptions.parse({}), photo, timeZone: 'Asia/Taipei' })
}

describe('subject-aware crops from the matte', () => {
  // Portrait-ish rects on wider sources: the crop keeps about half the width, so a subject at the
  // edge only survives if the crop moves to it.
  const edgeCases: { theme: ThemeId; source: [number, number] }[] = [
    { theme: 'classic', source: [1500, 1500] },
    { theme: 'agenda', source: [2000, 1000] },
    { theme: 'cinema', source: [2000, 1000] },
  ]
  for (const { theme, source: [w, h] } of edgeCases)
    test(`${theme}: a face-less subject at the left edge keeps its head`, async () => {
      const photo = await syntheticPhoto(w, h, figure(0.11, 0.12, 0.06, w / h))
      const { crop } = await layout(theme, { width: 540, height: 960 }, photo)
      expect(crop).not.toBeNull()
      expect(contains(crop!, headBox(0.11, 0.12, 0.06, w / h))).toBe(true)
    })

  test('a body running off the source bottom does not drag the crop down past the head', async () => {
    // Portrait source, square canvas: the crop is 2/3 of the height and could slide to the bottom.
    const photo = await syntheticPhoto(1000, 1500, figure(0.5, 0.15, 0.12, 1000 / 1500))
    const { crop } = await layout('classic', { width: 800, height: 800 }, photo)
    expect(crop).not.toBeNull()
    const head = headBox(0.5, 0.15, 0.12, 1000 / 1500)
    expect(contains(crop!, head)).toBe(true)
    // Headroom: the head does not touch the crop's top edge.
    expect((head.y - crop!.y) / crop!.h).toBeGreaterThan(0.05)
  })

  test('room above the head outweighs more of the body', async () => {
    // Broad shoulders down to the source bottom: every step up loses a good share of the subject.
    const shoulders = { rect: { x: 0.05, y: 0.45, w: 0.9, h: 0.55 } }
    const photo = await syntheticPhoto(1000, 1500, [...figure(0.5, 0.2, 0.15, 1000 / 1500), shoulders])
    const { crop } = await layout('classic', { width: 900, height: 900 }, photo)
    expect((0.2 - crop!.y) / crop!.h).toBeGreaterThan(0.05)
  })

  test('a named face and a face-less matte subject are both kept', async () => {
    const face = { box: { x: 0.3, y: 0.2, w: 0.06, h: 0.1 }, personName: '小餅' }
    const photo = await syntheticPhoto(1500, 1000, figure(0.56, 0.25, 0.05, 1.5), [face])
    const { crop } = await layout('classic', { width: 600, height: 800 }, photo)
    expect(crop).not.toBeNull()
    expect(contains(crop!, face.box)).toBe(true)
    expect(contains(crop!, headBox(0.56, 0.25, 0.05, 1.5))).toBe(true)
  })

  test('when every crop would cut a head, the whole photo is shown', async () => {
    const photo = await syntheticPhoto(1500, 1500, [...figure(0.12, 0.1, 0.08, 1), ...figure(0.88, 0.1, 0.08, 1)])
    expect((await layout('classic', { width: 540, height: 960 }, photo)).crop).toBeNull()
    expect(await chooseCrop(photo, { w: 540, h: 960 })).toBeNull()
  })

  test('the second photo of a pair is cropped around its matte subject', async () => {
    const photo = await syntheticPhoto(1500, 1500, figure(0.86, 0.12, 0.09, 1))
    const crop = await chooseCrop(photo, { w: 540, h: 960 })
    expect(crop).not.toBeNull()
    expect(contains(crop!, headBox(0.86, 0.12, 0.09, 1))).toBe(true)
  })
})

describe('clock position (lockscreen)', () => {
  const size = { width: 960, height: 540 }
  /** Fills the canvas aspect, so every crop is close to the whole photo. */
  const at = async (shapes: Shape[], face: NormRect) =>
    (await layout('lockscreen', size, await syntheticPhoto(1600, 900, shapes, [{ box: face, personName: '' }]))).clockAnchor

  test('moves to the free bottom corner when faces fill the top', async () => {
    const band = { x: 0, y: 0, w: 1, h: 0.5 }
    const right = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
    const left = { x: 0, y: 0.5, w: 0.5, h: 0.5 }
    expect(await at([{ rect: band }, { rect: right }], band)).toBe('bottom-left')
    expect(await at([{ rect: band }, { rect: left }], band)).toBe('bottom-right')
  })

  test('stays at the top when the subject is at the bottom', async () => {
    const low = { x: 0, y: 0.55, w: 1, h: 0.45 }
    expect(await at([{ rect: low }], low)).toMatch(/^top-/)
  })
})

describe('side-by-side portraits (lockscreen)', () => {
  const pair = async (first: PreparedPhoto, second: PreparedPhoto) =>
    computeLayout({ size: { width: 960, height: 540 }, rotation: 0, theme: 'lockscreen', options: ThemeOptions.parse({}), photo: first, pairedPhoto: second, timeZone: 'Asia/Taipei' })
  const plain = () => syntheticPhoto(900, 1200, [])

  test('the clock keeps off the faces of the second photo too', async () => {
    const top = { x: 0, y: 0, w: 1, h: 0.6 }
    const l = await pair(await plain(), await syntheticPhoto(900, 1200, [{ rect: top }], [{ box: top, personName: '' }]))
    expect(l.pairedAssetId).toBe('synthetic')
    expect(l.clockAnchor).toMatch(/-left$/)
  })

  test('the clock stays off the seam', async () => {
    expect((await pair(await plain(), await plain())).clockAnchor).not.toBe('top-center')
  })

  test('a second photo that cannot fill its half leaves the first one alone', async () => {
    expect((await pair(await plain(), await syntheticPhoto(300, 1500, []))).pairedAssetId).toBeNull()
  })
})
