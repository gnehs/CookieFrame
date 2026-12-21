import { classifyVersion, type ImmichAccount, type ImmichClient, type ServerVersion, type VersionSupport } from '@cookieframe/immich'
import type { AccountSettings } from '../settings/legacy'

export type ClientFactory = (account: ImmichAccount) => ImmichClient

export interface Account {
  settings: AccountSettings
  client: ImmichClient
  url: string
}

export interface AccountHealth {
  url: string
  version: string | null
  support: VersionSupport | null
  error: string | null
  checkedAt: Date
}

export interface AccountCheck {
  success: boolean
  message: string
  version: string | null
}

const VERSION_TIMEOUT_MS = 5_000

function fmt(v: ServerVersion): string {
  return `${v.major}.${v.minor}.${v.patch}`
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`timed out after ${ms} ms`)), ms))])
}

/** ImmichServerVersionChecker.CheckAccount with the §4.1 policy: < 3.3 rejected, ≥ 5 allowed with a warning. */
export async function checkAccount(client: ImmichClient, url: string): Promise<AccountCheck & { support: VersionSupport | null }> {
  try {
    const v = await withTimeout(client.version(), VERSION_TIMEOUT_MS)
    const support = classifyVersion(v)
    const version = fmt(v)
    if (support.kind === 'rejected') return { success: false, message: `Immich server ${url} is running v${version}: ${support.reason}`, version, support }
    const note = support.kind === 'unverified' ? ' (not yet verified with CookieFrame)' : ''
    return { success: true, message: `Immich server ${url} is running v${version}${note}`, version, support }
  } catch (e) {
    return { success: false, message: `Could not determine Immich server version for ${url}: ${(e as Error).message}`, version: null, support: null }
  }
}

/** The configured Immich accounts, plus which account each asset id came from (BloomFilterAssetAccountTracker). */
export class Accounts {
  private list: Account[] = []
  private owner = new Map<string, Account>()
  readonly health = new Map<string, AccountHealth>()

  constructor(private readonly factory: ClientFactory) {}

  rebuild(accounts: AccountSettings[]): void {
    this.list = accounts.map((s) => ({ settings: s, url: s.ImmichServerUrl, client: this.factory({ url: s.ImmichServerUrl, apiKey: s.ApiKey }) }))
    this.owner.clear()
  }

  /** Accounts whose server version is not rejected (unknown counts as usable). */
  get usable(): Account[] {
    return this.list.filter((a) => this.health.get(a.url)?.support?.kind !== 'rejected')
  }

  get all(): Account[] {
    return this.list
  }

  record(assetId: string, account: Account): void {
    if (this.owner.size > 100_000) this.owner.clear()
    this.owner.set(assetId, account)
  }

  /** Account that owns `assetId`; asks each server when the id was never seen (e.g. after a restart). */
  async forAsset(assetId: string): Promise<Account | null> {
    const known = this.owner.get(assetId)
    if (known && this.list.includes(known)) return known
    if (this.list.length === 1) return this.list[0]!
    for (const a of this.list) {
      try {
        await a.client.getAsset(assetId)
        this.record(assetId, a)
        return a
      } catch {}
    }
    return null
  }

  async checkHealth(log: (m: string) => void = console.log): Promise<AccountHealth[]> {
    const results = await Promise.all(
      this.list.map(async (a) => {
        const r = await checkAccount(a.client, a.url)
        log(r.message)
        const h: AccountHealth = { url: a.url, version: r.version, support: r.support, error: r.success ? null : r.message, checkedAt: new Date() }
        this.health.set(a.url, h)
        return h
      }),
    )
    return results
  }
}
