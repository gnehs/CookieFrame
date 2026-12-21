import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { startFakeImmich, uuid, type FakeImmich } from './helpers/fake-immich'
import { harness, testConfig, writeSettings, type Harness } from './helpers/harness'
import { responseSchema, validate } from './helpers/swagger'

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
BEGIN:VEVENT
UID:1@test
DTSTART:20200101T020000Z
DTEND:20200101T030000Z
RRULE:FREQ=DAILY
SUMMARY:Daily standup
LOCATION:Kitchen
END:VEVENT
END:VCALENDAR`

let immich: FakeImmich
let h: Harness

const owm = (url: URL) =>
  Response.json({ name: 'Taipei', main: { temp: 21.5 }, weather: [{ description: 'clear sky', icon: '01d' }] }, { headers: { 'x-url': url.href } })

beforeAll(async () => {
  immich = startFakeImmich({ calendar: ICS })
  const config = testConfig({ adminPasswordEnv: 'admin-pw' })
  writeSettings(config.configDir, {
    General: { WeatherApiKey: 'k', UnitSystem: 'metric', Webcalendars: [`${immich.url}/calendar.ics`], Language: 'zh-TW' },
    Accounts: [{ ImmichServerUrl: immich.url, ApiKey: 'test-key' }],
  })
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    if (url.hostname === 'api.openweathermap.org') return owm(url)
    return fetch(input, init)
  }) as typeof fetch
  h = await harness(config, { fetch: fetchImpl })
})
afterAll(() => {
  h.close()
  immich.stop()
})

async function json(path: string, init?: RequestInit) {
  const r = await h.request(path, init)
  expect(r.status).toBe(200)
  return r.json()
}

function expectValid(value: unknown, path: string, method = 'get', status = '200') {
  expect(validate(value, responseSchema(path, method, status))).toEqual([])
}

const admin = { authorization: 'Bearer admin-pw' }

describe('legacy responses match ImmichFrame swagger.json exactly', () => {
  test('GET /api/Asset', async () => {
    const body = await json('/api/Asset?clientIdentifier=abc')
    expect(body.length).toBeGreaterThan(0)
    expectValid(body, '/api/Asset')
    expect(body[0].type).toBe('image')
    expect(body[0].exifInfo.extraV4Field).toBeUndefined()
    expect(body[0].immichServerUrl).toBe(immich.url)
  })

  test('GET /api/Asset/{id}/AssetInfo, AssetFaces, AlbumInfo', async () => {
    expectValid(await json(`/api/Asset/${uuid(2)}/AssetInfo`), '/api/Asset/{id}/AssetInfo')
    const faces = await json(`/api/Asset/${uuid(2)}/AssetFaces`)
    expect(faces[0].sourceType).toBe('machineLearning')
    expectValid(faces, '/api/Asset/{id}/AssetFaces')
    expectValid(await json(`/api/Asset/${uuid(2)}/AlbumInfo`), '/api/Asset/{id}/AlbumInfo')
  })

  test('GET /api/Asset/RandomImageAndInfo', async () => {
    const body = await json('/api/Asset/RandomImageAndInfo')
    expectValid(body, '/api/Asset/RandomImageAndInfo')
    expect(body.randomImageBase64.length).toBeGreaterThan(100)
    expect(Buffer.from(body.thumbHashImageBase64, 'base64').subarray(1, 4).toString()).toBe('PNG')
  })

  test('GET /api/Config and /api/Config/Version', async () => {
    const cfg = await json('/api/Config')
    expectValid(cfg, '/api/Config')
    expect(Object.keys(cfg)).toHaveLength(28)
    const v = await h.request('/api/Config/Version')
    expect(await v.text()).toBe('0.1.0-test')
  })

  test('GET /api/Weather and /api/Calendar', async () => {
    const w = await json('/api/Weather')
    expectValid(w, '/api/Weather')
    expect(w).toEqual({ location: 'Taipei', temperature: 21.5, unit: '°C', temperatureUnit: '21.5 °C', description: 'clear sky', iconId: '01d' })
    const cal = await json('/api/Calendar')
    expectValid(cal, '/api/Calendar')
    expect(cal).toHaveLength(1)
    expect(cal[0]).toMatchObject({ summary: 'Daily standup', location: 'Kitchen', duration: '01:00:00' })
    expect(cal[0].startTime).toEndWith('T10:00:00+08:00')
  })

  test('admin endpoints', async () => {
    expectValid(await json('/api/Admin/Status'), '/api/Admin/Status')
    const settings = await json('/api/Admin/Settings', { headers: admin })
    expectValid(settings, '/api/Admin/Settings')
    expect(Object.keys(settings)).toEqual(['General', 'Accounts'])
    const put = await json('/api/Admin/Settings', { method: 'PUT', headers: { ...admin, 'content-type': 'application/json' }, body: JSON.stringify(settings) })
    expectValid(put, '/api/Admin/Settings', 'put')
    const test1 = await json('/api/Admin/Settings/TestAccount', {
      method: 'POST',
      headers: { ...admin, 'content-type': 'application/json' },
      body: JSON.stringify({ immichServerUrl: immich.url, apiKey: 'test-key' }),
    })
    expectValid(test1, '/api/Admin/Settings/TestAccount', 'post')
    expect(test1).toEqual({ success: true, message: `Immich server ${immich.url} is running v4.0.0`, version: '4.0.0' })
    const setup = await h.request('/api/Admin/Setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPassword: 'x' }) })
    expect(setup.status).toBe(409)
    expect(validate(await setup.json(), responseSchema('/api/Admin/Setup', 'post', '409'))).toEqual([])
  })
})

describe('legacy image endpoints', () => {
  test('scale to the device without cropping; unknown devices get the preview', async () => {
    await h.request('/api/Device/CheckIn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientIdentifier: 'tiny-frame', width: 200, height: 100, dpr: 2 }) })
    const sharp = (await import('sharp')).default
    const scaled = await h.request(`/api/Asset/${uuid(2)}/Asset?clientIdentifier=tiny-frame`)
    expect(scaled.headers.get('content-type')).toBe('image/jpeg')
    const meta = await sharp(new Uint8Array(await scaled.arrayBuffer())).metadata()
    // 1600×900 source fits inside 400×200 at 356×200: aspect kept, nothing cropped.
    expect([meta.width, meta.height]).toEqual([356, 200])
    const raw = await sharp(new Uint8Array(await (await h.request(`/api/Asset/${uuid(2)}/Image`)).arrayBuffer())).metadata()
    expect([raw.width, raw.height]).toEqual([1440, 810])
  })

  test('video passthrough honours Range', async () => {
    const r = await h.request(`/api/Asset/${uuid(3)}/Asset?assetType=video`, { headers: { range: 'bytes=2-5' } })
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe('bytes 2-5/20')
    expect(await r.text()).toBe('2345')
    const bad = await h.request(`/api/Asset/${uuid(3)}/Asset?assetType=video`, { headers: { range: 'bytes=99-' } })
    expect(bad.status).toBe(416)
  })
})
