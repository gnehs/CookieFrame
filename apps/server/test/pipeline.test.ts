import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import type { PixelSize } from '@cookieframe/shared'
import { startFakeImmich, uuid, type FakeImmich } from './helpers/fake-immich'
import { harness, testConfig, writeSettings, type Harness } from './helpers/harness'

let immich: FakeImmich
let h: Harness

beforeAll(async () => {
  const color = { r: 90, g: 120, b: 150 }
  immich = startFakeImmich({
    assets: [
      { id: uuid(1), name: 'large.jpg', width: 6000, height: 4000, color },
      { id: uuid(2), name: 'medium.jpg', width: 2100, height: 1400, color },
    ],
  })
  const config = testConfig()
  writeSettings(config.configDir, { Accounts: [{ ImmichServerUrl: immich.url, ApiKey: 'test-key' }] })
  h = await harness(config)
})

afterAll(() => {
  h.close()
  immich.stop()
})

async function prepared(id: string, canvas: PixelSize | null) {
  const account = h.services.accounts.all[0]!
  const { source, meta } = await h.services.pipeline.prepare({ asset: await account.client.getAsset(id), account }, canvas)
  const { width, height } = await sharp(source).metadata()
  expect(meta).toMatchObject({ width, height })
  return [width, height]
}

const downloads = () => immich.requests.filter((r) => r.includes('/original') || r.includes('size=fullsize')).length

describe('source size (§4.4)', () => {
  test('a large original is kept at the size the frame needs, with room for the tightest crop', async () => {
    // 1920×1080 / 0.72 = 2667×1500; the 3:2 photo covers that at 2667×1778.
    expect(await prepared(uuid(1), { width: 1920, height: 1080 })).toEqual([2667, 1778])
    expect(await prepared(uuid(1), { width: 1080, height: 1920 })).toEqual([4001, 2667])
  })

  test('each frame size downloads the original once', async () => {
    const canvas = { width: 2560, height: 1440 }
    const before = downloads()
    await prepared(uuid(1), canvas)
    const once = downloads()
    expect(once).toBeGreaterThan(before)
    await prepared(uuid(1), canvas)
    expect(downloads()).toBe(once)
  })

  test('small originals are not enlarged', async () => {
    expect(await prepared(uuid(2), { width: 1920, height: 1080 })).toEqual([2100, 1400])
  })

  test('the preview is used as is when it covers the frame or no frame is known', async () => {
    const before = downloads()
    expect(await prepared(uuid(1), { width: 800, height: 480 })).toEqual([1440, 960])
    expect(await prepared(uuid(1), null)).toEqual([1440, 960])
    expect(downloads()).toBe(before)
  })
})
