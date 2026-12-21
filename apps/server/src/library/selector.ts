import type { AssetQuery } from '@cookieframe/immich'
import type { AccountSettings } from '../settings/legacy'
import type { Account, Accounts } from './accounts'
import type { PhotoAnalyzer } from './filters'
import { noRepeatWindow, type History } from './history'
import { isImage, isVideo, type Asset } from './types'

export interface Candidate {
  asset: Asset
  account: Account
}

type Source = { kind: 'search'; key: string; query: AssetQuery } | { kind: 'memories' }

export type Rng = () => number

/** Weighted pick (CollectionExtensionMethods.ChooseOne). Returns null when every weight is 0. */
export function chooseWeighted<T>(items: T[], weights: number[], rng: Rng): T | null {
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return null
  let r = rng() * total
  for (let i = 0; i < items.length; i++) {
    if (r < weights[i]!) return items[i]!
    r -= weights[i]!
  }
  return items[items.length - 1] ?? null
}

export function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** SearchFilters.ForAccount minus the OR branches: the filters every branch shares. */
export function baseQuery(a: AccountSettings, today: Date): AssetQuery {
  const q: AssetQuery = { withArchived: a.ShowArchived, includeVideos: a.ShowVideos }
  if (a.ImagesUntilDate) q.takenBefore = new Date(a.ImagesUntilDate)
  const from = a.ImagesFromDate ? new Date(a.ImagesFromDate) : a.ImagesFromDays != null ? new Date(startOfDay(today).getTime() - a.ImagesFromDays * 86400_000) : null
  if (from) q.takenAfter = from
  if (a.Rating != null) q.rating = a.Rating
  return q
}

export function hasConfiguredSource(a: AccountSettings): boolean {
  return a.ShowFavorites || a.Albums.length > 0 || a.People.length > 0 || a.Tags.length > 0
}

/**
 * ImmichFrame ORs favorites/albums/people/tags in one search. The adapter's AssetQuery ANDs its
 * fields, so each OR branch becomes its own query and branches are sampled by their counts.
 */
export function searchBranches(a: AccountSettings, tagIds: string[], today: Date): AssetQuery[] {
  const base = baseQuery(a, today)
  if (!hasConfiguredSource(a)) return [base]
  const out: AssetQuery[] = []
  if (a.ShowFavorites) out.push({ ...base, isFavorite: true })
  if (a.Albums.length) out.push({ ...base, albumIds: a.Albums })
  if (a.People.length) out.push({ ...base, personIds: a.People })
  if (tagIds.length) out.push({ ...base, tagIds })
  return out
}

interface Cached<T> {
  value: T
  expires: number
}

const BATCH = 25
const EXCLUDED_RETRY_MS = 60_000

/** One account's pools: the library search branches and/or memories (PooledImmichFrameLogic.BuildPool). */
class AccountPool {
  private counts = new Map<string, Cached<number>>()
  private tagIds: Cached<string[]> | null = null
  private memories: Cached<Asset[]> | null = null
  private excluded: Cached<Set<string>> | null = null
  private buffers = new Map<string, Asset[]>()

  constructor(
    readonly account: Account,
    private readonly refreshMs: number,
    private readonly now: () => Date,
  ) {}

  private get s(): AccountSettings {
    return this.account.settings
  }

  private async resolveTags(): Promise<string[]> {
    if (this.s.Tags.length === 0) return []
    if (this.tagIds && this.tagIds.expires > Date.now()) return this.tagIds.value
    const all = await this.account.client.listTags()
    const byValue = new Map(all.map((t) => [t.value, t.id]))
    const value = this.s.Tags.map((v) => byValue.get(v)).filter((x): x is string => !!x)
    this.tagIds = { value, expires: Date.now() + this.refreshMs }
    return value
  }

  /**
   * Ids in the account's ExcludedAlbums, refreshed with the album interval. When a refresh fails the
   * stale set is kept; with none yet this throws, so excluded photos are never shown by accident.
   */
  private async excludedIds(): Promise<Set<string> | null> {
    if (this.s.ExcludedAlbums.length === 0) return null
    if (this.excluded && this.excluded.expires > Date.now()) return this.excluded.value
    try {
      const sets = await Promise.all(this.s.ExcludedAlbums.map((id) => this.account.client.albumAssetIds(id)))
      this.excluded = { value: new Set(sets.flatMap((x) => [...x])), expires: Date.now() + this.refreshMs }
    } catch (e) {
      if (!this.excluded) throw e
      this.excluded.expires = Date.now() + Math.min(this.refreshMs, EXCLUDED_RETRY_MS)
    }
    return this.excluded.value
  }

  async sources(): Promise<Source[]> {
    const showMemories = this.s.ShowMemories && (this.s.ShowOnThisDayMemories || this.s.ShowBirthdayMemories)
    const out: Source[] = []
    if (!showMemories || hasConfiguredSource(this.s)) {
      for (const query of searchBranches(this.s, await this.resolveTags(), this.now())) out.push({ kind: 'search', key: JSON.stringify(query), query })
    }
    if (showMemories) out.push({ kind: 'memories' })
    return out
  }

  private async memoryAssets(): Promise<Asset[]> {
    const now = this.now()
    if (this.memories && this.memories.expires > now.getTime()) return this.memories.value
    const memories = await this.account.client.getMemories(now)
    const out: Asset[] = []
    for (const m of memories) {
      const type = String(m.type)
      if (type === 'on_this_day' && !this.s.ShowOnThisDayMemories) continue
      if (type === 'birthday' && !this.s.ShowBirthdayMemories) continue
      for (const asset of m.assets) {
        if (!this.s.ShowVideos && !isImage(asset)) continue
        // A birthday memory's year is the person's birth year, not the photo's.
        const photoYear = type === 'birthday' ? new Date(asset.localDateTime).getFullYear() : (m.data as { year: number }).year
        const yearsAgo = now.getFullYear() - photoYear
        out.push({ ...asset, exifInfo: { ...asset.exifInfo, description: `${yearsAgo} ${yearsAgo === 1 ? 'year' : 'years'} ago` } })
      }
    }
    const tomorrow = startOfDay(new Date(now.getTime() + 86400_000)).getTime()
    this.memories = { value: out, expires: tomorrow }
    return out
  }

  async count(src: Source): Promise<number> {
    if (src.kind === 'memories') return (await this.memoryAssets()).length
    const hit = this.counts.get(src.key)
    if (hit && hit.expires > Date.now()) return hit.value
    const value = await this.account.client.countAssets(src.query)
    this.counts.set(src.key, { value, expires: Date.now() + this.refreshMs })
    return value
  }

  async total(): Promise<number> {
    let n = 0
    for (const s of await this.sources()) n += await this.count(s)
    return n
  }

  /** Next random asset from one source, chosen by count. */
  async draw(rng: Rng): Promise<Asset | null> {
    const sources = await this.sources()
    const counts = await Promise.all(sources.map((s) => this.count(s)))
    const src = chooseWeighted(sources, counts, rng)
    if (!src) return null
    const key = src.kind === 'memories' ? 'memories' : src.key
    const excluded = await this.excludedIds()
    for (let refills = 0; refills < 3; refills++) {
      let buf = this.buffers.get(key)
      if (!buf?.length) {
        buf = src.kind === 'memories' ? shuffle(await this.memoryAssets(), rng) : await this.account.client.searchRandom(src.query, BATCH)
        this.buffers.set(key, buf)
      }
      let a: Asset | undefined
      while ((a = buf.shift())) if (!excluded?.has(a.id)) return a
    }
    return null
  }

  /** Up to `n` distinct assets; a small library yields fewer. */
  async batch(n: number, rng: Rng): Promise<Asset[]> {
    const out = new Map<string, Asset>()
    for (let i = 0; i < n * 2 && out.size < n; i++) {
      const a = await this.draw(rng)
      if (!a) break
      out.set(a.id, a)
    }
    return [...out.values()]
  }
}

export interface PickOptions {
  accept?: (a: Asset) => boolean
  maxDraws?: number
}

/** §10.1 selection across accounts (proportional by matching count) with §10.2 filters and no-repeat history. */
export class Selector {
  private pools = new Map<Account, AccountPool>()

  constructor(
    private readonly accounts: Accounts,
    private readonly analyzer: PhotoAnalyzer,
    private readonly history: History,
    private readonly refreshHours: () => number,
    private readonly now: () => Date = () => new Date(),
    private readonly rng: Rng = Math.random,
  ) {}

  reset(): void {
    this.pools.clear()
  }

  private pool(a: Account): AccountPool {
    let p = this.pools.get(a)
    if (!p) {
      const h = this.refreshHours()
      p = new AccountPool(a, h > 0 ? h * 3600_000 : 1, this.now)
      this.pools.set(a, p)
    }
    return p
  }

  private async weightedPools(): Promise<{ pools: AccountPool[]; totals: number[] }> {
    const pools = this.accounts.usable.map((a) => this.pool(a))
    const totals = await Promise.all(pools.map((p) => p.total().catch(() => 0)))
    return { pools, totals }
  }

  async libraryCount(): Promise<number> {
    const { totals } = await this.weightedPools()
    return totals.reduce((a, b) => a + b, 0)
  }

  /**
   * Next photo for a device. Unanalysed photos are analysed inline (once, stored), filtered photos
   * and the device's recent history are skipped; if only recent photos pass, history is relaxed.
   */
  async pickNext(deviceId: string, opts: PickOptions = {}): Promise<Candidate | null> {
    const { pools, totals } = await this.weightedPools()
    const library = totals.reduce((a, b) => a + b, 0)
    if (library === 0) return null
    const recent = new Set(this.history.recent(deviceId, noRepeatWindow(library)))
    let repeat: Candidate | null = null
    const maxDraws = opts.maxDraws ?? 40
    for (let i = 0; i < maxDraws; i++) {
      const pool = chooseWeighted(pools, totals, this.rng)
      if (!pool) break
      const asset = await pool.draw(this.rng).catch(() => null)
      if (!asset) continue
      if (!isImage(asset) && !(isVideo(asset) && pool.account.settings.ShowVideos)) continue
      if (opts.accept && !opts.accept(asset)) continue
      this.accounts.record(asset.id, pool.account)
      await this.analyzer.analyze(asset, pool.account).catch(() => null)
      if (!this.analyzer.verdict(asset).allowed) continue
      const c = { asset, account: pool.account }
      if (!recent.has(asset.id)) return c
      repeat ??= c
    }
    return repeat
  }

  /** Legacy GET /api/Asset: 25 per account scaled by share of the library (TotalAccountImagesSelectionStrategy.GetAssets). */
  async batch(): Promise<Candidate[]> {
    const { pools, totals } = await this.weightedPools()
    if (pools.length === 0) return []
    const sum = totals.reduce((a, b) => a + b, 0)
    const proportions = sum === 0 ? totals.map(() => 1) : totals.map((t) => t / sum)
    const max = Math.max(...proportions)
    const lists = await Promise.all(
      pools.map(async (p, i) => {
        const assets = shuffle(await p.batch(BATCH, this.rng).catch(() => []), this.rng)
        const take = proportions[i]! <= 0 ? 0 : Math.ceil(assets.length * (proportions[i]! / max))
        return assets.slice(0, take).map((asset) => ({ asset, account: p.account }))
      }),
    )
    const all = lists.flat().filter((c) => this.analyzer.verdict(c.asset).allowed)
    for (const c of all) this.accounts.record(c.asset.id, c.account)
    return shuffle(all, this.rng)
  }
}
