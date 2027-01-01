import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import pixelmatch from 'pixelmatch'
import sharp from 'sharp'
import type { RenderRequest, ThemeId } from '@cookieframe/shared'
import { baseRequest, loadPhoto } from '../../test-fixtures/fixtures'
import { composeFrame } from '@cookieframe/render'
import { buildBubble } from '@cookieframe/render/bubble'
import { luminanceOf } from '@cookieframe/render/tone'
import { NOTIFICATION_TEXT, weatherKind } from '@cookieframe/themes'
import { inspectFrame, renderFrame } from './index'

const BASELINES = join(import.meta.dir, '..', '..', 'test-fixtures', 'baselines')
const UPDATE = process.env.UPDATE_SNAPSHOTS === '1'
/** Share of pixels allowed to differ beyond pixelmatch's per-pixel threshold. */
const MAX_DIFF_RATIO = 0.002

async function decode(jpeg: Uint8Array) {
  const { data, info } = await sharp(jpeg).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data: new Uint8Array(data), width: info.width, height: info.height }
}

async function expectMatchesBaseline(name: string, jpeg: Uint8Array) {
  const file = join(BASELINES, `${name}.jpg`)
  if (UPDATE || !(await Bun.file(file).exists())) {
    await Bun.write(file, jpeg)
    return
  }
  const [a, b] = await Promise.all([decode(jpeg), decode(new Uint8Array(await Bun.file(file).arrayBuffer()))])
  expect([a.width, a.height]).toEqual([b.width, b.height])
  const diff = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: 0.1 })
  expect(diff / (a.width * a.height)).toBeLessThanOrEqual(MAX_DIFF_RATIO)
}

const THEMES: ThemeId[] = ['classic', 'lockscreen', 'cover', 'gallery', 'agenda', 'cinema', 'bubble', 'words', 'calendar', 'stamp', 'desktop', 'seasons', 'night']
const SIZES = [
  { width: 960, height: 540 },
  { width: 540, height: 960 },
]

describe('theme snapshots (fixed photo and time)', () => {
  for (const theme of THEMES)
    for (const size of SIZES) {
      test(`${theme} ${size.width}x${size.height}`, async () => {
        const req = baseRequest(theme, size)
        req.photo = await loadPhoto(size.width > size.height ? 'person-landscape' : 'person-portrait')
        const res = await renderFrame(req)
        expect([...res.jpeg.subarray(0, 2)]).toEqual([0xff, 0xd8])
        await expectMatchesBaseline(`${theme}-${size.width}x${size.height}`, res.jpeg)
      })
    }

  test('long Chinese notification and 12-hour clock', async () => {
    const req: RenderRequest = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    req.options = { ...req.options, hour12: true }
    req.notification = {
      id: 'n',
      title: '門口有訪客',
      message: '「宅配」已送達一樓管理室，請於今天晚上九點前領取；逾時將退回寄件人。',
      icon: '門',
      priority: 'high',
      devices: [],
      expiresAt: 0,
      image: null,
    }
    await expectMatchesBaseline('lockscreen-notification-960x540', (await renderFrame(req)).jpeg)
  })
})

describe('notification card', () => {
  const [width, height] = [960, 540]
  const notification = { id: 'n', title: '門', message: '有訪客', priority: 'normal' as const, devices: [], expiresAt: 0, image: null }
  /** A frame over a grey photo with these columns. */
  const over = async (name: string, column: (x: number) => number, look: { glassClarity: number; card?: boolean }) => {
    const req = baseRequest('classic', { width, height })
    const pixels = new Uint8Array(width * height).map((_, i) => column(i % width))
    const source = new Uint8Array(await sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer())
    req.photo = { meta: { assetId: name, width, height, takenAt: null, city: '', country: '', description: '', faces: [] }, source, matte: null }
    req.options = { ...req.options, glassClarity: look.glassClarity }
    if (look.card !== false) req.notification = notification
    const { data } = (await composeFrame(req)).image
    return (x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)]
  }
  /** Bare glass, right of the text. */
  const [bare, row] = [560, 350]

  test('its text reads over a white photo, however clear the glass', async () => {
    const message = luminanceOf([1, 3, 5].map((i) => Number.parseInt(NOTIFICATION_TEXT.message.slice(i, i + 2), 16)))
    for (const glassClarity of [0, 0.5, 1]) {
      const at = await over('white', () => 255, { glassClarity })
      expect((message + 0.05) / (luminanceOf(at(bare, row)) + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('shows the photo sharp when clear and blurred when frosted', async () => {
    const range = async (glassClarity: number) => {
      const at = await over('stripes', (x) => (x % 16 < 8 ? 0 : 120), { glassClarity })
      const line = Array.from({ length: 80 }, (_, k) => at(bare + k, row)[1]!)
      return Math.max(...line) - Math.min(...line)
    }
    expect(await range(1)).toBeGreaterThan(60)
    expect(await range(0)).toBeLessThan(6)
  })

  test('leaves the rest of the photo as it was', async () => {
    const [on, off] = await Promise.all([true, false].map((card) => over('white', () => 255, { glassClarity: 0.5, card })))
    for (const [x, y] of [[480, 100], [100, 300], [900, 420]] as const) expect(on!(x, y)).toEqual(off!(x, y))
  })
})

describe('word clock', () => {
  test('stands clear of the head, with or without a matte', async () => {
    const req = baseRequest('words', { width: 540, height: 960 })
    for (const matte of [true, false]) {
      req.photo = await loadPhoto('person-portrait', { matte })
      expect((await renderFrame(req)).layout?.clockAnchor).toStartWith('bottom')
    }
  })
})

describe('retro desktop', () => {
  test('dark digits get a light panel', async () => {
    const req = baseRequest('desktop', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    req.events = []
    await expectMatchesBaseline('desktop-lcd-960x540', (await renderFrame({ ...req, options: { ...req.options, color: '#1b1b1b' } })).jpeg)
  })
})

describe('cinema pop-out', () => {
  const popped = async (size: RenderRequest['size'], photo: Parameters<typeof loadPhoto>[0], matte = true) => {
    const req = baseRequest('cinema', size)
    req.photo = await loadPhoto(photo, { matte })
    return { ...req, options: { ...req.options, popOut: true } }
  }

  test('the head rises over the top bar and the time makes room', async () => {
    const wide = await renderFrame(await popped({ width: 960, height: 540 }, 'person-landscape'))
    expect(wide.layout?.popOut).toBe(true)
    await expectMatchesBaseline('cinema-popout-960x540', wide.jpeg)
    await expectMatchesBaseline('cinema-popout-540x960', (await renderFrame(await popped({ width: 540, height: 960 }, 'person-portrait'))).jpeg)
  })

  test('a photo without a matte, or one shown whole, looks as it does with the option off', async () => {
    for (const req of [await popped({ width: 960, height: 540 }, 'person-landscape', false), await popped({ width: 960, height: 540 }, 'person-portrait')]) {
      const on = await renderFrame(req)
      const off = await renderFrame({ ...req, options: { ...req.options, popOut: false } })
      expect(on.layout?.popOut).toBeUndefined()
      expect(Buffer.from(on.jpeg).equals(Buffer.from(off.jpeg))).toBe(true)
    }
  })
})

describe('bubble clock', () => {
  const frame = async (photo: Parameters<typeof loadPhoto>[0]) => {
    const req = baseRequest('bubble', { width: 960, height: 540 })
    req.photo = await loadPhoto(photo)
    return req
  }

  test('stands in a corner, clear of the person', async () => {
    for (const photo of ['person-landscape', 'bright-landscape'] as const) {
      const res = await inspectFrame(await frame(photo))
      expect(res.layout!.clockAnchor).toMatch(/^(top|bottom)-(left|right)$/)
      expect(res.occlusionStats!.overall).toBeLessThan(0.05)
    }
  })

  test('takes its colour from the photo and keeps it as time passes', async () => {
    const req = await frame('person-landscape')
    // Inside the first digit's stroke at 11:11 and at 17:17, over a blue sky.
    const colourAt = async (time: string) => {
      const { data, width } = await decode((await renderFrame({ ...req, now: new Date(`2026-12-22T${time}:00+08:00`), timeZone: 'Asia/Taipei' })).jpeg)
      const seen = new Map<string, number>()
      for (let y = 40; y < 170; y++)
        for (let x = 30; x < 110; x++) {
          const i = (y * width + x) * 4
          if (data[i]! > data[i + 2]! + 80) {
            const key = [0, 1, 2].map((c) => data[i + c]! >> 4).join()
            seen.set(key, (seen.get(key) ?? 0) + 1)
          }
        }
      return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0]
    }
    const early = await colourAt('11:11')
    expect(early).toBeDefined()
    expect(await colourAt('17:17')).toBe(early)
  })
})

describe('glass clock', () => {
  test('bends the photo behind the digits and keeps the subject in front', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    req.options = { ...req.options, clockStyle: 'glass' }
    await expectMatchesBaseline('lockscreen-glass-960x540', (await renderFrame(req)).jpeg)
  })

  test('without a photo the clock stays solid', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = null
    const solid = await renderFrame(req)
    const glass = await renderFrame({ ...req, options: { ...req.options, clockStyle: 'glass' } })
    expect(Buffer.from(glass.jpeg).equals(Buffer.from(solid.jpeg))).toBe(true)
  })
})

describe('bubble clock in glass', () => {
  test('is colourless unless asked to take the photo\'s colour, and solid without a photo', async () => {
    const req = baseRequest('bubble', { width: 960, height: 540 })
    const glass = { ...req.options, clockStyle: 'glass' as const }
    req.photo = await loadPhoto('person-landscape')
    await expectMatchesBaseline('bubble-glass-960x540', (await renderFrame({ ...req, options: glass })).jpeg)
    await expectMatchesBaseline('bubble-glass-photo-960x540', (await renderFrame({ ...req, options: { ...glass, color: 'photo' } })).jpeg)
    req.photo = null
    const solid = await renderFrame(req)
    expect(Buffer.from((await renderFrame({ ...req, options: glass })).jpeg).equals(Buffer.from(solid.jpeg))).toBe(true)
  })
})

describe('weather symbol', () => {
  test('is glass or flat as chosen, and flat without a photo', async () => {
    const req = baseRequest('bubble', { width: 960, height: 540 })
    const flat = { ...req.options, weatherStyle: 'flat' as const }
    req.photo = await loadPhoto('person-landscape')
    await expectMatchesBaseline('bubble-weather-flat-960x540', (await renderFrame({ ...req, options: flat })).jpeg)
    req.photo = null
    const [a, b] = [await renderFrame(req), await renderFrame({ ...req, options: flat })]
    expect(Buffer.from(a.jpeg).equals(Buffer.from(b.jpeg))).toBe(true)
  })

  test('is known for every OpenWeatherMap id, by day and night', () => {
    for (const id of ['01', '02', '03', '04', '09', '10', '11', '13', '50']) for (const half of ['d', 'n']) expect(weatherKind(id + half)).not.toBeNull()
    expect(weatherKind('02n')).toBe('fair-night')
    expect(weatherKind('10d,50d')).toBe('rain')
    expect(weatherKind('')).toBeNull()
  })
})

describe('bubble clock digits', () => {
  const at = (text: string) =>
    buildBubble({ text, rect: { x: 0, y: 0, w: 900, h: 500 }, align: 'left', edge: 'top', height: 200, color: 'photo', glass: false })

  test('are scattered, but the hour holds still while the minutes change', () => {
    const hour = (text: string) => at(text).glyphs.slice(0, 2)
    expect(at('10:09')).toEqual(at('10:09'))
    expect(hour('10:09')).toEqual(hour('10:48'))
    // The same digit stands differently in each place.
    const widths = at('22:22').glyphs.map((g) => g.x1 - g.x0)
    expect(new Set(widths).size).toBeGreaterThan(1)
  })

  test('stay inside the clock box at every minute', () => {
    for (let m = 0; m < 1440; m++) {
      const b = at(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
      expect(b.box.h).toBeLessThan(200 * 1.1)
      expect(b.box.w).toBeLessThan(200 * 2.7)
    }
  })
})

describe('approval screen', () => {
  test('shows the code and never the photo', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.awaitingApproval = { code: 'K7QM', name: 'livingroom' }
    const plain = await renderFrame(req)
    await expectMatchesBaseline('approval-960x540', plain.jpeg)
    const withPhoto = await renderFrame({ ...req, photo: await loadPhoto('person-landscape') })
    expect(Buffer.from(withPhoto.jpeg).equals(Buffer.from(plain.jpeg))).toBe(true)
  })
})

describe('photo info card', () => {
  test('showInfo draws the card without changing frames that do not ask for it', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    const plain = await renderFrame(req)
    const withInfo = await renderFrame({ ...req, showInfo: true })
    expect(Buffer.from(withInfo.jpeg).equals(Buffer.from(plain.jpeg))).toBe(false)
    const off = await renderFrame({ ...req, showInfo: false })
    expect(Buffer.from(off.jpeg).equals(Buffer.from(plain.jpeg))).toBe(true)
    if (process.env.INFO_SAMPLE) await Bun.write(process.env.INFO_SAMPLE, withInfo.jpeg)
  })
})

describe('renderFrame output', () => {
  test('JPEG is device-sized, rotated, and carries no EXIF', async () => {
    const req = baseRequest('classic', { width: 800, height: 600 })
    req.photo = await loadPhoto('person-landscape')
    req.rotation = 90
    const res = await renderFrame(req)
    const meta = await sharp(res.jpeg).metadata()
    expect([meta.width, meta.height]).toEqual([800, 600])
    expect(meta.exif).toBeUndefined()
    expect(meta.space).toBe('srgb')
  })

  test('dither forces 4:4:4 chroma; default is 4:2:0', async () => {
    const req = baseRequest('night', { width: 320, height: 240 })
    const plain = await sharp((await renderFrame(req)).jpeg).metadata()
    req.calibration = { ...req.calibration, dither: '6bit' }
    const dithered = await sharp((await renderFrame(req)).jpeg).metadata()
    expect(plain.chromaSubsampling).toBe('4:2:0')
    expect(dithered.chromaSubsampling).toBe('4:4:4')
  })

  test('computes and returns a layout when the request has none', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    const res = await renderFrame(req)
    expect(res.layout).not.toBeNull()
    expect(res.layout!.occlusionAllowed).toBe(true)
    expect(res.occlusionRejectReason).toBeNull()
  })

  test('without a matte the clock goes on top and says why', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape', { matte: false })
    const res = await renderFrame(req)
    expect(res.occlusionRejectReason).toBe('沒有去背遮罩')
  })

  for (const theme of ['classic', 'lockscreen', 'agenda'] as const)
    test(`two portraits pair side by side on a landscape ${theme} frame`, async () => {
      const req = baseRequest(theme, { width: 960, height: 540 })
      req.photo = await loadPhoto('person-portrait')
      req.pairedPhoto = await loadPhoto('scenery-portrait')
      expect((await renderFrame(req)).layout?.pairedAssetId).toBe('scenery-portrait')
      req.size = { width: 540, height: 960 }
      expect((await renderFrame(req)).layout?.pairedAssetId).toBeNull()
    })

  for (const theme of ['classic', 'lockscreen', 'bubble'] as const)
    test(`each half of a ${theme} pair carries its own photo's caption`, async () => {
      const [first, second] = await Promise.all([loadPhoto('person-portrait'), loadPhoto('scenery-portrait')])
      const at = (photo: typeof first, city: string) => ({ ...photo, meta: { ...photo.meta, city } })
      const draw = async (left: string, right: string) => {
        const req = baseRequest(theme, { width: 960, height: 540 })
        return decode((await renderFrame({ ...req, photo: at(first, left), pairedPhoto: at(second, right) })).jpeg)
      }
      const base = await draw('台北市', '京都')
      /** Halves whose pixels differ from the base frame. */
      const changed = async (left: string, right: string) => {
        const other = await draw(left, right)
        const halves = { left: 0, right: 0 }
        const mask = new Uint8Array(base.data.length)
        pixelmatch(base.data, other.data, mask, base.width, base.height, { threshold: 0.1, diffMask: true })
        for (let i = 3; i < mask.length; i += 4) if (mask[i]) halves[((i - 3) / 4) % base.width < base.width / 2 ? 'left' : 'right']++
        return Object.entries(halves).flatMap(([half, n]) => (n > 20 ? [half] : []))
      }
      expect(await changed('高雄市', '京都')).toEqual(['left'])
      expect(await changed('台北市', '奈良')).toEqual(['right'])
    })

  test('a landscape photo is never paired', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    req.pairedPhoto = await loadPhoto('scenery-portrait')
    expect((await renderFrame(req)).layout?.pairedAssetId).toBeNull()
  })

  test('a portrait photo on a landscape lockscreen falls back to blurred backdrop', async () => {
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-portrait')
    const res = await renderFrame(req)
    expect(res.layout?.crop).toBeNull()
  })
})

describe('contrast', () => {
  test('white text over a bright photo gets the strongest emphasis', async () => {
    const { inspectFrame } = await import('./index')
    const req = baseRequest('lockscreen', { width: 960, height: 540 })
    req.photo = await loadPhoto('bright-landscape')
    const r = await inspectFrame(req)
    expect(r.emphasis.behind).toBe('strong')
    expect(r.emphasis.front).toBe('strong')
  })

  test('dark text on the gallery mat needs no help', async () => {
    const { inspectFrame } = await import('./index')
    const req = baseRequest('gallery', { width: 960, height: 540 })
    req.photo = await loadPhoto('person-landscape')
    expect((await inspectFrame(req)).emphasis.front).toBe('none')
  })
})
