import { afterEach, describe, expect, test } from 'bun:test'
import type { RenderRequest } from '@cookieframe/shared'
import { toDeviceId } from '@cookieframe/shared'
import { startFakeImmich, type FakeImmich } from './helpers/fake-immich'
import { fakeRender, harness, testConfig, writeSettings, type Harness } from './helpers/harness'

let h: Harness | null = null
let immich: FakeImmich | null = null
afterEach(() => {
  h?.close()
  immich?.stop()
  h = immich = null
})

const json = { 'content-type': 'application/json' }
const checkIn = (id: string) =>
  h!.request('/api/Device/CheckIn', { method: 'POST', headers: json, body: JSON.stringify({ clientIdentifier: id, width: 640, height: 400, dpr: 1.5, userAgent: 'test' }) })
const next = (id: string, after = '', signal?: AbortSignal) => h!.request(`/api/Frame/Next?clientIdentifier=${id}&after=${after}`, { signal })

describe('GET /api/Frame/Next long-poll (§5.2)', () => {
  test('first request returns the current frame at once with X-Frame-Id and no-store', async () => {
    const calls: RenderRequest[] = []
    h = await harness(testConfig({ timing: { longPollMs: 300 } }), { render: fakeRender(calls) })
    await checkIn('frame-1')
    const r = await next('frame-1')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('image/jpeg')
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(r.headers.get('x-frame-id')).toBeTruthy()
    expect(calls.at(-1)!.size).toEqual({ width: 960, height: 600 })
  })

  test('waits while nothing changed and answers 204 after the timeout', async () => {
    h = await harness(testConfig({ timing: { longPollMs: 200 } }))
    await checkIn('frame-2')
    const id = (await next('frame-2')).headers.get('x-frame-id')!
    const t0 = performance.now()
    const r = await next('frame-2', id)
    expect(r.status).toBe(204)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(performance.now() - t0).toBeGreaterThanOrEqual(190)
  })

  test('a waiting request receives the next published frame', async () => {
    h = await harness(testConfig({ timing: { longPollMs: 5_000 } }))
    await checkIn('frame-3')
    const id = (await next('frame-3')).headers.get('x-frame-id')!
    const pending = next('frame-3', id)
    await Bun.sleep(30)
    h.services.scheduler.invalidate([toDeviceId('frame-3')])
    const r = await pending
    expect(r.status).toBe(200)
    expect(r.headers.get('x-frame-id')).not.toBe(id)
  })

  test('the newest request per device wins; the older one gets 204', async () => {
    h = await harness(testConfig({ timing: { longPollMs: 5_000 } }))
    await checkIn('frame-4')
    const id = (await next('frame-4')).headers.get('x-frame-id')!
    const older = next('frame-4', id)
    await Bun.sleep(20)
    const newer = next('frame-4', id)
    expect((await older).status).toBe(204)
    h.services.scheduler.invalidate([toDeviceId('frame-4')])
    expect((await newer).status).toBe(200)
  })

  test('clientIdentifier is normalised like ImmichFrame (symbols stripped)', async () => {
    h = await harness(testConfig({ timing: { longPollMs: 200 } }))
    await checkIn('Living-Room!')
    expect(h.services.devices.find('livingroom')?.reported).toEqual({ width: 640, height: 400, dpr: 1.5 })
  })

  test('Fallback is the photo without clock, Input re-renders', async () => {
    immich = startFakeImmich()
    const config = testConfig({ timing: { longPollMs: 3_000 } })
    writeSettings(config.configDir, { Accounts: [{ ImmichServerUrl: immich.url, ApiKey: 'test-key' }] })
    const calls: RenderRequest[] = []
    h = await harness(config, { render: fakeRender(calls) })
    await checkIn('frame-5')
    const first = await next('frame-5')
    expect(first.status).toBe(200)
    expect(calls.at(-1)!.photo).not.toBeNull()
    const photo1 = calls.at(-1)!.photo!.meta.assetId
    const fb = await h.request('/api/Frame/Fallback?clientIdentifier=frame-5')
    expect(fb.headers.get('content-type')).toBe('image/jpeg')
    const sharp = (await import('sharp')).default
    expect(await sharp(new Uint8Array(await fb.arrayBuffer())).metadata()).toMatchObject({ width: 960, height: 600 })
    const pending = next('frame-5', first.headers.get('x-frame-id')!)
    const input = await h.request('/api/Frame/Input', { method: 'POST', headers: json, body: JSON.stringify({ clientIdentifier: 'frame-5', kind: 'next' }) })
    expect(input.status).toBe(204)
    expect((await pending).status).toBe(200)
    expect(calls.at(-1)!.photo!.meta.assetId).not.toBe(photo1)
  })
})
