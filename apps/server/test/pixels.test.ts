import { afterEach, describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import { baseRequest, loadPhoto } from '../test-fixtures/fixtures'
import { DiskCache } from '../src/cache/disk'
import { openDb, schema } from '../src/db'
import { MODEL_EDGE } from '../src/photos/matte-engine'
import { MattingService } from '../src/photos/matting'
import { ChildPixels, PixelProcessError } from '../src/pixels/child'
import { operations } from '../src/pixels/operations'
import { tempDir } from './helpers/harness'

let child: ChildPixels | null = null
afterEach(() => child?.stop())
const start = (idleMs = 60_000) => (child = new ChildPixels({ idleMs }))

const photo = async () => new Uint8Array(await sharp({ create: { width: 64, height: 32, channels: 3, background: '#345' } }).jpeg().toBuffer())

async function until(done: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('condition not met in time')
    await Bun.sleep(10)
  }
}

describe('image process', () => {
  test('a frame drawn there is the frame drawn here', async () => {
    const req = { ...baseRequest('lockscreen', { width: 960, height: 540 }), photo: await loadPhoto('person-landscape') }
    const [there, here] = await Promise.all([start().pixels.render(req), operations.render(req)])
    expect(there.layout).toEqual(here.layout)
    expect(Bun.hash(there.jpeg)).toBe(Bun.hash(here.jpeg))
  })

  test('runs only while there is work, and starts again for more', async () => {
    const { pixels } = start(100)
    expect(child!.pid).toBeNull()
    const image = await photo()
    expect(await Promise.all([pixels.sizeOf(image), pixels.sizeOf(image)])).toEqual([{ width: 64, height: 32 }, { width: 64, height: 32 }])
    const first = child!.pid!
    await until(() => child!.pid === null)
    await until(() => {
      try {
        return !process.kill(first, 0)
      } catch {
        return true
      }
    })
    expect(await pixels.sizeOf(image)).toEqual({ width: 64, height: 32 })
    expect(child!.pid).not.toBe(first)
  })

  test('an image it cannot read fails that call alone', async () => {
    const { pixels } = start()
    const [bad, good] = await Promise.allSettled([pixels.normalise(new Uint8Array([1, 2, 3])), pixels.sizeOf(await photo())])
    expect(bad).toMatchObject({ status: 'rejected', reason: { message: expect.stringContaining('unsupported image format') } })
    expect(good.status).toBe('fulfilled')
  })

  test('when it is killed the calls in progress fail and the next one gets a new process', async () => {
    const { pixels } = start()
    const image = await photo()
    await pixels.sizeOf(image)
    const call = pixels.sizeOf(image)
    process.kill(child!.pid!, 'SIGKILL')
    await expect(call).rejects.toBeInstanceOf(PixelProcessError)
    expect(await pixels.sizeOf(image)).toEqual({ width: 64, height: 32 })
  })

  test('a photo is not marked as impossible to matte because the process died', async () => {
    const { db } = openDb(':memory:')
    const engine = { modelVersion: 'm', status: () => ({ device: null, loaded: false, cudaError: null }), run: async () => new Uint8Array(MODEL_EDGE ** 2), stop: () => {} }
    let dies = true
    const pixels = { ...operations, modelInput: (source: Uint8Array) => (dies ? Promise.reject(new PixelProcessError('image process died')) : operations.modelInput(source)) }
    const matting = new MattingService(db, new DiskCache(tempDir(), () => 1e9), engine, pixels, { enabled: () => true, waitMs: 10_000 })
    expect(await matting.matteFor('sum', false, await photo())).toBeNull()
    expect(db.select().from(schema.mattes).all()).toEqual([])
    dies = false
    expect(await matting.matteFor('sum', false, await photo())).not.toBeNull()
    matting.dispose()
  })
})
