import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { toDeviceId } from '@cookieframe/shared'
import { fetchNotifyImage, NotificationCenter } from '../src/notify/service'
import { harness, testConfig, writeSettings, type Harness } from './helpers/harness'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
let images: ReturnType<typeof Bun.serve>
let other: ReturnType<typeof Bun.serve>
let h: Harness
let host: string

beforeAll(async () => {
  other = Bun.serve({ port: 0, fetch: () => new Response(PNG, { headers: { 'content-type': 'image/png' } }) })
  images = Bun.serve({
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname
      if (p === '/cam.png') return new Response(PNG, { headers: { 'content-type': 'image/png' } })
      if (p === '/same-host') return Response.redirect('/cam.png', 302)
      if (p === '/elsewhere') return Response.redirect(`http://127.0.0.1:${other.port}/x.png`, 302)
      if (p === '/text') return new Response('hi')
      return new Response('nope', { status: 404 })
    },
  })
  host = `localhost:${images.port}`
  const config = testConfig()
  writeSettings(config.configDir, { CookieFrame: { NotifyToken: 'tok', NotifyImageHosts: [host] } })
  h = await harness(config)
})
afterAll(() => {
  h.close()
  images.stop(true)
  other.stop(true)
})

const post = (body: unknown, token = 'tok') =>
  h.request('/api/Notify', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('POST /api/Notify (§5.3)', () => {
  test('requires the NotifyToken', async () => {
    expect((await post({ title: 'x' }, 'wrong')).status).toBe(401)
    expect((await h.request('/api/Notify', { method: 'POST', body: '{}' })).status).toBe(401)
    expect((await post({ title: 'x' })).status).toBe(200)
  })

  test('is disabled without a NotifyToken', async () => {
    const h2 = await harness(testConfig())
    const r = await h2.request('/api/Notify', { method: 'POST', headers: { authorization: 'Bearer anything' }, body: '{}' })
    expect(r.status).toBe(403)
    h2.close()
  })

  test('validates the body (title ≤ 40, duration 5–600)', async () => {
    expect((await post({ title: 'x'.repeat(41) })).status).toBe(400)
    expect((await post({ title: 'ok', durationSec: 2 })).status).toBe(400)
  })

  test('imageUrl: whitelisted host only, fetched server-side, same-host redirects only', async () => {
    expect((await post({ title: 'cam', imageUrl: `http://127.0.0.1:${other.port}/x.png` })).status).toBe(400)
    const ok = await post({ title: 'cam', tag: 'cam', imageUrl: `http://${host}/same-host` })
    expect((await ok.json()).imageError).toBeNull()
    const current = h.services.notifications.list().find((n) => n.tag === 'cam')!
    expect(current.image).toEqual(PNG)
    const cross = await (await post({ title: 'cam', imageUrl: `http://${host}/elsewhere` })).json()
    expect(cross.imageError).toContain('another host')
    const text = await (await post({ title: 'cam', imageUrl: `http://${host}/text` })).json()
    expect(text.imageError).toContain('not an image')
  })

  test('same tag replaces, DELETE removes', async () => {
    await post({ title: 'Washer 10 min', tag: 'washer' })
    await post({ title: 'Washer done', tag: 'washer' })
    const washers = h.services.notifications.list().filter((n) => n.tag === 'washer')
    expect(washers.map((n) => n.title)).toEqual(['Washer done'])
    const del = () => h.request('/api/Notify/washer', { method: 'DELETE', headers: { authorization: 'Bearer tok' } })
    expect((await del()).status).toBe(204)
    expect((await del()).status).toBe(404)
  })
})

describe('NotificationCenter targeting', () => {
  test('devices list limits who sees it; high priority wins; night hides normal', () => {
    const changed: unknown[] = []
    const c = new NotificationCenter((ids) => changed.push(ids))
    c.add({ title: 'Kitchen only', durationSec: 30, priority: 'normal', devices: ['Kitchen-Frame'] }, null)
    expect(c.current(toDeviceId('kitchenframe'), false)?.title).toBe('Kitchen only')
    expect(c.current(toDeviceId('bedroom'), false)).toBeNull()
    expect(changed).toEqual([['kitchenframe']])
    c.add({ title: 'Alarm', durationSec: 30, priority: 'high', devices: [] }, null)
    c.add({ title: 'Newer normal', durationSec: 30, priority: 'normal', devices: [] }, null)
    expect(c.current(toDeviceId('kitchenframe'), false)?.title).toBe('Alarm')
    c.removeTag('none')
    expect(c.current(toDeviceId('bedroom'), true)?.title).toBe('Alarm')
    c.dispose()
  })

  test('fetchNotifyImage rejects non-http schemes', async () => {
    await expect(fetchNotifyImage('file:///etc/passwd', ['etc'])).rejects.toThrow('http(s)')
  })
})
