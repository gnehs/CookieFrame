import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'acorn'
import { chromium, type Browser, type Page } from '@playwright/test'

const root = join(import.meta.dir, '..')
const frameJs = readFileSync(join(root, 'frame.js'), 'utf8')
const indexHtml = readFileSync(join(root, 'index.html'), 'utf8')

const svg = (w: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="10"><rect width="${w}" height="10" fill="red"/></svg>`
const frame = (id: string, w: number) =>
  new Response(svg(w), { headers: { 'Content-Type': 'image/svg+xml', 'X-Frame-Id': id } })

type Seen = { path: string; query: URLSearchParams; auth: string | null; body: any; at: number }
let seen: Seen[] = []
let nextHandler: (n: number) => Response | Promise<Response> = () => new Promise<Response>(() => {})
let nextCount = 0
let server: ReturnType<typeof Bun.serve>
let browser: Browser
let page: Page

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    idleTimeout: 120,
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === '/') return new Response(indexHtml, { headers: { 'Content-Type': 'text/html' } })
      if (url.pathname === '/frame.js') return new Response(frameJs, { headers: { 'Content-Type': 'text/javascript' } })
      const body = req.method === 'POST' ? await req.json() : null
      seen.push({ path: url.pathname, query: url.searchParams, auth: req.headers.get('authorization'), body, at: Date.now() })
      if (url.pathname === '/api/Frame/Next') return nextHandler(nextCount++)
      if (url.pathname === '/api/Frame/Fallback') return frame('fb', 99)
      return new Response(null, { status: 200 })
    },
  })
  browser = await chromium.launch()
})

afterAll(async () => {
  await browser?.close()
  server?.stop(true)
})

beforeEach(async () => {
  seen = []
  nextCount = 0
  nextHandler = () => new Promise<Response>(() => {})
  await page?.context().close()
  page = await (await browser.newContext({ viewport: { width: 900, height: 600 } })).newPage()
})

const until = async (cond: () => boolean, ms = 5000) => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('until: timed out')
    await Bun.sleep(20)
  }
}
const open = async (cfg: object = {}, search = '') => {
  await page.addInitScript((c) => { (window as any).__CF_TEST__ = c }, cfg)
  await page.goto(`http://localhost:${server.port}/${search}`)
}
const width = () => page.evaluate(() => (document.getElementById('f') as HTMLImageElement).naturalWidth)
const nexts = () => seen.filter((s) => s.path === '/api/Frame/Next')
const inputs = () => seen.filter((s) => s.path === '/api/Frame/Input').map((s) => s.body)

describe('frame.js source', () => {
  test('parses as ES5', () => {
    expect(() => parse(frameJs, { ecmaVersion: 5 })).not.toThrow()
  })
  test('is under 10 KB', () => {
    expect(Buffer.byteLength(frameJs)).toBeLessThan(10 * 1024)
  })
})

describe('frame page', () => {
  test('shows first frame, long-polls with last id, checks in, sends bearer', async () => {
    nextHandler = (n) => (n === 0 ? frame('a', 21) : new Promise<Response>(() => {}))
    await open({}, '?client=dev-1&authsecret=s3cret')
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 21)
    await until(() => nexts().length === 2)
    expect(nexts()[0]!.query.get('after')).toBe('')
    expect(nexts()[1]!.query.get('after')).toBe('a')
    expect(nexts()[0]!.query.get('clientIdentifier')).toBe('dev-1')
    expect(nexts()[0]!.auth).toBe('Bearer s3cret')
    const ci = seen.find((s) => s.path === '/api/Device/CheckIn')!
    expect(ci.body).toMatchObject({ clientIdentifier: 'dev-1', width: 900, height: 600, dpr: 1 })
    expect(typeof ci.body.userAgent).toBe('string')
  })

  test('generates and persists a client id when none is given', async () => {
    await open()
    await until(() => nexts().length === 1)
    const id = nexts()[0]!.query.get('clientIdentifier')!
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('clientIdentifier')!))).toBe(id)
    seen = []
    await page.goto(`http://localhost:${server.port}/`)
    await until(() => nexts().length === 1)
    expect(nexts()[0]!.query.get('clientIdentifier')).toBe(id)
  })

  test('keeps the old frame when the new one fails to load, and revokes the old blob after a swap', async () => {
    const gate = Promise.withResolvers<void>()
    nextHandler = (n) =>
      n === 0 ? frame('a', 21)
      : n === 1 ? gate.promise.then(() => new Response('not an image', { headers: { 'Content-Type': 'image/png', 'X-Frame-Id': 'bad' } }))
      : n === 2 ? frame('c', 33)
      : new Promise<Response>(() => {})
    await page.addInitScript(() => {
      const w = window as any
      w.__revoked = []
      const orig = URL.revokeObjectURL
      URL.revokeObjectURL = (u: string) => { w.__revoked.push(u); orig.call(URL, u) }
    })
    await open()
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 21)
    const first = await page.evaluate(() => (document.getElementById('f') as HTMLImageElement).src)
    gate.resolve()
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 33)
    expect(nexts()[2]!.query.get('after')).toBe('bad')
    const revoked = await page.evaluate(() => (window as any).__revoked as string[])
    expect(revoked.length).toBe(2)
    expect(revoked).toContain(first)
  })

  test('keeps the old frame until the new one is decoded', async () => {
    const gate = Promise.withResolvers<void>()
    nextHandler = (n) =>
      n === 0 ? frame('a', 21)
      : n === 1 ? gate.promise.then(() => frame('b', 33))
      : new Promise<Response>(() => {})
    await open()
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 21)
    await page.evaluate(() => {
      const w = window as any
      const orig = HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode = function () {
        return new Promise<void>((resolve) => { w.__finishDecode = resolve }).then(() => orig.call(this))
      }
    })
    gate.resolve()
    await page.waitForFunction(() => !!(window as any).__finishDecode)
    expect(await width()).toBe(21)
    await page.evaluate(() => (window as any).__finishDecode())
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 33)
    expect(await page.evaluate(() => document.images.length)).toBe(1)
  })

  test('swaps without img.decode', async () => {
    nextHandler = (n) => (n === 0 ? frame('a', 21) : n === 1 ? frame('b', 33) : new Promise<Response>(() => {}))
    await page.addInitScript(() => { (HTMLImageElement.prototype as any).decode = undefined })
    await open()
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 33)
  })

  test('re-polls immediately on 204 without changing the picture', async () => {
    nextHandler = (n) =>
      n === 0 ? frame('a', 21)
      : n < 4 ? new Response(null, { status: 204 })
      : new Promise<Response>(() => {})
    await open()
    await until(() => nexts().length === 5)
    expect(nexts().slice(1).every((s) => s.query.get('after') === 'a')).toBe(true)
    expect(nexts()[4]!.at - nexts()[0]!.at).toBeLessThan(1000)
    expect(await width()).toBe(21)
  })

  test('backs off on errors then refetches the current frame with after=""', async () => {
    nextHandler = (n) =>
      n === 0 ? frame('a', 21)
      : n < 5 ? new Response('x', { status: 500 })
      : n === 5 ? frame('b', 44)
      : new Promise<Response>(() => {})
    await open({ backoff: [100, 200, 400] })
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 44)
    const t = nexts().map((s) => s.at)
    const gap = (i: number) => t[i]! - t[i - 1]!
    expect(gap(2)).toBeGreaterThanOrEqual(90)
    expect(gap(3)).toBeGreaterThanOrEqual(190)
    expect(gap(4)).toBeGreaterThanOrEqual(390)
    expect(gap(5)).toBeGreaterThanOrEqual(390)
    expect(nexts()[1]!.query.get('after')).toBe('a')
    expect(nexts()[2]!.query.get('after')).toBe('')
    expect(nexts()[5]!.query.get('after')).toBe('')
  })

  test('shows the fallback image after fallbackMs without a new frame, then recovers', async () => {
    let release!: (r: Response) => void
    nextHandler = (n) =>
      n === 0 ? frame('a', 21)
      : n === 1 ? new Promise<Response>((r) => { release = r })
      : new Promise<Response>(() => {})
    await open({ fallbackMs: 600 })
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 21)
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 99)
    expect(seen.some((s) => s.path === '/api/Frame/Fallback' && s.query.get('clientIdentifier'))).toBe(true)
    release(frame('b', 55))
    await page.waitForFunction(() => (document.getElementById('f') as HTMLImageElement).naturalWidth === 55)
  })

  test('keys send input', async () => {
    await open()
    await until(() => nexts().length === 1)
    for (const k of ['ArrowRight', 'ArrowLeft', 'Space', 'i']) await page.keyboard.press(k)
    await until(() => inputs().length === 4)
    expect(inputs().map((b) => b.kind)).toEqual(['next', 'previous', 'pause', 'info'])
    expect(inputs()[0].clientIdentifier).toBe(nexts()[0]!.query.get('clientIdentifier'))
  })

  test('clicks: left third previous, middle pause, right third next', async () => {
    await open()
    await until(() => nexts().length === 1)
    await page.mouse.click(100, 300)
    await page.mouse.click(450, 300)
    await page.mouse.click(800, 300)
    await until(() => inputs().length === 3)
    expect(inputs().map((b) => b.kind)).toEqual(['previous', 'pause', 'next'])
  })

  test('resize triggers a debounced check-in with new size', async () => {
    await open({ debounceMs: 100 })
    await until(() => seen.filter((s) => s.path === '/api/Device/CheckIn').length === 1)
    await page.setViewportSize({ width: 500, height: 400 })
    await page.setViewportSize({ width: 600, height: 450 })
    await until(() => seen.filter((s) => s.path === '/api/Device/CheckIn').length === 2)
    expect(seen.filter((s) => s.path === '/api/Device/CheckIn')[1]!.body).toMatchObject({ width: 600, height: 450 })
  })
})
