import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { DiskCache } from '../src/cache/disk'
import { configFromEnv, parseMattingDevice } from '../src/config'
import { openDb, schema } from '../src/db'
import { ChildMatteEngine, MODEL_VERSION, type ChildEngineOptions } from '../src/photos/matte-engine'
import { MattingService, type MattingOptions } from '../src/photos/matting'
import { operations } from '../src/pixels/operations'
import { tempDir } from './helpers/harness'
import { swagger, validate } from './helpers/swagger'

type Behaviour = 'ok' | 'crash' | 'hang' | 'error' | 'no-gpu'

const services: MattingService[] = []
afterEach(() => {
  for (const m of services.splice(0)) m.dispose()
})

function setup(behaviour: Behaviour, over: Partial<ChildEngineOptions & MattingOptions> = {}) {
  const modelPath = join(tempDir(), 'model.onnx')
  const behave = (b: Behaviour) => writeFileSync(modelPath, b)
  behave(behaviour)
  const engine = new ChildMatteEngine({
    modelPath,
    device: 'auto',
    threads: null,
    idleMs: () => 60_000,
    timeoutMs: 10_000,
    workerPath: join(import.meta.dir, 'helpers/fake-matte-worker.ts'),
    ...over,
  })
  const { db } = openDb(':memory:')
  const matting = new MattingService(db, new DiskCache(tempDir(), () => 1e9), engine, operations, { enabled: () => true, waitMs: 10_000, backoffMs: 60_000, ...over })
  services.push(matting)
  const runs = () => (existsSync(`${modelPath}.runs`) ? readFileSync(`${modelPath}.runs`, 'utf8').trim().split('\n') : [])
  return { db, matting, behave, runs, pids: () => runs().map((r) => Number(r.split(' ')[0])) }
}

const photo = async (width = 64, height = 32) => new Uint8Array(await sharp({ create: { width, height, channels: 3, background: '#345' } }).jpeg().toBuffer())

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until(done: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('condition not met in time')
    await Bun.sleep(10)
  }
}

describe('matting (§8.1)', () => {
  test('mattes are cached by checksum+edited+model and sized like the source', async () => {
    const { matting, runs, pids } = setup('ok')
    expect(matting.status()).toMatchObject({ loaded: false, device: null, modelVersion: MODEL_VERSION })
    const source = await photo(3000, 1000)
    const a = await matting.matteFor('sum', false, source)
    expect(await sharp(a!).metadata()).toMatchObject({ width: 3000, height: 1000, channels: 1 })
    expect((await sharp(a!).stats()).channels[0]).toMatchObject({ min: 200, max: 200 })
    await matting.matteFor('sum', false, source)
    expect(runs()).toHaveLength(1)
    await matting.matteFor('sum', true, source)
    expect(runs()).toHaveLength(2)
    expect(new Set(pids()).size).toBe(1)
    expect(matting.status()).toMatchObject({ loaded: true, device: 'cpu', available: true, lastError: null })
  })

  test('greyscale and transparent sources reach the model as RGB', async () => {
    const { matting } = setup('ok')
    const grey = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#777' } }).greyscale().jpeg().toBuffer()
    const rgba = await sharp({ create: { width: 40, height: 30, channels: 4, background: '#7778' } }).png().toBuffer()
    expect(await matting.matteFor('grey', false, grey)).not.toBeNull()
    expect(await matting.matteFor('rgba', false, rgba)).not.toBeNull()
  })

  test('a matte of the previous model is not used', async () => {
    const { db, matting, runs } = setup('ok')
    db.insert(schema.mattes).values({ key: 'sum|0|birefnet-matting@8f8a4ff74090', checksum: 'sum', edited: false, modelVersion: 'birefnet-matting@8f8a4ff74090', path: 'mattes/old.png', status: 'ready', error: null, updatedAt: new Date() }).run()
    expect(await matting.matteFor('sum', false, await photo())).not.toBeNull()
    expect(runs()).toHaveLength(1)
  })

  test('requests for the same photo share one run', async () => {
    const { matting, runs } = setup('ok')
    const source = await photo()
    const mattes = await Promise.all([matting.matteFor('sum', false, source), matting.matteFor('sum', false, source)])
    expect(mattes.every(Boolean)).toBe(true)
    expect(runs()).toHaveLength(1)
  })

  test('a killed child gives no matte now, backs off, and the photo is retried in a new child', async () => {
    const { matting, behave, runs, pids } = setup('crash', { backoffMs: 150 })
    const source = await photo()
    expect(await matting.matteFor('sum', false, source)).toBeNull()
    expect(matting.status()).toMatchObject({ available: false, loaded: false, queued: 1 })
    expect(matting.status().lastError).toContain('SIGKILL')
    expect(await matting.matteFor('other', false, source)).toBeNull()
    expect(runs()).toHaveLength(1)

    behave('ok')
    await until(() => matting.status().loaded)
    await matting.queue.onIdle()
    expect(matting.status()).toMatchObject({ available: true, lastError: null, queued: 0 })
    expect(await matting.matteFor('sum', false, source)).not.toBeNull()
    expect(runs()).toHaveLength(2)
    expect(new Set(pids()).size).toBe(2)
  })

  test('an error reply discards the child so its memory is freed', async () => {
    const { matting, pids } = setup('error')
    expect(await matting.matteFor('sum', false, await photo())).toBeNull()
    expect(matting.status()).toMatchObject({ available: false, loaded: false, lastError: 'CUDA out of memory' })
    await until(() => !alive(pids()[0]!))
  })

  test('a hung child is killed', async () => {
    const { matting, pids } = setup('hang', { timeoutMs: 1_500 })
    expect(await matting.matteFor('sum', false, await photo())).toBeNull()
    expect(matting.status().lastError).toContain('timed out')
    await until(() => !alive(pids()[0]!))
  })

  test('a render stops waiting for a slow matte without failing the engine', async () => {
    const { matting } = setup('hang', { waitMs: 50 })
    expect(await matting.matteFor('sum', false, await photo())).toBeNull()
    expect(matting.status()).toMatchObject({ available: true, lastError: null, queued: 1 })
  })

  test('the child exits when idle and starts again for the next photo', async () => {
    const { matting, pids } = setup('ok', { idleMs: () => 100 })
    await matting.matteFor('a', false, await photo())
    const [first] = pids()
    await until(() => !alive(first!))
    expect(matting.status()).toMatchObject({ loaded: false, device: 'cpu', lastError: null })
    expect(await matting.matteFor('b', false, await photo())).not.toBeNull()
    expect(pids()[1]).not.toBe(first)
  })

  test('dispose kills the child', async () => {
    const { matting, pids } = setup('ok')
    await matting.matteFor('a', false, await photo())
    matting.dispose()
    await until(() => !alive(pids()[0]!))
  })

  test('disabled matting starts no child', async () => {
    const { matting, runs } = setup('ok', { enabled: () => false })
    expect(await matting.matteFor('a', false, await photo())).toBeNull()
    expect(runs()).toHaveLength(0)
    expect(matting.status()).toMatchObject({ enabled: false, lastError: null })
  })

  test('a missing model file is reported by path', async () => {
    const { matting } = setup('ok', { modelPath: '/nowhere/model.onnx' })
    expect(await matting.matteFor('a', false, await photo())).toBeNull()
    expect(matting.status().lastError).toBe('matting model not found: /nowhere/model.onnx')
  })

  test('running on the CPU after CUDA failed is reported', async () => {
    const { matting } = setup('no-gpu')
    await matting.matteFor('a', false, await photo())
    expect(matting.status()).toMatchObject({ device: 'cpu', cudaError: 'no CUDA-capable device' })
  })

  test('an undecodable photo is recorded as failed and leaves matting available', async () => {
    const { db, matting } = setup('ok')
    const truncated = (await photo(400, 400)).slice(0, 700)
    expect(await matting.matteFor('bad', false, truncated)).toBeNull()
    expect(db.select().from(schema.mattes).get()).toMatchObject({ checksum: 'bad', status: 'failed' })
    expect(matting.status().available).toBe(true)
  })

  test('the model version names the revision that tools/matting-model exports', () => {
    const revision = readFileSync(join(import.meta.dir, '../../../tools/matting-model/export.py'), 'utf8').match(/^REVISION = "(\w+)"/m)![1]!
    expect(MODEL_VERSION.split('@')[1]).toBe(revision.slice(0, 12))
  })

  test('MATTING_DEVICE accepts auto, cpu and cuda only', () => {
    expect(parseMattingDevice(undefined)).toBe('auto')
    expect(parseMattingDevice('CUDA')).toBe('cuda')
    expect(() => parseMattingDevice('gpu')).toThrow(/MATTING_DEVICE/)
  })
})

/** MATTING_MODEL or models/birefnet-matting.onnx; optional MATTING_SAMPLES/{in/<name>.*,out/<name>.torch.png} compares with PyTorch. */
const real = configFromEnv().matting
const samples = process.env.MATTING_SAMPLES
describe.skipIf(!existsSync(real.modelPath))('real model', () => {
  const engine = () => new ChildMatteEngine({ ...real, idleMs: () => 60_000, timeoutMs: 300_000 })
  const service = () => {
    const m = new MattingService(openDb(':memory:').db, new DiskCache(tempDir(), () => 1e9), engine(), operations, { enabled: () => true, waitMs: 300_000 })
    services.push(m)
    return m
  }

  test('separates the person of the portrait fixture from its background', async () => {
    const m = service()
    const fixtures = join(import.meta.dir, '../test-fixtures')
    const source = new Uint8Array(await Bun.file(join(fixtures, 'person-portrait.jpg')).arrayBuffer())
    const matte = await m.matteFor('portrait', false, source)
    expect(m.status().lastError).toBeNull()
    const { width, height } = await sharp(source).metadata()
    expect(await sharp(matte!).metadata()).toMatchObject({ width, height, channels: 1 })
    const { channels } = await sharp(matte!).stats()
    expect(channels[0]!.min).toBeLessThan(20)
    expect(channels[0]!.max).toBeGreaterThan(200)
  }, 300_000)

  test('asking for CUDA where there is none fails instead of using the CPU', async () => {
    if (process.platform === 'linux' && process.arch === 'x64') return
    const e = new ChildMatteEngine({ ...real, device: 'cuda', idleMs: () => 60_000, timeoutMs: 60_000 })
    await expect(e.run(new Uint8Array(1024 * 1024 * 3))).rejects.toThrow(/cuda/i)
    expect(e.status()).toMatchObject({ device: null, loaded: false })
  }, 60_000)

  test.skipIf(!samples)('stays within 3 grey levels of PyTorch on average', async () => {
    const m = service()
    for (const file of readdirSync(join(samples!, 'in')).sort()) {
      const source = new Uint8Array(await Bun.file(join(samples!, 'in', file)).arrayBuffer())
      const t = performance.now()
      const matte = await m.matteFor(file, false, source)
      const ms = Math.round(performance.now() - t)
      const [a, b] = await Promise.all([matte!, join(samples!, 'out', `${file.replace(/\.\w+$/, '')}.torch.png`)].map((x) => sharp(x).toColourspace('b-w').raw().toBuffer()))
      let sum = 0
      let over8 = 0
      let over32 = 0
      for (let i = 0; i < a!.length; i++) {
        const d = Math.abs(a![i]! - b![i]!)
        sum += d
        if (d > 8) over8++
        if (d > 32) over32++
      }
      const pct = (n: number) => ((100 * n) / a!.length).toFixed(3)
      console.log(`${file}: mean ${(sum / a!.length).toFixed(3)}, >8 ${pct(over8)} %, >32 ${pct(over32)} %, ${ms} ms`)
      expect(a!.length).toBe(b!.length)
      expect(sum / a!.length).toBeLessThan(3)
    }
  }, 600_000)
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
