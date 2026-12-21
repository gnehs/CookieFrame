import type { AssetFaceResponseDto, AssetOcrResponseDto, AssetResponseDto, PersonResponseDto } from '@immich/sdk'
import type {
  AssetQuery,
  Fetched,
  ImmichAccount,
  ImmichClient,
  Permission,
  PermissionReport,
  ServerVersion,
  SourceSize,
  VersionSupport,
} from './types'
import { createHttp, ImmichHttpError } from './http'
import { classifyVersion, generationOf } from './version'

const PROBE_ID = '00000000-0000-4000-8000-000000000000'
const SMART_PAGE_LIMIT = 100
const SMART_MAX_PAGES = 20
const PEOPLE_PAGE_SIZE = 500
const ALBUM_PAGE_SIZE = 1000
const ALBUM_MAX_PAGES = 1000

export function normalizeApiBase(url: string): string {
  const u = url.trim().replace(/\/+$/, '')
  return /\/api$/.test(u) ? u : `${u}/api`
}

function normalizePerson<T extends { name?: string | null; thumbnailPath?: string | null }>(p: T): T & { name: string; thumbnailPath: string } {
  return { ...p, name: p.name ?? '', thumbnailPath: p.thumbnailPath ?? '' }
}

function normalizeAsset(a: AssetResponseDto): AssetResponseDto {
  return a.people ? { ...a, people: a.people.map(normalizePerson) as PersonResponseDto[] } : a
}

function searchFilter(q: AssetQuery): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  if (q.albumIds?.length) body.albumIds = q.albumIds
  if (q.personIds?.length) body.personIds = q.personIds
  if (q.tagIds?.length) body.tagIds = q.tagIds
  if (q.isFavorite !== undefined) body.isFavorite = q.isFavorite
  if (!q.withArchived) body.visibility = 'timeline'
  if (!q.includeVideos) body.type = 'IMAGE'
  if (q.takenAfter) body.takenAfter = q.takenAfter.toISOString()
  if (q.takenBefore) body.takenBefore = q.takenBefore.toISOString()
  if (q.rating !== undefined) body.rating = q.rating
  return body
}

function sniffType(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0xff && b[1] === 0x0a) return 'image/jxl'
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!)
    return /^(heic|heix|mif1|msf1)/.test(brand) ? 'image/heic' : brand.startsWith('avif') ? 'image/avif' : null
  }
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp'
  return null
}

export function createImmichClient(account: ImmichAccount, opts: { fetch?: typeof fetch } = {}): ImmichClient {
  const http = createHttp(normalizeApiBase(account.url), account.apiKey, opts.fetch ?? globalThis.fetch.bind(globalThis))
  let cachedSupport: VersionSupport | null = null

  async function fetchVersion(): Promise<ServerVersion> {
    const v = await http.json<ServerVersion>('GET', '/server/version')
    const version = { major: v.major, minor: v.minor, patch: v.patch }
    cachedSupport = classifyVersion(version)
    return version
  }

  async function generation(): Promise<'v3' | 'v4'> {
    if (!cachedSupport) await fetchVersion()
    return generationOf(cachedSupport!)
  }

  async function fetchBinary(path: string, query?: Record<string, string | undefined>): Promise<Fetched> {
    const res = await http.raw('GET', path, { query })
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      throw new ImmichHttpError(res.status, 'GET', path)
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    const header = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    const contentType = header && header !== 'application/octet-stream' ? header : (sniffType(bytes) ?? (header || 'application/octet-stream'))
    return { bytes, contentType }
  }

  async function probe(method: string, path: string, query?: Record<string, string | undefined>, body?: unknown, headers?: Record<string, string>): Promise<boolean> {
    try {
      const res = await http.raw(method, path, { query, body, headers })
      await res.body?.cancel().catch(() => {})
      return res.status !== 401 && res.status !== 403
    } catch (e) {
      if (e instanceof ImmichHttpError) return e.status !== 401 && e.status !== 403
      throw e
    }
  }

  const client: ImmichClient = {
    account,

    version: fetchVersion,

    async checkPermissions(): Promise<PermissionReport> {
      const version = await fetchVersion()
      const support = cachedSupport!
      const checks: [Permission, () => Promise<boolean>][] = [
        ['asset.read', () => probe('POST', '/search/random', undefined, { size: 1 })],
        ['asset.statistics', () => probe('POST', '/search/statistics', undefined, {})],
        ['asset.view', () => probe('GET', `/assets/${PROBE_ID}/thumbnail`, { size: 'thumbnail' })],
        ['asset.download', () => probe('GET', `/assets/${PROBE_ID}/original`, undefined, undefined, { range: 'bytes=0-0' })],
        ['memory.read', () => probe('GET', '/memories', { for: new Date().toISOString() })],
        ['face.read', () => probe('GET', '/faces', { id: PROBE_ID })],
        ['album.read', () => probe('GET', '/albums')],
        ['person.read', () => probe('GET', '/people', { size: '1' })],
        ['tag.read', () => probe('GET', '/tags')],
      ]
      const results = await Promise.all(checks.map(async ([perm, run]) => ((await run()) ? null : perm)))
      return { version, support, missing: results.filter((p): p is Permission => p !== null) }
    },

    async searchRandom(query, size) {
      const items = await http.json<AssetResponseDto[]>('POST', '/search/random', {
        body: { ...searchFilter(query), size, withExif: true, withPeople: true },
      })
      return items.map(normalizeAsset)
    },

    async countAssets(query) {
      const r = await http.json<{ total: number }>('POST', '/search/statistics', { body: searchFilter(query) })
      return r.total
    },

    async searchSmart(text, limit) {
      const gen = await generation()
      const out: AssetResponseDto[] = []
      let cursor: string | undefined
      let page = 1
      for (let i = 0; i < SMART_MAX_PAGES && out.length < limit; i++) {
        const body: Record<string, unknown> = {
          query: text,
          size: Math.min(limit, SMART_PAGE_LIMIT),
          type: 'IMAGE',
          withExif: true,
        }
        if (gen === 'v4') {
          if (cursor) body.cursor = cursor
        } else {
          body.page = page
        }
        const r = await http.json<{ assets: { items: AssetResponseDto[]; nextCursor?: string | null; nextPage?: string | null } }>('POST', '/search/smart', { body })
        out.push(...r.assets.items.map(normalizeAsset))
        if (gen === 'v4') {
          if (!r.assets.nextCursor) break
          cursor = r.assets.nextCursor
        } else {
          if (!r.assets.nextPage) break
          page = Number(r.assets.nextPage) || page + 1
        }
        if (r.assets.items.length === 0) break
      }
      return out.slice(0, limit)
    },

    async getAsset(id) {
      return normalizeAsset(await http.json<AssetResponseDto>('GET', `/assets/${id}`))
    },

    async getAssetOcr(id) {
      const rows = await http.json<AssetOcrResponseDto[]>('GET', `/assets/${id}/ocr`)
      return rows.map((r) => {
        const xs = [r.x1, r.x2, r.x3, r.x4]
        const ys = [r.y1, r.y2, r.y3, r.y4]
        return { text: r.text, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number] }
      })
    },

    async getFaces(assetId) {
      const faces = await http.json<AssetFaceResponseDto[]>('GET', '/faces', { query: { id: assetId } })
      return faces.map((f) => (f.person ? { ...f, person: normalizePerson(f.person) as PersonResponseDto } : f))
    },

    async getMemories(forDate) {
      const memories = await http.json<Awaited<ReturnType<ImmichClient['getMemories']>>>('GET', '/memories', { query: { for: forDate.toISOString() } })
      return memories.map((m) => ({ ...m, assets: m.assets.map(normalizeAsset) }))
    },

    listAlbums: () => http.json('GET', '/albums'),
    albumsForAsset: (assetId) => http.json('GET', '/albums', { query: { assetId } }),

    async albumAssetIds(albumId) {
      const ids = new Set<string>()
      for (const visibility of ['timeline', 'archive']) {
        let cursor: string | undefined
        for (let i = 0; i < ALBUM_MAX_PAGES; i++) {
          const body: Record<string, unknown> = { albumIds: [albumId], size: ALBUM_PAGE_SIZE, visibility }
          if (cursor) body.cursor = cursor
          const r = await http.json<{ assets: { items: { id: string }[]; nextCursor?: string | null } }>('POST', '/search/metadata', { body })
          for (const a of r.assets.items) ids.add(a.id)
          if (!r.assets.nextCursor || r.assets.items.length === 0) break
          cursor = r.assets.nextCursor
        }
      }
      return ids
    },

    listTags: () => http.json('GET', '/tags'),

    async listPeople() {
      const out: PersonResponseDto[] = []
      for (let page = 1; page <= 100; page++) {
        const r = await http.json<{ people: PersonResponseDto[]; hasNextPage?: boolean }>('GET', '/people', {
          query: { page: String(page), size: String(PEOPLE_PAGE_SIZE), withHidden: 'false' },
        })
        out.push(...r.people.map(normalizePerson))
        if (!r.hasNextPage) break
      }
      return out
    },

    personThumbnail: (id) => fetchBinary(`/people/${id}/thumbnail`),

    async fetchSource(asset, size: SourceSize) {
      const path = `/assets/${asset.id}/thumbnail`
      const preview = () => fetchBinary(path, { size: 'preview', edited: 'true' })
      if (size === 'preview') return preview()
      try {
        return await fetchBinary(path, asset.isEdited ? { size: 'fullsize', edited: 'true' } : { size: 'fullsize' })
      } catch {
        return preview()
      }
    },

    thumbnail: (id, size) => fetchBinary(`/assets/${id}/thumbnail`, { size, edited: 'true' }),

    videoPlayback(id, range) {
      return http.raw('GET', `/assets/${id}/video/playback`, { headers: range ? { range } : {} })
    },
  }
  return client
}
