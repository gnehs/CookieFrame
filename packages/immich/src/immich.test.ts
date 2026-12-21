import { describe, expect, test } from 'bun:test'
import { classifyVersion, createImmichClient, ImmichHttpError } from './index'
import type { AssetResponseDto } from '@immich/sdk'

type Call = { url: URL; method: string; headers: Headers; body: any }
type Handler = (c: Call) => Response | Promise<Response>

function fake(handler: Handler) {
  const calls: Call[] = []
  const f = (async (input: any, init: any = {}) => {
    const call: Call = {
      url: new URL(String(input)),
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: init.body ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    return handler(call)
  }) as unknown as typeof fetch
  return { f, calls }
}
const json = (v: unknown, status = 200) => Response.json(v, { status })
const acct = { url: 'http://immich.local:2283', apiKey: 'KEY' }
const asset = (o: Partial<AssetResponseDto> = {}) => ({ id: 'a1', isEdited: false, ...o }) as AssetResponseDto
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])

describe('classifyVersion', () => {
  test('table', () => {
    expect(classifyVersion({ major: 4, minor: 0, patch: 0 })).toEqual({ kind: 'supported', generation: 'v4' })
    expect(classifyVersion({ major: 3, minor: 3, patch: 0 })).toEqual({ kind: 'supported', generation: 'v3' })
    expect(classifyVersion({ major: 3, minor: 4, patch: 3 })).toEqual({ kind: 'supported', generation: 'v3' })
    expect(classifyVersion({ major: 3, minor: 2, patch: 9 }).kind).toBe('rejected')
    expect(classifyVersion({ major: 2, minor: 9, patch: 0 }).kind).toBe('rejected')
    expect(classifyVersion({ major: 5, minor: 0, patch: 0 })).toEqual({ kind: 'unverified', generation: 'v4' })
  })
})

describe('requests', () => {
  test('headers: api key, json content type, no Origin', async () => {
    const { f, calls } = fake(() => json([]))
    await createImmichClient(acct, { fetch: f }).searchRandom({}, 5)
    const c = calls[0]!
    expect(c.url.pathname).toBe('/api/search/random')
    expect(c.headers.get('x-api-key')).toBe('KEY')
    expect(c.headers.get('content-type')).toBe('application/json')
    expect(c.headers.has('origin')).toBe(false)
    expect(c.body.size).toBe(5)
  })

  test('countAssets uses /search/statistics total', async () => {
    const { f, calls } = fake(() => json({ total: 42 }))
    expect(await createImmichClient(acct, { fetch: f }).countAssets({ albumIds: ['x'] })).toBe(42)
    expect(calls[0]!.url.pathname).toBe('/api/search/statistics')
    expect(calls[0]!.body.albumIds).toEqual(['x'])
  })
})

describe('albums', () => {
  test('albumsForAsset sends assetId to GET /albums', async () => {
    const { f, calls } = fake(() => json([{ id: 'al1', albumName: 'Trip' }]))
    const r = await createImmichClient(acct, { fetch: f }).albumsForAsset('a1')
    expect(r[0]!.id).toBe('al1')
    expect(calls[0]!.method).toBe('GET')
    expect(calls[0]!.url.pathname).toBe('/api/albums')
    expect(calls[0]!.url.searchParams.get('assetId')).toBe('a1')
  })

  test('albumAssetIds pages /search/metadata by cursor for timeline and archive, keeping only ids', async () => {
    const pages: Record<string, { ids: string[]; next: string | null }> = {
      'timeline:': { ids: ['a', 'b'], next: 'c1' },
      'timeline:c1': { ids: ['c'], next: null },
      'archive:': { ids: ['d'], next: null },
    }
    const { f, calls } = fake((c) => {
      const p = pages[`${c.body.visibility}:${c.body.cursor ?? ''}`]!
      return json({ assets: { items: p.ids.map((id) => ({ id })), nextCursor: p.next } })
    })
    const ids = await createImmichClient(acct, { fetch: f }).albumAssetIds('al1')
    expect([...ids].sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(calls).toHaveLength(3)
    expect(calls.every((c) => c.url.pathname === '/api/search/metadata' && c.body.albumIds[0] === 'al1' && !('page' in c.body))).toBe(true)
  })
})

describe('null normalisation', () => {
  test('people names and thumbnails become empty strings', async () => {
    const { f } = fake((c) =>
      c.url.pathname.endsWith('/people')
        ? json({ people: [{ id: 'p', name: null, thumbnailPath: null }], hasNextPage: false })
        : json([asset({ people: [{ id: 'p', name: null, thumbnailPath: null }] as any })]),
    )
    const cl = createImmichClient(acct, { fetch: f })
    const people = await cl.listPeople()
    expect(people[0]!.name).toBe('')
    expect(people[0]!.thumbnailPath).toBe('')
    const [a] = await cl.searchRandom({}, 1)
    expect(a!.people![0]!.name).toBe('')
  })
})

describe('fetchSource', () => {
  const img = () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })

  test('preview sends edited=true', async () => {
    const { f, calls } = fake(img)
    const r = await createImmichClient(acct, { fetch: f }).fetchSource(asset(), 'preview')
    expect(calls[0]!.url.searchParams.get('size')).toBe('preview')
    expect(calls[0]!.url.searchParams.get('edited')).toBe('true')
    expect(r.contentType).toBe('image/jpeg')
  })

  test('fullsize of edited asset sends edited=true', async () => {
    const { f, calls } = fake(img)
    await createImmichClient(acct, { fetch: f }).fetchSource(asset({ isEdited: true }), 'fullsize')
    expect(calls[0]!.url.searchParams.get('size')).toBe('fullsize')
    expect(calls[0]!.url.searchParams.get('edited')).toBe('true')
  })

  test('fullsize of unedited asset omits edited', async () => {
    const { f, calls } = fake(img)
    await createImmichClient(acct, { fetch: f }).fetchSource(asset(), 'fullsize')
    expect(calls[0]!.url.searchParams.has('edited')).toBe(false)
  })

  test('fullsize failure falls back to preview, then throws', async () => {
    const { f, calls } = fake((c) => (c.url.searchParams.get('size') === 'fullsize' ? new Response('no', { status: 403 }) : img()))
    const r = await createImmichClient(acct, { fetch: f }).fetchSource(asset(), 'fullsize')
    expect(r.bytes.length).toBe(4)
    expect(calls.map((c) => c.url.searchParams.get('size'))).toEqual(['fullsize', 'preview'])
    const { f: f2 } = fake(() => new Response('no', { status: 500 }))
    await expect(createImmichClient(acct, { fetch: f2 }).fetchSource(asset(), 'fullsize')).rejects.toBeInstanceOf(ImmichHttpError)
  })

  test('follows same-host redirect, keeps api key', async () => {
    const { f, calls } = fake((c) =>
      c.url.pathname.endsWith('/thumbnail')
        ? new Response(null, { status: 302, headers: { location: '/api/assets/a1/original' } })
        : new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }),
    )
    await createImmichClient(acct, { fetch: f }).fetchSource(asset(), 'fullsize')
    expect(calls[1]!.url.pathname).toBe('/api/assets/a1/original')
    expect(calls[1]!.headers.get('x-api-key')).toBe('KEY')
  })

  test('cross-host redirect is refused and never contacted', async () => {
    const { f, calls } = fake(() => new Response(null, { status: 302, headers: { location: 'http://evil.example/steal' } }))
    await expect(createImmichClient(acct, { fetch: f }).fetchSource(asset(), 'preview')).rejects.toThrow(/跨主機/)
    expect(calls.every((c) => c.url.host === 'immich.local:2283')).toBe(true)
  })

  test('content type sniffed when header is generic', async () => {
    const { f } = fake(() => new Response(JPEG, { headers: { 'content-type': 'application/octet-stream' } }))
    expect((await createImmichClient(acct, { fetch: f }).fetchSource(asset(), 'preview')).contentType).toBe('image/jpeg')
  })
})

describe('searchSmart pagination', () => {
  const page = (items: string[], next: { nextCursor?: string | null; nextPage?: string | null }) =>
    json({ assets: { items: items.map((id) => asset({ id })), count: items.length, nextCursor: null, nextPage: null, ...next } })

  test('v4 pages with cursor', async () => {
    const { f, calls } = fake((c) => {
      if (c.url.pathname.endsWith('/server/version')) return json({ major: 4, minor: 0, patch: 0 })
      return c.body.cursor ? page(['c'], {}) : page(['a', 'b'], { nextCursor: 'CUR' })
    })
    const r = await createImmichClient(acct, { fetch: f }).searchSmart('receipt', 10)
    expect(r.map((x) => x.id)).toEqual(['a', 'b', 'c'])
    const smart = calls.filter((c) => c.url.pathname.endsWith('/search/smart'))
    expect(smart[1]!.body.cursor).toBe('CUR')
    expect(smart[0]!.body.page).toBeUndefined()
  })

  test('v3 pages with page number', async () => {
    const { f, calls } = fake((c) => {
      if (c.url.pathname.endsWith('/server/version')) return json({ major: 3, minor: 4, patch: 3 })
      return c.body.page === 2 ? page(['c'], {}) : page(['a', 'b'], { nextPage: '2' })
    })
    const r = await createImmichClient(acct, { fetch: f }).searchSmart('receipt', 2)
    expect(r.map((x) => x.id)).toEqual(['a', 'b'])
    const r2 = await createImmichClient(acct, { fetch: f }).searchSmart('receipt', 10)
    expect(r2.map((x) => x.id)).toEqual(['a', 'b', 'c'])
    const smart = calls.filter((c) => c.url.pathname.endsWith('/search/smart'))
    expect(smart[0]!.body.cursor).toBeUndefined()
    expect(smart[0]!.body.page).toBe(1)
  })

  test('generation is cached after first detection', async () => {
    const { f, calls } = fake((c) => (c.url.pathname.endsWith('/server/version') ? json({ major: 4, minor: 0, patch: 0 }) : page(['a'], {})))
    const cl = createImmichClient(acct, { fetch: f })
    await cl.searchSmart('x', 1)
    await cl.searchSmart('x', 1)
    expect(calls.filter((c) => c.url.pathname.endsWith('/server/version')).length).toBe(1)
  })
})

describe('checkPermissions', () => {
  test('401/403 reported as missing', async () => {
    const denied = ['/search/statistics', '/original', '/memories']
    const { f } = fake((c) => {
      if (c.url.pathname.endsWith('/server/version')) return json({ major: 4, minor: 0, patch: 1 })
      if (denied.some((d) => c.url.pathname.endsWith(d))) return json({ message: 'x' }, 403)
      if (c.url.pathname.endsWith('/thumbnail')) return json({ message: 'not found' }, 400)
      return json([])
    })
    const r = await createImmichClient(acct, { fetch: f }).checkPermissions()
    expect(r.missing.sort()).toEqual(['asset.download', 'asset.statistics', 'memory.read'])
    expect(r.support).toEqual({ kind: 'supported', generation: 'v4' })
    expect(r.version.major).toBe(4)
  })

  test('all granted', async () => {
    const { f } = fake((c) => (c.url.pathname.endsWith('/server/version') ? json({ major: 3, minor: 4, patch: 3 }) : json([])))
    expect((await createImmichClient(acct, { fetch: f }).checkPermissions()).missing).toEqual([])
  })
})
