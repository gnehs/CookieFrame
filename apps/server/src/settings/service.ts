import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { CookieFrameSettings } from '@cookieframe/shared'
import type { Db } from '../db'
import { schema } from '../db'
import type { SettingsSource } from '../config'
import {
  emptyLegacy,
  parseLegacyDocument,
  SettingsInvalidError,
  validateLegacy,
  validateOrSafeMode,
  type LegacySettings,
} from './legacy'

const SETTINGS_FILE_NAMES = ['settings.json', 'settings.yml', 'settings.yaml']

/** Settings files in priority order (json, yml, yaml), matched case-insensitively. */
export function listSettingsFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => SETTINGS_FILE_NAMES.includes(f.toLowerCase()))
    .sort((a, b) => SETTINGS_FILE_NAMES.indexOf(a.toLowerCase()) - SETTINGS_FILE_NAMES.indexOf(b.toLowerCase()) || (a < b ? -1 : 1))
    .map((f) => join(dir, f))
}

function readSettingsFile(path: string): unknown {
  const text = readFileSync(path, 'utf8')
  return path.toLowerCase().endsWith('.json') ? JSON.parse(text) : Bun.YAML.parse(text)
}

/** Before matting moved into the server, an empty `Matting.Url` was how it was switched off. */
function migrateMattingUrl(raw: unknown): unknown {
  const matting = (raw as { Matting?: { Url?: unknown; Enabled?: unknown } } | null)?.Matting
  if (matting?.Url !== '' || matting.Enabled !== undefined) return raw
  return { ...(raw as object), Matting: { ...matting, Enabled: false } }
}

export interface Snapshot {
  /** As stored: ApiKeyFile unresolved, secrets included. What the admin API edits. */
  raw: LegacySettings
  /** Validated: ApiKeyFile resolved, invalid accounts dropped. What the app runs on. */
  current: LegacySettings
  cookieFrame: CookieFrameSettings
}

export interface SettingsChange {
  snapshot: Snapshot
  accountsChanged: boolean
  intervalChanged: boolean
}

export type SetupResult = 'claimed' | 'alreadyClaimed'

/**
 * §11.1: database mode imports Settings.json/.yml once and the database is authoritative afterwards;
 * file mode (IMMICHFRAME_CONFIG_SOURCE=file) reads the single file and never writes.
 */
export class SettingsService {
  private snap: Snapshot = { raw: emptyLegacy(), current: emptyLegacy(), cookieFrame: CookieFrameSettings.parse({}) }
  private unconfigured = false
  private listeners = new Set<(c: SettingsChange) => void>()
  private lock: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly db: Db | null,
    private readonly configDir: string,
    readonly source: SettingsSource,
    private readonly log: (m: string) => void = console.log,
  ) {}

  get isFileManaged(): boolean {
    return this.source === 'file'
  }
  /** Never configured: no database row and no file to import. Only then may anonymous setup claim it. */
  get isUnconfigured(): boolean {
    return this.unconfigured
  }
  get snapshot(): Snapshot {
    return this.snap
  }
  get current(): LegacySettings {
    return this.snap.current
  }
  get cookieFrame(): CookieFrameSettings {
    return this.snap.cookieFrame
  }

  onChange(fn: (c: SettingsChange) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  initialize(): void {
    if (this.isFileManaged) return this.loadFromFile()
    const row = this.requireDb().select().from(schema.settings).where(eq(schema.settings.id, 1)).get()
    if (row) {
      const files = listSettingsFiles(this.configDir)
      if (files.length) this.log(`Config file(s) ${files.join(', ')} ignored: settings live in the database.`)
      const { legacy } = parseLegacyDocument(JSON.parse(row.legacyJson), false)
      this.snap = {
        raw: legacy,
        current: validateOrSafeMode(legacy, this.log),
        cookieFrame: this.parseCookieFrame(JSON.parse(row.cookieFrameJson), false),
      }
      return
    }
    this.importOrBootstrap()
  }

  private loadFromFile(): void {
    const files = listSettingsFiles(this.configDir)
    if (files.length === 0) throw new Error(`IMMICHFRAME_CONFIG_SOURCE=file requires a readable Settings.json, Settings.yml or Settings.yaml in '${this.configDir}'.`)
    if (files.length > 1) throw new Error(`IMMICHFRAME_CONFIG_SOURCE=file allows exactly one settings file in '${this.configDir}', found: ${files.join(', ')}.`)
    const file = files[0]!
    try {
      const { legacy, cookieFrame } = parseLegacyDocument(readSettingsFile(file), true)
      this.snap = { raw: legacy, current: validateLegacy(legacy), cookieFrame: this.parseCookieFrame(cookieFrame, true) }
    } catch (e) {
      throw new Error(`Configuration in '${file}' is invalid: ${(e as Error).message}. Fix the file and restart.`)
    }
    this.log(`Loaded settings from ${file}. The file is the source of truth; the admin UI is disabled.`)
  }

  private importOrBootstrap(): void {
    const file = listSettingsFiles(this.configDir)[0]
    if (!file) {
      this.log('No configuration found (file or database). Starting with defaults; use the admin UI to configure.')
      this.unconfigured = true
      return
    }
    let parsed: ReturnType<typeof parseLegacyDocument>
    let cookieFrame: CookieFrameSettings
    try {
      parsed = parseLegacyDocument(readSettingsFile(file), false)
      cookieFrame = this.parseCookieFrame(parsed.cookieFrame, false)
    } catch (e) {
      this.log(`Existing configuration ${file} could not be parsed and was not imported: ${(e as Error).message}`)
      return
    }
    try {
      const current = validateLegacy(parsed.legacy)
      this.persist(parsed.legacy, cookieFrame, file)
      this.snap = { raw: parsed.legacy, current, cookieFrame }
      this.log(`Imported ${file} into the database. The database is now the source of truth.`)
    } catch (e) {
      // Not locked into the DB, so fix-the-file-and-restart keeps working.
      this.log(`Existing configuration is invalid and was not imported: ${(e as Error).message}`)
      this.snap = { raw: parsed.legacy, current: validateOrSafeMode(parsed.legacy, this.log), cookieFrame }
    }
  }

  private parseCookieFrame(raw: unknown, strict: boolean): CookieFrameSettings {
    const schemaFor = strict ? CookieFrameSettings.strict() : CookieFrameSettings
    const r = schemaFor.safeParse(migrateMattingUrl(raw) ?? {})
    if (!r.success) throw new SettingsInvalidError(`CookieFrame: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
    return r.data
  }

  private requireDb(): Db {
    if (!this.db) throw new Error('Settings are managed by the configuration file.')
    return this.db
  }

  private persist(legacy: LegacySettings, cookieFrame: CookieFrameSettings, importedFrom: string | null): void {
    const now = new Date()
    const values = {
      id: 1,
      legacyJson: JSON.stringify(legacy),
      cookieFrameJson: JSON.stringify(cookieFrame),
      importedFrom,
      version: 1,
      updatedAt: now,
    }
    const db = this.requireDb()
    const existing = db.select({ version: schema.settings.version }).from(schema.settings).where(eq(schema.settings.id, 1)).get()
    if (existing) {
      db.update(schema.settings)
        .set({ legacyJson: values.legacyJson, cookieFrameJson: values.cookieFrameJson, version: existing.version + 1, updatedAt: now })
        .where(eq(schema.settings.id, 1))
        .run()
    } else {
      db.insert(schema.settings).values(values).run()
    }
  }

  private serial<T>(fn: () => T): Promise<T> {
    const next = this.lock.then(fn)
    this.lock = next.catch(() => {})
    return next
  }

  private publish(raw: LegacySettings, current: LegacySettings, cookieFrame: CookieFrameSettings): Snapshot {
    const accountsChanged =
      JSON.stringify(this.snap.raw.Accounts) !== JSON.stringify(raw.Accounts) ||
      this.snap.raw.General.RefreshAlbumPeopleInterval !== raw.General.RefreshAlbumPeopleInterval
    const intervalChanged = this.snap.raw.General.Interval !== raw.General.Interval
    this.snap = { raw, current, cookieFrame }
    this.unconfigured = false
    for (const l of this.listeners) l({ snapshot: this.snap, accountsChanged, intervalChanged })
    return this.snap
  }

  /** PUT /api/Admin/Settings. The body carries no `CookieFrame` block, so the stored one is kept. */
  updateLegacy(body: unknown): Promise<Snapshot> {
    return this.serial(() => {
      if (this.isFileManaged) throw new Error('Settings are managed by the configuration file.')
      const { legacy } = parseLegacyDocument(body, false)
      const current = validateLegacy(legacy)
      this.persist(legacy, this.snap.cookieFrame, null)
      return this.publish(legacy, current, this.snap.cookieFrame)
    })
  }

  /** For the later §5.4 endpoints. */
  updateCookieFrame(body: unknown): Promise<Snapshot> {
    return this.serial(() => {
      if (this.isFileManaged) throw new Error('Settings are managed by the configuration file.')
      const cookieFrame = this.parseCookieFrame(body, false)
      this.persist(this.snap.raw, cookieFrame, null)
      return this.publish(this.snap.raw, this.snap.current, cookieFrame)
    })
  }

  /** POST /api/Admin/Setup: the `setupRequired` check runs under the same lock as the write. */
  claimSetup(adminPassword: string, setupRequired: () => boolean): Promise<SetupResult> {
    return this.serial(() => {
      if (this.isFileManaged) throw new Error('Settings are managed by the configuration file.')
      if (!setupRequired()) return 'alreadyClaimed' as const
      const raw: LegacySettings = { ...this.snap.raw, General: { ...this.snap.raw.General, AdminPassword: adminPassword } }
      const current = validateLegacy(raw)
      this.persist(raw, this.snap.cookieFrame, null)
      this.publish(raw, current, this.snap.cookieFrame)
      return 'claimed' as const
    })
  }
}
