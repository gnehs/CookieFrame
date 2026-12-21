import { z } from 'zod'
import { readFileSync } from 'node:fs'

/**
 * ImmichFrame's `General` and `Accounts` blocks (ServerSettings.cs at bb87a50), PascalCase as in
 * Settings.json/yml. Keys are matched case-insensitively so camelCase admin API bodies parse too.
 */

const nullableString = z.string().nullable()
const guid = z.string().regex(/^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/, 'not a GUID')
/** C# DateTime: accepts any parseable date, stored normalised as yyyy-MM-ddTHH:mm:ss. */
const csDate = z
  .union([z.string(), z.date()])
  .nullable()
  .transform((v, ctx) => {
    if (v === null || v === '') return null
    const d = v instanceof Date ? v : new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v)
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: 'custom', message: `invalid date '${String(v)}'` })
      return z.NEVER
    }
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  })

export const GeneralSettings = z.object({
  DownloadImages: z.boolean().default(false),
  Language: z.string().default('en'),
  ImageLocationFormat: nullableString.default('City,State,Country'),
  PhotoDateFormat: nullableString.default('MM/dd/yyyy'),
  Interval: z.number().int().default(45),
  TransitionDuration: z.number().default(1),
  ShowClock: z.boolean().default(true),
  ClockFormat: nullableString.default('hh:mm'),
  ClockDateFormat: nullableString.default('eee, MMM d'),
  ShowProgressBar: z.boolean().default(true),
  ShowPhotoDate: z.boolean().default(true),
  ShowImageDesc: z.boolean().default(true),
  ShowPeopleDesc: z.boolean().default(true),
  ShowTagsDesc: z.boolean().default(true),
  ShowAlbumName: z.boolean().default(true),
  ShowImageLocation: z.boolean().default(true),
  PrimaryColor: nullableString.default(null),
  SecondaryColor: nullableString.default(null),
  Style: z.string().default('none'),
  BaseFontSize: nullableString.default(null),
  ShowWeatherDescription: z.boolean().default(true),
  WeatherIconUrl: nullableString.default('https://openweathermap.org/img/wn/{IconId}.png'),
  ImageZoom: z.boolean().default(true),
  ImagePan: z.boolean().default(false),
  ImageFill: z.boolean().default(false),
  PlayAudio: z.boolean().default(false),
  Layout: z.string().default('splitview'),
  RenewImagesDuration: z.number().int().default(30),
  Webcalendars: z.array(z.string()).nullable().default([]).transform((v) => v ?? []),
  RefreshAlbumPeopleInterval: z.number().int().default(12),
  WeatherApiKey: nullableString.default(''),
  UnitSystem: nullableString.default('imperial'),
  WeatherLatLong: nullableString.default('40.7128,74.0060'),
  Webhook: nullableString.default(null),
  AuthenticationSecret: nullableString.default(null),
  AdminPassword: nullableString.default(null),
})
export type GeneralSettings = z.infer<typeof GeneralSettings>

const guidList = z.array(guid).nullable().default([]).transform((v) => v ?? [])

export const AccountSettings = z.object({
  ImmichServerUrl: z.string().nullable().default('').transform((v) => v ?? ''),
  ApiKey: z.string().nullable().default('').transform((v) => v ?? ''),
  ApiKeyFile: nullableString.default(null),
  ShowMemories: z.boolean().default(false),
  ShowOnThisDayMemories: z.boolean().default(true),
  ShowBirthdayMemories: z.boolean().default(true),
  ShowFavorites: z.boolean().default(false),
  ShowArchived: z.boolean().default(false),
  ShowVideos: z.boolean().default(false),
  ImagesFromDays: z.number().int().nullable().default(null),
  ImagesFromDate: csDate.default(null),
  ImagesUntilDate: csDate.default(null),
  Albums: guidList,
  ExcludedAlbums: guidList,
  People: guidList,
  Tags: z.array(z.string()).nullable().default([]).transform((v) => v ?? []),
  Rating: z.number().int().nullable().default(null),
})
export type AccountSettings = z.infer<typeof AccountSettings>

export interface LegacySettings {
  General: GeneralSettings
  Accounts: AccountSettings[]
}

const GENERAL_KEYS = Object.keys(GeneralSettings.shape)
const ACCOUNT_KEYS = Object.keys(AccountSettings.shape)

export class SettingsInvalidError extends Error {
  override name = 'SettingsInvalidError'
}

/** Renames keys to their canonical casing. Unknown keys are dropped, or reported when `strict`. */
function canonicalKeys(raw: unknown, known: string[], where: string, strict: boolean): Record<string, unknown> {
  if (raw === null || raw === undefined) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new SettingsInvalidError(`${where} must be an object`)
  const byLower = new Map(known.map((k) => [k.toLowerCase(), k]))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    const canonical = byLower.get(k.toLowerCase())
    if (canonical) out[canonical] = v
    else if (strict) throw new SettingsInvalidError(`Unknown setting '${where}.${k}'`)
  }
  return out
}

function formatZod(e: z.ZodError, where: string): string {
  return e.issues.map((i) => `${where}.${i.path.join('.')}: ${i.message}`).join('; ')
}

/**
 * Parses a whole ImmichFrame document. `strict` mirrors file mode (unknown keys rejected); the
 * `CookieFrame` top-level block is always allowed and returned separately, unparsed.
 */
export function parseLegacyDocument(raw: unknown, strict: boolean): { legacy: LegacySettings; cookieFrame: unknown } {
  const top = canonicalKeys(raw, ['General', 'Accounts', 'CookieFrame'], 'Settings', strict)
  const general = GeneralSettings.safeParse(canonicalKeys(top.General, GENERAL_KEYS, 'General', strict))
  if (!general.success) throw new SettingsInvalidError(formatZod(general.error, 'General'))
  const rawAccounts = top.Accounts ?? []
  if (!Array.isArray(rawAccounts)) throw new SettingsInvalidError('Accounts must be a list')
  const accounts = rawAccounts.map((a, i) => {
    const r = AccountSettings.safeParse(canonicalKeys(a, ACCOUNT_KEYS, `Accounts[${i}]`, strict))
    if (!r.success) throw new SettingsInvalidError(formatZod(r.error, `Accounts[${i}]`))
    return r.data
  })
  return { legacy: { General: general.data, Accounts: accounts }, cookieFrame: top.CookieFrame }
}

/** ServerAccountSettings.ValidateAndInitialize: resolves ApiKeyFile, requires exactly one key source. */
export function resolveAccount(a: AccountSettings): AccountSettings {
  if (a.ApiKeyFile?.trim()) {
    if (a.ApiKey.trim()) throw new SettingsInvalidError('Cannot specify both ApiKey and ApiKeyFile. Please provide only one.')
    return { ...a, ApiKey: readFileSync(a.ApiKeyFile, 'utf8').trim() }
  }
  if (!a.ApiKey.trim()) throw new SettingsInvalidError('Either ApiKey or ApiKeyFile must be provided.')
  return a
}

export function validateLegacy(s: LegacySettings): LegacySettings {
  return { General: s.General, Accounts: s.Accounts.map(resolveAccount) }
}

/** Like Validate, but drops invalid accounts instead of failing (ImmichFrame's safe mode). */
export function validateOrSafeMode(s: LegacySettings, log: (m: string) => void): LegacySettings {
  const accounts: AccountSettings[] = []
  for (const a of s.Accounts) {
    try {
      accounts.push(resolveAccount(a))
    } catch (e) {
      log(`Skipping invalid account '${a.ImmichServerUrl}': ${(e as Error).message}`)
    }
  }
  return { General: s.General, Accounts: accounts }
}

export function emptyLegacy(): LegacySettings {
  return parseLegacyDocument({}, false).legacy
}

const camel = (k: string) => k[0]!.toLowerCase() + k.slice(1)
function camelObject(o: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [camel(k), v]))
}

/** Swagger `ServerSettings`: top-level `General`/`Accounts`, camelCase inside. No `CookieFrame` block (§11.2). */
export function toAdminSettingsDto(s: LegacySettings) {
  return { General: camelObject(s.General), Accounts: s.Accounts.map(camelObject) }
}
