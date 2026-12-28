import { afterEach, describe, expect, setSystemTime, test } from 'bun:test'
import { Refreshed } from '../src/providers/refreshed'

afterEach(() => void setSystemTime())

const at = (ms: number) => setSystemTime(new Date(1_800_000_000_000 + ms))

describe('a value refreshed from the network', () => {
  test('calls at the same time share one fetch', async () => {
    const r = new Refreshed<number>(1000)
    let calls = 0
    const load = async () => ++calls
    expect(await Promise.all([r.get('a', load), r.get('a', load)])).toEqual([1, 1])
  })

  test('just past its time the old value is given at once, and the new one next', async () => {
    const r = new Refreshed<string>(1000)
    at(0)
    await r.get('a', async () => 'old')
    at(1500)
    const slow = Promise.withResolvers<string>()
    expect(await r.get('a', () => slow.promise)).toBe('old')
    slow.resolve('new')
    await slow.promise
    await Bun.sleep(0)
    expect(await r.get('a', async () => 'unused')).toBe('new')
  })

  test('a much older value, or one for other settings, is waited for', async () => {
    const r = new Refreshed<string>(1000)
    at(0)
    await r.get('a', async () => 'old')
    at(2000)
    expect(await r.get('a', async () => 'new')).toBe('new')
    expect(await r.get('b', async () => 'other')).toBe('other')
  })

  test('a slow answer for settings since changed does not replace the current one', async () => {
    const r = new Refreshed<string>(1000)
    const slow = Promise.withResolvers<string>()
    const first = r.get('a', () => slow.promise)
    await r.get('b', async () => 'b')
    slow.resolve('a')
    expect(await first).toBe('a')
    expect(await r.get('b', async () => 'again')).toBe('b')
  })
})
