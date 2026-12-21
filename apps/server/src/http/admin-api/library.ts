import { Hono } from 'hono'
import { z } from 'zod'
import type { Account } from '../../library/accounts'
import type { Services } from '../../services'
import { imageResponse, zv } from './validate'

export const CountQuery = z.object({
  account: z.number().int().min(0),
  albumIds: z.array(z.string()).optional(),
  personIds: z.array(z.string()).optional(),
  tagIds: z.array(z.string()).optional(),
  isFavorite: z.boolean().optional(),
})

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** §5.4 /api/Admin/Library: pickers for the 照片來源 page. Account is the index into Accounts. */
export function libraryRoutes(s: Services) {
  const account = (raw: string | undefined): Account | null => s.accounts.all[Number(raw)] ?? null
  const settled = async <T>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> => {
    try {
      return { ok: true, value: await p }
    } catch (e) {
      return { ok: false, error: errorMessage(e) }
    }
  }

  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', async (c) => {
      const accounts = await Promise.all(
        s.accounts.all.map(async (a, index) => {
          const [albums, people, tags] = await Promise.all([settled(a.client.listAlbums()), settled(a.client.listPeople()), settled(a.client.listTags())])
          return {
            index,
            url: a.url,
            albums: albums.ok
              ? albums.value.map((x) => ({ id: x.id, name: x.albumName, assetCount: x.assetCount, thumbnailAssetId: x.albumThumbnailAssetId ?? null, shared: !!x.shared }))
              : [],
            people: people.ok ? people.value.filter((x) => !x.isHidden).map((x) => ({ id: x.id, name: x.name, hasThumbnail: !!x.thumbnailPath })) : [],
            tags: tags.ok ? tags.value.map((x) => ({ id: x.id, name: x.name, value: x.value })) : [],
            errors: [albums, people, tags].flatMap((r) => (r.ok ? [] : [r.error])),
          }
        }),
      )
      return c.json({ accounts })
    })
    .get('/Matching', async (c) => {
      const total = await s.selector.libraryCount().catch(() => null)
      return c.json({ total })
    })
    .post('/Count', zv('json', CountQuery), async (c) => {
      const { account: index, ...query } = c.req.valid('json')
      const a = s.accounts.all[index]
      if (!a) return c.json({ error: 'Unknown account' }, 404)
      try {
        return c.json({ count: await a.client.countAssets(query) }, 200)
      } catch (e) {
        return c.json({ error: errorMessage(e) }, 502)
      }
    })
    .get('/:account/People/:id/Thumbnail', async (c) => {
      const a = account(c.req.param('account'))
      if (!a) return c.json({ error: 'Unknown account' }, 404)
      try {
        const f = await a.client.personThumbnail(c.req.param('id'))
        return imageResponse(f.bytes, f.contentType, 'private, max-age=3600')
      } catch {
        return c.json({ error: 'No thumbnail' }, 404)
      }
    })
    .get('/:account/Assets/:id/Thumbnail', async (c) => {
      const a = account(c.req.param('account'))
      if (!a) return c.json({ error: 'Unknown account' }, 404)
      try {
        const f = await a.client.thumbnail(c.req.param('id'), 'thumbnail')
        return imageResponse(f.bytes, f.contentType, 'private, max-age=3600')
      } catch {
        return c.json({ error: 'No thumbnail' }, 404)
      }
    })
}
