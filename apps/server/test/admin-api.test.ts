import { afterEach, describe, expect, test } from 'bun:test'
import type { RenderRequest } from '@cookieframe/shared'
import { toDeviceId } from '@cookieframe/shared'
import { eq } from 'drizzle-orm'
import { schema } from '../src/db'
import { MODEL_VERSION } from '../src/photos/matte-engine'
import { matteKey } from '../src/photos/matting'
import { ALBUM, startFakeImmich, uuid, type FakeImmich } from './helpers/fake-immich'
import { fakeRender, harness, testConfig, writeSettings, type Harness } from './helpers/harness'

let h: Harness | null = null
let immich: FakeImmich | null = null
afterEach(() => {
  h?.close()
  immich?.stop()
  h = immich = null
})

const PASSWORD = 'pw-admin'
const auth = { authorization: `Bearer ${PASSWORD}` }

async function boot(extra: Parameters<typeof harness>[1] = {}, cookieFrame: Record<string, unknown> = {}) {
  immich = startFakeImmich()
  const config = testConfig()
  writeSettings(config.configDir, {
    General: { AdminPassword: PASSWORD, Interval: 45 },
    Accounts: [{ ImmichServerUrl: immich.url, ApiKey: 'test-key', ShowFavorites: true, Albums: [ALBUM] }],
    CookieFrame: { Matting: { IdleUnloadSeconds: 90 }, ...cookieFrame },
  })
  h = await harness(config, extra)
  return h
}

const get = (path: string, headers: Record<string, string> = auth) => h!.request(path, { headers })
const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = auth) =>
  h!.request(path, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const connect = (id: string) => send('POST', '/api/Device/CheckIn', { clientIdentifier: id, width: 640, height: 400, dpr: 1.5, userAgent: 'ua' }, {})
const checkIn = async (id: string) => {
  await connect(id)
  expect((await send('POST', `/api/Admin/Devices/${id}/Approve`)).status).toBe(200)
}
const device = async (id: string) => (await (await get(`/api/Admin/Devices/${id}`)).json()) as any
async function eventually(done: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 200 && !(await done()); i++) await Bun.sleep(10)
  expect(await done()).toBe(true)
}

describe('admin API authentication (§5.5)', () => {
  const paths = ['Overview', 'Devices', 'Library', 'Photos', 'Photos/Recent', 'Jobs', 'Cache', 'Notify', 'System', 'System/Settings', 'System/Export', 'Weather', 'Weather/Places?q=x']

  test('every endpoint demands the admin password as Bearer', async () => {
    await boot()
    for (const p of paths) {
      expect((await get(`/api/Admin/${p}`, {})).status).toBe(401)
      expect((await get(`/api/Admin/${p}`, { authorization: 'Bearer wrong' })).status).toBe(401)
      expect((await get(`/api/Admin/${p}`)).status).toBe(200)
    }
    expect((await send('POST', '/api/Admin/Preview', {}, {})).status).toBe(401)
  })

  test('IMMICHFRAME_ADMIN_PASSWORD wins over the stored password', async () => {
    immich = startFakeImmich()
    const config = testConfig({ adminPasswordEnv: 'from-env' })
    writeSettings(config.configDir, { General: { AdminPassword: PASSWORD }, Accounts: [{ ImmichServerUrl: immich.url, ApiKey: 'test-key' }] })
    h = await harness(config)
    expect((await get('/api/Admin/Devices')).status).toBe(401)
    expect((await get('/api/Admin/Devices', { authorization: 'Bearer from-env' })).status).toBe(200)
  })
})

describe('adding an Immich account from the admin UI', () => {
  test('a fresh install goes from setup to playable photos without a settings file', async () => {
    immich = startFakeImmich()
    h = await harness(testConfig())
    expect((await send('POST', '/api/Admin/Setup', { adminPassword: PASSWORD }, {})).status).toBe(200)
    const settings = (await (await get('/api/Admin/Settings')).json()) as { Accounts: unknown[] }
    expect(settings.Accounts).toEqual([])
    const saved = await send('PUT', '/api/Admin/Settings', { ...settings, Accounts: [{ immichServerUrl: immich.url, apiKey: 'test-key' }] })
    expect(await saved.json()).toEqual({ warnings: [] })
    const { total } = (await (await get('/api/Admin/Library/Matching')).json()) as { total: number }
    expect(total).toBeGreaterThan(0)
  })

  test('a frame that is already connected follows accounts being added and removed', async () => {
    immich = startFakeImmich()
    h = await harness(testConfig())
    await send('POST', '/api/Admin/Setup', { adminPassword: PASSWORD }, {})
    await checkIn('d1')
    await get('/api/Frame/Next?clientIdentifier=d1&after=', {})
    const shown = async () => ((await (await get('/api/Admin/Overview')).json()) as { devices: { assetId: string | null }[] }).devices[0]!.assetId
    const settles = async (done: (id: string | null) => boolean) => {
      for (let i = 0; i < 200 && !done(await shown()); i++) await Bun.sleep(10)
      expect(done(await shown())).toBe(true)
    }
    expect(await shown()).toBeNull()
    await send('PUT', '/api/Admin/Settings', { Accounts: [{ immichServerUrl: immich.url, apiKey: 'test-key' }], General: { adminPassword: PASSWORD } })
    await settles((id) => id !== null)
    await send('PUT', '/api/Admin/Settings', { Accounts: [], General: { adminPassword: PASSWORD } })
    await settles((id) => id === null)
  })

  test('the connection test reports version, permissions, and failures', async () => {
    await boot()
    const run = async (body: unknown) => (await send('POST', '/api/Admin/System/Immich/Test', body)).json() as Promise<{ version: string | null; missing: string[]; error: string | null }>
    const url = immich!.url
    expect(await run({ url, apiKey: 'test-key', index: null })).toEqual({ version: expect.any(String), missing: [], error: null })
    // An empty key stands for the stored one, so a changed address can be tested without typing it again.
    expect((await run({ url, apiKey: '', index: 0 })).missing).toEqual([])
    expect((await run({ url, apiKey: 'wrong', index: null })).missing).toHaveLength(9)
    expect((await run({ url, apiKey: '', index: null })).error).toBeTruthy()
    expect((await run({ url: 'http://127.0.0.1:9', apiKey: 'k', index: null })).error).toBeTruthy()
    expect((await send('POST', '/api/Admin/System/Immich/Test', { url: 'file:///etc/passwd', apiKey: 'k', index: null })).status).toBe(400)
    expect((await send('POST', '/api/Admin/System/Immich/Test', { url, apiKey: 'k', index: null }, {})).status).toBe(401)
  })
})

describe('/api/Admin/Devices', () => {
  test('lists a checked-in device with its effective render size', async () => {
    await boot()
    await checkIn('Living-Room')
    const { devices } = (await (await get('/api/Admin/Devices')).json()) as { devices: any[] }
    expect(devices).toHaveLength(1)
    expect(devices[0]).toMatchObject({ id: 'livingroom', reported: { width: 640, height: 400, dpr: 1.5 }, renderSize: { width: 960, height: 600 }, online: true })
  })

  test('settings patch merges, validates, and re-renders with the new theme', async () => {
    const calls: RenderRequest[] = []
    await boot({ render: fakeRender(calls) })
    await checkIn('d1')
    const r = await send('PUT', '/api/Admin/Devices/d1/Settings', { name: '客廳', theme: 'cinema', nightTheme: 'cinema', overrideWidth: 800, overrideHeight: 480 })
    expect(r.status).toBe(200)
    const dto = (await r.json()) as any
    expect(dto.settings).toMatchObject({ name: '客廳', theme: 'cinema' })
    expect(dto.renderSize).toEqual({ width: 800, height: 480 })
    expect((await send('PUT', '/api/Admin/Devices/d1/Settings', { theme: 'nope' })).status).toBe(400)
    expect((await send('PUT', '/api/Admin/Devices/nobody/Settings', { name: 'x' })).status).toBe(404)
    const rendered = () => calls.some((c) => c.theme === 'cinema' && c.size.width === 800)
    for (let i = 0; i < 200 && !rendered(); i++) await Bun.sleep(10)
    expect(rendered()).toBe(true)
  })

  test('commands drive the scheduler; identify renders the test pattern', async () => {
    const calls: RenderRequest[] = []
    await boot({ render: fakeRender(calls) })
    await checkIn('d2')
    await send('PUT', '/api/Admin/Devices/d2/Settings', { name: '房間' })
    expect((await send('POST', '/api/Admin/Devices/d2/Command', { command: 'pause' })).status).toBe(202)
    await Bun.sleep(80)
    expect(((await (await get('/api/Admin/Devices/d2')).json()) as any).paused).toBe(true)
    expect((await send('POST', '/api/Admin/Devices/d2/Command', { command: 'identify', seconds: 5 })).status).toBe(202)
    await Bun.sleep(80)
    expect(calls.some((c) => c.identify?.name === '房間')).toBe(true)
    expect((await send('POST', '/api/Admin/Devices/d2/Command', { command: 'dance' })).status).toBe(400)
    expect((await send('POST', '/api/Admin/Devices/nobody/Command', { command: 'next' })).status).toBe(404)
  })

  test('a new frame shows its code and no photo until it is approved', async () => {
    const calls: RenderRequest[] = []
    await boot({ render: fakeRender(calls) })
    await connect('n1')
    await eventually(() => calls.length > 0)
    await send('POST', '/api/Frame/Input', { clientIdentifier: 'n1', kind: 'next' }, {})
    await Bun.sleep(80)
    const { code, approved } = await device('n1')
    expect(approved).toBe(false)
    expect(calls.every((c) => c.photo === null && c.awaitingApproval?.code === code)).toBe(true)
    expect(((await (await get('/api/Admin/Overview')).json()) as any).warnings).toContainEqual({ code: 'device-waiting', detail: `${code} · n1` })

    expect((await send('POST', '/api/Admin/Devices/n1/Approve', undefined, {})).status).toBe(401)
    expect((await send('POST', '/api/Admin/Devices/n1/Approve')).status).toBe(200)
    await eventually(() => calls.at(-1)!.photo !== null && !calls.at(-1)!.awaitingApproval)
    expect((await device('n1')).approved).toBe(true)
  })

  test('a deleted frame needs approval again and is not sent its last photo', async () => {
    const calls: RenderRequest[] = []
    await boot({ render: fakeRender(calls) })
    await checkIn('gone')
    await eventually(() => calls.some((c) => c.photo !== null))
    const last = (await get('/api/Frame/Next?clientIdentifier=gone&after=', {})).headers.get('x-frame-id')
    expect((await send('DELETE', '/api/Admin/Devices/gone')).status).toBe(204)
    calls.length = 0
    const again = await get('/api/Frame/Next?clientIdentifier=gone&after=', {})
    expect(again.status).toBe(200)
    expect(again.headers.get('x-frame-id')).not.toBe(last)
    expect(calls.every((c) => c.photo === null && !!c.awaitingApproval)).toBe(true)
    expect((await device('gone')).approved).toBe(false)
  })

  test('a frame offline for 7 days is archived until it connects again', async () => {
    await boot()
    const ago = (days: number) => new Date(Date.now() - days * 24 * 3600_000)
    const { devices } = h!.services
    const id = devices.ensure('old').id
    devices.approve(id)
    devices.touch(id, ago(6.9))
    expect((await device('old')).archived).toBe(false)
    devices.touch(id, ago(7.1))
    expect((await device('old')).archived).toBe(true)
    const overview = async () => (await (await get('/api/Admin/Overview')).json()) as any
    expect((await overview()).devices).toEqual([])
    expect((await send('POST', '/api/Admin/Devices/old/Command', { command: 'next' })).status).toBe(409)

    await connect('old')
    expect(await device('old')).toMatchObject({ archived: false, approved: true })
    expect((await overview()).devices).toHaveLength(1)
  })

  test('current frame is the scheduler JPEG', async () => {
    await boot()
    await checkIn('d3')
    await h!.services.scheduler.waitNext(toDeviceId('d3'), '')
    const r = await get('/api/Admin/Devices/d3/Frame')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('image/jpeg')
    expect((await get('/api/Admin/Devices/nobody/Frame')).status).toBe(404)
  })
})

describe('/api/Admin/Library', () => {
  test('lists albums, people and tags per account and proxies person thumbnails', async () => {
    await boot()
    const { accounts } = (await (await get('/api/Admin/Library')).json()) as { accounts: any[] }
    expect(accounts).toHaveLength(1)
    expect(accounts[0].people[0]).toMatchObject({ name: 'Cookie' })
    expect(accounts[0].albums[0]).toMatchObject({ id: ALBUM, name: 'Cookie', assetCount: 12 })
    expect(accounts[0].errors).toEqual([])
  })

  test('counts matching photos for a selection', async () => {
    await boot()
    const r = await send('POST', '/api/Admin/Library/Count', { account: 0, isFavorite: true })
    expect(await r.json()).toEqual({ count: 1 })
    expect(((await (await send('POST', '/api/Admin/Library/Count', { account: 0, albumIds: [ALBUM] })).json()) as any).count).toBe(12)
    expect((await send('POST', '/api/Admin/Library/Count', { account: 5 })).status).toBe(404)
    expect((await send('POST', '/api/Admin/Library/Count', { account: -1 })).status).toBe(400)
    expect(((await (await get('/api/Admin/Library/Matching')).json()) as any).total).toBeGreaterThan(0)
  })
})

describe('/api/Admin/Preview', () => {
  test('renders with the given theme and photo, always server-side', async () => {
    const calls: RenderRequest[] = []
    await boot({ render: fakeRender(calls) })
    await checkIn('d4')
    const r = await send('POST', '/api/Admin/Preview', { deviceId: 'd4', theme: 'gallery', assetId: uuid(2), maxEdge: 480 })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('image/jpeg')
    expect(r.headers.get('x-asset-id')).toBe(uuid(2))
    const req = calls.find((c) => c.theme === 'gallery')!
    expect(req).toBeDefined()
    expect(req.photo?.meta.assetId).toBe(uuid(2))
    expect(Math.max(req.size.width, req.size.height)).toBe(480)
    expect(req.identify).toBeNull()
  })

  test('overrides options and calibration without saving them', async () => {
    const calls: RenderRequest[] = []
    await boot({ render: fakeRender(calls) })
    await checkIn('d5')
    const options = { fontFamily: 'Noto Sans TC', fontScale: 1.4, color: '#ff0000', dateFormat: 'M月d日', hour12: true, margin: 0.1, show: { clock: true, date: false, weather: true, calendar: true, location: true } }
    await send('POST', '/api/Admin/Preview', { deviceId: 'd5', options, calibration: { temperature: 20, contrast: 1, saturation: 1, gamma: 1, sharpen: 'none', dither: 'off', jpegQuality: 60 } })
    const req = calls.find((c) => c.options.fontScale === 1.4)!
    expect(req.calibration.jpegQuality).toBe(60)
    expect(h!.services.devices.get(toDeviceId('d5'))!.settings.themeOptions.fontScale).toBe(1)
  })

  test('hands the page a scene and the fonts to draw it with', async () => {
    await boot()
    await checkIn('d6')
    const r = await send('POST', '/api/Admin/Preview/Scene', { deviceId: 'd6', assetId: uuid(2), width: 480, height: 300 })
    expect(r.status).toBe(200)
    const form = await r.formData()
    const scene = JSON.parse(String(form.get('scene')))
    expect(scene.assetId).toBe(uuid(2))
    expect(scene.photo.assetId).toBe(uuid(2))
    expect((form.get('photo') as Blob).size).toBeGreaterThan(0)
    const font = await get('/api/Admin/Preview/Fonts/Inter-VF.ttf')
    expect(font.status).toBe(200)
    expect((await get('/api/Admin/Preview/Fonts/..%2Fpackage.json')).status).toBe(404)
  })

  test('rejects an unknown device or photo and bad input', async () => {
    await boot()
    expect((await send('POST', '/api/Admin/Preview', { deviceId: 'ghost' })).status).toBe(404)
    expect((await send('POST', '/api/Admin/Preview/Scene', { deviceId: 'ghost', width: 480, height: 300 })).status).toBe(404)
    expect((await send('POST', '/api/Admin/Preview', { theme: 'bogus' })).status).toBe(400)
    expect((await send('POST', '/api/Admin/Preview', { maxEdge: 5 })).status).toBe(400)
  })
})

describe('/api/Admin/Photos', () => {
  test('hide and release flow through the filter verdict', async () => {
    await boot()
    const id = uuid(3)
    const hide = await send('PUT', `/api/Admin/Photos/${id}`, { manual: 'hide' })
    expect(hide.status).toBe(200)
    expect(await hide.json()).toMatchObject({ assetId: id, reason: 'hidden', manual: 'hide' })
    const listed = (await (await get('/api/Admin/Photos?reason=hidden')).json()) as any
    expect(listed.counts.hidden).toBe(1)
    expect(listed.items.map((i: any) => i.assetId)).toEqual([id])

    const release = await send('PUT', `/api/Admin/Photos/${id}`, { manual: null })
    expect(((await release.json()) as any).reason).toBeNull()
    expect(((await (await get('/api/Admin/Photos')).json()) as any).total).toBe(0)
  })

  test('manual allow releases a screenshot', async () => {
    await boot()
    const id = uuid(4)
    h!.services.db.update(schema.photos).set({ screenshot: true }).where(eq(schema.photos.assetId, id)).run()
    await send('PUT', `/api/Admin/Photos/${id}`, { depthDisabled: false })
    h!.services.db.update(schema.photos).set({ screenshot: true }).where(eq(schema.photos.assetId, id)).run()
    expect(((await (await get('/api/Admin/Photos?reason=screenshot')).json()) as any).total).toBe(1)
    await send('PUT', `/api/Admin/Photos/${id}`, { manual: 'allow' })
    expect(((await (await get('/api/Admin/Photos?reason=screenshot')).json()) as any).total).toBe(0)
    const released = (await (await get('/api/Admin/Photos?reason=released')).json()) as any
    expect(released.items[0]).toMatchObject({ assetId: id, naturalReason: 'screenshot', manual: 'allow' })
  })

  test('detail, thumbnail, depth switch and recompute', async () => {
    await boot()
    const id = uuid(5)
    const detail = (await (await get(`/api/Admin/Photos/${id}`)).json()) as any
    expect(detail).toMatchObject({ assetId: id, name: 'IMG_1004.jpg', matte: null })
    const thumb = await get(`/api/Admin/Photos/${id}/Thumbnail`)
    expect(thumb.headers.get('content-type')).toBe('image/jpeg')
    expect((await get(`/api/Admin/Photos/${id}/Matte`)).status).toBe(404)

    const off = await send('PUT', `/api/Admin/Photos/${id}`, { depthDisabled: true })
    expect(((await off.json()) as any).depthDisabled).toBe(true)
    expect(h!.services.analyzer.row(id)!.depthDisabled).toBe(true)

    h!.services.layouts.put(id, { width: 10, height: 10 }, 'cover', { crop: null, pairedAssetId: null, clockAnchor: 'top-left', occlusionAllowed: false })
    expect((await send('POST', `/api/Admin/Photos/${id}/Recompute`, {})).status).toBe(202)
    expect(h!.services.layouts.get(id, { width: 10, height: 10 }, 'cover')).toBeNull()
    expect((await send('PUT', `/api/Admin/Photos/${uuid(999)}`, { manual: 'hide' })).status).toBeGreaterThanOrEqual(400)
  })

  test('recompute removes the stored matte so it is requested again', async () => {
    await boot()
    const id = uuid(6)
    const asset = await h!.services.accounts.all[0]!.client.getAsset(id)
    await h!.services.cache.put('mattes/x.png', new Uint8Array([1, 2, 3]))
    h!.services.db.insert(schema.mattes).values({ key: matteKey(asset.checksum, false, MODEL_VERSION), checksum: asset.checksum, edited: false, modelVersion: MODEL_VERSION, path: 'mattes/x.png', status: 'ready', error: null, updatedAt: new Date() }).run()
    const matte = await get(`/api/Admin/Photos/${id}/Matte`)
    expect(matte.status).toBe(200)
    expect(matte.headers.get('content-type')).toBe('image/png')
    await send('POST', `/api/Admin/Photos/${id}/Recompute`, { matte: true })
    expect(h!.services.cache.has('mattes/x.png')).toBe(false)
    expect((await get(`/api/Admin/Photos/${id}/Matte`)).status).toBe(404)
  })

  test('recent lists photos that were shown', async () => {
    await boot()
    h!.services.history.add('d', uuid(7))
    await send('PUT', `/api/Admin/Photos/${uuid(7)}`, { depthDisabled: false })
    const { items } = (await (await get('/api/Admin/Photos/Recent')).json()) as any
    expect(items.map((i: any) => i.assetId)).toEqual([uuid(7)])
  })
})

describe('/api/Admin/Jobs and /Cache', () => {
  test('pause and resume the queues; cache usage and clear', async () => {
    await boot()
    expect(((await (await get('/api/Admin/Jobs')).json()) as any).paused).toBe(false)
    expect(((await (await send('POST', '/api/Admin/Jobs/Pause')).json()) as any).paused).toBe(true)
    expect(((await (await send('POST', '/api/Admin/Jobs/Resume')).json()) as any).paused).toBe(false)

    await h!.services.cache.put('a/b.bin', new Uint8Array(1000))
    const usage = (await (await get('/api/Admin/Cache')).json()) as any
    expect(usage).toMatchObject({ usedBytes: 1000, fileCount: 1, maxBytes: 20 * 1024 ** 3 })
    expect(await (await send('DELETE', '/api/Admin/Cache')).json()).toMatchObject({ usedBytes: 0, fileCount: 0 })
  })
})

describe('/api/Admin/Notify', () => {
  test('generates a token that the notify endpoint then accepts', async () => {
    await boot()
    expect(((await (await get('/api/Admin/Notify')).json()) as any).tokenSet).toBe(false)
    const { token } = (await (await send('POST', '/api/Admin/Notify/Token')).json()) as any
    expect(token.length).toBeGreaterThan(20)
    const r = await send('POST', '/api/Notify', { title: 'hi' }, { authorization: `Bearer ${token}` })
    expect(r.status).toBe(200)
    expect(((await (await send('DELETE', '/api/Admin/Notify/Token')).json()) as any).tokenSet).toBe(false)
  })

  test('normalises the image host whitelist', async () => {
    await boot()
    const r = await send('PUT', '/api/Admin/Notify/ImageHosts', { hosts: [' HTTP://Cam.Local:8123/x ', 'cam.local:8123', 'ha.lan', ''] })
    expect(((await r.json()) as any).imageHosts).toEqual(['cam.local:8123', 'ha.lan'])
    expect(h!.services.settings.cookieFrame.NotifyImageHosts).toEqual(['cam.local:8123', 'ha.lan'])
  })

  test('test notification reaches a device and can be dismissed', async () => {
    await boot()
    await checkIn('d6')
    const r = await send('POST', '/api/Admin/Notify/Test', { title: '測試', message: '哈囉', durationSec: 10 })
    expect(r.status).toBe(200)
    expect(h!.services.notifications.current(toDeviceId('d6'), false)?.title).toBe('測試')
    const after = (await (await send('DELETE', '/api/Admin/Notify/Active/admin-test')).json()) as any
    expect(after.active).toEqual([])
    expect((await send('POST', '/api/Admin/Notify/Test', { title: '' })).status).toBe(400)
    expect((await send('POST', '/api/Admin/Notify/Test', { title: 'x', imageUrl: 'http://evil.example/a.png' })).status).toBe(400)
  })
})

describe('/api/Admin/System', () => {
  test('reports Immich version, permissions and matting health', async () => {
    await boot()
    await h!.services.checkHealth()
    const sys = (await (await get('/api/Admin/System')).json()) as any
    expect(sys).toMatchObject({ version: '0.1.0-test', settingsSource: 'database' })
    expect(sys.accounts[0]).toMatchObject({ version: '4.0.0', error: null })
    const immichInfo = (await (await get('/api/Admin/System/Immich')).json()) as any
    expect(immichInfo.accounts[0].version).toBe('4.0.0')
    expect(Array.isArray(immichInfo.accounts[0].missing)).toBe(true)
    const matting = (await (await get('/api/Admin/System/Matting')).json()) as any
    expect(matting).toMatchObject({ enabled: true, loaded: false, device: null, modelVersion: MODEL_VERSION, lastError: null })
  })

  test('settings patch merges and never exposes the notify token', async () => {
    await boot({}, { NotifyToken: 'secret-token' })
    const before = (await (await get('/api/Admin/System/Settings')).json()) as any
    expect(JSON.stringify(before)).not.toContain('secret-token')
    const r = await send('PUT', '/api/Admin/System/Settings', { Filters: { Screenshots: false, Documents: true, Blurry: true, Bursts: true }, Cache: { MaxGB: 5 } })
    expect(r.status).toBe(200)
    expect(h!.services.settings.cookieFrame.Filters.Screenshots).toBe(false)
    expect(h!.services.settings.cookieFrame.Cache.MaxGB).toBe(5)
    expect(h!.services.settings.cookieFrame.NotifyToken).toBe('secret-token')
    expect(h!.services.settings.cookieFrame.Matting.IdleUnloadSeconds).toBe(90)
    expect((await send('PUT', '/api/Admin/System/Settings', { Cache: { MaxGB: -1 } })).status).toBe(400)
  })

  test('export carries settings, CookieFrame block and devices', async () => {
    await boot()
    await checkIn('d7')
    const r = await get('/api/Admin/System/Export')
    expect(r.headers.get('content-disposition')).toContain('attachment')
    const body = (await r.json()) as any
    expect(body.Accounts[0].immichServerUrl).toBe(immich!.url)
    expect(body.CookieFrame.Matting.IdleUnloadSeconds).toBe(90)
    expect(body.devices[0].clientIdentifier).toBe('d7')
  })

  test('overview flags failing matting, a CPU fallback and offline devices', async () => {
    await boot({
      matteEngine: {
        modelVersion: MODEL_VERSION,
        status: () => ({ device: 'cpu', loaded: false, cudaError: 'no CUDA-capable device' }),
        run: () => Promise.reject(new Error('out of memory')),
        stop: () => {},
      },
    })
    const id = uuid(5)
    const account = h!.services.accounts.all[0]!
    await h!.services.pipeline.prepare({ asset: await account.client.getAsset(id), account }, null)
    await checkIn('d8')
    await h!.services.checkHealth()
    const o = (await (await get('/api/Admin/Overview')).json()) as any
    expect(o.devices).toHaveLength(1)
    expect(o.accounts[0].version).toBe('4.0.0')
    expect(o.warnings).toContainEqual({ code: 'matting-down', detail: 'out of memory' })
    expect(o.warnings).toContainEqual({ code: 'matting-on-cpu', detail: 'no CUDA-capable device' })
  })
})
