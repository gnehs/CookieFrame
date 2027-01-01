import { describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import type { AssetQuery, ImmichClient } from '@cookieframe/immich'
import { CookieFrameSettings } from '@cookieframe/shared'
import { openDb, schema } from '../src/db'
import { Accounts } from '../src/library/accounts'
import { PhotoAnalyzer } from '../src/library/filters'
import { operations } from '../src/pixels/operations'
import { History, noRepeatWindow } from '../src/library/history'
import { baseQuery, searchBranches, Selector } from '../src/library/selector'
import type { Asset } from '../src/library/types'
import { AccountSettings } from '../src/settings/legacy'

const sharpThumb = sharp({ create: { width: 64, height: 64, channels: 3, background: '#888' } })
  .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path d="M0 0h8v64H0zM16 0h8v64h-8zM32 0h8v64h-8zM48 0h8v64h-8z" fill="#fff"/></svg>') }])
  .jpeg()
  .toBuffer()

let hour = 0
/** Distinct capture times so identical test thumbnails are not grouped as a burst. */
function asset(id: string, extra: Partial<Asset> = {}): Asset {
  return {
    id,
    checksum: id,
    type: 'IMAGE',
    isFavorite: false,
    originalFileName: `${id}.jpg`,
    localDateTime: new Date(Date.UTC(2024, 0, 1) + ++hour * 3600_000).toISOString(),
    exifInfo: { make: 'Cam', exifImageWidth: 4000, exifImageHeight: 3000 },
    ...extra,
  } as unknown as Asset
}

function fakeClient(url: string, assets: Asset[], calls: AssetQuery[] = []): ImmichClient {
  const matches = (q: AssetQuery) => assets.filter((a) => q.isFavorite === undefined || a.isFavorite === q.isFavorite)
  return {
    account: { url, apiKey: 'k' },
    countAssets: async (q: AssetQuery) => (calls.push(q), matches(q).length),
    searchRandom: async (q: AssetQuery, n: number) => [...matches(q)].sort(() => Math.random() - 0.5).slice(0, n),
    getAssetOcr: async () => [],
    thumbnail: async () => ({ bytes: new Uint8Array(await sharpThumb), contentType: 'image/jpeg' }),
    listTags: async () => [],
    getMemories: async () => [],
    albumAssetIds: async (id: string) => {
      albumCalls.push(id)
      return new Set(excludedByAlbum[id] ?? [])
    },
  } as unknown as ImmichClient
}

const AL1 = 'dddddddd-0000-4000-8000-000000000001'
const AL2 = 'dddddddd-0000-4000-8000-000000000002'
const albumCalls: string[] = []
let excludedByAlbum: Record<string, string[]> = {}

function world(accounts: { url: string; assets: Asset[]; settings?: object }[]) {
  const { db } = openDb(':memory:')
  const clients = new Map(accounts.map((a) => [a.url, fakeClient(a.url, a.assets)]))
  const acc = new Accounts((a) => clients.get(a.url)!)
  acc.rebuild(accounts.map((a) => AccountSettings.parse({ ImmichServerUrl: a.url, ApiKey: 'k', ...a.settings })))
  const filters = { ...CookieFrameSettings.parse({}).Filters }
  const analyzer = new PhotoAnalyzer(db, () => filters, operations)
  const history = new History(db)
  const selector = new Selector(acc, analyzer, history, () => 12)
  return { db, selector, history, analyzer, filters }
}

describe('no-repeat history (§10.2)', () => {
  test('window is 200, shrinking to half of a small library', () => {
    expect(noRepeatWindow(10_000)).toBe(200)
    expect(noRepeatWindow(30)).toBe(15)
    expect(noRepeatWindow(1)).toBe(0)
  })

  test('a device sees no repeats within the window', async () => {
    const assets = Array.from({ length: 40 }, (_, i) => asset(`a${i}`))
    const { selector, history } = world([{ url: 'http://one', assets }])
    const seen: string[] = []
    for (let i = 0; i < 20; i++) {
      const c = (await selector.pickNext('dev'))!
      seen.push(c.asset.id)
      history.add('dev', c.asset.id)
    }
    expect(new Set(seen).size).toBe(20)
  })

  test('a one-photo library still shows that photo', async () => {
    const { selector, history } = world([{ url: 'http://one', assets: [asset('only')] }])
    history.add('dev', 'only')
    expect((await selector.pickNext('dev'))?.asset.id).toBe('only')
  })
})

describe('multi-account selection', () => {
  test('accounts are chosen in proportion to their matching counts', async () => {
    const { selector } = world([
      { url: 'http://big', assets: Array.from({ length: 90 }, (_, i) => asset(`b${i}`)) },
      { url: 'http://small', assets: Array.from({ length: 10 }, (_, i) => asset(`s${i}`)) },
    ])
    let small = 0
    for (let i = 0; i < 400; i++) if ((await selector.pickNext(`d${i}`))!.account.url === 'http://small') small++
    expect(small / 400).toBeGreaterThan(0.04)
    expect(small / 400).toBeLessThan(0.18)
  })

  test('legacy batch: 25 from the biggest account, proportionally fewer from the others', async () => {
    const { selector } = world([
      { url: 'http://big', assets: Array.from({ length: 80 }, (_, i) => asset(`b${i}`)) },
      { url: 'http://small', assets: Array.from({ length: 20 }, (_, i) => asset(`s${i}`)) },
    ])
    const batch = await selector.batch()
    expect(batch.filter((c) => c.account.url === 'http://big')).toHaveLength(25)
    // 20 distinct assets × (20/80 share relative to the biggest) = 5, as TakeProportional does.
    expect(batch.filter((c) => c.account.url === 'http://small')).toHaveLength(5)
    expect(new Set(batch.map((c) => c.asset.id)).size).toBe(batch.length)
  })
})

describe('filters apply to selection', () => {
  test('screenshots are skipped, favorites bypass, manual allow bypasses', async () => {
    const shot = { exifInfo: {}, originalFileName: 'Screenshot_2024.png' }
    const { selector, db } = world([
      { url: 'http://one', assets: [asset('shot', shot), asset('fav-shot', { ...shot, isFavorite: true }), asset('allowed-shot', shot)] },
    ])
    db.insert(schema.photos).values({ assetId: 'allowed-shot', accountUrl: 'http://one', checksum: 'x', manual: 'allow' }).run()
    const ids = new Set<string>()
    for (let i = 0; i < 60; i++) ids.add((await selector.pickNext(`d${i}`))!.asset.id)
    expect(ids).toEqual(new Set(['fav-shot', 'allowed-shot']))
  })

  test('turning a filter off lets those photos back in without re-analysis', async () => {
    const { selector, filters } = world([{ url: 'http://one', assets: [asset('shot', { exifInfo: {}, originalFileName: 'Screenshot.png' } as Partial<Asset>)] }])
    expect(await selector.pickNext('d')).toBeNull()
    filters.Screenshots = false
    expect((await selector.pickNext('d'))?.asset.id).toBe('shot')
  })
})

describe('query building mirrors ImmichFrame SearchFilters', () => {
  test('shared filters and OR branches', () => {
    const a = AccountSettings.parse({ ShowFavorites: true, Albums: ['11111111-1111-4111-8111-111111111111'], ImagesFromDays: 7, Rating: 3, ShowVideos: true })
    const today = new Date(2026, 11, 21, 15)
    const base = baseQuery(a, today)
    expect(base).toMatchObject({ withArchived: false, includeVideos: true, rating: 3 })
    expect(base.takenAfter!.getTime()).toBe(new Date(2026, 11, 14).getTime())
    const branches = searchBranches(a, [], today)
    expect(branches.map((b) => [b.isFavorite, b.albumIds])).toEqual([[true, undefined], [undefined, ['11111111-1111-4111-8111-111111111111']]])
    expect(searchBranches(AccountSettings.parse({ Tags: ['missing'] }), [], today)).toEqual([])
    expect(searchBranches(AccountSettings.parse({}), [], today)).toHaveLength(1)
  })
})

describe('ExcludedAlbums', () => {
  test('assets in an excluded album are never picked, and the set is cached', async () => {
    albumCalls.length = 0
    excludedByAlbum = { [AL1]: ['a0', 'a1', 'a2'], [AL2]: ['a3'] }
    const assets = Array.from({ length: 12 }, (_, i) => asset(`a${i}`))
    const { selector } = world([{ url: 'http://excl', assets, settings: { ExcludedAlbums: [AL1, AL2] } }])
    const seen = new Set<string>()
    for (let i = 0; i < 30; i++) seen.add((await selector.pickNext('dev', { maxDraws: 100 }))!.asset.id)
    for (const id of ['a0', 'a1', 'a2', 'a3']) expect(seen.has(id)).toBe(false)
    expect(seen.size).toBeGreaterThan(0)
    expect(albumCalls.sort()).toEqual([AL1, AL2])
    const legacy = await selector.batch()
    expect(legacy.every((c) => !['a0', 'a1', 'a2', 'a3'].includes(c.asset.id))).toBe(true)
    expect(albumCalls).toHaveLength(2)
    excludedByAlbum = {}
  })

  test('reset (settings change) refetches the excluded set', async () => {
    albumCalls.length = 0
    excludedByAlbum = { [AL1]: ['a0'] }
    const assets = [asset('a0'), asset('a1')]
    const { selector } = world([{ url: 'http://excl2', assets, settings: { ExcludedAlbums: [AL1] } }])
    for (let i = 0; i < 10; i++) expect((await selector.pickNext('dev'))?.asset.id).not.toBe('a0')
    selector.reset()
    await selector.pickNext('dev')
    expect(albumCalls).toEqual([AL1, AL1])
    excludedByAlbum = {}
  })
})

describe('exifToMeta', () => {
  test('maps Immich exifInfo, dropping a repeated make from the model', async () => {
    const { exifToMeta } = await import('../src/photos/pipeline')
    const a = asset('x', { exifInfo: { make: 'FUJIFILM', model: 'FUJIFILM X-T5', lensModel: 'XF23', fNumber: 1.4, exposureTime: '1/250', iso: 160, focalLength: 23 } } as never)
    expect(exifToMeta(a)).toEqual({ camera: 'FUJIFILM X-T5', lens: 'XF23', fNumber: 1.4, exposureTime: '1/250', iso: 160, focalLength: 23 })
    expect(exifToMeta(asset('y', { exifInfo: undefined } as never))).toEqual({ camera: '', lens: '', fNumber: null, exposureTime: '', iso: null, focalLength: null })
  })
})
