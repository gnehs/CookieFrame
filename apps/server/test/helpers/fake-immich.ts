import sharp from 'sharp'

/**
 * A tiny Immich v4 stand-in serving the endpoints the @cookieframe/immich adapter calls, with
 * generated fixture assets. Used by the HTTP tests and by `bun test/helpers/fake-immich.ts` for
 * end-to-end runs.
 */

export interface FakeAsset {
  id: string
  name: string
  width: number
  height: number
  color: { r: number; g: number; b: number }
  isFavorite?: boolean
  takenAt?: string
  type?: 'IMAGE' | 'VIDEO'
  make?: string | null
  city?: string | null
  mime?: string
  /** Pre-encoded image bytes instead of a generated one. */
  bytes?: Uint8Array
}

export const uuid = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
export const OWNER = 'bbbbbbbb-0000-4000-8000-000000000001'
export const PERSON = 'cccccccc-0000-4000-8000-000000000001'
export const ALBUM = 'dddddddd-0000-4000-8000-000000000001'

export function defaultAssets(n = 12): FakeAsset[] {
  return Array.from({ length: n }, (_, i) => ({
    id: uuid(i + 1),
    name: `IMG_${1000 + i}.jpg`,
    width: i % 3 === 0 ? 900 : 1600,
    height: i % 3 === 0 ? 1600 : 900,
    color: { r: (i * 53) % 255, g: (i * 97) % 255, b: (i * 31) % 255 },
    isFavorite: i === 0,
    takenAt: new Date(Date.UTC(2020 + (i % 5), i % 12, 1 + i, 10, 0, 0)).toISOString(),
    make: 'FakeCam',
    city: i % 2 ? 'Taipei' : null,
  }))
}

async function render(a: FakeAsset, longEdge: number): Promise<Uint8Array<ArrayBuffer>> {
  if (a.bytes) return new Uint8Array(await sharp(a.bytes).resize(longEdge, longEdge, { fit: 'inside' }).jpeg().toBuffer())
  const scale = longEdge / Math.max(a.width, a.height)
  const w = Math.max(1, Math.round(a.width * scale))
  const h = Math.max(1, Math.round(a.height * scale))
  const stripes = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="rgb(${a.color.r},${a.color.g},${a.color.b})"/>` +
      Array.from({ length: 12 }, (_, k) => `<rect x="${(k * w) / 12}" y="0" width="${w / 48}" height="${h}" fill="#fff"/>`).join('') +
      `</svg>`,
  )
  return new Uint8Array(await sharp(stripes).jpeg({ quality: 90 }).toBuffer())
}

export function albumJson(assetCount: number) {
  return {
    id: ALBUM,
    albumName: 'Cookie',
    albumThumbnailAssetId: null,
    albumUsers: [{ role: 'editor', user: { id: OWNER, email: 'owner@example.com', name: 'Owner', profileImagePath: '', avatarColor: 'blue', profileChangedAt: '2024-01-01T00:00:00.000Z' } }],
    assetCount,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    description: '',
    hasSharedLink: false,
    isActivityEnabled: true,
    shared: false,
  }
}

function person() {
  return { id: PERSON, name: 'Cookie', birthDate: null, thumbnailPath: '/t.jpg', isHidden: false, otherPeople: [], sharedBy: [], sharedWith: [], updatedAt: '2024-01-01T00:00:00.000Z' }
}

export function assetJson(a: FakeAsset) {
  return {
    id: a.id,
    checksum: Buffer.from(a.id).toString('base64'),
    createdAt: '2024-01-01T00:00:00.000Z',
    duration: a.type === 'VIDEO' ? 3000 : null,
    exifInfo: {
      make: a.make ?? null,
      model: a.make ? 'X1' : null,
      exifImageWidth: a.width,
      exifImageHeight: a.height,
      dateTimeOriginal: a.takenAt ?? '2024-01-01T00:00:00.000Z',
      city: a.city ?? null,
      state: null,
      country: a.city ? 'Taiwan' : null,
      description: '',
      fNumber: 1.8,
      lensModel: null,
      rating: null,
      timeZone: 'Asia/Taipei',
      orientation: null,
      projectionType: null,
      latitude: null,
      longitude: null,
      modifyDate: null,
      exposureTime: null,
      fileSizeInByte: 12345,
      focalLength: 4.2,
      iso: 100,
      extraV4Field: 'must not leak',
    },
    fileCreatedAt: a.takenAt ?? '2024-01-01T00:00:00.000Z',
    fileModifiedAt: a.takenAt ?? '2024-01-01T00:00:00.000Z',
    hasMetadata: true,
    height: a.height,
    width: a.width,
    isArchived: false,
    isEdited: false,
    isFavorite: !!a.isFavorite,
    isOffline: false,
    isTrashed: false,
    libraryId: null,
    livePhotoVideoId: null,
    localDateTime: a.takenAt ?? '2024-01-01T00:00:00.000Z',
    originalFileName: a.name,
    originalMimeType: a.mime ?? 'image/jpeg',
    originalPath: `/upload/${a.name}`,
    owner: { id: OWNER, email: 'owner@example.com', name: 'Owner', profileImagePath: '', avatarColor: 'blue', profileChangedAt: '2024-01-01T00:00:00.000Z' },
    ownerId: OWNER,
    people: [person()],
    stack: null,
    tags: [],
    thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
    type: a.type ?? 'IMAGE',
    updatedAt: '2024-01-01T00:00:00.000Z',
    visibility: 'timeline',
    isPinnedV4Only: true,
  }
}

export interface FakeImmich {
  url: string
  assets: FakeAsset[]
  requests: string[]
  setVersion(v: { major: number; minor: number; patch: number }): void
  stop(): void
}

export function startFakeImmich(opts: { assets?: FakeAsset[]; apiKey?: string; port?: number; calendar?: string } = {}): FakeImmich {
  const assets = opts.assets ?? defaultAssets()
  const apiKey = opts.apiKey ?? 'test-key'
  const requests: string[] = []
  let version = { major: 4, minor: 0, patch: 0 }
  const byId = new Map(assets.map((a) => [a.id, a]))
  const imageCache = new Map<string, Uint8Array<ArrayBuffer>>()
  const image = async (a: FakeAsset, size: string) => {
    const key = `${a.id}:${size}`
    let b = imageCache.get(key)
    if (!b) {
      b = await render(a, size === 'thumbnail' ? 250 : size === 'fullsize' ? Math.max(a.width, a.height) : 1440)
      imageCache.set(key, b)
    }
    return b
  }

  const matches = (a: FakeAsset, body: Record<string, unknown>) =>
    (body.isFavorite === undefined || !!a.isFavorite === body.isFavorite) &&
    (body.type !== 'IMAGE' || (a.type ?? 'IMAGE') === 'IMAGE') &&
    (!body.albumIds || (body.albumIds as string[]).includes(ALBUM))

  const server = Bun.serve({
    port: opts.port ?? 0,
    async fetch(req) {
      const url = new URL(req.url)
      const p = url.pathname
      requests.push(`${req.method} ${p}${url.search}`)
      if (p === '/calendar.ics') return new Response(opts.calendar ?? '', { headers: { 'content-type': 'text/calendar' } })
      if (p === '/api/server/version') return Response.json(version)
      if (req.headers.get('x-api-key') !== apiKey) return Response.json({ message: 'Invalid API key' }, { status: 401 })
      const body = req.method === 'POST' ? ((await req.json()) as Record<string, unknown>) : {}
      if (p === '/api/search/random') {
        const pool = assets.filter((a) => matches(a, body))
        const shuffled = [...pool].sort(() => Math.random() - 0.5)
        return Response.json(shuffled.slice(0, Number(body.size ?? 25)).map((a) => assetJson(a)))
      }
      if (p === '/api/search/statistics') return Response.json({ total: assets.filter((a) => matches(a, body)).length })
      if (p === '/api/memories') return Response.json([])
      if (p === '/api/albums') {
        const inAlbum = !url.searchParams.has('assetId') || byId.has(url.searchParams.get('assetId')!)
        return Response.json(inAlbum ? [albumJson(assets.length)] : [])
      }
      if (p === '/api/search/metadata') {
        const inAlbum = (body.albumIds as string[] | undefined)?.includes(ALBUM) ?? true
        const items = inAlbum && body.visibility !== 'archive' ? assets.map((a) => assetJson(a)) : []
        return Response.json({ assets: { items, nextCursor: null, count: items.length, total: items.length } })
      }
      if (p === '/api/tags') return Response.json([])
      if (p === '/api/people') return Response.json({ people: [person()], hasNextPage: false })
      if (p === '/api/faces') {
        const a = byId.get(url.searchParams.get('id') ?? '')
        if (!a) return Response.json([])
        return Response.json([{ id: 'eeeeeeee-0000-4000-8000-000000000001', boundingBoxX1: 100, boundingBoxY1: 100, boundingBoxX2: 300, boundingBoxY2: 350, imageWidth: a.width, imageHeight: a.height, sourceType: 'machine-learning', person: person() }])
      }
      const m = /^\/api\/assets\/([^/]+)(?:\/(thumbnail|ocr|original|video\/playback))?$/.exec(p)
      const a = m ? byId.get(m[1]!) : undefined
      if (m && !a) return Response.json({ message: 'Not found' }, { status: 404 })
      if (m && a) {
        if (!m[2]) return Response.json(assetJson(a))
        if (m[2] === 'ocr') return Response.json([])
        if (m[2] === 'thumbnail') return new Response(await image(a, url.searchParams.get('size') ?? 'thumbnail'), { headers: { 'content-type': 'image/jpeg' } })
        if (m[2] === 'original') return new Response(await image(a, 'fullsize'), { headers: { 'content-type': 'image/jpeg' } })
        if (m[2] === 'video/playback') {
          const bytes = new TextEncoder().encode('0123456789abcdefghij')
          const range = req.headers.get('range')
          const r = range && /bytes=(\d+)-(\d*)/.exec(range)
          if (r) {
            const start = Number(r[1])
            const end = r[2] ? Number(r[2]) : bytes.length - 1
            if (start >= bytes.length) return new Response(null, { status: 416 })
            return new Response(bytes.slice(start, end + 1), { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${start}-${end}/${bytes.length}` } })
          }
          return new Response(bytes, { headers: { 'content-type': 'video/mp4' } })
        }
      }
      return Response.json({ message: `fake immich: no route ${p}` }, { status: 404 })
    },
  })
  return {
    url: `http://localhost:${server.port}`,
    assets,
    requests,
    setVersion: (v) => (version = v),
    stop: () => void server.stop(true),
  }
}

if (import.meta.main) {
  const dir = process.argv[2]
  const files = dir ? [...new Bun.Glob('*.jpg').scanSync(dir)] : []
  const assets = files.length
    ? await Promise.all(
        files.map(async (f, i) => {
          const bytes = new Uint8Array(await Bun.file(`${dir}/${f}`).arrayBuffer())
          const meta = await sharp(bytes).metadata()
          return { id: uuid(i + 1), name: f, width: meta.width!, height: meta.height!, color: { r: 0, g: 0, b: 0 }, make: 'FakeCam', city: 'Taipei', bytes } satisfies FakeAsset
        }),
      )
    : defaultAssets()
  const port = Number(process.env.FAKE_IMMICH_PORT ?? 2283)
  const fake = startFakeImmich({ assets, port, calendar: process.env.FAKE_ICS })
  console.log(`fake immich on ${fake.url} with ${assets.length} assets (api key: test-key)`)
}
