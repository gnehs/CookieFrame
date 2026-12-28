import { desc, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { schema } from '../../db'
import { THRESHOLDS, verdictFor, type FilterReason } from '../../library/filters'
import type { Account } from '../../library/accounts'
import { matteKey } from '../../photos/matting'
import type { Services } from '../../services'
import { buildRenderRequest, PreviewBody, PreviewError } from './render-request'
import type { FrameInspection } from '../../render/index'
import { imageResponse, intParam, zv } from './validate'

type PhotoRow = typeof schema.photos.$inferSelect

const REASONS = ['all', 'hidden', 'screenshot', 'document', 'blurry', 'burst', 'released'] as const
export const PhotoPatch = z.object({ manual: z.enum(['allow', 'hide']).nullable().optional(), depthDisabled: z.boolean().optional() })
export const RecomputeBody = z.object({ matte: z.boolean().optional(), analysis: z.boolean().optional() })
export const InspectBody = PreviewBody.pick({ deviceId: true, theme: true, at: true })

const RENDER_MODULE = '../../render/index'
async function inspect(req: Parameters<Services['render']>[0]): Promise<FrameInspection> {
  const mod = (await import(RENDER_MODULE)) as { inspectFrame: (r: typeof req) => Promise<FrameInspection> }
  return mod.inspectFrame(req)
}

export function photoRoutes(s: Services) {
  const filters = () => s.settings.cookieFrame.Filters

  const matteRow = (checksum: string, edited: boolean) =>
    s.db
      .select()
      .from(schema.mattes)
      .where(eq(schema.mattes.key, matteKey(checksum, edited, s.matting.modelVersion)))
      .get()

  const matteStatus = (row: PhotoRow, edited = false): 'ready' | 'failed' | 'none' => matteRow(row.checksum, edited)?.status ?? 'none'

  /** Why the photo is hidden, with and without what was set by hand. */
  const reasons = (row: PhotoRow, f = filters()): { reason: FilterReason | null; naturalReason: FilterReason | null } => {
    const natural = verdictFor({ ...row, manual: null }, row.isFavorite, f)
    const effective = verdictFor(row, row.isFavorite, f)
    return { reason: effective.allowed ? null : effective.reason, naturalReason: natural.allowed ? null : natural.reason }
  }

  const summary = (row: PhotoRow) => {
    return {
      assetId: row.assetId,
      takenAt: row.takenAt?.toISOString() ?? null,
      isFavorite: row.isFavorite,
      ...reasons(row),
      manual: row.manual,
      depthDisabled: row.depthDisabled,
      blurScore: row.blurScore,
      matte: matteStatus(row),
    }
  }

  const accountFor = async (assetId: string): Promise<Account | null> => {
    const row = s.analyzer.row(assetId)
    return (row && s.accounts.all.find((a) => a.url === row.accountUrl)) || (await s.accounts.forAsset(assetId))
  }

  /** Creates the analysis row on first touch so manual flags have somewhere to live. */
  const ensureRow = async (assetId: string): Promise<{ row: PhotoRow; account: Account } | null> => {
    const account = await accountFor(assetId)
    if (!account) return null
    const existing = s.analyzer.row(assetId)
    if (existing) return { row: existing, account }
    return { row: await s.analyzer.analyze(await account.client.getAsset(assetId), account), account }
  }

  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', (c) => {
      const reason = (REASONS as readonly string[]).includes(c.req.query('reason') ?? '') ? (c.req.query('reason') as (typeof REASONS)[number]) : 'all'
      const limit = intParam(c.req.query('limit'), 60, 1, 200)
      const offset = intParam(c.req.query('offset'), 0, 0, 1_000_000)
      const rows = s.db.select().from(schema.photos).orderBy(desc(schema.photos.analyzedAt)).all()
      const f = filters()
      const counts: Record<string, number> = { hidden: 0, screenshot: 0, document: 0, blurry: 0, burst: 0, released: 0 }
      const matches = rows.filter((row) => {
        const r = reasons(row, f)
        const released = row.manual === 'allow' && !!r.naturalReason
        if (r.reason) counts[r.reason]!++
        if (released) counts.released!++
        return reason === 'all' ? !!r.reason : reason === 'released' ? released : r.reason === reason
      })
      return c.json({ total: matches.length, analyzed: rows.length, counts, items: matches.slice(offset, offset + limit).map(summary) })
    })
    .get('/Recent', (c) => {
      const limit = intParam(c.req.query('limit'), 48, 1, 200)
      const recent = s.db
        .select({ assetId: schema.history.assetId })
        .from(schema.history)
        .groupBy(schema.history.assetId)
        .orderBy(desc(sql`max(${schema.history.id})`))
        .limit(limit)
        .all()
      const items = recent.flatMap((r) => {
        const row = s.analyzer.row(r.assetId)
        return row ? [summary(row)] : []
      })
      return c.json({ items })
    })
    .get('/:id', async (c) => {
      const id = c.req.param('id')
      const account = await accountFor(id)
      if (!account) return c.json({ error: 'Unknown photo' }, 404)
      const asset = await account.client.getAsset(id)
      const row = s.analyzer.row(id)
      const matte = matteRow(asset.checksum, !!asset.isEdited)
      return c.json(
        {
          assetId: id,
          name: asset.originalFileName ?? '',
          takenAt: asset.localDateTime ?? null,
          city: asset.exifInfo?.city ?? '',
          width: asset.width ?? null,
          height: asset.height ?? null,
          isEdited: !!asset.isEdited,
          isFavorite: asset.isFavorite,
          analysis: row ? summary(row) : null,
          thresholds: { blurVariance: THRESHOLDS.blurVariance },
          matte: matte ? { status: matte.status, error: matte.error, modelVersion: matte.modelVersion, updatedAt: matte.updatedAt.toISOString() } : null,
        },
        200,
      )
    })
    .get('/:id/Thumbnail', async (c) => {
      const account = await accountFor(c.req.param('id'))
      if (!account) return c.json({ error: 'Unknown photo' }, 404)
      const f = await account.client.thumbnail(c.req.param('id'), c.req.query('size') === 'preview' ? 'preview' : 'thumbnail')
      return imageResponse(f.bytes, f.contentType, 'private, max-age=3600')
    })
    .get('/:id/Matte', async (c) => {
      const account = await accountFor(c.req.param('id'))
      if (!account) return c.json({ error: 'Unknown photo' }, 404)
      const asset = await account.client.getAsset(c.req.param('id'))
      const row = matteRow(asset.checksum, !!asset.isEdited)
      const png = row?.status === 'ready' && row.path ? await s.cache.get(row.path) : null
      return png ? imageResponse(png, 'image/png', 'private, max-age=60') : c.json({ error: 'No matte for this photo' }, 404)
    })
    .post('/:id/Inspect', zv('json', InspectBody), async (c) => {
      try {
        const { req } = await buildRenderRequest(s, { ...c.req.valid('json'), assetId: c.req.param('id'), maxEdge: 1280 })
        const r = await inspect(req)
        return c.json(
          {
            assetId: c.req.param('id'),
            theme: req.theme,
            hasMatte: !!req.photo?.matte,
            occluded: r.occluded,
            reason: r.occlusionRejectReason,
            stats: r.occlusionStats as Record<string, number> | null,
            clockAnchor: r.layout?.clockAnchor ?? null,
          },
          200,
        )
      } catch (e) {
        if (e instanceof PreviewError) return c.json({ error: e.message }, e.status)
        throw e
      }
    })
    .put('/:id', zv('json', PhotoPatch), async (c) => {
      const ensured = await ensureRow(c.req.param('id'))
      if (!ensured) return c.json({ error: 'Unknown photo' }, 404)
      const patch = c.req.valid('json')
      const set: Partial<PhotoRow> = {}
      if (patch.manual !== undefined) set.manual = patch.manual
      if (patch.depthDisabled !== undefined) set.depthDisabled = patch.depthDisabled
      if (Object.keys(set).length) s.db.update(schema.photos).set(set).where(eq(schema.photos.assetId, ensured.row.assetId)).run()
      if (patch.depthDisabled !== undefined) s.layouts.deleteForAsset(ensured.row.assetId)
      s.scheduler.dropPrefetched()
      s.scheduler.invalidate(null)
      return c.json(summary(s.analyzer.row(ensured.row.assetId)!), 200)
    })
    .post('/:id/Recompute', zv('json', RecomputeBody), async (c) => {
      const ensured = await ensureRow(c.req.param('id'))
      if (!ensured) return c.json({ error: 'Unknown photo' }, 404)
      const { matte = true, analysis = false } = c.req.valid('json')
      const { row, account } = ensured
      s.layouts.deleteForAsset(row.assetId)
      if (analysis) s.db.update(schema.photos).set({ analyzedAt: null }).where(eq(schema.photos.assetId, row.assetId)).run()
      if (matte) {
        for (const m of s.db.select().from(schema.mattes).where(eq(schema.mattes.checksum, row.checksum)).all()) {
          if (m.path) s.cache.delete(m.path)
          s.db.delete(schema.mattes).where(eq(schema.mattes.key, m.key)).run()
        }
      }
      const redo = async () => {
        const asset = await account.client.getAsset(row.assetId)
        if (analysis) await s.analyzer.analyze(asset, account)
        if (matte) await s.pipeline.prepare({ asset, account }, null)
      }
      void redo().catch(() => {})
      s.scheduler.invalidate(null)
      return c.json({ queued: true }, 202)
    })
}
