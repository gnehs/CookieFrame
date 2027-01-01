import { describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import type { ImmichClient } from '@cookieframe/immich'
import { CookieFrameSettings } from '@cookieframe/shared'
import { openDb } from '../src/db'
import type { Account } from '../src/library/accounts'
import { hamming, looksLikeDocument, looksLikeScreenshot, PhotoAnalyzer, THRESHOLDS } from '../src/library/filters'
import { dHash, laplacianVariance } from '../src/pixels/images'
import { operations } from '../src/pixels/operations'
import type { Asset } from '../src/library/types'

const svg = (body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="192"><rect width="100%" height="100%" fill="#777"/>${body}</svg>`)
const detailed = svg(Array.from({ length: 30 }, (_, i) => `<rect x="${i * 9}" y="${(i * 37) % 150}" width="4" height="40" fill="${i % 2 ? '#fff' : '#000'}"/>`).join(''))

async function img(blur = 0, from = detailed): Promise<Uint8Array> {
  let s = sharp(from)
  if (blur) s = s.blur(blur)
  return new Uint8Array(await s.jpeg({ quality: 95 }).toBuffer())
}

const asset = (x: Partial<Asset> & Record<string, unknown>) => ({ id: 'a', checksum: 'c', type: 'IMAGE', isFavorite: false, originalFileName: 'IMG_1.jpg', localDateTime: '2024-05-01T10:00:00Z', ...x }) as unknown as Asset

describe('screenshot heuristic', () => {
  test('needs missing camera info plus a screenshot-like name, PNG, or phone screen size', () => {
    expect(looksLikeScreenshot(asset({ originalFileName: 'Screenshot_20240101.png', exifInfo: {} }))).toBe(true)
    expect(looksLikeScreenshot(asset({ originalFileName: '螢幕截圖 2024.jpg', exifInfo: {} }))).toBe(true)
    expect(looksLikeScreenshot(asset({ exifInfo: { exifImageWidth: 1179, exifImageHeight: 2556 } }))).toBe(true)
    expect(looksLikeScreenshot(asset({ originalFileName: 'Screenshot.png', exifInfo: { make: 'Apple', model: 'iPhone' } }))).toBe(false)
    expect(looksLikeScreenshot(asset({ exifInfo: { exifImageWidth: 4032, exifImageHeight: 3024 } }))).toBe(false)
  })
})

describe('document heuristic', () => {
  test('many OCR characters or large text coverage', () => {
    const line = (text: string, y: number) => ({ text, box: [0.1, y, 0.9, y + 0.05] as [number, number, number, number] })
    expect(looksLikeDocument([], 100, 100)).toBe(false)
    expect(looksLikeDocument([line('EXIT', 0.1)], 100, 100)).toBe(false)
    expect(looksLikeDocument(Array.from({ length: 8 }, (_, i) => line('TOTAL NT$ 1,234 receipt', i * 0.1)), 100, 100)).toBe(true)
    expect(looksLikeDocument([{ text: 'x'.repeat(40), box: [0, 0, 900, 400] }], 1000, 1000)).toBe(true)
  })
})

describe('blur and burst', () => {
  test('Laplacian variance separates sharp from blurred', async () => {
    const sharpScore = await laplacianVariance(await img())
    const blurred = await laplacianVariance(await img(6))
    expect(sharpScore).toBeGreaterThan(THRESHOLDS.blurVariance)
    expect(blurred).toBeLessThan(THRESHOLDS.blurVariance)
  })

  test('dHash is stable under small changes and differs for different pictures', async () => {
    const a = await dHash(await img())
    const b = await dHash(await img(0.6))
    const other = await dHash(await img(0, svg('<circle cx="40" cy="150" r="60" fill="#fff"/><rect x="150" y="0" width="100" height="80" fill="#000"/>')))
    expect(hamming(a, b)).toBeLessThanOrEqual(THRESHOLDS.burstHamming)
    expect(hamming(a, other)).toBeGreaterThan(THRESHOLDS.burstHamming)
  })

  test('within 3 s, only the sharpest shot of a burst stays; stored once', async () => {
    const { db } = openDb(':memory:')
    const thumbs: Record<string, Uint8Array> = { s1: await img(1.2), s2: await img(0), s3: await img(2) }
    let ocrCalls = 0
    const client = {
      getAssetOcr: async () => (ocrCalls++, []),
      thumbnail: async (id: string) => ({ bytes: thumbs[id]!, contentType: 'image/jpeg' }),
    } as unknown as ImmichClient
    const account = { url: 'http://one', client } as Account
    const filters = CookieFrameSettings.parse({}).Filters
    const analyzer = new PhotoAnalyzer(db, () => filters, operations)
    const shot = (id: string, sec: number) => asset({ id, exifInfo: { make: 'Cam', dateTimeOriginal: `2024-05-01T10:00:0${sec}Z` } })
    await analyzer.analyze(shot('s1', 0), account)
    await analyzer.analyze(shot('s2', 1), account)
    await analyzer.analyze(shot('s3', 2), account)
    await analyzer.analyze(shot('s3', 2), account)
    expect(ocrCalls).toBe(3)
    expect(analyzer.verdict(shot('s2', 1))).toEqual({ allowed: true })
    expect(analyzer.verdict(shot('s1', 0))).toEqual({ allowed: false, reason: 'burst' })
    expect(analyzer.verdict({ ...shot('s1', 0), isFavorite: true } as Asset)).toEqual({ allowed: true })
  })
})
