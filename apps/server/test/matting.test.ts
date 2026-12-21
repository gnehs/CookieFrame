import { afterAll, describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import { DiskCache } from '../src/cache/disk'
import { openDb } from '../src/db'
import { MattingService } from '../src/photos/matting'
import { tempDir } from './helpers/harness'
import { swagger, validate } from './helpers/swagger'

let calls = 0
let delayMs = 0
let oomLeft = 0
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const p = new URL(req.url).pathname
    if (p === '/healthz') return Response.json({ status: 'ok', modelVersion: 'fake@1', loaded: false, device: 'cpu' })
    calls++
    if (oomLeft > 0) {
      oomLeft--
      return new Response('CUDA out of memory', { status: 503, headers: { 'retry-after': '0' } })
    }
    if (delayMs) await Bun.sleep(delayMs)
    const meta = await sharp(new Uint8Array(await req.arrayBuffer())).metadata()
    const png = await sharp({ create: { width: meta.width!, height: meta.height!, channels: 3, background: '#fff' } }).greyscale().png().toBuffer()
    return new Response(png, { headers: { 'content-type': 'image/png', 'x-model-version': 'fake@1' } })
  },
})
afterAll(() => void server.stop(true))

describe('matting client (§8.1)', () => {
  test('mattes are cached by checksum+edited+model and sized like the source', async () => {
    const { db } = openDb(':memory:')
    const m = new MattingService(db, new DiskCache(tempDir(), () => 1e9), () => `http://localhost:${server.port}`, 1_000)
    const source = new Uint8Array(await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#345' } }).jpeg().toBuffer())
    const a = await m.matteFor('sum', false, source)
    expect(await sharp(a!).metadata()).toMatchObject({ width: 3000, height: 1000, channels: 1 })
    const before = calls
    await m.matteFor('sum', false, source)
    expect(calls).toBe(before)
    await m.matteFor('sum', true, source)
    expect(calls).toBe(before + 1)
  })

  test('a timeout falls back to no matte and backs off', async () => {
    const { db } = openDb(':memory:')
    const m = new MattingService(db, new DiskCache(tempDir(), () => 1e9), () => `http://localhost:${server.port}`, 100)
    const source = new Uint8Array(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#345' } }).jpeg().toBuffer())
    delayMs = 500
    expect(await m.matteFor('slow', false, source)).toBeNull()
    delayMs = 0
    const before = calls
    expect(await m.matteFor('slow2', false, source)).toBeNull()
    expect(calls).toBe(before)
    expect(m.status().available).toBe(false)
  })

  test('503 out-of-memory degrades to no matte now and requeues after Retry-After', async () => {
    const { db } = openDb(':memory:')
    const m = new MattingService(db, new DiskCache(tempDir(), () => 1e9), () => `http://localhost:${server.port}`, 1_000)
    const source = new Uint8Array(await sharp({ create: { width: 64, height: 32, channels: 3, background: '#345' } }).jpeg().toBuffer())
    oomLeft = 1
    const before = calls
    expect(await m.matteFor('oom', false, source)).toBeNull()
    for (let i = 0; i < 50 && calls < before + 2; i++) await Bun.sleep(10)
    await m.queue.onIdle()
    expect(calls).toBe(before + 2)
    const after = await m.matteFor('oom', false, source)
    expect(await sharp(after!).metadata()).toMatchObject({ width: 64, height: 32 })
    expect(calls).toBe(before + 2)
    m.dispose()
  })
})

describe('swagger checker is not vacuous', () => {
  test('flags extra, missing and mistyped fields', () => {
    const schema = { $ref: '#/components/schemas/IWeather' }
    const ok = { location: 'x', temperature: 1, unit: 'C', temperatureUnit: '1 C', description: 'd', iconId: 'i' }
    expect(validate(ok, schema)).toEqual([])
    expect(validate({ ...ok, extra: 1 }, schema)).toEqual(['$.extra: extra field not in swagger'])
    const { iconId: _, ...missing } = ok
    expect(validate(missing, schema)).toEqual(['$.iconId: missing field'])
    expect(validate({ ...ok, temperature: '1' }, schema)).toHaveLength(1)
    expect(Object.keys(swagger.components.schemas)).toContain('AssetResponseDto')
  })
})
